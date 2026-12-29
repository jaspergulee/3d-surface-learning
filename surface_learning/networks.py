"""Two encoders and Surface Design, the head that is new in this work, with its loss."""

from itertools import pairwise

import torch
from torch import nn

from .decode import decode
from .diffusion_net.layers import DiffusionNet
from .targets import NEAR, REACH

LANDMARKS = 9
FEATURES = 128
BACKGROUND = (
    0.05  # weight of the score farther than REACH from the landmark, where most vertices are
)


def turned(x, R):
    """The input (n, 6) of a tooth that is turned by R: position and normal turn together."""
    return (x.view(-1, 2, 3) @ R.T).view(-1, 6)


def mlp(*sizes):
    layers = []
    for a, b in pairwise(sizes):
        layers += [nn.Linear(a, b), nn.LayerNorm(b), nn.ReLU()]
    return nn.Sequential(*layers)


class PointNetEncoder(nn.Module):
    """Looks at every vertex alone and adds one summary of the whole tooth (Qi et al., 2017)."""

    def __init__(self):
        super().__init__()
        self.local = mlp(6, 64, 64)
        self.high = mlp(64, 128, 512)
        self.fuse = mlp(64 + 512, 256, FEATURES)

    def forward(self, x, operators=None):
        local = self.local(x)
        whole = self.high(local).max(dim=0).values
        return self.fuse(torch.cat([local, whole.expand(len(x), -1)], dim=1))


class DiffusionNetEncoder(nn.Module):
    """Lets every feature spread along the surface, as far as it has learned to (Sharp et al., 2022)."""

    def __init__(self):
        super().__init__()
        self.net = DiffusionNet(6, FEATURES, C_width=FEATURES, N_block=4, last_activation=nn.ReLU())

    def forward(self, x, operators):
        return self.net(x, **operators)


ENCODERS = {"pointnet": PointNetEncoder, "diffusionnet": DiffusionNetEncoder}


class SurfaceDesign(nn.Module):
    """Predicts nine scores and nine arrows at every vertex."""

    def __init__(self, encoder):
        super().__init__()
        self.encoder = ENCODERS[encoder]()
        self.head = nn.Sequential(
            nn.Linear(FEATURES, FEATURES), nn.ReLU(), nn.Linear(FEATURES, 4 * LANDMARKS)
        )

    def forward(self, x, operators=None):
        y = self.head(self.encoder(x, operators))
        score = torch.sigmoid(y[:, :LANDMARKS]).T
        arrow = REACH * y[:, LANDMARKS:].view(-1, LANDMARKS, 3).transpose(0, 1)  # in mm
        return score, arrow

    def loss(self, tooth, R):
        score, arrow = self(turned(tooth.x, R), tooth.operators)
        return surface_loss(score, arrow @ R, tooth.score, tooth.arrow, tooth.areas)

    @torch.no_grad()
    def predict(self, tooth):
        """Nine points in mm. They lie on the surface by construction."""
        score, arrow = self(tooth.x, tooth.operators)
        face, weights, _ = decode(tooth.surface, score.cpu().numpy(), arrow.cpu().numpy())
        return tooth.surface.point(face, weights)


def surface_loss(score, arrow, true_score, true_arrow, areas):
    """Squared error of the scores everywhere and of the arrows near the landmark.

    A vertex counts by the area around it, so small triangles do not count more than large ones.
    The final point is not part of the loss.
    """
    near = true_score > NEAR
    weight = areas * torch.where(near, 1.0, BACKGROUND)
    of_scores = (weight * (score - true_score) ** 2).sum() / weight.sum()
    of_arrows = (areas * near * ((arrow - true_arrow) ** 2).sum(-1)).sum() / (areas * near).sum()
    return of_scores + of_arrows / REACH**2
