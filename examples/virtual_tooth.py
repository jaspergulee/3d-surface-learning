"""Surface Design on a virtual tooth: what a network learns, and how its output becomes an answer.

    python examples/virtual_tooth.py

The tooth was made by code, not scanned (demo/make_tooth.py). The scores and arrows in outputs.npz
were predicted for it by the final network, which had learned from real scans.
"""

import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from surface_learning.decode import decode
from surface_learning.targets import NEAR, targets
from surface_learning.teeth import prepare

FOLDER = Path(__file__).parent / "virtual_tooth"


def length(vectors):
    return np.linalg.norm(vectors, axis=-1)


print("Exact distances along the surface, up to half a minute the first time")
surface, landmarks, distance = prepare(FOLDER / "tooth.stl")
print(f"{len(surface.V):,} vertices, {len(surface.F):,} triangles, {len(landmarks)} landmarks\n")

score, arrow = targets(surface, distance)
along, straight = [], []
for H, v, landmark in zip(score, arrow, landmarks):
    for vertex in np.flatnonzero(H > NEAR)[::10]:
        along.append(length(surface.roll(vertex, v[vertex])[-1] - landmark))
        straight.append(length(surface.V[vertex] + v[vertex] - landmark))
print(f"Targets: start at a vertex and follow its arrow ({len(along):,} arrows)")
print(f"  along the surface    ends {np.mean(along):.2f} mm from the landmark")
print(f"  in a straight line   ends {np.mean(straight):.2f} mm from the landmark\n")

saved = np.load(FOLDER / "outputs.npz")
same = cKDTree(saved["V"]).query(surface.V)[1]  # the saved vertices in the order of this mesh
score, arrow = saved["score"][:, same].astype(float), saved["arrow"][:, same].astype(float)
face, weights, paths = decode(surface, score, arrow)
print("Answers of the trained network")
print("  landmark   highest score   roll, mm   triangle   three weights")
for k, (f, w, path) in enumerate(zip(face, weights, paths)):
    roll = length(np.diff(path, axis=0)).sum()
    print(
        f"  {k + 1:<8}   {score[k].max():<13.2f}   {roll:<8.2f}   {f:<8}   {w[0]:.3f} {w[1]:.3f} {w[2]:.3f}"
    )

print("\nDistance of the nine answers to the surface, on average")
print(f"  offset voting    {surface.closest(saved['offset_voting'])[2].mean():.2f} mm")
print(f"  Surface Design   {surface.closest(surface.point(face, weights))[2].mean():.2f} mm")
