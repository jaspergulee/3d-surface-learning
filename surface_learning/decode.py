"""From scores and arrows to nine points on the surface: start, vote, roll. Nothing is learned here."""

import numpy as np

from .surface import tangent

VOTERS = 1.0  # mm: vertices up to this far from the start have a vote


def vote(surface, score, arrow, start):
    """The way from the start to the landmark, on average over the vertices around the start.

    A vertex q knows the way from itself to the landmark. Seen from the start, the landmark is at
    (q - start) + arrow of q. These votes are laid into the plane that touches the surface at the
    start and averaged with the scores as weights.
    """
    q = surface.within(start, VOTERS)
    votes = tangent(surface.V[q] - surface.V[start] + arrow[q], surface.normals[start])
    return score[q] @ votes / score[q].sum()


def decode(surface, score, arrow):
    """(9, n) scores and (9, n, 3) arrows -> nine triangles, their weights, and the paths."""
    paths = []
    for H, v in zip(score, arrow):
        start = int(H.argmax())
        paths.append(surface.roll(start, vote(surface, H, v, start)))
    face, weights, _ = surface.closest(np.array([path[-1] for path in paths]))
    return face, weights, paths
