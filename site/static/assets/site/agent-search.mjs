import { baseline, compileKernel, randomGenerator, stages, stateKey } from "./agent-kernel.mjs";
import { benchmarkKey } from "./agent-verifier.mjs";

export const strategies = {
  greedy: "Greedy backtracking",
  beam: "Beam search",
  best: "Best-first search",
  mcts: "Monte Carlo tree search",
};

const advantage = state => stages.reduce((score, stage) =>
  score + (stage.choices.find(choice => choice.id === state[stage.id])?.priority ?? 0), 0);

function checkpointGraph() {
  const checkpoints = new Map();
  let duplicateEdges = 0;
  let expanded = 0;
  function intern(state) {
    const id = stateKey(state);
    if (checkpoints.has(id)) {
      duplicateEdges++;
      return checkpoints.get(id);
    }
    const node = { id, state: Object.freeze(state), depth: Object.keys(state).length,
      score: advantage(state), children: null, visits: 0, reward: 0 };
    checkpoints.set(id, node);
    return node;
  }
  const root = intern({});
  return {
    root,
    expand(node) {
      if (node.children) return node.children;
      const choices = node.depth >= 2 ? stages.slice(2) : stages.slice(0, 2);
      node.children = choices.filter(stage => !node.state[stage.id]).flatMap(stage =>
        stage.choices.map(choice => intern({ ...node.state, [stage.id]: choice.id })));
      expanded++;
      return node.children;
    },
    report() {
      return { checkpoints: checkpoints.size, expanded, duplicates: duplicateEdges };
    },
  };
}

const orderByScore = ([a], [b]) => b.score - a.score || b.depth - a.depth || a.id.localeCompare(b.id);

function frontierPlanner(strategy, graph, beamWidth, seed) {
  const claimed = new Set();
  const root = [graph.root];
  let frontier = [root];
  const nextRandom = randomGenerator(seed ^ 0x4dbdc6ef);

  function grow([node, ...parent]) {
    return graph.expand(node).map(child => [child, node, ...parent]);
  }

  if (strategy === "beam") {
    for (let depth = 0; depth < stages.length; depth++) {
      const layer = new Map();
      for (const path of frontier) {
        for (const child of grow(path)) {
          if (!layer.has(child[0].id)) layer.set(child[0].id, child);
        }
      }
      frontier = [...layer.values()].sort(orderByScore).slice(0, beamWidth);
    }
  }

  function uct(path) {
    const [node] = path;
    if (node.depth === stages.length) {
      if (claimed.has(node.id)) return null;
      claimed.add(node.id);
      return path;
    }
    if (node.exhausted) return null;
    const children = grow(path).map(child => {
      const current = child[0];
      // Shared checkpoints share statistics. A seeded tiebreak samples unexplored branches.
      const estimate = current.visits
        ? current.reward / current.visits + Math.sqrt(2 * Math.log(1 + node.visits) / current.visits)
        : 10 + nextRandom();
      return { child, estimate };
    }).sort((a, b) => b.estimate - a.estimate);
    for (const { child } of children) {
      const result = uct(child);
      if (result) return result;
    }
    node.exhausted = true;
    return null;
  }

  return {
    next() {
      if (strategy === "mcts") return uct(root);
      while (frontier.length) {
        if (strategy === "best") frontier.sort(orderByScore);
        const path = frontier.shift();
        const [node] = path;
        if (claimed.has(node.id)) continue;
        claimed.add(node.id);
        if (node.depth === stages.length) return path;
        const children = grow(path).sort(orderByScore);
        if (strategy === "greedy") frontier.unshift(...children);
        else frontier.push(...children);
      }
      return null;
    },
    learn(path, reward, failedCheck) {
      // A known counterexample changes the next greedy choice. Defer that family
      // without removing it: the test is evidence, not a proof about descendants.
      if (strategy === "greedy" && failedCheck === "Duplicate catalog keys" && path[0].state.join === "unique") {
        const alternatives = frontier.filter(([node]) => node.state.join !== "unique");
        const deferred = frontier.filter(([node]) => node.state.join === "unique");
        frontier = [...alternatives, ...deferred];
      }
      for (const node of path) {
        node.visits++;
        node.reward += reward;
      }
    },
  };
}

export function describePath(path) {
  return path.slice().reverse().slice(1).map((node, index) => {
    const parent = path[path.length - index - 1];
    const stage = stages.find(option => node.state[option.id] !== parent.state[option.id]);
    return { id: node.id, stage: stage.label, choice: stage.choices.find(c => c.id === node.state[stage.id]).label };
  });
}

export async function runSearch(settings, tools, cache, base, notify = () => {}, signal) {
  const graph = checkpointGraph();
  const planner = frontierPlanner(settings.strategy, graph, settings.beamWidth, settings.seed);
  const attempts = [];
  const started = performance.now();
  const namespace = benchmarkKey(settings);
  let tokens = 0;
  let stop = "Search space exhausted";
  let winner = null;
  let executed = 0;
  let reused = 0;
  let previousRejected = false;
  let previousPath = [];
  const status = () => ({
    ...graph.report(), attempts: attempts.length, tokens, executed, reused,
    elapsed: performance.now() - started, winner,
  });

  function enroll() {
    if (signal?.aborted) {
      stop = signal.reason?.message ?? "Latency budget reached";
      return null;
    }
    if (attempts.length >= settings.nodes) {
      stop = "Execution budget reached";
      return null;
    }
    const path = planner.next();
    if (!path) return null;
    const [node] = path;
    const { source, tokens: charge } = compileKernel(node.state);
    if (tokens + charge > settings.tokens) {
      stop = "Code token budget reached";
      return null;
    }
    tokens += charge;
    const route = describePath(path);
    const backtracked = previousRejected && settings.lanes === 1
      ? previousPath.filter((step, i) => route[i]?.id === step.id).at(-1)?.id ?? stateKey({})
      : null;
    previousRejected = false;
    previousPath = route;
    const trial = { id: node.id, ordinal: attempts.length + 1, plan: node.state, route, backtracked,
      source, tokens: charge, state: "running" };
    attempts.push(trial);
    notify({ type: "attempt", trial, stats: status() });
    return { trial, key: namespace + "/" + node.id, path };
  }

  function finalize(entry, reading, cached) {
    const { trial, key, path } = entry;
    const { verification, timing, oracle } = reading;
    Object.assign(trial, { verification, timing, oracle, cached,
      state: verification.passed === verification.total ? "accepted" : "rejected" });
    if (cached) reused++;
    else {
      cache.set(key, reading);
      executed++;
    }
    previousRejected = trial.state === "rejected";
    if (trial.state === "accepted" && (!winner || timing.ms < winner.timing.ms)) winner = trial;
    const reward = trial.state === "accepted"
      ? .15 + .85 * Math.max(0, 1 - timing.ms / Math.max(base.ms, .001)) : 0;
    const firstFailure = verification.checks.find(check => !check.passed);
    planner.learn(path, reward, firstFailure?.name);
    notify({ type: "result", trial, stats: status() });
  }

  while (!signal?.aborted) {
    const wave = [];
    for (let lane = 0; lane < settings.lanes; lane++) {
      const next = enroll();
      if (!next) break;
      wave.push(next);
    }
    if (!wave.length) break;
    try {
      // Overlap deterministic checks. Time kernels one at a time after the wave's checks.
      const readings = await Promise.all(wave.map(async ({ trial, key }, lane) => {
        const reading = cache.get(key) ?? await tools.verify(trial.plan, settings, lane, signal);
        trial.verification = reading.verification;
        trial.oracle = reading.oracle;
        return reading;
      }));
      for (const [index, entry] of wave.entries()) {
        const reading = readings[index];
        if (reading.timing) finalize(entry, reading, true);
        else {
          const timing = await tools.measure(entry.trial.plan, settings, signal);
          finalize(entry, { ...reading, timing }, false);
        }
      }
    } catch (error) {
      if (!signal?.aborted) throw error;
      break;
    }
  }
  if (signal?.aborted) stop = signal.reason?.message ?? "Latency budget reached";
  for (const trial of attempts) {
    if (trial.state === "running") {
      trial.state = "interrupted";
      notify({ type: "result", trial, stats: status() });
    }
  }
  return { ...status(), attempts, stop };
}

export function baselineTrial() {
  const code = compileKernel(baseline);
  return { id: "baseline", ordinal: 0, plan: baseline, route: [], state: "baseline",
    source: code.source, tokens: code.tokens };
}
