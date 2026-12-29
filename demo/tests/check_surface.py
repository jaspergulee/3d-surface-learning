"""Compare the geometry in web/surface.js with two Python libraries on the same mesh.

    python demo/tests/check_surface.py       # needs playwright, Chrome, numpy, potpourri3d, pygeodesic and trimesh; about 10 s

Distances along the surface are compared with pygeodesic (exact), straight walks with potpourri3d,
closest points with trimesh.
"""

import base64
import json
from pathlib import Path

import numpy as np
import potpourri3d as pp3d
import trimesh
from playwright.sync_api import sync_playwright
from pygeodesic import geodesic

WEB = Path(__file__).resolve().parents[1] / "web"
SOURCES = [100, 5000, 9000, 12345]
RUN = """sources => {
  const s = new Surface(TOOTH), draw = random(3), walks = [], nearest = [];
  for (let i = 0; i < 300; i++) {
    const v = Math.floor(draw() * s.n), [a, b] = tangents(s.normal(v)), turn = 2 * Math.PI * draw(), length = 0.2 + 3 * draw();
    const way = a.multiplyScalar(Math.cos(turn)).addScaledVector(b, Math.sin(turn)), walk = s.walk(v, way, length);
    walks.push({ v, way: way.toArray(), length, end: walk.point.toArray(), walked: walk.path.slice(1).reduce((sum, p, j) => sum + p.distanceTo(walk.path[j]), 0) });
  }
  for (let i = 0; i < 60; i++) {
    const p = s.point(Math.floor(draw() * s.n)).add(vec(draw.normal(0.3), draw.normal(0.3), draw.normal(0.3)));
    nearest.push([...p.toArray(), s.nearest(p).distance]);
  }
  return { distances: sources.map(v => Array.from(s.distanceFrom(v))), walks, nearest };
}"""


def mesh():
    text = (WEB / "tooth.js").read_text()
    data = json.loads(text[text.index("{") : text.rindex("}") + 1])
    unpack = lambda name: np.frombuffer(base64.b64decode(data[name]), "<u2").reshape(-1, 3)
    lo, hi = np.array(data["lo"]), np.array(data["hi"])
    return np.float32(lo + unpack("V") / 65535 * (hi - lo)).astype(float), unpack("F").astype(
        np.int32
    )


def page():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        tab = browser.new_page()
        for name in ("vendor/three.js", "tooth.js", "surface.js", "predict.js"):
            tab.add_script_tag(content=(WEB / name).read_text())
        out = tab.evaluate(RUN, SOURCES)
        browser.close()
        return out


V, F = mesh()
ours = page()

exact = geodesic.PyGeodesicAlgorithmExact(V, F)
near, far = [], []
for source, distance in zip(SOURCES, np.array(ours["distances"])):
    truth = exact.geodesicDistances(np.array([source]), None)[0]
    error = np.abs(distance - truth)
    near.append(error[truth < 2])
    far.append(error)
near, far = np.concatenate(near), np.concatenate(far)
print(
    f"distance along the surface: mean error {near.mean():.4f} mm within 2 mm, {far.mean():.4f} mm over the whole tooth"
)

tracer = pp3d.GeodesicTracer(V, F)
ends = [
    tracer.trace_geodesic_from_vertex(w["v"], np.array(w["way"]) * w["length"])[-1]
    for w in ours["walks"]
]
apart = np.linalg.norm(np.array(ends) - [w["end"] for w in ours["walks"]], axis=1)
short = np.array([w["length"] < 1 for w in ours["walks"]])
length = max(abs(w["walked"] - w["length"]) for w in ours["walks"])
print(
    f"straight walks: end points {np.median(apart):.4f} mm apart (median), {np.percentile(apart[short], 95):.4f} mm for 95% of those under 1 mm; length error {length:.0e} mm"
)

points = np.array(ours["nearest"])
_, distance, _ = trimesh.proximity.closest_point_naive(
    trimesh.Trimesh(V, F, process=False), points[:, :3]
)
print(f"closest points: distances differ by at most {np.abs(distance - points[:, 3]).max():.0e} mm")

assert near.mean() < 0.002 and far.mean() < 0.02
assert np.median(apart) < 0.001 and np.percentile(apart[short], 95) < 0.01 and length < 1e-9
assert np.abs(distance - points[:, 3]).max() < 1e-6
print("ok")
