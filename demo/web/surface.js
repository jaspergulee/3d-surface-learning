// The tooth as a surface: neighbors, distances along it, and straight walks on it. Units are mm.

const unpack = (text, Type) => new Type(Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer);
const vec = (x, y, z) => new T.Vector3(x, y, z);
const next = h => (h % 3 === 2 ? h - 2 : h + 1); // half-edge h leaves corner h % 3 of triangle h / 3
const prev = h => (h % 3 === 0 ? h + 2 : h - 1);

/** Smallest key first. */
class Heap {
  constructor() {
    this.keys = [];
    this.items = [];
  }
  get size() {
    return this.keys.length;
  }
  push(key, item) {
    const { keys, items } = this;
    let i = keys.length;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (keys[up] <= key) break;
      keys[i] = keys[up];
      items[i] = items[up];
      i = up;
    }
    keys[i] = key;
    items[i] = item;
  }
  pop() {
    const { keys, items } = this, top = items[0], key = keys.pop(), item = items.pop(), n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        keys[i] = keys[c];
        items[i] = items[c];
        i = c;
      }
      keys[i] = key;
      items[i] = item;
    }
    return top;
  }
}

class Surface {
  constructor(data) {
    const { n, lo, hi } = data, position = unpack(data.V, Uint16Array), normal = unpack(data.N, Int16Array);
    this.n = n;
    this.V = Float32Array.from(position, (q, i) => lo[i % 3] + (q / 65535) * (hi[i % 3] - lo[i % 3]));
    this.N = Float32Array.from(normal, q => q / 32767);
    this.F = unpack(data.F, Uint16Array);
    this.light = Float32Array.from(unpack(data.light, Uint8Array), q => q / 255);
    this.outside = unpack(data.outside, Uint8Array);
    this.marks = data.marks;
    const along = unpack(data.along, Uint16Array);
    this.toMark = this.marks.map((_, k) => Float32Array.from(along.subarray(k * n, (k + 1) * n), q => (q * 25) / 65535));

    // twin[h] is the same edge seen from the neighbouring triangle, out[v] one half-edge leaving v
    this.twin = new Int32Array(this.F.length).fill(-1);
    this.out = new Int32Array(n);
    const seen = new Map();
    for (let h = 0; h < this.F.length; h++) {
      const a = this.F[h], b = this.F[next(h)], other = seen.get(b * n + a);
      this.out[a] = h;
      if (other === undefined) seen.set(a * n + b, h);
      else {
        this.twin[h] = other;
        this.twin[other] = h;
      }
    }
    this.center = vec(0, 0, 0);
    for (let v = 0; v < n; v++) this.center.add(this.point(v));
    this.center.divideScalar(n);
  }

  point(v) {
    return vec(this.V[3 * v], this.V[3 * v + 1], this.V[3 * v + 2]);
  }
  normal(v) {
    return vec(this.N[3 * v], this.N[3 * v + 1], this.N[3 * v + 2]).normalize();
  }
  corners(face) {
    return [0, 1, 2].map(k => this.point(this.F[3 * face + k]));
  }
  faceNormal([a, b, c]) {
    return b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  }
  /** Half-edges leaving v, anticlockwise seen from outside. */
  around(v) {
    const list = [];
    let h = this.out[v];
    do {
      list.push(h);
      h = this.twin[prev(h)];
    } while (h !== this.out[v]);
    return list;
  }
  gap(a, b) {
    const { V } = this;
    return Math.hypot(V[3 * a] - V[3 * b], V[3 * a + 1] - V[3 * b + 1], V[3 * a + 2] - V[3 * b + 2]);
  }
  /** Weights of p in a triangle. */
  weights(face, p) {
    const [a, b, c] = this.corners(face), n = b.clone().sub(a).cross(c.clone().sub(a)), area = n.lengthSq();
    const part = (u, w) => u.clone().sub(p).cross(w.clone().sub(p)).dot(n) / area;
    return [part(b, c), part(c, a), part(a, b)];
  }
  smoothNormal(face, p) {
    const w = this.weights(face, p), n = vec(0, 0, 0);
    for (let k = 0; k < 3; k++) n.addScaledVector(this.normal(this.F[3 * face + k]), Math.max(0, w[k]));
    return n.normalize();
  }

  /**
   * Distance along the surface from one vertex to all others, spreading outwards from the source.
   * Each triangle is unfolded flat and the source is placed where both known corners agree.
   */
  distanceFrom(source, limit = Infinity) {
    const { n, F, out, twin } = this, D = new Float32Array(n).fill(Infinity), done = new Uint8Array(n), heap = new Heap();
    const relax = (c, a, b) => {
      if (done[c]) return;
      const ac = this.gap(a, c);
      let d = D[a] + ac;
      if (done[b]) {
        const ab = this.gap(a, b), bc = this.gap(b, c), A = D[a], B = D[b];
        d = Math.min(d, B + bc);
        const sx = (A * A - B * B + ab * ab) / (2 * ab), s2 = A * A - sx * sx;
        if (s2 >= 0) {
          const cx = (ac * ac - bc * bc + ab * ab) / (2 * ab), cy = Math.sqrt(Math.max(0, ac * ac - cx * cx)), sy = Math.sqrt(s2);
          const cross = sx + ((cx - sx) * sy) / (cy + sy || 1);
          if (cross >= 0 && cross <= ab) d = Math.min(d, Math.hypot(cx - sx, cy + sy));
        }
      }
      if (d < D[c]) {
        D[c] = d;
        heap.push(d, c);
      }
    };
    D[source] = 0;
    heap.push(0, source);
    while (heap.size) {
      const a = heap.pop();
      if (done[a]) continue;
      done[a] = 1;
      if (D[a] > limit) break;
      let h = out[a];
      do {
        const b = F[next(h)], c = F[prev(h)];
        relax(b, a, c);
        relax(c, a, b);
        h = twin[prev(h)];
      } while (h !== out[a]);
    }
    return D;
  }

  /** Unit direction at v in which the distance D falls fastest, in the tangent plane. */
  towards(D, v) {
    const g = vec(0, 0, 0);
    for (const h of this.around(v)) {
      const face = (h / 3) | 0, p = this.corners(face), n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])); // length: twice the area
      for (let k = 0; k < 3; k++) {
        const edge = p[(k + 2) % 3].clone().sub(p[(k + 1) % 3]);
        g.addScaledVector(n.clone().normalize().cross(edge), D[this.F[3 * face + k]]); // gradient times twice the area
      }
    }
    return g.negate().projectOnPlane(this.normal(v)).normalize();
  }

  /** Carry a direction across half-edge h into the neighbouring triangle, as if both were flat. */
  unfold(u, h) {
    const here = this.corners((h / 3) | 0), there = this.corners((this.twin[h] / 3) | 0);
    const edge = this.point(this.F[next(h)]).sub(this.point(this.F[h])).normalize();
    const outOf = edge.clone().cross(this.faceNormal(here)), into = edge.clone().cross(this.faceNormal(there));
    return edge.multiplyScalar(u.dot(edge)).addScaledVector(into, u.dot(outOf)).normalize();
  }
  /** Where a ray inside a triangle leaves it: [half-edge, distance]. Edges in skip are ignored. */
  exit(face, p, u, ...skip) {
    const n = this.faceNormal(this.corners(face));
    let best = [-1, Infinity];
    for (let h = 3 * face; h < 3 * face + 3; h++) {
      if (skip.includes(h)) continue;
      const a = this.point(this.F[h]), side = this.point(this.F[next(h)]).sub(a).cross(n), speed = u.dot(side);
      if (speed <= 1e-12) continue;
      const t = Math.max(0, a.sub(p).dot(side) / speed);
      if (t < best[1]) best = [h, t];
    }
    return best;
  }

  /** The exponential map: from vertex v, go straight on the surface in a direction for a length. */
  walk(v, direction, length) {
    const start = this.point(v), n = this.normal(v), edges = this.around(v), full = 2 * Math.PI;
    const flat = h => this.point(this.F[next(h)]).sub(start).projectOnPlane(n);
    const e1 = flat(edges[0]).normalize(), e2 = n.clone().cross(e1);
    const angle = x => (Math.atan2(x.dot(e2), x.dot(e1)) + full) % full;
    const turn = edges.map((h, i) => (i ? angle(flat(h)) : 0)), wanted = angle(direction.clone().projectOnPlane(n));
    let i = edges.length - 1;
    while (i > 0 && turn[i] > wanted) i--;
    const share = (wanted - turn[i]) / ((turn[i + 1] ?? full) - turn[i]);

    // the same share of the corner angle inside that triangle
    let face = (edges[i] / 3) | 0, entry = -1, p = start.clone(), left = length;
    const a = this.point(this.F[next(edges[i])]).sub(start).normalize(), b = this.point(this.F[prev(edges[i])]).sub(start).normalize();
    const corner = a.angleTo(b) * share, side = this.faceNormal(this.corners(face)).cross(a);
    let u = a.clone().multiplyScalar(Math.cos(corner)).addScaledVector(side, Math.sin(corner));
    const path = [p.clone()], faces = [face];
    let [h, t] = this.exit(face, p, u, edges[i], prev(edges[i]));
    for (let guard = 0; guard < 5000; guard++) {
      if (t >= left || h < 0) {
        p.addScaledVector(u, h < 0 ? 0 : left);
        break;
      }
      p.addScaledVector(u, t);
      left -= t;
      u = this.unfold(u, h);
      entry = this.twin[h];
      face = (entry / 3) | 0;
      path.push(p.clone());
      faces.push(face);
      [h, t] = this.exit(face, p, u, entry);
    }
    path.push(p.clone());
    faces.push(face);
    return { path, faces, face, point: p };
  }

  /** The shortest way from a point down a distance field to its source vertex. */
  descend(D, goal, face, p) {
    const path = [p.clone()], faces = [face];
    let entry = -1, vertex = -1;
    const add = (q, f) => {
      path.push(q.clone());
      faces.push(f);
    };
    const slope = f => {
      const c = this.corners(f), n = c[1].clone().sub(c[0]).cross(c[2].clone().sub(c[0])), area = n.length(), g = vec(0, 0, 0);
      n.divideScalar(area);
      for (let k = 0; k < 3; k++) g.addScaledVector(n.clone().cross(c[(k + 2) % 3].clone().sub(c[(k + 1) % 3])), D[this.F[3 * f + k]] / area);
      return g.negate();
    };
    for (let guard = 0; guard < 4000; guard++) {
      if (vertex < 0) {
        if ([0, 1, 2].some(k => this.F[3 * face + k] === goal)) {
          add(this.point(goal), face);
          break;
        }
        const u = slope(face).normalize(), [h, t] = this.exit(face, p, u);
        if (h < 0 || h === entry) {
          // two triangles point at each other: follow their shared edge down
          const e = h < 0 ? 3 * face : h, a = this.F[e], b = this.F[next(e)];
          vertex = D[a] < D[b] ? a : b;
          p = this.point(vertex);
          add(p, face);
          continue;
        }
        p = p.clone().addScaledVector(u, t);
        entry = this.twin[h];
        face = (entry / 3) | 0;
        add(p, face);
      } else {
        if (vertex === goal) break;
        let best = 0, along = -1, across = -1;
        for (const h of this.around(vertex)) {
          const f = (h / 3) | 0, w = this.F[next(h)], fall = (D[vertex] - D[w]) / this.gap(vertex, w);
          if (fall > best) [best, along, across] = [fall, w, f];
          const g = slope(f), steep = g.length(), a = this.point(w).sub(p), b = this.point(this.F[prev(h)]).sub(p), n = a.clone().cross(b);
          if (steep > best && a.clone().cross(g).dot(n) >= 0 && g.clone().cross(b).dot(n) >= 0) [best, along, across] = [steep, -1, f];
        }
        if (best === 0) break;
        face = across;
        entry = -1;
        if (along >= 0) {
          vertex = along;
          p = this.point(vertex);
          add(p, face);
        } else vertex = -1;
      }
    }
    return { path, faces };
  }

  /** Closest surface point to p. */
  nearest(p) {
    const { V, F, n } = this;
    let close = Infinity;
    for (let v = 0; v < n; v++) close = Math.min(close, (V[3 * v] - p.x) ** 2 + (V[3 * v + 1] - p.y) ** 2 + (V[3 * v + 2] - p.z) ** 2);
    const reach = (Math.sqrt(close) + 0.6) ** 2, best = { distance: Infinity };
    for (let f = 0; f < F.length / 3; f++) {
      const v = F[3 * f];
      if ((V[3 * v] - p.x) ** 2 + (V[3 * v + 1] - p.y) ** 2 + (V[3 * v + 2] - p.z) ** 2 > reach) continue;
      const c = this.corners(f), n = this.faceNormal(c);
      let q = p.clone().addScaledVector(n, -p.clone().sub(c[0]).dot(n));
      if (this.weights(f, q).some(w => w < 0)) {
        let edge = Infinity, hit = null;
        for (let k = 0; k < 3; k++) {
          const a = c[k], d = c[(k + 1) % 3].clone().sub(a), t = Math.min(1, Math.max(0, p.clone().sub(a).dot(d) / d.lengthSq())), r = a.clone().addScaledVector(d, t);
          if (r.distanceTo(p) < edge) [edge, hit] = [r.distanceTo(p), r];
        }
        q = hit;
      }
      const distance = q.distanceTo(p);
      if (distance < best.distance) Object.assign(best, { distance, point: q, face: f });
    }
    best.outward = p.clone().sub(best.point).dot(this.smoothNormal(best.face, best.point)) >= 0;
    return best;
  }

  /** Line segments where a plane cuts the surface: [{a, b, outside}], with the values of D at both ends if given. */
  slice(plane, D) {
    const { F } = this, height = new Float32Array(this.n), cut = [];
    for (let v = 0; v < this.n; v++) height[v] = plane.distanceToPoint(this.point(v)) || 1e-9;
    for (let f = 0; f < F.length / 3; f++) {
      const ends = [];
      for (let h = 3 * f; h < 3 * f + 3; h++) {
        const a = F[h], b = F[next(h)];
        if (height[a] > 0 === height[b] > 0) continue;
        const t = height[a] / (height[a] - height[b]);
        ends.push({ p: this.point(a).lerp(this.point(b), t), value: D && D[a] + (D[b] - D[a]) * t });
      }
      if (ends.length === 2) cut.push({ a: ends[0].p, b: ends[1].p, values: ends.map(e => e.value), outside: this.outside[F[3 * f]] === 1 });
    }
    return cut;
  }
}
