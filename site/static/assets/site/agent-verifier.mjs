import { randomGenerator, regionCount, workload } from "./agent-kernel.mjs";

export function referenceJoin(orders, products) {
  const totals = Array(regionCount).fill(null);
  for (const [sku, quantity] of orders) {
    for (const [product, region, price] of products) {
      if (sku === product) totals[region] = (totals[region] ?? 0) + quantity * price;
    }
  }
  return totals.flatMap((total, region) => total === null ? [] : [[region, total]]);
}

export function benchmarkKey(settings) {
  return [settings.seed, settings.rows, settings.shape].join("/");
}

export function buildVerifier(reference, settings) {
  const cases = [
    ["Duplicate catalog keys", [[7, 3]], [[7, 1, 250], [7, 1, 400], [7, 2, 100]]],
    ["Integer total above 2³¹", [[1, 60000]], [[1, 3, 60000]]],
    ["Zero-valued group stays present", [[3, 6], [3, -6]], [[3, 2, 100]]],
    ["Unmatched join keys", [[91, 4], [3, 5]], [[3, 5, 25]]],
    ["Empty orders", [], [[1, 0, 1]]],
    ["Empty catalog", [[1, 5]], []],
    ["Region order and returns", [[1, 6], [2, -3]], [[1, 6, 250], [2, 1, 100]]],
  ];
  const next = randomGenerator(2027);
  const int = n => Math.floor(next() * n);
  for (let i = 0; i < 24; i++) {
    const orders = Array.from({ length: 3 + int(25) }, () => [int(12), int(15) - 5]);
    const products = Array.from({ length: int(31) }, () => [int(10), int(regionCount), int(500)]);
    cases.push(["Seeded fixture " + (i + 1), orders, products]);
  }
  const { orders, products } = workload(settings);
  cases.push(["Benchmark input", orders, products]);
  const fixtures = cases.map(([name, rows, catalog]) => ({
    name, rows, catalog, expected: reference(rows, catalog),
  }));
  return {
    orders, products,
    verify(execute) {
      const checks = fixtures.map(({ name, rows, catalog, expected }) => {
        const actual = execute(rows, catalog, regionCount);
        const passed = actual.length === expected.length && actual.every(([region, total], i) =>
          region === expected[i][0] && total === expected[i][1]);
        return passed ? { name, passed } : { name, passed, expected, actual,
          ...(name === "Benchmark input" ? {} : { orders: rows, products: catalog }) };
      });
      return { passed: checks.filter(check => check.passed).length, total: checks.length, checks };
    },
  };
}

export function benchmark(execute, orders, products) {
  execute(orders, products, regionCount);
  const start = performance.now();
  execute(orders, products, regionCount);
  const calibration = performance.now() - start;
  const batch = Math.max(1, Math.min(24, Math.ceil(2 / Math.max(calibration, .04))));
  const samples = [];
  let checksum = 0;
  for (let sample = 0; sample < 5; sample++) {
    const time = performance.now();
    for (let i = 0; i < batch; i++) {
      const result = execute(orders, products, regionCount);
      checksum += result.length + (result[0]?.[1] ?? 0);
    }
    samples.push((performance.now() - time) / batch);
  }
  samples.sort((a, b) => a - b);
  return { ms: samples[2], low: samples[0], high: samples[4], batch, checksum };
}
