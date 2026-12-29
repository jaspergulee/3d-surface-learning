"""The surface of a scan and everything the method does on it.

A scan is a triangle mesh: V holds the vertices in mm, F the three vertex numbers of every
triangle. A point on the surface is stored as one triangle and three weights. A point beside the
surface cannot be written down in this form.
"""

from functools import cached_property

import numpy as np
import potpourri3d as pp3d
import trimesh
from pygeodesic import geodesic


def tangent(u, n):
    """Lay vectors u into the plane with the unit normal n."""
    return u - (u * n).sum(-1, keepdims=True) * n


class Surface:
    def __init__(self, V, F):
        self.V = np.ascontiguousarray(V, dtype=np.float64)
        self.F = np.ascontiguousarray(F, dtype=np.int32)
        a, b, c = (self.V[corner] for corner in self.F.T)
        self.cross = np.cross(b - a, c - a)  # normal of a triangle, as long as twice its area
        self.triangle_areas = np.linalg.norm(self.cross, axis=1) / 2
        self.areas = self.to_vertices(self.triangle_areas) / 3
        normals = self.to_vertices(self.cross)
        self.normals = normals / np.linalg.norm(normals, axis=1, keepdims=True).clip(1e-12)
        self.center = self.areas @ self.V / self.areas.sum()

    @classmethod
    def load(cls, path):
        """Read a mesh file. Corners at the same place become one vertex, which STL files need."""
        mesh = trimesh.load_mesh(path)
        return cls(mesh.vertices, mesh.faces)

    def to_vertices(self, values):
        """Add the value of every triangle to its three corners."""
        total = np.zeros((len(self.V), *values.shape[1:]))
        for corner in self.F.T:
            np.add.at(total, corner, values)
        return total

    # points on the surface

    @cached_property
    def mesh(self):
        return trimesh.Trimesh(self.V, self.F, process=False)

    def closest(self, points):
        """The nearest place on the surface for each point: triangle, three weights, distance."""
        places, distance, face = trimesh.proximity.closest_point_naive(self.mesh, points)
        weights = trimesh.triangles.points_to_barycentric(self.V[self.F[face]], places).clip(0)
        return face, weights / weights.sum(1, keepdims=True), distance

    def point(self, face, weights):
        """Position in mm of a triangle with three weights."""
        return (self.V[self.F[face]] * np.asarray(weights)[..., None]).sum(-2)

    # distances along the surface

    @cached_property
    def exact(self):
        return geodesic.PyGeodesicAlgorithmExact(self.V, self.F)

    @cached_property
    def heat(self):
        return pp3d.MeshHeatMethodDistanceSolver(self.V, self.F)

    def distance_from(self, face, weights):
        """Exact distance along the surface from one point to every vertex.

        The solver can only start at a vertex, so it starts at the three corners of the triangle.
        The way from the point to the corner is added, and the shortest of the three ways counts.
        """
        p = self.point(face, weights)
        ways = [
            self.exact.geodesicDistances(np.array([corner]))[0] + np.linalg.norm(self.V[corner] - p)
            for corner in self.F[face]
        ]
        return np.maximum(np.min(ways, axis=0), np.linalg.norm(self.V - p, axis=1))

    def within(self, vertex, radius):
        """Vertices up to this far from a vertex along the surface (heat method, fast)."""
        return np.flatnonzero(self.heat.compute_distance(vertex) <= radius)

    # directions in the surface

    def gradient(self, u):
        """Where a value u grows fastest at every vertex, as a vector in the surface.

        On a triangle the gradient is constant. A vertex takes the average of the triangles around
        it, weighted by their area.
        """
        a, b, c = (self.V[corner] for corner in self.F.T)
        ua, ub, uc = (u[corner, None] for corner in self.F.T)
        g = ua * np.cross(self.cross, c - b)
        g += ub * np.cross(self.cross, a - c)
        g += uc * np.cross(self.cross, b - a)
        g = self.to_vertices(g / (4 * self.triangle_areas[:, None]).clip(1e-12))
        return tangent(g / (3 * self.areas[:, None]).clip(1e-12), self.normals)

    @cached_property
    def tracer(self):
        return pp3d.GeodesicTracer(self.V, self.F)

    def roll(self, vertex, t):
        """Go straight ahead on the surface in the direction of t, as far as t is long.

        This is the exponential map exp_v(t). Returns the path, from the vertex to the end.
        """
        path = self.tracer.trace_geodesic_from_vertex(int(vertex), np.asarray(t, dtype=np.float64))
        return np.asarray(path) if len(path) else self.V[[vertex]]
