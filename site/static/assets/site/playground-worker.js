import { compileKernel, regionCount } from "./agent-kernel.mjs";
import { benchmark, benchmarkKey, buildVerifier, referenceJoin } from "./agent-verifier.mjs";

let runtime;
let current;

async function oracle() {
  try {
    const wasm = await import("./wasm/workbench_search.js");
    await wasm.default();
    return { name: "Rust / WebAssembly", reference: (orders, products) => {
      const values = wasm.reference_query(Int32Array.from(orders.flat()), Int32Array.from(products.flat()), regionCount);
      const groups = [];
      for (let i = 0; i < values.length; i += 2) groups.push([values[i], values[i + 1]]);
      return groups;
    } };
  } catch {
    return { name: "JavaScript reference", reference: referenceJoin };
  }
}

self.addEventListener("message", async ({ data: { id, type, plan, settings } }) => {
  try {
    runtime ??= oracle();
    const engine = await runtime;
    const key = benchmarkKey(settings);
    if (current?.key !== key) current = { key, ...buildVerifier(engine.reference, settings) };
    const { execute } = compileKernel(plan);
    const result = type === "verify"
      ? { verification: current.verify(execute), oracle: engine.name }
      : benchmark(execute, current.orders, current.products);
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
});
