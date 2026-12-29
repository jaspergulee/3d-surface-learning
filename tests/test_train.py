"""A very short training on six small balls with nine points each: does everything run together?"""

import json
import sys

import numpy as np
import pytest
import trimesh

import train


@pytest.fixture(scope="module")
def scans(tmp_path_factory):
    folder = tmp_path_factory.mktemp("scans")
    rng = np.random.default_rng(0)
    points = rng.normal(size=(9, 3))
    points /= np.linalg.norm(points, axis=1, keepdims=True)
    for i in range(6):
        size = rng.uniform(4.5, 5.5, size=3)
        ball = trimesh.creation.icosphere(subdivisions=3)
        trimesh.Trimesh(ball.vertices * size, ball.faces).export(folder / f"{i}.stl")
        (folder / f"{i}.json").write_text(json.dumps((points * size).tolist()))
    return folder


@pytest.mark.parametrize("encoder", ["pointnet", "diffusionnet"])
@pytest.mark.parametrize("method", list(train.METHODS))
def test_training(scans, tmp_path, monkeypatch, capsys, method, encoder):
    monkeypatch.chdir(tmp_path)
    command = ["train.py", str(scans), "--method", method, "--encoder", encoder, "--epochs", "12"]
    monkeypatch.setattr(sys, "argv", command)
    train.main()
    losses = [
        float(line.split()[-1])
        for line in capsys.readouterr().out.splitlines()
        if line.startswith("epoch")
    ]
    assert len(losses) == 12 and losses[-1] < losses[0]
    result = json.loads((tmp_path / "runs" / f"{method}-{encoder}-0.json").read_text())
    assert result[method]["scans"] == 2
    if method == "surface-design":
        assert result[method]["off_surface"] < 1e-9
    else:
        assert result[method]["off_surface"] > result[method + "-snap"]["off_surface"]


def test_empty_folder(tmp_path):
    with pytest.raises(FileNotFoundError, match="no .stl files"):
        train.load(tmp_path, "pointnet")
