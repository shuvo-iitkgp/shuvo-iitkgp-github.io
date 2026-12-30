const metersPerDegree = 111195;
const frameWidth = 112;
const frameHeight = 52;
const normalize = value => Math.max(0, Math.min(1, value));
export const strategies = {
  camera: "Camera only",
  vote: "Majority vote",
  guarded: "Confidence + time",
};
export const presets = {
  stale: { noise: 3, missing: 0, stale: true },
  drift: { noise: 52, missing: 0, stale: true },
  blackout: { noise: 3, missing: 100, stale: true },
};

function randomSource(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function gaussian(next) {
  return Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}

export function projection(bounds) {
  const center = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
  const xScale = metersPerDegree * Math.cos(center[1] * Math.PI / 180);
  return {
    center,
    xy: ([lng, lat]) => [(lng - center[0]) * xScale, (lat - center[1]) * metersPerDegree],
    lnglat: ([x, y]) => [center[0] + x / xScale, center[1] + y / metersPerDegree],
  };
}

export function ingestMap(geojson) {
  if (geojson.type !== "FeatureCollection" || !Array.isArray(geojson.bbox)) {
    throw new Error("Street data must be a GeoJSON collection with bounds.");
  }
  const project = projection(geojson.bbox);
  const roads = [];
  for (const feature of geojson.features) {
    if (feature.geometry?.type !== "LineString") continue;
    const points = feature.geometry.coordinates.map(project.xy);
    const segments = [];
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const delta = [points[i][0] - a[0], points[i][1] - a[1]];
      const distance = Math.hypot(...delta);
      if (distance < .1) continue;
      segments.push({ a, delta, distance, head: Math.atan2(delta[1], delta[0]), start: length });
      length += distance;
    }
    if (length > 0) roads.push({ ...feature.properties, feature, segments, length });
  }
  const targets = roads.filter(road => Number.isInteger(road.reference));
  if (!targets.length) throw new Error("There are no reference lane counts in the street data.");
  return { roads, targets, bounds: geojson.bbox, project, focus: targets.find(road => road.focus) ?? targets[0] };
}

function interpolate(segment, ratio) {
  return [segment.a[0] + ratio * segment.delta[0], segment.a[1] + ratio * segment.delta[1]];
}

function pointAlong(road, fraction) {
  const distance = road.length * fraction;
  const segment = road.segments.find(value => value.start + value.distance >= distance) ?? road.segments.at(-1);
  return { point: interpolate(segment, (distance - segment.start) / segment.distance), head: segment.head };
}

export function buildIndex(map, h3) {
  const cells = new Map();
  const toGrid = ([x, y]) => [Math.floor(x / 100), Math.floor(y / 100)];
  function cell(point) {
    if (!h3) return toGrid(point).join("/");
    const [lng, lat] = map.project.lnglat(point);
    return h3.latLngToCell(lat, lng, 10);
  }
  function searchCells(point) {
    if (h3) return h3.gridDisk(cell(point), 2);
    const [x, y] = toGrid(point);
    const results = [];
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) results.push((x + dx) + "/" + (y + dy));
    }
    return results;
  }
  for (const road of map.roads) {
    for (const segment of road.segments) {
      const intervals = Math.ceil(segment.distance / 24);
      for (let part = 0; part <= intervals; part++) {
        const key = cell(interpolate(segment, part / intervals));
        if (!cells.has(key)) cells.set(key, new Set());
        cells.get(key).add(road);
      }
    }
  }
  return {
    name: h3 ? "H3 index" : "100 m grid index",
    cells: cells.size,
    near: point => [...new Set(searchCells(point).flatMap(key => [...(cells.get(key) ?? [])]))],
  };
}

export function matchObservation(index, gps, heading, sigma) {
  const closest = [];
  for (const road of index.near(gps)) {
    let best = null;
    for (const segment of road.segments) {
      const [dx, dy] = [gps[0] - segment.a[0], gps[1] - segment.a[1]];
      const offset = normalize((dx * segment.delta[0] + dy * segment.delta[1]) / segment.distance ** 2);
      const point = interpolate(segment, offset);
      const residual = Math.hypot(point[0] - gps[0], point[1] - gps[1]);
      const directionError = Math.abs(Math.sin(heading - segment.head));
      const score = residual + directionError * 24;
      if (!best || score < best.score) best = { road, point, residual, directionError, score };
    }
    if (best) closest.push(best);
  }
  closest.sort((a, b) => a.score - b.score || String(a.road.road).localeCompare(String(b.road.road)));
  const first = closest[0];
  if (!first || first.residual > Math.min(125, 16 + 2.35 * sigma) || first.directionError > .9) return null;
  const gap = closest.length > 1 ? closest[1].score - first.score : 80;
  const fit = Math.exp(-first.residual / (8 + sigma * .65));
  const separation = normalize(gap / (9 + sigma * .55));
  const confidence = normalize((.54 * fit + .46 * separation) * (1 - .35 * first.directionError) / (1 + sigma / 155));
  return { ...first, confidence, candidates: closest.length };
}

function roadHalfWidth(row) {
  return 20 + 33 * row / (frameHeight - 1);
}

function roadX(row, across) {
  return Math.round((frameWidth - 1) / 2 + (across - .5) * 2 * roadHalfWidth(row));
}

// The camera frames are deterministic synthetic grayscale images. The estimator
// receives only pixels, with fixed intrinsics for this simulated camera.
export function renderCamera(lanes, seed, artifact = "clear") {
  const next = randomSource(seed);
  const pixels = new Uint8Array(frameWidth * frameHeight);
  for (let y = 0; y < frameHeight; y++) {
    const half = roadHalfWidth(y);
    for (let x = 0; x < frameWidth; x++) {
      const road = Math.abs(x - (frameWidth - 1) / 2) < half;
      pixels[y * frameWidth + x] = Math.round((road ? 45 + y * .19 : 20) + next() * 21);
    }
    for (let i = 0; i <= lanes; i++) {
      const edge = i === 0 || i === lanes;
      if (!edge && ((y + i * 4) % 21 >= 14 || (artifact === "occluded" && i === 1))) continue;
      for (let dx = -1; dx <= 1; dx++) {
        pixels[y * frameWidth + roadX(y, .045 + .91 * i / lanes) + dx] =
          Math.round((edge ? 197 : 214) + next() * 32);
      }
    }
    if (artifact === "glare" && y % 18 < 13) {
      const x = roadX(y, .096);
      pixels[y * frameWidth + x] = 208;
      pixels[y * frameWidth + x + 1] = 192;
    }
  }
  return { width: frameWidth, height: frameHeight, pixels };
}

export function extractLanes({ width, height, pixels }) {
  if (width !== frameWidth || height !== frameHeight || pixels.length !== width * height) return null;
  const bins = 101;
  const profile = new Array(bins).fill(0);
  const firstRow = 15;
  for (let i = 0; i < bins; i++) {
    for (let y = firstRow; y < height; y++) {
      if (pixels[y * width + roadX(y, i / (bins - 1))] >= 165) profile[i]++;
    }
    profile[i] /= height - firstRow;
  }
  const peaks = [];
  for (let i = 0; i < bins;) {
    if (profile[i] < .27) { i++; continue; }
    let best = i;
    const start = i;
    while (i < bins && profile[i] >= .27) {
      if (profile[i] > profile[best]) best = i;
      i++;
    }
    if (i - start >= 2) peaks.push(best);
  }
  const lanes = peaks.length - 1;
  if (lanes < 1 || lanes > 8 || peaks[0] > 12 || peaks.at(-1) < 88) return null;
  const gaps = peaks.slice(1).map((peak, i) => peak - peaks[i]);
  const mean = (peaks.at(-1) - peaks[0]) / lanes;
  const regularity = 1 - gaps.reduce((sum, gap) => sum + Math.abs(gap - mean), 0) / (mean * lanes);
  const brightness = peaks.reduce((sum, peak) => sum + profile[peak], 0) / peaks.length;
  return { lanes, confidence: normalize(.40 + .29 * regularity + .26 * brightness),
    peaks: peaks.map(i => i / (bins - 1)) };
}

export function ingestObservations(map, index, settings) {
  const evidence = new Map(map.targets.map(road => [road.road, []]));
  const samples = [];
  let cameraFrames = 0;
  let withheld = 0;
  for (const road of map.targets) {
    const next = randomSource((Number(road.road) * 23251) ^ settings.seed);
    for (let step = 0; step < 6; step++) {
      const source = step < 4 ? "camera" : "survey";
      const day = [1, 3, 5, 7, 3, 7][step];
      const position = pointAlong(road, .24 + .52 * next());
      const gps = [position.point[0] + settings.noise * gaussian(next), position.point[1] + settings.noise * gaussian(next)];
      const heading = position.head + gaussian(next) * .12;
      const missing = next() * 100 < settings.missing;
      const artifactRoll = next();
      const readingSeed = Math.floor(next() * 4294967296);
      const artifact = artifactRoll < .06 ? "occluded" : artifactRoll < .12 ? "glare" : "clear";
      const image = source === "camera" && !missing ? renderCamera(road.reference, readingSeed, artifact) : null;
      let measurement;
      if (source === "camera") {
        if (image) {
          cameraFrames++;
          measurement = extractLanes(image);
        } else withheld++;
      } else {
        const lanes = Math.min(8, Math.max(1, road.reference + (artifactRoll < .055 ? 1 : 0)));
        measurement = { lanes, confidence: .9 };
      }
      const match = matchObservation(index, gps, heading, settings.noise);
      const reading = { id: road.road + "/" + step, source, day, gps, truthPoint: position.point,
        originRoad: road.road, match, measurement, image };
      samples.push(reading);
      if (measurement && match && evidence.has(match.road.road)) evidence.get(match.road.road).push(reading);
    }
  }
  return { evidence, samples, cameraFrames, withheld };
}

function rank(items, weight) {
  const scores = new Map();
  for (const item of items) {
    const score = weight(item);
    scores.set(item.measurement.lanes, (scores.get(item.measurement.lanes) ?? 0) + score);
  }
  return [...scores].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
}

function lead(items) {
  return rank(items, () => 1)[0]?.[0] ?? null;
}

export function decide(road, observations, prior, strategy, threshold) {
  const cameras = observations.filter(item => item.source === "camera");
  const surveys = observations.filter(item => item.source === "survey");
  const summary = { road, prior, camera: lead(cameras), survey: lead(surveys), observations };
  if (strategy === "camera") {
    const latest = cameras.slice().sort((a, b) => b.day - a.day || b.measurement.confidence - a.measurement.confidence)[0];
    if (!latest) return { ...summary, estimate: null, confidence: 0, action: "review", reason: "No camera frame matched this road." };
    const estimate = latest.measurement.lanes;
    return { ...summary, estimate, confidence: latest.measurement.confidence, action: estimate === prior ? "keep" : "update",
      reason: "Uses the latest matched camera estimate on its own." };
  }
  if (!observations.length) {
    return { ...summary, estimate: null, confidence: 0, action: "review", reason: "No usable sensor evidence matched this road." };
  }
  if (strategy === "vote") {
    const votes = rank([...observations, { measurement: { lanes: prior } }], () => 1);
    const [estimate, count] = votes[0];
    const confidence = count / (observations.length + 1);
    const tie = votes[1]?.[1] === count;
    return { ...summary, estimate, confidence, action: tie ? "review" : estimate === prior ? "keep" : "update",
      reason: tie ? "Two lane counts tied. Hold the existing map." : "Each matched observation and the old map gets one vote." };
  }
  const weighted = rank(observations, item => item.measurement.confidence * item.match.confidence);
  const [estimate, mass] = weighted[0];
  const total = weighted.reduce((sum, item) => sum + item[1], 0);
  const support = observations.filter(item => item.measurement.lanes === estimate && item.match.confidence >= .38);
  const days = new Set(support.map(item => item.day)).size;
  const sources = new Set(support.map(item => item.source)).size;
  const confidence = normalize(mass / (total + 1.05) + (sources > 1 ? .105 : 0));
  const result = { ...summary, estimate, confidence, days, sources };
  if (days < 2) return { ...result, action: "review", reason: "Reliable evidence has not repeated on two different days." };
  if (estimate !== prior && sources < 2) return { ...result, action: "review", reason: "Only one independent source supports a change." };
  const floor = estimate === prior ? Math.min(threshold, .57) : threshold;
  if (confidence < floor) return { ...result, action: "review", reason: "Conflicting or poorly matched evidence makes this estimate too uncertain." };
  return { ...result, action: estimate === prior ? "keep" : "update",
    reason: estimate === prior ? "Repeated observations support the existing lane count."
      : "Camera and survey agree on a new lane count across multiple days." };
}

function evaluate(decisions) {
  const buckets = Array.from({ length: 5 }, () => ({ n: 0, confidence: 0, correct: 0 }));
  let before = 0;
  let after = 0;
  let updated = 0;
  let wrong = 0;
  let reviewed = 0;
  let evaluated = 0;
  for (const result of decisions.values()) {
    const { road, action, prior, estimate, confidence } = result;
    before += Number(road.reference === prior);
    after += Number(road.reference === (action === "update" ? estimate : prior));
    reviewed += Number(action === "review");
    updated += Number(action === "update");
    wrong += Number(action === "update" && estimate !== road.reference);
    if (estimate === null) continue;
    const bucket = buckets[Math.min(4, Math.floor(confidence * 5))];
    bucket.n++;
    bucket.confidence += confidence;
    bucket.correct += Number(estimate === road.reference);
    evaluated++;
  }
  const calibration = buckets.map(bucket => ({
    n: bucket.n, confidence: bucket.n ? bucket.confidence / bucket.n : 0,
    accuracy: bucket.n ? bucket.correct / bucket.n : 0,
  }));
  const ece = evaluated ? calibration.reduce((sum, bin) =>
    sum + bin.n / evaluated * Math.abs(bin.confidence - bin.accuracy), 0) : null;
  return { count: decisions.size, before, after, updated, wrong, reviewed, evaluated, calibration, ece };
}

export function runExperiment(map, settings, h3) {
  const start = performance.now();
  const index = buildIndex(map, h3);
  const matched = ingestObservations(map, index, settings);
  const results = {};
  for (const strategy of Object.keys(strategies)) {
    const started = performance.now();
    const decisions = new Map();
    for (const road of map.targets) {
      const prior = settings.stale && (road.focus || (Number(road.road) % 13 === 0))
        ? (road.reference > 1 ? road.reference - 1 : 2) : road.reference;
      decisions.set(road.road, decide(road, matched.evidence.get(road.road), prior, strategy, settings.threshold / 100));
    }
    const metrics = evaluate(decisions);
    results[strategy] = { decisions, metrics, ms: performance.now() - started };
  }
  const snapped = matched.samples.filter(sample => sample.match);
  const sumError = snapped.reduce((sum, sample) => sum + Math.hypot(
    sample.match.point[0] - sample.truthPoint[0], sample.match.point[1] - sample.truthPoint[1]), 0);
  const geometry = { total: matched.samples.length, snapped: snapped.length,
    correct: snapped.filter(sample => sample.match.road.road === sample.originRoad).length,
    meanError: snapped.length ? sumError / snapped.length : null };
  return { ...matched, results, geometry, indexName: index.name, indexCells: index.cells, ms: performance.now() - start };
}
