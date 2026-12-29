"""Train on four fifths of the scans and test on the rest.

    python train.py scans --method surface-design --encoder diffusionnet --fold 0

The folder holds a.stl and a.json for every tooth, see surface_learning/teeth.py. The model and its
result go to runs/. A GPU is used if there is one.
"""

import argparse
import json
import math
from pathlib import Path
from typing import NamedTuple

import numpy as np
import torch
from scipy.spatial.transform import Rotation

from surface_learning.networks import SurfaceDesign
from surface_learning.offset_voting import OffsetVoting
from surface_learning.teeth import load, split

METHODS = {
    "offset-voting": lambda encoder: OffsetVoting(encoder),
    "offset-voting-penalty": lambda encoder: OffsetVoting(encoder, penalty=2.0),
    "surface-design": lambda encoder: SurfaceDesign(encoder),
}
EPOCHS = {"pointnet": 120, "diffusionnet": 60}


class Settings(NamedTuple):
    lr: float
    weight_decay: float
    scans_per_step: int
    warmup: int  # epochs in which the learning rate rises
    turn: float  # every scan is turned at random by up to this many degrees


# the best of 20 trials each, found on the first fold
SETTINGS = {
    ("offset-voting", "pointnet"): Settings(3.205e-4, 1.581e-5, 1, 0, 15),
    ("offset-voting-penalty", "pointnet"): Settings(4.370e-4, 3.141e-4, 2, 7, 15),
    ("surface-design", "pointnet"): Settings(7.900e-4, 3.994e-6, 2, 6, 30),
    ("offset-voting", "diffusionnet"): Settings(2.667e-3, 7.887e-4, 1, 4, 30),
    ("offset-voting-penalty", "diffusionnet"): Settings(2.110e-3, 5.904e-6, 1, 5, 30),
    ("surface-design", "diffusionnet"): Settings(2.782e-3, 6.314e-4, 1, 8, 30),
}


def random_turn(limit, rng):
    """A turn about a random axis by up to `limit` degrees."""
    axis = rng.normal(size=3)
    angle = np.radians(rng.uniform(0, limit))
    return Rotation.from_rotvec(angle * axis / np.linalg.norm(axis)).as_matrix()


def pace(epoch, epochs, warmup):
    """Share of the learning rate: a straight rise, then down to 0 along a cosine."""
    if epoch <= warmup:
        return epoch / warmup
    return (1 + math.cos(math.pi * (epoch - warmup) / (epochs - warmup))) / 2


def train(model, teeth, settings, epochs, seed=42):
    rng = np.random.default_rng(seed)
    optimizer = torch.optim.AdamW(
        model.parameters(), lr=settings.lr, weight_decay=settings.weight_decay
    )
    for epoch in range(1, epochs + 1):
        for group in optimizer.param_groups:
            group["lr"] = settings.lr * pace(epoch, epochs, settings.warmup)
        model.train()
        total = 0.0
        for done, i in enumerate(rng.permutation(len(teeth)), 1):
            loss = model.loss(teeth[i], teeth[i].tensor(random_turn(settings.turn, rng)))
            (loss / settings.scans_per_step).backward()
            if done % settings.scans_per_step == 0 or done == len(teeth):
                torch.nn.utils.clip_grad_norm_(model.parameters(), 5.0)
                optimizer.step()
                optimizer.zero_grad()
            total += loss.item()
        print(f"epoch {epoch:3d}   loss {total / len(teeth):.5f}", flush=True)
    return model


def test(model, teeth):
    """Distance of the predicted points to the marked ones, and to the surface, in mm."""
    model.eval()
    points = [model.predict(tooth) for tooth in teeth]
    error = np.array([np.linalg.norm(p - t.landmarks, axis=1) for p, t in zip(points, teeth)])
    off = np.array([t.surface.closest(p)[2] for p, t in zip(points, teeth)])
    return {
        "scans": len(teeth),
        "error": float(error.mean()),
        "within_0.5_mm": float((error < 0.5).mean()),
        "within_1_mm": float((error < 1).mean()),
        "off_surface": float(off.mean()),
    }


def main():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    parser.add_argument("folder")
    parser.add_argument("--method", choices=list(METHODS), default="surface-design")
    parser.add_argument("--encoder", choices=list(EPOCHS), default="diffusionnet")
    parser.add_argument("--fold", type=int, choices=range(5), default=0)
    parser.add_argument("--epochs", type=int, help="60 with DiffusionNet and 120 with PointNet")
    args = parser.parse_args()

    device = "cuda" if torch.cuda.is_available() else "cpu"
    known, new = split(load(args.folder, args.encoder, device), args.fold)
    seed = 42 + args.fold
    torch.manual_seed(seed)
    model = METHODS[args.method](args.encoder).to(device)
    settings = SETTINGS[args.method, args.encoder]
    train(model, known, settings, args.epochs or EPOCHS[args.encoder], seed)

    results = {args.method: test(model, new)}
    if args.method.startswith("offset-voting"):
        model.snap = True
        results[args.method + "-snap"] = test(model, new)
    runs = Path("runs")
    runs.mkdir(exist_ok=True)
    name = f"{args.method}-{args.encoder}-{args.fold}"
    torch.save(model.state_dict(), runs / f"{name}.pt")
    (runs / f"{name}.json").write_text(json.dumps(results, indent=1))
    print(json.dumps(results, indent=1))


if __name__ == "__main__":
    main()
