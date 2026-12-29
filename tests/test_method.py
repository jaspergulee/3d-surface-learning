"""Targets, decoding and networks."""

import numpy as np
import pytest
import torch

from surface_learning.decode import decode
from surface_learning.networks import SurfaceDesign, surface_loss
from surface_learning.offset_voting import OffsetVoting
from surface_learning.targets import NEAR, REACH, WIDTH, score, targets
from surface_learning.teeth import Tooth

PLACE = np.array([0.2, 0.5, 0.3])


@pytest.fixture(scope="module")
def small(ball):
    """The ball as a tooth with nine landmarks."""
    face = np.linspace(0, len(ball.F) - 1, 9).astype(int)
    landmarks = ball.point(face, np.tile(PLACE, (9, 1)))
    tooth = Tooth("ball", ball, landmarks, np.stack([ball.distance_from(f, PLACE) for f in face]))
    tooth.add_operators()
    return tooth


def test_score():
    assert score(0) == 1
    assert np.isclose(score(WIDTH * np.log(2)), 0.5)
    assert np.isclose(score(REACH), NEAR)


def test_arrows_on_a_plate_point_straight_to_the_landmark(plate):
    corner = np.array([1, 0, 0])
    _, arrow = targets(plate, plate.distance_from(1500, corner)[None])
    inside = np.abs(plate.V[:, :2]).max(1) < 4.9
    way = plate.point(1500, corner) - plate.V
    assert np.linalg.norm(arrow[0] - way, axis=1)[inside].max() < 0.07


def test_targets_lead_to_the_landmark(tooth):
    face, landmark = 5000, tooth.point(5000, PLACE)
    d = tooth.distance_from(face, PLACE)
    H, v = targets(tooth, d[None])
    assert np.abs((v[0] * tooth.normals).sum(1)).max() < 1e-9  # in the surface
    assert np.allclose(np.linalg.norm(v[0], axis=1), d)  # as long as the way
    ends = [tooth.roll(i, v[0, i])[-1] for i in np.flatnonzero(H[0] > NEAR)[::20]]
    assert np.linalg.norm(ends - landmark, axis=1).mean() < 0.1

    # perfect scores and arrows give the landmark back
    found, weights, _ = decode(tooth, H, v)
    assert np.linalg.norm(tooth.point(found, weights) - landmark) < 0.05


def test_every_answer_lies_on_the_surface(tooth):
    """Even if the network returns noise."""
    rng = np.random.default_rng(0)
    face, weights, _ = decode(
        tooth, rng.random((9, len(tooth.V))), rng.normal(size=(9, len(tooth.V), 3))
    )
    assert (weights >= 0).all() and np.allclose(weights.sum(1), 1)
    assert tooth.closest(tooth.point(face, weights))[2].max() < 1e-9


def test_loss(small):
    assert surface_loss(small.score, small.arrow, small.score, small.arrow, small.areas) == 0
    assert surface_loss(small.score, 0 * small.arrow, small.score, small.arrow, small.areas) > 0


@pytest.mark.parametrize("encoder", ["pointnet", "diffusionnet"])
def test_networks(small, encoder):
    straight = torch.eye(3)
    ours, baseline = SurfaceDesign(encoder), OffsetVoting(encoder, penalty=2.0)
    n = len(small.surface.V)
    H, v = ours(small.x, small.operators)
    assert H.shape == (9, n) and v.shape == (9, n, 3)
    for model in (ours, baseline):
        loss = model.loss(small, straight)
        loss.backward()
        assert torch.isfinite(loss)
        assert all(p.grad is not None for p in model.parameters())
        assert model.eval().predict(small).shape == (9, 3)
    assert small.surface.closest(ours.predict(small))[2].max() < 1e-9
    assert small.surface.closest(baseline.predict(small))[2].max() > 0.1  # it floats
    baseline.snap = True
    assert small.surface.closest(baseline.predict(small))[2].max() < 1e-9
