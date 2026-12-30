import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extractLanes, ingestMap, presets, renderCamera, runExperiment } from "../site/static/assets/site/geofusion/engine.mjs";

const fixture = new URL("../site/static/assets/site/geofusion/atlanta-roads.geojson", import.meta.url);
const map = ingestMap(JSON.parse(await readFile(fixture, "utf8")));
assert.ok(map.targets.length >= 40);
assert.equal(map.focus.reference, 3);

for (let lanes = 1; lanes <= 7; lanes++) {
  assert.equal(extractLanes(renderCamera(lanes, 42)).lanes, lanes);
}
assert.equal(extractLanes(renderCamera(3, 17, "occluded")).lanes, 2);
assert.equal(extractLanes({ width: 2, height: 2, pixels: new Uint8Array(4) }), null);

function replay(preset) {
  return runExperiment(map, { ...presets[preset], seed: 7, threshold: 72 });
}
const clean = replay("stale");
const drift = replay("drift");
const blackout = replay("blackout");
const focus = report => report.results.guarded.decisions.get(map.focus.road);
assert.equal(focus(clean).prior, 2);
assert.equal(focus(clean).action, "update");
assert.equal(focus(clean).estimate, 3);
assert.equal(focus(drift).action, "review");
assert.equal(focus(blackout).action, "review");
assert.equal(focus(blackout).camera, null);
assert.equal(focus(blackout).survey, 3);
assert.equal(blackout.cameraFrames, 0);
assert.equal(blackout.withheld, map.targets.length * 4);
assert.ok(drift.geometry.meanError > clean.geometry.meanError * 4);
assert.ok(drift.geometry.correct < clean.geometry.correct);
assert.ok(drift.results.guarded.metrics.wrong < drift.results.camera.metrics.wrong);
assert.ok(clean.results.guarded.metrics.after >= clean.results.guarded.metrics.before);
assert.deepEqual(replay("stale").geometry, clean.geometry);
assert.deepEqual(replay("stale").results.guarded.metrics, clean.results.guarded.metrics);
for (const result of Object.values(drift.results)) {
  assert.ok(result.metrics.ece >= 0 && result.metrics.ece <= 1);
  assert.ok(result.ms >= 0);
  assert.equal(result.metrics.calibration.reduce((n, bin) => n + bin.n, 0), result.metrics.evaluated);
  assert.ok([...result.decisions.values()].every(row => row.confidence >= 0 && row.confidence <= 1));
}

console.log("GeoFusion: " + map.targets.length + " reference roads; verified camera extraction, GPS matching, temporal abstention, and reproducible replay metrics.");
