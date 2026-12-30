// Each choice is a fixed source fragment. The compiler accepts only workflow IDs,
// so the displayed program is exactly the program the worker executes.
export const stages = [
  { id: "join", label: "Join strategy", choices: [
    { id: "unique", label: "Single row per key", priority: 20 },
    { id: "rollup", label: "Roll up the catalog", priority: 17 },
    { id: "multi", label: "Multimap hash join", priority: 13 },
    { id: "scan", label: "Nested-loop join", priority: 0 },
  ] },
  { id: "orders", label: "Order stream", choices: [
    { id: "combine", label: "Combine quantities", priority: 8 },
    { id: "rows", label: "Keep individual rows", priority: 2 },
  ] },
  { id: "group", label: "Group accumulator", choices: [
    { id: "dense", label: "Float64 arrays", priority: 6 },
    { id: "narrow", label: "Int32 arrays", priority: 4 },
    { id: "map", label: "Map accumulator", priority: 3 },
  ] },
];

export const baseline = Object.freeze({ join: "scan", orders: "rows", group: "map" });

const orderSource = {
  rows: "const stream = orders;",
  combine: [
    "const quantities = new Map();",
    "for (const [sku, qty] of orders) {",
    "  quantities.set(sku, (quantities.get(sku) ?? 0) + qty);",
    "}",
    "const stream = quantities;",
  ].join("\n"),
};

const joinSource = {
  scan: [
    "",
    "for (const [sku, qty] of stream) {",
    "  for (const [item, region, price] of products) {",
    "    if (sku === item) add(region, qty * price);",
    "  }",
    "}",
  ].join("\n"),
  unique: [
    "const index = new Map();",
    "for (const [sku, region, price] of products) {",
    "  index.set(sku, [region, price]);",
    "}",
    "for (const [sku, qty] of stream) {",
    "  const row = index.get(sku);",
    "  if (row) add(row[0], qty * row[1]);",
    "}",
  ].join("\n"),
  multi: [
    "const index = new Map();",
    "for (const [sku, region, price] of products) {",
    "  if (!index.has(sku)) index.set(sku, []);",
    "  index.get(sku).push([region, price]);",
    "}",
    "for (const [sku, qty] of stream) {",
    "  const matches = index.get(sku);",
    "  if (matches) for (const [region, price] of matches) add(region, qty * price);",
    "}",
  ].join("\n"),
  rollup: [
    "const index = new Map();",
    "for (const [sku, region, price] of products) {",
    "  if (!index.has(sku)) index.set(sku, new Map());",
    "  const prices = index.get(sku);",
    "  prices.set(region, (prices.get(region) ?? 0) + price);",
    "}",
    "for (const [sku, qty] of stream) {",
    "  const matches = index.get(sku);",
    "  if (matches) for (const [region, price] of matches) add(region, qty * price);",
    "}",
  ].join("\n"),
};

const mapGroup = {
  start: [
    "const totals = new Map();",
    "function add(region, value) {",
    "  totals.set(region, (totals.get(region) ?? 0) + value);",
    "}",
  ].join("\n"),
  end: "return [...totals].sort((a, b) => a[0] - b[0]);",
};

function arrayGroup(type) {
  return {
    start: [
      "const totals = new " + type + "(regionCount);",
      "const exists = new Uint8Array(regionCount);",
      "function add(region, value) {",
      "  exists[region] = 1;",
      "  totals[region] += value;",
      "}",
    ].join("\n"),
    end: [
      "const result = [];",
      "for (let region = 0; region < regionCount; region++) {",
      "  if (exists[region]) result.push([region, totals[region]]);",
      "}",
      "return result;",
    ].join("\n"),
  };
}

const groups = { map: mapGroup, dense: arrayGroup("Float64Array"), narrow: arrayGroup("Int32Array") };

export function stateKey(state) {
  return stages.map(({ id }) => state[id] ?? "_").join("/");
}

export function compileKernel(state) {
  for (const stage of stages) {
    if (!stage.choices.some(choice => choice.id === state[stage.id])) {
      throw new Error("Unrecognized choice for " + stage.label);
    }
  }
  const group = groups[state.group];
  const body = [group.start, orderSource[state.orders], joinSource[state.join], group.end].join("\n\n");
  const source = "function revenueByRegion(orders, products, regionCount) {\n"
    + body.split("\n").map(line => line && "  " + line).join("\n") + "\n}";
  const tokens = source.match(/[A-Za-z_$][\w$]*|\d+|=>|\?\?|\+\+|\+=|===|[^\s]/g).length;
  const execute = new Function('"use strict"; return (' + source + ');')();
  return { source, tokens, execute };
}

export const regionCount = 8;

export function randomGenerator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function workload({ seed, rows, shape }) {
  const next = randomGenerator(seed);
  const int = limit => Math.floor(next() * limit);
  const productKeys = 220;
  const products = Array.from({ length: 480 }, (_, i) => [
    i < productKeys ? i : int(productKeys), int(regionCount), 1 + int(5000),
  ]);
  const orders = Array.from({ length: rows }, () => {
    let sku = int(productKeys);
    if (shape === "hot" && next() < .84) sku = int(8);
    if (shape === "sparse" && next() < .8) sku = productKeys + int(200);
    return [sku, int(16) - 3];
  });
  return { orders, products };
}
