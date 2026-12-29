"""Geometry on shapes where the right answer is known."""

import numpy as np


def test_areas_and_normals(ball):
    assert abs(ball.areas.sum() / (4 * np.pi * 5**2) - 1) < 0.01
    assert np.abs(ball.normals - ball.V / 5).max() < 0.01
    assert np.abs(ball.center).max() < 1e-9


def test_a_place_on_the_surface_and_back(tooth):
    face = np.random.default_rng(0).integers(len(tooth.F), size=20)
    weights = np.random.default_rng(1).dirichlet((1, 1, 1), size=20)
    points = tooth.point(face, weights)
    found, again, distance = tooth.closest(points)
    assert distance.max() < 1e-9
    assert np.abs(tooth.point(found, again) - points).max() < 1e-9


def test_distance_along_a_ball(ball):
    d = ball.distance_from(100, np.array([0.2, 0.5, 0.3]))
    p = ball.point(100, [0.2, 0.5, 0.3])
    angle = np.arccos((ball.V @ p / (5 * np.linalg.norm(p))).clip(-1, 1))
    assert np.abs(d - 5 * angle).max() < 0.2  # half a triangle of this ball


def test_roll_follows_a_great_circle(ball):
    rng = np.random.default_rng(2)
    for vertex in rng.integers(len(ball.V), size=10):
        n = ball.V[vertex] / 5
        t = np.cross(n, rng.normal(size=3))
        t *= 3 / np.linalg.norm(t)
        path = ball.roll(vertex, t)
        assert abs(np.linalg.norm(np.diff(path, axis=0), axis=1).sum() - 3) < 1e-5
        end = 5 * (np.cos(3 / 5) * n + np.sin(3 / 5) * t / 3)
        assert np.linalg.norm(path[-1] - end) < 0.05


def test_no_way_at_all_stays_at_the_vertex(ball):
    assert np.allclose(ball.roll(7, np.zeros(3))[-1], ball.V[7])


def test_neighbours_are_found_along_the_surface(ball):
    angle = np.arccos((ball.V @ ball.V[0] / 25).clip(-1, 1))
    q = ball.within(0, 1.0)
    assert 0 in q
    assert (5 * angle[q]).max() < 1.05
