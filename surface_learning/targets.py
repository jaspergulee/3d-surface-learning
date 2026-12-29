"""What a network with the Surface Design head learns at every vertex: a score and an arrow.

Both come from d, the distance from the vertex to the landmark along the surface.

    score   H = exp(-d / w)                how close the landmark is: 1 on it, less with distance
    arrow   v = -d * grad(d) / |grad(d)|   the way to the landmark: along the surface, d mm long
"""

import math

import numpy as np

WIDTH = 1.4  # w in mm: half the smallest distance between two landmarks along the surface
NEAR = 0.1  # a vertex learns an arrow only where its score is higher than this
REACH = WIDTH * math.log(1 / NEAR)  # the same limit as a distance: D = 3.2 mm


def score(d):
    return np.exp(-d / WIDTH)


def arrow(surface, d):
    towards = -surface.gradient(d)
    return d[:, None] * towards / np.linalg.norm(towards, axis=1, keepdims=True).clip(1e-12)


def targets(surface, distance):
    """(9, n) distances -> (9, n) scores and (9, n, 3) arrows."""
    return score(distance), np.stack([arrow(surface, d) for d in distance])
