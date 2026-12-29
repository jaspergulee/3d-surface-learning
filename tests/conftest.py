import sys
from pathlib import Path

import numpy as np
import pytest
import trimesh
from scipy.spatial import Delaunay

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from surface_learning.surface import Surface


@pytest.fixture(scope="session")
def plate():
    """A flat square of 10 x 10 mm."""
    x, y = np.meshgrid(np.linspace(-5, 5, 41), np.linspace(-5, 5, 41))
    V = np.stack([x.ravel(), y.ravel(), np.zeros(x.size)], axis=1)
    return Surface(V, Delaunay(V[:, :2]).simplices)


@pytest.fixture(scope="session")
def ball():
    """A sphere with a radius of 5 mm, about as large as a crown."""
    mesh = trimesh.creation.icosphere(subdivisions=4, radius=5)
    return Surface(mesh.vertices, mesh.faces)


@pytest.fixture(scope="session")
def tooth():
    return Surface.load(ROOT / "examples" / "virtual_tooth" / "tooth.stl")
