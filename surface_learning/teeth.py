"""Teeth as the networks see them.

A folder holds two files for every tooth: the scan, `a.stl`, and nine points in mm, `a.json`,
as a list of [x, y, z].
"""

import json
from pathlib import Path

import numpy as np
import torch

from .diffusion_net.geometry import get_operators
from .surface import Surface
from .targets import targets

SCALE = 5.0736  # mm, a typical radius. The same for every tooth, so that a large one stays large


class Tooth:
    """One scan with its landmarks, the input of a network and what it should learn from it."""

    def __init__(self, name, surface, landmarks, distance, device="cpu"):
        self.name, self.surface, self.landmarks, self.device = name, surface, landmarks, device
        self.x = torch.cat([self.to_units(surface.V), self.tensor(surface.normals)], dim=1)
        self.score, self.arrow = map(self.tensor, targets(surface, distance))
        self.areas = self.tensor(surface.areas)
        self.operators = None

    def tensor(self, values):
        return torch.tensor(values, dtype=torch.float32, device=self.device)

    def to_units(self, points):
        """From mm to the numbers inside the networks: the center of the tooth becomes 0."""
        return self.tensor((points - self.surface.center) / SCALE)

    def to_mm(self, points):
        return points.detach().cpu().numpy() * SCALE + self.surface.center

    def to_surface(self, points):
        """Move points to the nearest place on the surface."""
        face, weights, _ = self.surface.closest(points)
        return self.surface.point(face, weights)

    def add_operators(self, folder=None):
        """What DiffusionNet needs to spread features along this surface. Kept in a folder."""
        V, F = self.x[:, :3].cpu().contiguous(), torch.tensor(self.surface.F, dtype=torch.int64)
        _, *parts = get_operators(V, F, k_eig=128, op_cache_dir=folder and str(folder))
        names = ("mass", "L", "evals", "evecs", "gradX", "gradY")
        self.operators = {name: part.to(self.device) for name, part in zip(names, parts)}


def prepare(scan):
    """Read one scan with its landmarks. The exact distances take a while, so they are kept."""
    kept = scan.parent / "prepared" / f"{scan.stem}.npz"
    if not kept.exists():
        surface = Surface.load(scan)
        landmarks = np.array(json.loads(scan.with_suffix(".json").read_text()), dtype=float)
        face, weights, _ = surface.closest(landmarks)
        distance = [surface.distance_from(f, w) for f, w in zip(face, weights)]
        kept.parent.mkdir(exist_ok=True)
        np.savez(kept, V=surface.V, F=surface.F, landmarks=landmarks, distance=distance)
    z = np.load(kept)
    return Surface(z["V"], z["F"]), z["landmarks"], z["distance"]


def load(folder, encoder, device="cpu"):
    """All teeth of a folder, in the order of their names."""
    scans = sorted(Path(folder).glob("*.stl"))
    if not scans:
        raise FileNotFoundError(f"no .stl files in {folder}")
    teeth = []
    for scan in scans:
        tooth = Tooth(scan.stem, *prepare(scan), device)
        if encoder == "diffusionnet":
            tooth.add_operators(Path(folder) / "prepared" / "operators")
        teeth.append(tooth)
    return teeth


def split(teeth, fold, folds=5, seed=42):
    """Teeth to learn from and teeth to test on. In five folds every tooth is tested once."""
    order = np.random.default_rng(seed).permutation(len(teeth))
    tested = set(order[fold::folds].tolist())
    return [teeth[i] for i in order if i not in tested], [teeth[i] for i in sorted(tested)]
