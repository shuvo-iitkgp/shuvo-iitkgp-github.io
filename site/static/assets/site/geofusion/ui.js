import { ingestMap, presets, runExperiment, strategies } from "./engine.mjs";
import { createMap } from "./map.mjs";

const byId = id => document.getElementById(id);
const controls = byId("geo-controls");
const fields = byId("geo-settings");
const picker = byId("geo-road-picker");
const selectedPanel = byId("geo-road-detail");
const formatPct = value => value === null ? "–" : Math.round(value * 100) + "%";
const formatMs = value => value.toFixed(value < 1 ? 2 : 1) + " ms";
const actions = { keep: "Keep existing count", update: "Update the map", review: "Flag for review" };
const storageKey = "geofusion-notes-v1";
let annotations = {};
let map;
let viewer;
let selected;
let report;
let settings;
let h3;
let strategy = "guarded";

try { annotations = JSON.parse(localStorage.getItem(storageKey) ?? "{}") ?? {}; }
catch { /* Annotations still work for the current visit when storage is blocked. */ }

function create(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function element(tag, text) {
  return create(tag, "", text);
}

function libScript(url, callback) {
  const script = document.createElement("script");
  script.src = url;
  script.async = true;
  script.addEventListener("load", callback, { once: true });
  document.head.append(script);
}

function loadMapLibraries() {
  libScript("https://cdn.jsdelivr.net/npm/h3-js@4.3.0/dist/h3-js.umd.js", () => {
    if (window.h3?.latLngToCell) {
      h3 = window.h3;
      run();
    }
  });
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.0/dist/maplibre-gl.css";
  document.head.append(css);
  libScript("https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.0/dist/maplibre-gl.js", () => {
    viewer.mountMapLibre(window.maplibregl);
  });
}

function showRangeValues() {
  const f = controls.elements;
  byId("geo-noise-value").textContent = f.noise.value + " m";
  byId("geo-missing-value").textContent = f.missing.value + "%";
  byId("geo-threshold-value").textContent = f.threshold.value + "%";
}

function run() {
  if (!map || !controls.checkValidity()) return;
  const data = new FormData(controls);
  settings = {
    noise: Number(data.get("noise")), missing: Number(data.get("missing")), threshold: Number(data.get("threshold")),
    seed: Number(data.get("seed")), stale: data.has("stale"),
  };
  for (const button of controls.querySelectorAll("[data-preset]")) {
    const cue = presets[button.dataset.preset];
    const active = Object.keys(cue).every(key => cue[key] === settings[key]);
    button.setAttribute("aria-pressed", String(active));
  }
  report = runExperiment(map, settings, h3);
  refresh();
}

function hydrateRoads() {
  const list = map.targets.slice().sort((a, b) => Number(Boolean(b.focus)) - Number(Boolean(a.focus)) || a.name.localeCompare(b.name));
  picker.replaceChildren(...list.map(road => {
    const option = element("option", road.name + (road.focus ? " · example" : " · " + road.road.slice(-4)));
    option.value = road.road;
    return option;
  }));
  picker.value = selected;
  picker.disabled = false;
}

function refresh() {
  if (!report) return;
  const active = report.results[strategy];
  viewer.render({ decisions: active.decisions, selected, samples: report.samples, showGps: byId("geo-show-gps").checked });
  byId("geo-status").textContent = report.cameraFrames + " camera frames analyzed · " + report.withheld
    + " missing · " + report.geometry.snapped + " / " + report.geometry.total + " GPS observations matched";
  byId("geo-results").hidden = false;
  byId("geo-next-review").hidden = active.metrics.reviewed === 0;
  byId("geo-next-error").hidden = active.metrics.wrong === 0;
  metrics(active);
  inspect(active.decisions.get(selected));
}

function metrics(active) {
  const { metrics: numbers } = active;
  const accuracy = formatPct(numbers.after / numbers.count);
  byId("geo-m-accuracy").textContent = formatPct(numbers.before / numbers.count) + " → " + accuracy;
  byId("geo-m-count").textContent = numbers.after + " / " + numbers.count + " roads after decisions";
  const { meanError, correct, total } = report.geometry;
  byId("geo-m-error").textContent = meanError === null ? "–" : meanError.toFixed(1) + " m";
  byId("geo-m-matches").textContent = correct + " / " + total + " matched their source road";
  byId("geo-m-ece").textContent = formatPct(numbers.ece);
  byId("geo-m-predictions").textContent = numbers.evaluated + " lane estimates · 5 bins";
  byId("geo-m-latency").textContent = formatMs(report.ms);
  byId("geo-m-index").textContent = report.indexName + " · all three strategies";
  byId("geo-compare-rows").replaceChildren(...Object.entries(report.results).map(([id, result]) => {
    const row = element("tr");
    const button = element("button", strategies[id]);
    button.type = "button";
    button.setAttribute("aria-pressed", String(id === strategy));
    button.addEventListener("click", () => {
      chooseStrategy(id);
      const replacement = [...byId("geo-compare-rows").querySelectorAll("button")].find(item => item.textContent === strategies[id]);
      replacement?.focus();
    });
    const cell = element("td");
    cell.append(button);
    const value = result.metrics;
    row.append(cell, ...[formatPct(value.after / value.count), value.updated, value.wrong, value.reviewed, formatMs(result.ms)]
      .map(item => element("td", String(item))));
    return row;
  }));

  const chart = byId("geo-calibration-chart");
  chart.replaceChildren(element("p", "Blue: confidence · Green: observed accuracy"));
  numbers.calibration.forEach((bin, i) => {
    const range = (i * 20) + "–" + ((i + 1) * 20) + "%";
    const row = create("div", "geo-cal-bin");
    const tracks = element("div");
    for (const fraction of [bin.confidence, bin.accuracy]) {
      const track = create("span", "geo-cal-track");
      const bar = element("span");
      bar.style.width = (fraction * 100) + "%";
      track.append(bar);
      tracks.append(track);
    }
    row.setAttribute("aria-label", range + ": " + (bin.n
      ? formatPct(bin.confidence) + " confidence, " + formatPct(bin.accuracy) + " accuracy, " + bin.n + " estimates"
      : "no estimates"));
    tracks.title = row.getAttribute("aria-label");
    row.append(element("span", range), tracks, element("span", bin.n + " estimates"),
      create("span", "geo-sr", row.getAttribute("aria-label")));
    chart.append(row);
  });
}

function table(labels, rows) {
  const content = element("table");
  const header = element("tr");
  for (const label of labels) header.append(element("th", label));
  const head = element("thead");
  head.append(header);
  const body = element("tbody");
  for (const cells of rows) {
    const row = element("tr");
    for (const value of cells) row.append(element("td", String(value)));
    body.append(row);
  }
  content.append(head, body);
  return content;
}

function annotation(result) {
  const aside = create("details", "geo-annotation");
  aside.append(element("summary", "Annotate this prediction"));
  const key = [result.road.road, strategy, settings.seed, settings.noise, settings.missing, settings.stale, settings.threshold].join("/");
  const label = element("label", "Your verdict");
  const verdict = element("select");
  for (const [value, name] of [["", "Choose a label"], ["right", "Correct"], ["wrong", "Incorrect"], ["uncertain", "Needs more evidence"]]) {
    const option = element("option", name);
    option.value = value;
    verdict.append(option);
  }
  verdict.value = annotations[key]?.verdict ?? "";
  label.append(verdict);
  const noteLabel = element("label", "Optional note");
  const note = element("input");
  note.type = "text";
  note.maxLength = 240;
  note.value = annotations[key]?.note ?? "";
  noteLabel.append(note);
  const saved = element("p", annotations[key] ? "Annotation saved in this browser." : "");
  saved.setAttribute("role", "status");
  const save = element("button", "Save annotation");
  save.type = "button";
  save.addEventListener("click", () => {
    if (!verdict.value) {
      saved.textContent = "Choose a label before saving.";
      verdict.focus();
      return;
    }
    annotations[key] = { verdict: verdict.value, note: note.value.trim() };
    try {
      localStorage.setItem(storageKey, JSON.stringify(annotations));
      saved.textContent = "Annotation saved in this browser.";
    } catch {
      saved.textContent = "Annotation kept for this visit. Browser storage is unavailable.";
    }
  });
  aside.append(label, noteLabel, save, saved);
  return aside;
}

function cameraThumbnail(result) {
  const frame = result.observations
    .filter(item => item.source === "camera" && item.image)
    .sort((a, b) => b.match.confidence - a.match.confidence)[0];
  if (!frame) return create("p", "geo-reference", "No usable camera frame matched this road.");
  const figure = create("figure", "geo-camera");
  const canvas = element("canvas");
  const { width, height, pixels } = frame.image;
  canvas.width = width;
  canvas.height = height;
  canvas.setAttribute("aria-label", "Synthetic grayscale lane-marking frame");
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(width, height);
  pixels.forEach((pixel, i) => {
    image.data.set([pixel, Math.min(255, pixel + 12), Math.min(255, pixel + 12), 255], i * 4);
  });
  ctx.putImageData(image, 0, 0);
  figure.append(canvas, element("figcaption", "Simulated camera · Day " + frame.day + " · "
    + frame.measurement.lanes + " lanes detected from pixels"));
  return figure;
}

function inspect(result) {
  if (!result) return;
  const title = element("h3", result.road.name);
  title.id = "geo-road-title";
  const banner = create("div", "geo-decision");
  banner.dataset.action = result.action;
  banner.append(element("strong", actions[result.action]), element("span",
    result.estimate === null ? "No estimate" : formatPct(result.confidence) + " confidence"));
  const reason = element("p", result.reason);
  const lanes = create("dl", "geo-lanes");
  for (const [name, count] of [["Old map", result.prior], ["Camera", result.camera], ["Survey", result.survey], ["Estimate", result.estimate]]) {
    const cell = element("div");
    cell.append(element("dt", name), element("dd", count === null ? "–" : String(count)));
    lanes.append(cell);
  }
  const proof = element("details");
  proof.append(element("summary", "Inspect " + result.observations.length + " matched observations"));
  if (result.observations.length) {
    const scroll = create("div", "geo-scroll");
    scroll.append(table(["Day", "Source", "Lanes", "GPS fit"], result.observations
      .slice().sort((a, b) => a.day - b.day).map(item => [item.day, item.source, item.measurement.lanes, formatPct(item.match.confidence)])));
    proof.append(scroll);
  } else proof.append(element("p", "No lane measurements landed on this segment."));
  const reference = create("p", "geo-reference", "Reference tag: " + result.road.reference + " lanes. "
    + (result.action === "update" && result.estimate !== result.road.reference
      ? "This update would be incorrect in the replay."
      : result.action === "review" ? "The replay leaves the old map in place." : ""));
  selectedPanel.replaceChildren(title, banner, reason, lanes, cameraThumbnail(result), proof, reference, annotation(result));
}

function selectRoad(id) {
  selected = id;
  picker.value = id;
  refresh();
}

function chooseStrategy(value) {
  strategy = value;
  byId("geo-strategy").value = value;
  refresh();
}

async function initialize() {
  try {
    const response = await fetch(new URL("./atlanta-roads.geojson", import.meta.url));
    if (!response.ok) throw new Error("Street data could not be downloaded.");
    map = ingestMap(await response.json());
    selected = map.focus.road;
    viewer = createMap({ canvas: byId("geo-canvas"), host: byId("geo-maplibre"), indicator: byId("geo-renderer") }, map, selectRoad);
    hydrateRoads();
    fields.disabled = false;
    showRangeValues();
    run();
    loadMapLibraries();
  } catch (error) {
    byId("geo-status").textContent = "GeoFusion could not start. " + error.message;
  }
}

controls.addEventListener("input", showRangeValues);
controls.addEventListener("change", event => {
  if (event.target.name === "strategy") chooseStrategy(event.target.value);
  else if (event.target.id === "geo-show-gps") refresh();
  else run();
});
controls.addEventListener("submit", event => { event.preventDefault(); run(); });
picker.addEventListener("change", () => selectRoad(picker.value));
function nextRoad(predicate) {
  const roads = [...report.results[strategy].decisions.values()].filter(predicate);
  if (!roads.length) return;
  const position = roads.findIndex(item => item.road.road === selected);
  selectRoad(roads[(position + 1) % roads.length].road.road);
}
byId("geo-next-review").addEventListener("click", () => nextRoad(item => item.action === "review"));
byId("geo-next-error").addEventListener("click", () =>
  nextRoad(item => item.action === "update" && item.estimate !== item.road.reference));

for (const button of controls.querySelectorAll("[data-preset]")) {
  button.addEventListener("click", () => {
    const preset = presets[button.dataset.preset];
    controls.elements.noise.value = preset.noise;
    controls.elements.missing.value = preset.missing;
    controls.elements.stale.checked = preset.stale;
    selectRoad(map.focus.road);
    showRangeValues();
    run();
  });
}
initialize();
