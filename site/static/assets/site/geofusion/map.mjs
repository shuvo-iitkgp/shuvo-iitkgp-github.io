export const colors = { keep: "#9ab9bf", update: "#64e3b1", review: "#ffb56d" };
const background = "#132f35";
const roadColor = "#39545b";

const collection = features => ({ type: "FeatureCollection", features });
const point = (coordinates, type) => ({ type: "Feature", properties: { type }, geometry: { type: "Point", coordinates } });
const line = (coordinates, type) => ({ type: "Feature", properties: { type }, geometry: { type: "LineString", coordinates } });

function features(map, state) {
  const roads = map.targets.map(road => {
    const decision = state?.decisions?.get(road.road);
    return { ...road.feature, properties: { ...road.feature.properties,
      action: decision?.action ?? "keep", selected: road.road === state?.selected } };
  });
  const gps = [];
  if (state?.showGps) {
    for (const sample of state.samples.filter(item => item.originRoad === state.selected && item.source === "camera")) {
      const raw = map.project.lnglat(sample.gps);
      if (sample.match) {
        const snap = map.project.lnglat(sample.match.point);
        gps.push(line([raw, snap], "tether"), point(snap, "snap"));
      }
      gps.push(point(raw, "gps"));
    }
  }
  return { roads: collection(roads), gps: collection(gps) };
}

function mountFallback(canvas, indicator, map, onRoad) {
  const context = canvas.getContext("2d");
  const [west, south, east, north] = map.bounds;
  const [minX, minY] = map.project.xy([west, south]);
  const [maxX, maxY] = map.project.xy([east, north]);
  let current;
  let toPixel;

  function draw(state) {
    current = state;
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(bounds.width * ratio);
    canvas.height = Math.round(bounds.height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const scale = Math.min((bounds.width - 24) / (maxX - minX), (bounds.height - 30) / (maxY - minY));
    const offsetX = (bounds.width - (maxX - minX) * scale) / 2;
    const offsetY = (bounds.height - (maxY - minY) * scale) / 2;
    toPixel = ([x, y]) => [offsetX + (x - minX) * scale, offsetY + (maxY - y) * scale];
    context.fillStyle = background;
    context.fillRect(0, 0, bounds.width, bounds.height);
    context.lineJoin = "round";
    context.lineCap = "round";
    function stroke(points, color, width) {
      const [first, ...rest] = points.map(toPixel);
      context.beginPath();
      context.moveTo(...first);
      for (const position of rest) context.lineTo(...position);
      context.strokeStyle = color;
      context.lineWidth = width;
      context.stroke();
    }
    for (const road of map.roads) {
      stroke(road.feature.geometry.coordinates.map(map.project.xy), roadColor, 1.7);
    }
    const layers = features(map, state);
    for (const feature of layers.roads.features) {
      const points = feature.geometry.coordinates.map(map.project.xy);
      if (feature.properties.selected) stroke(points, "#f8f5cc", 9);
      stroke(points, colors[feature.properties.action], feature.properties.selected ? 5 : 3.6);
    }
    for (const geometry of layers.gps.features) {
      if (geometry.geometry.type === "LineString") {
        stroke(geometry.geometry.coordinates.map(map.project.xy), "#dbc6f3", 1.3);
      } else {
        const p = toPixel(map.project.xy(geometry.geometry.coordinates));
        context.beginPath();
        context.arc(...p, geometry.properties.type === "gps" ? 3.7 : 2.4, 0, 2 * Math.PI);
        context.fillStyle = geometry.properties.type === "gps" ? "#d2a9ff" : "#fffacb";
        context.fill();
      }
    }
  }

  const resize = new ResizeObserver(() => draw(current));
  resize.observe(canvas);
  canvas.addEventListener("click", event => {
    if (!toPixel) return;
    const bounds = canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    let closest = 13;
    let chosen;
    for (const road of map.targets) {
      for (const segment of road.segments) {
        const a = toPixel(segment.a);
        const b = toPixel([segment.a[0] + segment.delta[0], segment.a[1] + segment.delta[1]]);
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const offset = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
        const distance = Math.hypot(x - a[0] - offset * dx, y - a[1] - offset * dy);
        if (distance < closest) {
          closest = distance;
          chosen = road;
        }
      }
    }
    if (chosen) onRoad(chosen.road);
  });
  indicator.textContent = "Street geometry · canvas";
  return { draw, disconnect: () => resize.disconnect() };
}

export function createMap({ canvas, host, indicator }, model, onRoad) {
  let state;
  const fallback = mountFallback(canvas, indicator, model, onRoad);
  let renderer;
  let layerReady = false;
  const [west, south, east, north] = model.bounds;
  const extent = [[west, south], [east, north]];

  function draw() {
    if (renderer && layerReady) {
      const data = features(model, state);
      renderer.getSource("corridors").setData(data.roads);
      renderer.getSource("gps").setData(data.gps);
    } else fallback.draw(state);
  }

  function mountMapLibre(lib) {
    if (!lib?.Map || renderer) return;
    host.hidden = false;
    host.style.visibility = "hidden";
    const graph = features(model, state);
    try {
      renderer = new lib.Map({
        container: host, center: model.project.center, zoom: 13.8, maxZoom: 18.7, minZoom: 12,
        maxBounds: [[west - .025, south - .025], [east + .025, north + .025]],
        attributionControl: false, scrollZoom: false, pitchWithRotate: false, dragRotate: false,
        style: {
          version: 8,
          sources: {
            streets: { type: "geojson", data: collection(model.roads.map(road => road.feature)) },
            corridors: { type: "geojson", data: graph.roads },
            gps: { type: "geojson", data: graph.gps },
          },
          layers: [
            { id: "background", type: "background", paint: { "background-color": background } },
            { id: "network", type: "line", source: "streets", layout: { "line-cap": "round" },
              paint: { "line-color": roadColor, "line-width": ["interpolate", ["linear"], ["zoom"], 12, 1, 16, 3] } },
            { id: "selected", type: "line", source: "corridors", filter: ["==", ["get", "selected"], true],
              layout: { "line-cap": "round", "line-join": "round" },
              paint: { "line-color": "#f8f5cc", "line-width": 10 } },
            { id: "decisions", type: "line", source: "corridors", layout: { "line-cap": "round", "line-join": "round" },
              paint: { "line-color": ["match", ["get", "action"], "update", colors.update, "review", colors.review, colors.keep],
                "line-width": ["case", ["get", "selected"], 6.5, 4] } },
            { id: "hits", type: "line", source: "corridors", paint: { "line-width": 14, "line-opacity": 0 } },
            { id: "tethers", type: "line", source: "gps", filter: ["==", ["get", "type"], "tether"],
              paint: { "line-color": "#dcc8fa", "line-width": 1.4, "line-dasharray": [2, 1] } },
            { id: "observation", type: "circle", source: "gps", filter: ["!=", ["get", "type"], "tether"],
              paint: { "circle-color": ["match", ["get", "type"], "gps", "#d2a9ff", "#f8f5cc"],
                "circle-radius": ["match", ["get", "type"], "gps", 4, 2.5], "circle-stroke-width": 1,
                "circle-stroke-color": background } },
          ],
        },
      });
    } catch {
      host.hidden = true;
      renderer = undefined;
      return;
    }
    renderer.on("load", () => {
      layerReady = true;
      host.style.visibility = "visible";
      renderer.fitBounds(extent, { padding: 25, duration: 0 });
      renderer.addControl(new lib.NavigationControl({ showCompass: false }), "top-right");
      renderer.on("click", "hits", event => {
        const road = event.features?.[0]?.properties?.road;
        if (road) onRoad(String(road));
      });
      renderer.on("mouseenter", "hits", () => { renderer.getCanvas().style.cursor = "pointer"; });
      renderer.on("mouseleave", "hits", () => { renderer.getCanvas().style.cursor = ""; });
      canvas.hidden = true;
      fallback.disconnect();
      indicator.textContent = "Street geometry · MapLibre";
      draw();
    });
  }

  return { render(next) { state = next; draw(); }, mountMapLibre };
}
