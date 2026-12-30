"""Build the GeoFusion fixture from a downloaded OpenStreetMap XML extract."""

import argparse
import json
import math
from pathlib import Path
from xml.etree import ElementTree

BOUNDS = (-84.3976, 33.7758, -84.3787, 33.7888)
ROAD_CLASSES = {
    "motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
    "secondary", "secondary_link", "tertiary", "tertiary_link", "residential",
    "unclassified", "living_street",
}


def length(points):
    return sum(
        math.hypot((b[0] - a[0]) * 92_300, (b[1] - a[1]) * 111_195)
        for a, b in zip(points, points[1:])
    )


def build(input_path):
    root = ElementTree.parse(input_path).getroot()
    coordinates = {
        node.attrib["id"]: [round(float(node.attrib[axis]), 7) for axis in ("lon", "lat")]
        for node in root.findall("node")
    }
    west, south, east, north = BOUNDS
    features = []
    candidates = []
    for way in root.findall("way"):
        tags = {tag.attrib["k"]: tag.attrib["v"] for tag in way.findall("tag")}
        highway = tags.get("highway")
        if highway not in ROAD_CLASSES:
            continue
        points = [coordinates[node.attrib["ref"]] for node in way.findall("nd") if node.attrib["ref"] in coordinates]
        if len(points) < 2:
            continue
        identifier = way.attrib["id"]
        props = {"road": identifier, "name": tags.get("name", tags.get("ref", "Unnamed road")), "class": highway}
        feature = {"type": "Feature", "id": int(identifier), "properties": props,
                   "geometry": {"type": "LineString", "coordinates": points}}
        features.append(feature)
        lanes = tags.get("lanes", "")
        all_inside = all(west < x < east and south < y < north for x, y in points)
        meters = length(points)
        if all_inside and meters >= 53 and lanes.isdigit() and 1 <= int(lanes) <= 7 and "name" in tags:
            candidates.append((meters, int(lanes), feature))
    candidates.sort(key=lambda item: (-item[0], item[2]["id"]))
    focus = next(feature for _, lanes, feature in candidates
                 if lanes == 3 and feature["properties"]["name"] == "14th Street Northwest")
    per_street = {}
    for _, lanes, feature in candidates:
        props = feature["properties"]
        name = props["name"]
        if per_street.get(name, 0) >= 4 and feature is not focus:
            continue
        if sum(per_street.values()) >= 47 and feature is not focus:
            continue
        props["reference"] = lanes
        per_street[name] = per_street.get(name, 0) + 1
    focus["properties"]["focus"] = True
    return {"type": "FeatureCollection", "bbox": BOUNDS, "features": features,
            "attribution": "OpenStreetMap contributors (ODbL)",
            "source": "https://api.openstreetmap.org/api/0.6/map?bbox=" + ",".join(map(str, BOUNDS))}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    data = build(args.input)
    with args.output.open("w", encoding="utf-8", newline="\n") as destination:
        destination.write(json.dumps(data, ensure_ascii=True, separators=(",", ":")) + "\n")
