import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { baseline, compileKernel, stages } from "../site/static/assets/site/agent-kernel.mjs";
import { runSearch, strategies } from "../site/static/assets/site/agent-search.mjs";
import { benchmark, buildVerifier, referenceJoin } from "../site/static/assets/site/agent-verifier.mjs";

let oracle = referenceJoin;
if (!process.argv.includes("--js-only")) {
  const wasm = await import("./pkg/workbench_search.js");
  const bytes = await readFile(new URL("./pkg/workbench_search_bg.wasm", import.meta.url));
  await wasm.default({ module_or_path: bytes });
  oracle = (orders, products) => {
    const result = wasm.reference_query(Int32Array.from(orders.flat()), Int32Array.from(products.flat()), 8);
    return Array.from({ length: result.length / 2 }, (_, i) => [result[2 * i], result[2 * i + 1]]);
  };
}

const settings = { seed: 42, rows: 2000, shape: "hot", lanes: 1, nodes: 24, tokens: 20000, beamWidth: 6 };
const verifier = buildVerifier((orders, products) => {
  const expected = oracle(orders, products);
  assert.deepEqual(expected, referenceJoin(orders, products));
  return expected;
}, settings);

let checked = 0;
for (const join of stages[0].choices) {
  for (const orders of stages[1].choices) {
    for (const group of stages[2].choices) {
      const { execute } = compileKernel({ join: join.id, orders: orders.id, group: group.id });
      const result = verifier.verify(execute);
      assert.equal(result.total, 32);
      assert.equal(result.passed === result.total, join.id !== "unique" && group.id !== "narrow");
      if (join.id === "unique") assert.equal(result.checks[0].passed, false);
      if (group.id === "narrow") assert.equal(result.checks[1].passed, false);
      checked++;
    }
  }
}

const base = benchmark(compileKernel(baseline).execute, verifier.orders, verifier.products);
const tools = {
  verify: plan => ({ verification: verifier.verify(compileKernel(plan).execute), oracle: "Test oracle" }),
  measure: plan => benchmark(compileKernel(plan).execute, verifier.orders, verifier.products),
};
const cache = new Map();
for (const strategy of Object.keys(strategies)) {
  const result = await runSearch({ ...settings, strategy }, tools, cache, base);
  assert.ok(result.winner, strategy + " should find a verified plan");
  assert.equal(result.winner.verification.passed, 32);
  assert.equal(new Set(result.attempts.map(trial => trial.id)).size, result.attempts.length);
  assert.equal(result.attempts.length, strategy === "beam" ? 6 : 24);
  if (strategy !== "beam") assert.ok(result.duplicates > 0);
  if (strategy === "greedy") {
    assert.equal(result.attempts[0].state, "rejected");
    assert.ok(result.attempts[1].backtracked);
  }
  console.log(strategies[strategy] + ": " + result.attempts.length + " candidates, "
    + result.reused + " cached; " + result.winner.timing.ms.toFixed(3) + " ms best passing median");
}
const demo = await runSearch({ ...settings, strategy: "greedy", nodes: 8, rows: 8000, shape: "mixed", tokens: 3200 }, tools, cache, base);
assert.equal(demo.attempts[0].state, "rejected");
assert.ok(demo.winner);
assert.equal(demo.attempts[1].state, "accepted");
assert.equal(demo.attempts.length, 8);

const tight = await runSearch({ ...settings, strategy: "greedy", tokens: 100 }, tools, new Map(), base);
assert.equal(tight.stop, "Code token budget reached");
assert.equal(tight.attempts.length, 0);
const timeout = new AbortController();
const limited = await runSearch({ ...settings, strategy: "greedy", lanes: 3 }, {
  ...tools, verify: () => { timeout.abort(new Error("Latency budget reached")); return Promise.reject(timeout.signal.reason); },
}, new Map(), base, () => {}, timeout.signal);
assert.equal(limited.stop, "Latency budget reached");
assert.ok(limited.attempts.every(trial => trial.state === "interrupted"));

let simultaneous = 0;
let peak = 0;
const parallel = await runSearch({ ...settings, strategy: "best", nodes: 3, lanes: 3 }, {
  ...tools,
  async verify(plan) {
    simultaneous++;
    peak = Math.max(peak, simultaneous);
    await new Promise(resolve => setTimeout(resolve, 5));
    simultaneous--;
    return tools.verify(plan);
  },
  measure(plan) {
    assert.equal(simultaneous, 0);
    return tools.measure(plan);
  },
}, new Map(), base);
assert.equal(peak, 3);
assert.equal(parallel.attempts.length, 3);
console.log("Verified " + checked + " generated kernels, search strategies, deduplication, budgets, and worker scheduling.");

await import("./geofusion-test.mjs");
