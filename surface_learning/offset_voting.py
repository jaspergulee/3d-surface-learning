"""Offset voting, the baseline: every vertex guesses the landmark and the guesses are averaged."""

import torch
from torch import nn
from torch.nn.functional import smooth_l1_loss

from .networks import ENCODERS, FEATURES, LANDMARKS, mlp, turned


class OffsetVoting(nn.Module):
    """Predicts nine points directly. Nothing ties them to the surface.

    penalty  adds the distance to the surface to the loss, times this number (2 in the experiments)
    snap     moves every predicted point to the nearest place on the surface
    """

    def __init__(self, encoder, penalty=0.0, snap=False):
        super().__init__()
        self.penalty, self.snap = penalty, snap
        self.encoder = ENCODERS[encoder]()
        self.features = mlp(FEATURES, FEATURES, FEATURES)
        self.offset = nn.Linear(FEATURES, 3 * LANDMARKS)
        self.weight = nn.Linear(FEATURES, LANDMARKS)

    def forward(self, x, operators=None):
        y = self.features(self.encoder(x, operators))
        guesses = x[:, None, :3] + self.offset(y).view(-1, LANDMARKS, 3)
        weights = torch.softmax(self.weight(y), dim=0)
        return (weights[..., None] * guesses).sum(0)

    def loss(self, tooth, R):
        points = self(turned(tooth.x, R), tooth.operators) @ R  # turned back
        loss = smooth_l1_loss(points, tooth.to_units(tooth.landmarks))
        if self.penalty:
            on_surface = tooth.to_surface(tooth.to_mm(points))
            loss = loss + self.penalty * smooth_l1_loss(points, tooth.to_units(on_surface))
        return loss

    @torch.no_grad()
    def predict(self, tooth):
        """Nine points in mm."""
        points = tooth.to_mm(self(tooth.x, tooth.operators))
        return tooth.to_surface(points) if self.snap else points
