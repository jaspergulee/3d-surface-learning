// Simulated network outputs for one landmark, and the two ways of turning them into an answer.
// The random parts are scaled to what the trained PointNet models do on real scans (results.json).

const TYPICAL = {
  gap: 0.168, // average distance off the surface with offset voting
  snapped: 0.408, // average error after snapping
  design: 0.355, // average error with Surface Design
  arrow: 0.245, // average length of the combined arrow
};
const HEAT = { top: 0.63, round: 0.9, width: 1.32 }; // average predicted score against distance from its peak
const score = d => HEAT.top * Math.exp((HEAT.round - Math.hypot(d, HEAT.round)) / HEAT.width);
const RADIUS = 1.0; // votes are taken within this distance along the surface

function random(seed) {
  let a = seed >>> 0;
  const draw = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  draw.normal = (sd = 1) => sd * Math.sqrt(-2 * Math.log(1 - draw())) * Math.cos(2 * Math.PI * draw());
  return draw;
}
/** Smooth random field with unit variance: neighbouring points get similar values. */
function smoothNoise(draw, wavelength, waves = 7) {
  const list = Array.from({ length: waves }, () => {
    const d = vec(draw.normal(), draw.normal(), draw.normal()).normalize().multiplyScalar((2 * Math.PI) / (wavelength * (0.7 + 0.6 * draw())));
    return [d.x, d.y, d.z, 2 * Math.PI * draw()];
  });
  return (x, y, z) => list.reduce((s, [a, b, c, p]) => s + Math.cos(a * x + b * y + c * z + p), 0) * Math.sqrt(2 / waves);
}
/** Two directions spanning the tangent plane with normal n. */
function tangents(n) {
  const a = Math.abs(n.z) < 0.9 ? vec(0, 0, 1) : vec(1, 0, 0), e1 = a.projectOnPlane(n).normalize();
  return [e1, n.clone().cross(e1)];
}
const perAxis = mean => mean / Math.sqrt(Math.PI / 2); // mean length of a 2-D normal error -> its spread per axis

/** Offset voting: every vertex votes for a point in space, the answer is the average vote. */
function offsetVoting(surface, k, seed) {
  const { n, V } = surface, draw = random(9176 * (k + 1) + seed), mark = surface.point(surface.marks[k]), up = surface.normal(surface.marks[k]), [e1, e2] = tangents(up);
  const answer = mark.clone().addScaledVector(up, draw.normal((0.9 * TYPICAL.gap) / 0.798)); // 0.9: the bend of the surface adds the rest
  for (const e of [e1, e2]) answer.addScaledVector(e, draw.normal(1.03 * perAxis(TYPICAL.snapped)));

  // in the trained model the offsets are almost the same everywhere: the votes are a moved copy of the tooth
  const scale = 0.98 + draw.normal(0.015), wobble = [0, 1, 2].map(() => smoothNoise(draw, 7)), votes = new Float32Array(3 * n), mean = [0, 0, 0], c = surface.center.toArray();
  for (let v = 0; v < n; v++)
    for (let i = 0; i < 3; i++) {
      votes[3 * v + i] = scale * (V[3 * v + i] - c[i]) + 0.22 * wobble[i](V[3 * v], V[3 * v + 1], V[3 * v + 2]);
      mean[i] += votes[3 * v + i] / n;
    }
  const a = answer.toArray();
  for (let i = 0; i < 3 * n; i++) votes[i] += a[i % 3] - mean[i % 3];
  const snap = surface.nearest(answer);
  return { k, seed, mark, answer, votes, snap: snap.point, face: snap.face, gap: snap.distance, outward: snap.outward, error: answer.distanceTo(mark), left: snap.point.distanceTo(mark) };
}

/** Surface Design: a score and an arrow at every vertex, combined on the surface. */
function surfaceDesign(surface, k, seed) {
  const { n, V } = surface, goal = surface.marks[k], mark = surface.point(goal), up = surface.normal(goal), [e1, e2] = tangents(up), draw = random(5381 * (k + 1) + seed);
  const flat = sd => e1.clone().multiplyScalar(draw.normal(sd)).addScaledVector(e2, draw.normal(sd));
  const miss = flat(perAxis(TYPICAL.design)), move = flat(0.92 * perAxis(TYPICAL.arrow)); // where the network believes the landmark is, and how far the peak is from it

  // scores: highest near the peak, falling with distance along the surface
  const away = miss.clone().sub(move), peak = surface.walk(goal, away, away.length()), corners = [0, 1, 2].map(i => surface.F[3 * peak.face + i]);
  const top = corners.reduce((a, b) => (surface.point(a).distanceTo(peak.point) < surface.point(b).distanceTo(peak.point) ? a : b));
  const D = surface.distanceFrom(top), ripple = smoothNoise(draw, 2.5), heat = new Float32Array(n);
  let start = top;
  for (let v = 0; v < n; v++) {
    heat[v] = score(D[v]) * (1 + 0.012 * ripple(V[3 * v], V[3 * v + 1], V[3 * v + 2]));
    if (heat[v] > heat[start]) start = v;
  }

  // votes: every vertex within the radius says where the landmark is, seen from the start vertex
  const from = surface.distanceFrom(start, 2.4), p0 = surface.point(start), n0 = surface.normal(start), toMark = surface.toMark[k], voters = [], arrow = vec(0, 0, 0);
  let total = 0;
  for (let v = 0; v < n; v++) {
    if (!(from[v] <= RADIUS)) continue;
    const here = surface.point(v), says = surface.towards(toMark, v).multiplyScalar(toMark[v]).add(miss);
    for (const e of tangents(surface.normal(v))) says.addScaledVector(e, draw.normal(0.057));
    const vote = here.clone().sub(p0).add(says).projectOnPlane(n0);
    voters.push({ v, point: here, vote, weight: heat[v], from: from[v] });
    arrow.addScaledVector(vote, heat[v]);
    total += heat[v];
  }
  arrow.divideScalar(total);
  const spread = Math.sqrt(voters.reduce((s, q) => s + q.weight * q.vote.distanceToSquared(arrow), 0) / total);

  // the answer: follow the arrow along the surface
  const roll = surface.walk(start, arrow, arrow.length()), straight = surface.nearest(p0.clone().add(arrow));
  return {
    k, seed, mark, heat, top: heat[start], start, p0, n0, from, voters, arrow, spread, roll, answer: roll.point, face: roll.face, bary: surface.weights(roll.face, roll.point),
    before: p0.distanceTo(mark), error: roll.point.distanceTo(mark), gap: surface.nearest(roll.point).distance, lift: straight.distance, below: straight.point,
  };
}

/* ---------- answers at a given distance, for the Results tab ---------- */
// For each landmark, where the answer lies and where the marble starts: degrees around the landmark as the viewer sees them (0 right, 90 up).
const AROUND = [[262, 300], [275, 235], [330, 290], [205, 240], [295, 255], [268, 305], [268, 230], [245, 285], [285, 245]];
const FARTHER = 0.4; // how much farther than the answer the marble starts, mm; more than usual, so that the roll can be seen

/** Points of the surface around landmark k, by direction and straight distance from it. */
function placesAround(surface, k, eye) {
  const v = surface.marks[k], mark = surface.point(v), up = surface.normal(v), right = vec(0, 0, 1).cross(eye).projectOnPlane(up).normalize(), above = up.clone().cross(right);
  return (degrees, far) => {
    const angle = (degrees * Math.PI) / 180, way = right.clone().multiplyScalar(Math.cos(angle)).addScaledVector(above, Math.sin(angle));
    let length = far, end;
    for (let i = 0; i < 8; i++) {
      end = surface.walk(v, way, length);
      length += far - end.point.distanceTo(mark);
    }
    return end;
  };
}
/** Surface Design: scores around a start vertex, and the arrow that leads from there to an answer exactly this far from landmark k. */
function rollTo(surface, k, eye, error) {
  const at = placesAround(surface, k, eye), [to, from] = AROUND[k], goal = at(to, error).point, far = at(from, error + FARTHER);
  const start = [0, 1, 2].map(i => surface.F[3 * far.face + i]).reduce((a, b) => (surface.point(a).distanceTo(far.point) < surface.point(b).distanceTo(far.point) ? a : b));
  const p0 = surface.point(start), n0 = surface.normal(start), arrow = goal.clone().sub(p0).projectOnPlane(n0);
  let roll;
  for (let i = 0; i < 12; i++) {
    roll = surface.walk(start, arrow, arrow.length());
    arrow.add(goal.clone().sub(roll.point).projectOnPlane(n0));
  }
  roll = surface.walk(start, arrow, arrow.length());
  const heat = surface.distanceFrom(start, 5.5).map(d => Math.max(0.03, score(d) / HEAT.top)); // farther away it is too low to be seen
  return { start, p0, n0, arrow, roll, heat, face: roll.face, ground: roll.point, up: surface.smoothNormal(roll.face, roll.point) };
}
/** Offset voting: an answer that floats above the surface, exactly this far from landmark k, or this far once it has been snapped. */
function floatAt(surface, k, eye, error, gap, snaps) {
  const at = placesAround(surface, k, eye), mark = surface.point(surface.marks[k]);
  let far = snaps ? error : Math.sqrt(error ** 2 - gap ** 2), end, up, high;
  for (let i = 0; i < 8; i++) {
    end = at(AROUND[k][0], far);
    up = surface.smoothNormal(end.face, end.point);
    high = end.point.clone().addScaledVector(up, gap);
    if (snaps) break;
    far += error - high.distanceTo(mark);
  }
  return { face: end.face, ground: end.point, up, high, gap, snaps };
}

// What the two demo tabs show, as [landmark, seed]. The first is the one a tab always opens with, where the difference is
// easiest to see. "Another example" goes through the rest. All were picked with tests/pick_examples.py and looked at, so
// nothing unclear turns up by chance.
const EXAMPLES = {
  voting: [[4, 1047], [8, 462], [7, 597], [6, 151], [5, 407]],
  design: [[4, 738], [8, 298], [6, 330], [5, 3643], [7, 351]],
};
