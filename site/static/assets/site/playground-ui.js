import { baseline, stages } from "./agent-kernel.mjs";
import { baselineTrial, runSearch, strategies } from "./agent-search.mjs";

const byId = id => document.getElementById(id);
const form = byId("agent-form");
const controls = byId("run-controls");
const runState = byId("run-state");
const status = byId("agent-status");
const list = byId("trial-list");
const inspector = byId("trial-inspector");
const stopButton = byId("stop-run");
const winnerButton = byId("view-winner");
const cache = new Map();
const workers = new Map();
const rows = new Map();
let selected;
let activeRun;
let bestTrial;
let baselineMs;
let manuallySelected;
let showedRejection;
let requestId = 0;
const names = { baseline: "Baseline", running: "Checking", accepted: "Verified", rejected: "Rejected", interrupted: "Stopped" };
const number = new Intl.NumberFormat("en-US");
const formatMs = value => value === undefined ? "–" : value.toFixed(value < 1 ? 3 : 2) + " ms";
const ratio = (base, value) => (base / Math.max(value, .001)).toFixed(2) + "×";

function create(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function request(key, type, plan, settings, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  if (!workers.has(key)) {
    workers.set(key, new Worker(new URL("./playground-worker.js", import.meta.url), { type: "module" }));
  }
  const worker = workers.get(key);
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    const remove = () => {
      worker.removeEventListener("message", message);
      worker.removeEventListener("error", crash);
      signal.removeEventListener("abort", cancel);
    };
    const crash = event => {
      remove();
      workers.delete(key);
      worker.terminate();
      reject(new Error(event.message || "The execution worker stopped unexpectedly."));
    };
    const cancel = () => {
      remove();
      workers.delete(key);
      worker.terminate();
      reject(signal.reason);
    };
    const message = ({ data }) => {
      if (data.id !== id) return;
      remove();
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.addEventListener("message", message);
    worker.addEventListener("error", crash);
    signal.addEventListener("abort", cancel, { once: true });
    worker.postMessage({ id, type, plan, settings });
  });
}

const tools = {
  verify: (plan, settings, lane, signal) => request("verify-" + lane, "verify", plan, settings, signal),
  measure: (plan, settings, signal) => request("benchmark", "measure", plan, settings, signal),
};

function updateSettings() {
  byId("beam-field").hidden = new FormData(form).get("strategy") !== "beam";
}

function updateMetrics(stats, settings) {
  byId("stats-candidates").textContent = stats.attempts + " / " + settings.nodes;
  byId("stats-budget").textContent = number.format(stats.tokens) + " code tokens · " + stats.reused + " reused";
  byId("stats-states").textContent = stats.checkpoints;
  byId("stats-dedup").textContent = (stats.expanded ?? 0) + " expanded · " + stats.duplicates + " duplicates merged";
  bestTrial = stats.winner;
  winnerButton.hidden = !bestTrial;
  if (bestTrial) {
    byId("stats-speed").textContent = ratio(baselineMs, bestTrial.timing.ms);
    byId("stats-win-note").textContent = formatMs(bestTrial.timing.ms) + " · " + bestTrial.verification.passed + " checks passed";
  }
}

function trialLabel(trial) {
  return trial.ordinal ? stages[0].choices.find(choice => choice.id === trial.plan.join).label : "Nested loop";
}

function renderTrial(trial) {
  if (!rows.has(trial.id)) {
    const row = create("li");
    const button = create("button", "trial-card");
    button.type = "button";
    const title = create("span", "trial-title");
    button.append(create("span", "trial-number"), title, create("span", "trial-state"));
    button.addEventListener("click", () => {
      manuallySelected = true;
      selectTrial(trial.id);
    });
    row.append(button);
    list.append(row);
    rows.set(trial.id, { button });
  }
  const row = rows.get(trial.id);
  row.trial = trial;
  const [index, title, state] = row.button.children;
  index.textContent = String(trial.ordinal).padStart(2, "0");
  const time = trial.timing ? formatMs(trial.timing.ms) : "Timing pending";
  const planDetail = trial.ordinal ? trial.plan.orders + " · " + trial.plan.group + " · " : "";
  title.replaceChildren(document.createTextNode(trialLabel(trial)), create("small", "", planDetail + time));
  state.textContent = names[trial.state];
  row.button.dataset.trialState = trial.state;
  row.button.setAttribute("aria-pressed", String(selected === trial.id));
}

function describePairs(values) {
  return values.length ? values.map(([region, value]) => "region " + region + " → " + number.format(value) + "¢").join(", ") : "no groups";
}

function expandable(title) {
  const details = create("details", "inspector-details");
  details.append(create("summary", "", title));
  return details;
}

function renderInspector(trial, reset = false) {
  const open = reset ? [] : [...inspector.querySelectorAll("details[open] summary")].map(element => element.textContent);
  const title = create("h3", "", trialLabel(trial));
  title.id = "inspect-title";
  const parts = [title];
  if (trial.route.length) {
    const route = create("ol", "inspect-path");
    route.setAttribute("aria-label", "Workflow checkpoints");
    for (const step of trial.route) {
      const item = create("li");
      item.append(create("span", "", step.stage), document.createTextNode(step.choice));
      route.append(item);
    }
    parts.push(route);
  }
  if (trial.backtracked) {
    const restored = trial.backtracked === "_/_/_" ? "the root" : trial.backtracked;
    parts.push(create("p", "", "Backtracked to " + restored + " after the previous rejection."));
  }
  if (trial.verification) {
    const summary = trial.verification.passed + " / " + trial.verification.total + " checks passed · " + trial.oracle
      + (trial.cached ? " · reused from cache" : "");
    parts.push(create("p", "", summary));
    const failed = trial.verification.checks.find(check => !check.passed);
    if (failed) {
      const box = create("aside", "counterexample");
      box.append(create("h4", "", "Counterexample · " + failed.name));
      for (const [label, value] of [["Expected", describePairs(failed.expected)], ["Got", describePairs(failed.actual)]]) {
        const line = create("p");
        line.append(create("strong", "", label + " "), create("kbd", "", value));
        box.append(line);
      }
      if (failed.orders) {
        const fixture = expandable("Inspect failing input");
        const source = create("pre");
        source.textContent = "orders [sku, qty]\n" + JSON.stringify(failed.orders)
          + "\n\ncatalog [sku, region, price]\n" + JSON.stringify(failed.products);
        fixture.append(source);
        box.append(fixture);
      }
      parts.push(box);
    }
    const tests = expandable("All verification results");
    const results = create("ul");
    for (const result of trial.verification.checks) results.append(create("li", "", (result.passed ? "Pass · " : "Fail · ") + result.name));
    tests.append(results);
    parts.push(tests);
  } else if (trial.state !== "interrupted") {
    parts.push(create("p", "", "Running the verifier and benchmark."));
  }
  if (trial.state === "interrupted") parts.push(create("p", "", "The run stopped before this candidate finished."));
  if (trial.timing) {
    let timing = formatMs(trial.timing.ms) + " median · range " + formatMs(trial.timing.low) + " to " + formatMs(trial.timing.high);
    if (trial.ordinal && trial.state === "rejected") timing += " · excluded from ranking";
    parts.push(create("p", "", timing));
  }
  const code = expandable("Generated JavaScript");
  const pre = create("pre");
  pre.append(create("code", "", trial.source));
  code.append(pre);
  parts.push(code);
  inspector.replaceChildren(...parts);
  for (const detail of inspector.querySelectorAll("details")) detail.open = open.includes(detail.firstElementChild.textContent);
}

function selectTrial(id) {
  if (!rows.has(id)) return;
  if (selected) rows.get(selected)?.button.setAttribute("aria-pressed", "false");
  const reset = selected !== id;
  selected = id;
  const { button, trial } = rows.get(id);
  button.setAttribute("aria-pressed", "true");
  renderInspector(trial, reset);
}

function updateTrace({ trial, stats, type }, settings) {
  renderTrial(trial);
  if (type === "result" && trial.state === "rejected" && !showedRejection) {
    showedRejection = true;
    if (!manuallySelected) selectTrial(trial.id);
    status.textContent = "The verifier rejected candidate " + trial.ordinal + ". The search is exploring alternatives.";
  } else if (selected === trial.id) selectTrial(trial.id);
  updateMetrics(stats, settings);
}

function saveRun(settings, summary) {
  const row = create("tr");
  const label = strategies[settings.strategy] + (settings.strategy === "beam" ? " (" + settings.beamWidth + ")" : "");
  const shapeName = { mixed: "Mixed", hot: "Hot", sparse: "Unmatched" }[settings.shape];
  for (const value of [label, shapeName + " · " + number.format(settings.rows) + " rows · seed " + settings.seed,
    summary.attempts.length + " / " + settings.nodes, formatMs(summary.elapsed),
    summary.winner ? ratio(baselineMs, summary.winner.timing.ms) + " · " + formatMs(summary.winner.timing.ms) : "None"]) {
    row.append(create("td", "", value));
  }
  byId("history-rows").prepend(row);
  byId("agent-history").hidden = false;
}

function clearRun(settings) {
  selected = undefined;
  manuallySelected = false;
  showedRejection = false;
  rows.clear();
  list.replaceChildren();
  inspector.replaceChildren();
  byId("agent-trace").hidden = true;
  byId("stats-base").textContent = "–";
  byId("stats-speed").textContent = "–";
  byId("stats-win-note").textContent = "Checking the baseline";
  updateMetrics({ attempts: 0, tokens: 0, checkpoints: 0, duplicates: 0, reused: 0, winner: null }, settings);
}

form.addEventListener("change", updateSettings);
stopButton.addEventListener("click", () => activeRun?.abort(new Error("Run stopped")));
winnerButton.addEventListener("click", () => {
  if (!bestTrial) return;
  manuallySelected = true;
  selectTrial(bestTrial.id);
  rows.get(bestTrial.id).button.focus();
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (activeRun) return;
  const data = new FormData(form);
  const settings = { strategy: data.get("strategy"), shape: data.get("shape") };
  for (const key of ["rows", "nodes", "seed", "tokens", "latency", "lanes", "beamWidth"]) settings[key] = Number(data.get(key));
  const resultsCache = data.has("cache") ? cache : new Map();
  activeRun = new AbortController();
  const { signal } = activeRun;
  let timer;
  controls.disabled = true;
  stopButton.hidden = false;
  clearRun(settings);
  runState.textContent = "Running";
  runState.dataset.state = "running";
  status.textContent = "Verifying and timing the nested-loop baseline…";

  try {
    const base = baselineTrial();
    Object.assign(base, await tools.verify(baseline, settings, 0, signal));
    if (base.verification.passed !== base.verification.total) throw new Error("The reference check failed on the baseline.");
    base.timing = await tools.measure(baseline, settings, signal);
    baselineMs = base.timing.ms;
    renderTrial(base);
    selectTrial(base.id);
    byId("stats-base").textContent = formatMs(baselineMs);
    byId("agent-trace").hidden = false;
    timer = setTimeout(() => activeRun.abort(new Error("Latency budget reached")), settings.latency);
    status.textContent = "Searching with " + settings.lanes + (settings.lanes === 1 ? " verification lane." : " parallel verification lanes.");
    const summary = await runSearch(settings, tools, resultsCache, base.timing, eventData => updateTrace(eventData, settings), signal);
    clearTimeout(timer);
    if (summary.winner && !manuallySelected && !showedRejection) selectTrial(summary.winner.id);
    if (!summary.winner) byId("stats-win-note").textContent = "No candidate passed";
    status.textContent = summary.stop + ". " + (summary.winner
      ? "Best verified plan measured " + formatMs(summary.winner.timing.ms) + "."
      : "No optimized plan passed the full suite within this run.");
    runState.textContent = "Complete";
    runState.dataset.state = "complete";
    saveRun(settings, summary);
  } catch (error) {
    runState.textContent = signal.aborted ? "Stopped" : "Error";
    runState.dataset.state = signal.aborted ? "ready" : "error";
    status.textContent = error.message;
  } finally {
    clearTimeout(timer);
    controls.disabled = false;
    stopButton.hidden = true;
    activeRun = undefined;
    updateSettings();
  }
});

if (typeof Worker === "function") {
  controls.disabled = false;
  updateSettings();
} else {
  status.textContent = "This browser cannot start web workers.";
}
