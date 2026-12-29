"""Make the demo tooth: a hollow lower right first molar (FDI 46), built from formulas only.

No scan is used. The crown is a closed shell like a real crown scan: an outer face, an inner
face and a rim. Axes in mm: x = cheek side, y = towards the front teeth, z = biting surface.

    python demo/make_tooth.py       # writes web/tooth.js (about 3 s)
"""

import base64
import json
from pathlib import Path

import numpy as np
import potpourri3d as pp3d
import pymeshlab
import scipy.sparse as sp
import trimesh
from scipy.interpolate import CubicSpline
from skimage.measure import marching_cubes

OUT = Path(__file__).resolve().parent / "web" / "tooth.js"
EDGE = 0.185  # target triangle edge
GRID = 0.2  # sampling grid of the formula

# five cusps: x, y, height, slope towards the center, slope outwards
CUSPS = [
    (-3.35, 2.35, 7.55, 0.60, 0.95),
    (-3.30, -1.85, 7.30, 0.60, 0.95),
    (1.75, -3.75, 6.35, 0.56, 0.85),
    (2.75, -0.95, 6.85, 0.55, 0.80),
    (2.55, 2.75, 7.05, 0.55, 0.80),
]
# ridges closing the biting surface at the front and the back: start, end, height
RIDGES = [((-2.3, 3.95), (1.9, 4.05), 5.75), ((-2.4, -3.75), (0.7, -4.55), 5.45)]
CENTER = np.array([-0.35, 0.1])

# distance from the axis to the side wall at several heights: cheek, tongue, front, back
HEIGHTS = np.array([-1.0, 0, 1.6, 3.2, 4.8, 6.2, 7.8])
PROFILES = [
    CubicSpline(HEIGHTS, r)
    for r in (
        [4.30, 4.52, 5.08, 5.24, 4.92, 4.35, 3.45],
        [4.25, 4.38, 4.72, 5.02, 5.10, 4.86, 4.30],
        [4.50, 4.68, 5.12, 5.48, 5.62, 5.38, 4.80],
        [4.35, 4.48, 4.86, 5.16, 5.24, 4.96, 4.30],
    )
]


def smax(a, b, k):
    """Maximum with a rounded corner of width k."""
    h = np.clip(0.5 + 0.5 * (a - b) / k, 0, 1)
    return b + (a - b) * h + k * h * (1 - h)


def smin(a, b, k):
    return -smax(-a, -b, k)


def step(a, b, t):
    t = np.clip((t - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bump(t, s):
    return np.exp(-((t / s) ** 2))


def biting_surface(x, y, k=0.16, soft=0.45, fine=1.0):
    """Height of the biting surface: cusps and ridges, bent a little so that grooves meander."""
    x, y = (
        x + 0.26 * np.sin(1.15 * y + 0.6) + 0.10 * np.sin(2.7 * y + 2.0),
        y + 0.24 * np.sin(1.05 * x - 0.5) + 0.10 * np.sin(2.5 * x + 0.9),
    )
    top = None
    for cx, cy, height, inward, outward in CUSPS:
        d = CENTER - (cx, cy)
        d = d / np.linalg.norm(d)
        u = (x - cx) * d[0] + (y - cy) * d[1]
        v = -(x - cx) * d[1] + (y - cy) * d[0]
        p = 1.55
        slope = np.where(u > 0, inward, outward)
        r = ((np.abs(u) * slope) ** p + (np.abs(v) * 0.74) ** p + 1e-9) ** (1 / p)
        g = height - (np.sqrt(r * r + soft**2) - soft)
        side = bump(v - 0.62 - 0.22 * u, 0.20) + bump(v + 0.62 + 0.22 * u, 0.20)
        g = g - fine * step(0.5, 1.5, u) * 0.13 * side
        top = g if top is None else smax(top, g, k)
    for (x0, y0), (x1, y1), height in RIDGES:
        length2 = (x1 - x0) ** 2 + (y1 - y0) ** 2
        t = np.clip(((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / length2, 0, 1)
        r = np.hypot(x - x0 - t * (x1 - x0), y - y0 - t * (y1 - y0))
        ridge = height - 0.15 * bump(t - 0.5, 0.12) - 0.85 * (np.sqrt(r * r + 0.5**2) - 0.5)
        top = smax(top, ridge, 0.3)
    return top


def side_wall(x, y, z, inset=0.0, groove=1.0):
    """Positive inside the side wall. Grooves run down the cheek and the tongue side."""
    cheek, tongue, front, back = (f(np.clip(z, -1, 7.8)) for f in PROFILES)
    rx = np.where(x > 0, cheek, tongue) - inset
    ry = np.where(y > 0, front, back) - inset
    p = 2.30
    r = ((np.abs(x) / rx) ** p + (np.abs(y) / ry) ** p + 1e-9) ** (1 / p)
    on_cheek, on_tongue = step(1.5, 3.5, x), step(1.5, 3.5, -x)
    dent = on_cheek * (0.42 * bump(y - 0.95 - 0.10 * (z - 5), 0.55) + 0.26 * bump(y + 2.50, 0.45))
    dent = dent + on_tongue * 0.34 * bump(y - 0.25 + 0.08 * (z - 5), 0.50)
    return (1 - r) * (4.65 - inset) - groove * step(2.4, 5.8, z) * dent


def outer(x, y, z):
    return smin((biting_surface(x, y) - z) * 0.84, side_wall(x, y, z), 1.15)


def inner(x, y, z):
    smooth = biting_surface(x, y, k=1.6, soft=1.6, fine=0) - 1.40
    roof = (smin(smooth, biting_surface(x, y) - 1.30, 0.5) - z) * 0.88
    inset = 0.42 + 0.85 * step(-0.6, 3.8, z)
    return smin(roof, side_wall(x, y, z, inset=inset, groove=0), 1.4)


def shell(points):
    """Positive inside the crown material, zero on its surface."""
    x, y, z = points[..., 0], points[..., 1], points[..., 2]
    rim = 0.55 * (np.abs(y) / 4.6) ** 2 - 0.15 * (np.abs(x) / 4.6) ** 2
    return smin(smin(outer(x, y, z), -inner(x, y, z), 0.12), z - rim, 0.16)


def gradient(points, e=1e-3):
    return np.stack(
        [(shell(points + e * a) - shell(points - e * a)) / (2 * e) for a in np.eye(3)], -1
    )


def project(points, rounds):
    """Move points onto the surface of the formula."""
    for _ in range(rounds):
        g = gradient(points)
        shift = shell(points) / np.maximum((g**2).sum(-1), 1e-6)
        points = points - shift[:, None].clip(-0.1, 0.1) * g
    return points


def outward(points):
    g = gradient(points)
    return -g / np.linalg.norm(g, axis=1, keepdims=True)


def build_mesh():
    axes = [np.arange(a, b, GRID) for a, b in ((-6.0, 6.2), (-6.2, 6.5), (-0.7, 8.2))]
    grid = np.stack(np.meshgrid(*axes, indexing="ij"), -1)
    V, F, *_ = marching_cubes(shell(grid), 0.0, spacing=(GRID,) * 3)
    ms = pymeshlab.MeshSet(verbose=False)
    ms.add_mesh(pymeshlab.Mesh(V + [a[0] for a in axes], F))
    ms.meshing_isotropic_explicit_remeshing(
        iterations=4, targetlen=pymeshlab.PureValue(EDGE), adaptive=False, checksurfdist=False
    )
    V = ms.current_mesh().vertex_matrix().copy()
    F = ms.current_mesh().face_matrix().astype(int).copy()

    # even out the triangles while staying on the surface
    a, b = trimesh.Trimesh(V, F, process=False).edges_unique.T
    ones = np.ones(2 * len(a))
    links = sp.coo_matrix((ones, (np.r_[a, b], np.r_[b, a])), (len(V), len(V))).tocsr()
    count = np.asarray(links.sum(1)).ravel()
    for _ in range(3):
        N = outward(V)
        move = links @ V / count[:, None] - V
        V = project(V + 0.6 * (move - (move * N).sum(1, keepdims=True) * N), 2)
    if (trimesh.Trimesh(V, F, process=False).vertex_normals * outward(V)).sum(1).mean() < 0:
        F = F[:, ::-1]
    return V, F


def shading(V, N, neighbors):
    """How open each vertex is to light: 1 on a cusp, low in a groove."""
    light = np.ones(len(V))
    for d, weight in ((0.15, 0.3), (0.35, 0.3), (0.8, 0.25), (1.6, 0.15)):
        light -= weight * np.clip((d + shell(V + d * N)) / d, 0, 1)
    for _ in range(3):
        light = np.array([np.median(np.r_[light[i], light[q]]) for i, q in enumerate(neighbors)])
    return light


def landmarks(V, on_outside):
    """Nine reference points: the widest point of each side and the top of each cusp."""

    def best(mask, score):
        i = np.where(mask & on_outside)[0]
        return int(i[np.argmax(score[i])])

    x, y, z = V.T
    sides = [
        best((np.abs(y) < 2.2) & (np.abs(y - 0.95) > 0.5), x),
        best((np.abs(y) < 2.2) & (np.abs(y - 0.25) > 0.5), -x),
        best(np.abs(x) < 1.6, -y),
        best(np.abs(x) < 1.6, y),
    ]
    return sides + [best(np.hypot(x - cx, y - cy) < 1.3, z) for cx, cy, *_ in CUSPS]


def pack(values, kind):
    return base64.b64encode(np.ascontiguousarray(values).astype(kind).tobytes()).decode()


def main():
    V, F = build_mesh()
    mesh = trimesh.Trimesh(V, F, process=False)
    N = outward(V)
    on_outside = np.abs(outer(*V.T)) < np.abs(inner(*V.T))
    marks = landmarks(V, on_outside)
    solver = pp3d.MeshHeatMethodDistanceSolver(V, F)
    along = np.stack([solver.compute_distance(k) for k in marks])
    along -= along.min(1, keepdims=True)

    flipped = int(((mesh.face_normals * N[F].mean(1)).sum(1) < 0).sum())
    print(f"{len(V):,} vertices, {len(F):,} triangles, size {np.ptp(V, axis=0).round(1)} mm")
    print(
        f"closed {mesh.is_watertight}, Euler number {mesh.euler_number}, flipped triangles {flipped}"
    )
    assert mesh.is_watertight and mesh.euler_number == 2 and flipped == 0 and len(V) < 65536

    lo, hi = V.min(0), V.max(0)
    data = {
        "n": len(V),
        "lo": lo.round(6).tolist(),
        "hi": hi.round(6).tolist(),
        "V": pack(np.round((V - lo) / (hi - lo) * 65535), "<u2"),
        "N": pack(np.round(N * 32767), "<i2"),
        "F": pack(F, "<u2"),
        "light": pack(np.round(shading(V, N, mesh.vertex_neighbors) * 255), "u1"),
        "outside": pack(on_outside, "u1"),
        "marks": marks,
        "along": pack(np.round(along / 25 * 65535).clip(0, 65535), "<u2"),
    }
    OUT.write_text("const TOOTH = " + json.dumps(data) + ";\n")
    print(f"{OUT.name}: {OUT.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
