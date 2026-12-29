// What the stage shows at every moment of every tab. pose(tab, step, p) is a pure function of
// the current example, so any moment can be shown directly.

const MARBLE = 0.4; // radius on the whole tooth, mm
const DOT = 13, BIG = 17; // radius of the marble in close views, px; bigger where two are compared
const RUST = 0xc9440e;
const LIT = 3.4; // farthest distance at which the score still shows, mm

/** A clean cut through the tooth, with the line where the plane meets the surface. */
class Cut {
  constructor() {
    this.outer = new Lines(INK, 2.6);
    this.inner = new Lines(0x9b8a6e, 1.4);
    this.mesh = new T.Group().add(this.outer.mesh, this.inner.mesh);
  }
  load(surface, plane, D) {
    const parts = (this.parts = surface.slice(plane, D)), ends = outside => parts.filter(c => c.outside === outside).flatMap(c => [c.a, c.b]);
    this.plane = plane;
    this.outer.load(ends(true));
    this.inner.load(ends(false));
    this.depth = 0;
    for (let v = 0; v < surface.n; v++) this.depth = Math.max(this.depth, plane.distanceToPoint(surface.point(v)));
  }
  /** Take the front part away (open: 0 to 1), then draw the line. */
  show(tooth, open, drawn) {
    this.outer.show(open && drawn);
    this.inner.show(open && drawn * 0.9);
    if (!open) return;
    const plane = this.plane.clone();
    plane.constant -= this.depth * (1 - open);
    tooth.cut(plane);
  }
}

class Demo {
  constructor(stage, surface) {
    Object.assign(this, { stage, surface, tags: new Tags(stage), vote: -1, example: {} });
    const flat = front => new T.MeshBasicMaterial({ toneMapped: false, transparent: true, depthTest: !front, depthWrite: false }), disc = new T.CircleGeometry(1, 24);
    const parts = {
      tooth: new ToothModel(surface), flag: new Flag(), ball: marble(), ghost: marble(), gray: marble([118, 128, 133], [196, 203, 205]), swarm: new Swarm(surface),
      gapCut: new Cut(), rollCut: new Cut(), wallCut: new Cut(),
      ruler: new Lines(RUST, 2.4), rest: new Lines(BLUE, 3.6), radius: new Lines(NAVY, 2), way: new Lines(ORANGE, 5), triangle: new Lines(RUST, 2.8), shares: new Lines(RUST, 1.6), crossEdge: new Lines(0xffffff, 6.4), cross: new Lines(RUST, 3.4),
      voters: new Copies(disc, flat(), 320), rims: new Copies(disc, flat(true), 320), votes: new Copies(disc, flat(true), 320),
      offsets: new Arrows(20, true), arrows: new Arrows(320, true), strings: new Arrows(320, true), main: new Arrows(2, true),
      start: ring("#fff", "#1f2a33", 0.3), halo: ring("#fff"), wire: this.makeWire(), ground: this.makeGround(),
      trail: new T.Mesh(new T.BufferGeometry(), new T.MeshStandardMaterial({ color: ORANGE, roughness: 0.5 })),
    };
    Object.assign(this, parts);
    stage.extras.push(this.tooth.gone);
    // of the pair in step 1 of Surface Design: the colored edge of the cut, and the way to the inner face
    this.skins = [0, 1].map(() => new Lines(0xffffff, 8, { many: true }));
    this.routes = [0, 1].map(() => new Lines(NAVY, 2.6));
    for (const part of [...Object.values(parts), ...this.skins, ...this.routes]) stage.scene.add(part.root ?? part.group ?? part.points ?? part.mesh ?? part);
    this.lines = [this.ruler, this.rest, this.radius, this.way, this.triangle, this.shares, this.crossEdge, this.cross, ...this.skins, ...this.routes];
    this.copies = [this.voters, this.rims, this.votes, this.offsets, this.arrows, this.strings, this.main];
    this.singles = [this.ball, this.ghost, this.gray, this.swarm.points, this.start, this.halo, this.wire, this.trail];
    this.ghost.castShadow = this.gray.castShadow = false;
    this.voters.mesh.renderOrder = 5;
    this.rims.mesh.renderOrder = 6;
    this.votes.mesh.renderOrder = 7;
    this.main.rods.mesh.renderOrder = this.main.heads.mesh.renderOrder = 7.5;
    this.start.renderOrder = this.halo.renderOrder = 8;
    this.voters.mesh.material.clippingPlanes = this.wire.material.clippingPlanes = [this.tooth.plane];
    this.tints = [0x9ccaf8, BLUE, NAVY].map(c => new T.Color(c));
    Object.assign(this, { orange: new T.Color(ORANGE), pale: new T.Color(0xf9b48f), rust: new T.Color(RUST), white: new T.Color(0xffffff) });

    // some vertices spread over the outside, whose offsets are drawn as arrows
    const apart = new Float32Array(surface.n).fill(Infinity);
    this.sample = [surface.marks[1]];
    while (this.sample.length < 16) {
      const p = surface.point(this.sample.at(-1));
      let far = 0;
      for (let v = 0; v < surface.n; v++) {
        apart[v] = surface.outside[v] ? Math.min(apart[v], surface.point(v).distanceTo(p)) : 0;
        if (apart[v] > apart[far]) far = v;
      }
      this.sample.push(far);
    }
  }
  makeWire() {
    const wire = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
    wire.renderOrder = 4;
    return wire;
  }
  makeGround() {
    const canvas = Object.assign(document.createElement("canvas"), { width: 256, height: 256 }), pen = canvas.getContext("2d"), g = pen.createRadialGradient(128, 128, 20, 128, 128, 128);
    [[0, 0.5], [0.5, 0.42], [0.66, 0.2], [0.82, 0.06], [1, 0]].forEach(([r, a]) => g.addColorStop(r, `rgba(62,58,48,${a})`));
    pen.fillStyle = g;
    pen.fillRect(0, 0, 256, 256);
    const m = new T.Mesh(new T.PlaneGeometry(14.5, 14.5), new T.MeshBasicMaterial({ map: new T.CanvasTexture(canvas), transparent: true, depthWrite: false, toneMapped: false }));
    m.position.z = -0.35;
    m.renderOrder = -1;
    m.userData.wide = true;
    return m;
  }

  /* ---------- one landmark with one simulated example ---------- */
  /** Put the flag on landmark k and, for one of the two demo tabs, load the example with this seed. */
  choose(k, tab, seed) {
    const { surface: s, tooth } = this;
    if (k !== this.k || this.elsewhere) {
      this.elsewhere = false;
      this.k = k;
      this.mark = s.point(s.marks[k]);
      this.up = s.normal(s.marks[k]);
      this.out = vec(this.mark.x, this.mark.y, 0).normalize();
      tooth.set("dist", s.toMark[k]);
      tooth.u.uFlag.value.copy(this.mark);
      this.wall = null;
    }
    if (tab === "voting") this.chooseVoting((this.example.voting = offsetVoting(s, k, seed)));
    if (tab === "design") this.chooseDesign((this.example.design = surfaceDesign(s, k, seed)));
  }
  /** Let the tooth measure from somewhere else than the landmark, until the next one is chosen. */
  measureFrom(distances) {
    this.tooth.set("dist", distances);
    this.elsewhere = true;
  }
  chooseVoting(v) {
    const { surface: s, k } = this;
    this.swarm.load(v.votes, v.answer);
    v.up = s.smoothNormal(v.face, v.snap);
    // the cut goes through the answer, the closest surface point and the landmark
    const normal = v.answer.clone().sub(v.snap).cross(v.mark.clone().sub(v.snap)).normalize();
    if (normal.dot(this.out.clone().add(vec(0, 0, 0.6))) < 0) normal.negate();
    this.gapCut.load(s, new T.Plane().setFromNormalAndCoplanarPoint(normal, v.snap));
    v.rest = s.descend(s.toMark[k], s.marks[k], v.face, v.snap).path;
  }
  chooseDesign(d) {
    const { surface: s, tooth, k, mark } = this;
    tooth.set("heat", d.heat);
    tooth.set("from", d.from, 2.8);
    tooth.u.uTop.value = d.top;
    this.sorted = Float32Array.from(d.heat).sort();

    // the order in which votes are sent (three wide apart first, then outwards) and counted (highest score first)
    const reach = q => q.point.distanceTo(d.p0.clone().add(q.vote)), first = [d.voters.reduce((a, b) => (reach(b) > reach(a) ? b : a))];
    const apart = q => Math.min(...first.map(f => f.point.distanceTo(q.point)));
    while (first.length < 3) first.push(d.voters.reduce((a, b) => (apart(b) > apart(a) ? b : a)));
    d.sent = [...first, ...d.voters.filter(q => !first.includes(q)).sort((a, b) => a.from - b.from)];
    d.counted = [...d.voters].sort((a, b) => b.weight - a.weight);
    let total = 0;
    const sum = vec(0, 0, 0);
    d.tally = [vec(0, 0, 0), ...d.counted.map(q => sum.addScaledVector(q.vote, q.weight).clone().divideScalar((total += q.weight)))];
    const Z = vec(0, 0, 1);
    d.voters.forEach(q => (q.turn = new T.Quaternion().setFromUnitVectors(Z, s.normal(q.v))));
    d.turn = new T.Quaternion().setFromUnitVectors(Z, d.n0);

    // the cut follows the arrow and leaves the landmark on the part that stays
    const across = d.n0.clone().cross(d.arrow).normalize();
    if (across.dot(mark.clone().sub(d.p0)) > 0) across.negate();
    this.rollCut.load(s, new T.Plane().setFromNormalAndCoplanarPoint(across, d.p0));

    // lines on the surface: the rolled way, the radius, and what is left to the landmark
    const lift = (path, up, by) => path.map(p => p.clone().addScaledVector(up, by));
    const home = (face, p) => s.descend(s.toMark[k], s.marks[k], face, p.clone().lerp(s.corners(face).reduce((a, b) => a.add(b)).divideScalar(3), 1e-3)).path;
    this.way.path(lift(d.roll.path, d.n0, 0.002));
    this.radius.path(lift(s.walk(d.start, d.arrow.clone().negate(), RADIUS).path, d.n0, 0.006));
    d.before = { path: home((s.out[d.start] / 3) | 0, d.p0), length: d.before };
    d.rest = home(d.face, d.answer);

    // triangles around the start vertex, and the one that holds the answer
    const pts = [], colors = [];
    for (let h = 0; h < s.F.length; h++) {
      const a = s.F[h], b = s.F[next(h)];
      if (a > b || d.from[a] > 2.2 || d.from[b] > 2.2) continue;
      for (const q of [a, b]) {
        pts.push(...s.point(q).addScaledVector(s.normal(q), 0.003).toArray());
        colors.push(0.12, 0.2, 0.3, 0.4 * (1 - ease(clamp((d.from[q] - 1) / 1.1))));
      }
    }
    this.wire.geometry.dispose();
    this.wire.geometry = new T.BufferGeometry();
    this.wire.geometry.setAttribute("position", new T.BufferAttribute(new Float32Array(pts), 3));
    this.wire.geometry.setAttribute("color", new T.BufferAttribute(new Float32Array(colors), 4));
    const c = s.corners(d.face), up = s.faceNormal(c);
    d.corners = lift(c, up, 0.004);
    this.triangle.load([0, 1, 2].flatMap(i => [d.corners[i], d.corners[(i + 1) % 3]]));
    this.shares.load(d.corners.flatMap(q => [q, d.answer.clone().addScaledVector(up, 0.004)]));
    this.rollTrack = null;
  }
  /** How many vertices score at least x. */
  above(x) {
    let lo = 0, hi = this.sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.sorted[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return this.sorted.length - lo;
  }

  /* ---------- camera ---------- */
  view(tab, step) {
    const { voting: v, design: d } = this.example, { out, up, mark } = this, side = this.k < 4, Z = vec(0, 0, 1);
    const around = angle => vec(out.x, out.y, 0).applyAxisAngle(Z, angle);
    if (tab === "voting") {
      if (step < 2) return { aim: vec(0, 0, side ? 3.9 : 4.6).lerp(mark, side ? 0.4 : 0.3), from: around(-0.5).add(vec(0, 0, 0.42)), span: side ? 16.8 : 15.5 };
      return { aim: v.answer.clone().add(v.snap).add(mark).divideScalar(3).addScaledVector(up, 0.06), from: this.gapCut.plane.normal.clone().addScaledVector(up, 0.1), span: Math.max(1.8, 2.5 * v.error), lens: true };
    }
    if (tab === "design") {
      const above = lean => d.n0.clone().addScaledVector(out, lean * Math.max(0, d.n0.z)).add(vec(0, 0, 0.4 * (1 - Math.abs(d.n0.z)))), length = d.arrow.length();
      if (!step) return { aim: vec(0, 0, 3.9).lerp(mark, side ? 0.22 : 0.1), from: this.openWall().from, span: side ? 13.4 : 12.4, pair: true };
      if (step === 1) return { aim: vec(0, 0, 3.7).lerp(mark, 0.2), from: around(0).add(vec(0, 0, side ? 0.25 : 1.1)), span: 11.6 };
      if (step === 2) return { aim: d.p0, from: above(0.5), span: 2.6, lens: true };
      if (step === 3) return { aim: d.p0.clone().addScaledVector(d.arrow, 0.7), from: above(0.5), span: 1.7, lens: true };
      if (step === 4) return { aim: d.p0.clone().addScaledVector(d.arrow, 0.5).addScaledVector(d.n0, 0.03), from: this.rollCut.plane.normal.clone().addScaledVector(d.n0, 0.16), span: clamp(2.9 * length, 0.7, 1.8), lens: true };
      return { aim: d.answer.clone().lerp(mark, 0.4), from: above(0.4), span: Math.max(0.75, 2.8 * d.error), lens: true };
    }
    if (tab === "results") return this.results.view(step);
    return { aim: vec(0, 0, 3.5), from: around(-0.16).add(vec(0, 0, side ? 0.32 : 0.62)), span: 12.4 };
  }

  /* ---------- small helpers for the scenes ---------- */
  tint(share) {
    const t = clamp((share - 0.6) / 0.4), [a, b, c] = this.tints;
    return t < 0.5 ? a.clone().lerp(b, t * 2) : b.clone().lerp(c, t * 2 - 1);
  }
  /** Put a mesh or sprite somewhere, with a radius in px. */
  put(thing, point, size, alpha = 1) {
    thing.visible = alpha > 0.01 && size > 0;
    thing.position.copy(point);
    thing.scale.setScalar(size * this.stage.unit * (thing.isSprite ? 2 : 1));
    thing.material.opacity = alpha;
  }
  /** A marble lying on a point: the point is where it touches. */
  lay(thing, point, up, alpha = 1, size = DOT) {
    this.put(thing, point.clone().addScaledVector(up, size * this.stage.unit), size, alpha);
  }
  /** Direction from a to b on the screen, turned by quarter turns, scaled so that a label there does not touch the line. */
  beside(a, b, quarter = 0) {
    const p = this.stage.project(a), q = this.stage.project(b), size = Math.hypot(q.x - p.x, q.y - p.y) || 1, k = this.stage.width < 640 ? 0.85 : 1; // smaller labels on phones
    let [x, y] = [(q.x - p.x) / size, (q.y - p.y) / size];
    for (let i = 0; i < quarter; i++) [x, y] = [-y, x];
    return { x: 63 * k * x, y: 35 * k * y };
  }
  /** Of several places { spot, x, y } for a label, the first with `enough` room to the flag and to `others`, or the one with the most. Others are points in space, or boxes { x, y, w, h } (center and half size in px); w and h are half the size of the label. */
  freest(places, others, { w = 34, h = 12, flagged = true, enough = Infinity } = {}) {
    const { stage, flag, mark } = this, k = stage.unit / stage.px, foot = stage.project(mark), head = stage.project(mark.clone().addScaledVector(flag.up, flag.height * stage.unit));
    const pole = { x: (foot.x + head.x) / 2, y: (foot.y + head.y) / 2, w: Math.abs(foot.x - head.x) / 2, h: Math.abs(foot.y - head.y) / 2 }, cloth = { x: head.x + 27 * k, y: head.y + 18 * k, w: 27 * k, h: 18 * k };
    const taken = [...(flagged ? [pole, cloth] : []), ...others.map(q => (q.isVector3 ? { ...stage.project(q), w: 0, h: 0 } : q))];
    const room = ({ spot, x, y }) => {
      const at = stage.project(spot);
      return Math.min(...taken.map(q => {
        const dx = Math.abs(at.x + x - q.x) - q.w - w, dy = Math.abs(at.y + y - q.y) - q.h - h;
        return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
      }));
    };
    const rooms = places.map(room), first = rooms.findIndex(r => r >= enough);
    return places[first < 0 ? rooms.indexOf(Math.max(...rooms)) : first];
  }
  /** Places on both sides of the line from a to b. */
  sides(a, b, shares = [0.5]) {
    return shares.flatMap(f => [1, 3].map(q => ({ spot: a.clone().lerp(b, f), ...this.beside(a, b, q) })));
  }
  /** Dimension line from a to b with ticks at its ends. */
  measure(a, b, normal, alpha) {
    const tick = b.clone().sub(a).cross(normal).normalize().multiplyScalar(6 * this.stage.unit);
    this.ruler.load([a, b, ...[a, b].flatMap(p => [p.clone().add(tick), p.clone().sub(tick)])]).show(alpha);
  }
  setTrail(track, width) {
    this.trail.geometry.dispose();
    this.trail.geometry = new T.TubeGeometry(new T.CatmullRomCurve3(track.ground.map((p, i) => p.clone().addScaledVector(track.center[i].clone().sub(p).normalize(), width * 0.6))), Math.max(24, track.ground.length), width, 10);
  }
  showTrail(share) {
    const n = this.trail.geometry.index?.count ?? 0;
    this.trail.visible = share > 0.001;
    this.trail.geometry.setDrawRange(0, Math.floor((share * n) / 60) * 60);
  }

  /** Put everything away; each scene then takes out what it needs. */
  clear() {
    this.singles.forEach(m => (m.visible = false));
    this.lines.forEach(l => l.show(0));
    this.copies.forEach(c => (c.start(1), c.end()));
    this.tooth.cut(null);
    [this.gapCut, this.rollCut, this.wallCut].forEach(c => c.show(this.tooth, 0));
    Object.assign(this.tooth, { opacity: 1, shine: 1 });
    Object.assign(this.stage, { even: 0, sides: null });
    for (const [name, value] of Object.entries({ uLine: 0, uHeat: 0, uSoft: 0, uCut: 0, uReveal: 99, uBall: 99, uThrough: 0, uExact: 0, uRing: 0, uDim: 0, uDots: 0, uDiscs: 0, uChosen: this.k, uHover: -1 })) this.tooth.u[name].value = value;
    for (const m of [this.ball, this.ghost, this.gray]) {
      m.renderOrder = 0;
      Object.assign(m.material, { depthTest: true, opacity: 1 });
    }
    const { camera, controls } = this.stage;
    this.ground.material.opacity = clamp(8 * camera.position.clone().sub(controls.target).normalize().z); // from the side the shadow would be a line
    this.flag.root.visible = true;
    this.flag.front = false;
    this.flag.put(this.mark, this.up, 118);
    this.tags.begin();
    this.results.clear();
  }
  pose(tab, step, p) {
    this.clear();
    const u = this.tooth.u;
    if (tab === "overview") u.uLine.value = u.uDots.value = 1;
    else if (tab === "results") this.results.pose(step, p);
    else if (tab === "voting") step < 2 ? this.average(p, step) : this.gap(p, step);
    else [this.score, this.cutOff, this.collect, this.weigh, this.roll, this.store][step].call(this, p, step);
    this.stage.dirty = true;
  }

  /* ---------- offset voting ---------- */
  /** Steps 1 and 2: every vertex sends a vote, and the votes shrink to their average. */
  average(p, step) {
    const { tooth, swarm, tags, stage, ball, halo } = this, v = this.example.voting, px = stage.unit, u = swarm.u;
    tooth.opacity = step ? part(p, 0.62, 1) : 1 - part(p, 0.04, 0.24);
    this.flag.front = true;
    swarm.points.visible = true;
    u.uAlpha.value = step ? 1 - part(p, 0.55, 0.72) : part(p, 0, 0.14);
    u.uMove.value = step ? 1 : clamp((p - 0.24) / 0.64);
    u.uPull.value = step ? clamp((p - 0.05) / 0.57) : 0;
    u.uSize.value = 4.6 * stage.renderer.getPixelRatio() * clamp(0.0165 / stage.px, 0.6, 1.6);
    this.offsets.start(px, step ? 1 - part(p, 0, 0.12) : part(p, 0.24, 0.3));
    for (const q of this.sample) this.offsets.add(this.surface.point(q), swarm.at(q), 1.8, this.rust);
    this.offsets.end();
    const go = step ? 1 : part(p, 0.24, 0.94), center = this.surface.center.clone().lerp(v.answer, go).addScaledVector(v.up, DOT * px * go), seen = step ? 1 : part(p, 0.14, 0.24);
    this.put(ball, center, DOT, seen);
    this.put(halo, center, DOT + 3.5, seen);
    ball.renderOrder = 9;
    ball.material.depthTest = false;
    if (step) tags.show("mean", "the answer", center, { x: 66, alpha: part(p, 0.7, 0.85), kind: "orange" });
    else tags.show("mean", "center of the votes", center, { y: 34, alpha: part(p, 0.24, 0.32), kind: "orange" });
  }
  /** Steps 3 and 4: the tooth is cut open at the answer; snapping moves it to the surface. */
  gap(p, step) {
    const { tags } = this, v = this.example.voting, last = step === 3, open = last ? 1 : part(p, 0.16, 0.6), drawn = last ? 1 : part(p, 0.56, 0.7), ruler = last ? 1 - part(p, 0.06, 0.2) : part(p, 0.66, 0.8), snap = last ? part(p, 0.12, 0.42) : 0, rest = last ? part(p, 0.48, 0.84) : 0;
    this.tooth.shine = 0;
    this.gapCut.show(this.tooth, open, drawn);
    this.measure(v.answer, v.snap, this.gapCut.plane.normal, ruler);
    this.lay(this.ball, v.answer.clone().lerp(v.snap, snap), v.up);
    if (snap) this.lay(this.ghost, v.answer, v.up, 0.3 * snap);
    const { spot, ...side } = this.freest(this.sides(v.answer, v.snap), []);
    tags.show("gap", `${v.gap.toFixed(2)} mm`, spot, { ...side, alpha: ruler, kind: "orange big" });
    this.rest.path(v.rest).show(rest, rest);
    tags.show("left", `${v.left.toFixed(2)} mm`, v.snap.clone().lerp(v.mark, 0.5), { ...this.beside(v.snap.clone().add(v.up), v.snap), alpha: last ? part(p, 0.74, 0.86) : 0, kind: "blue big" });
  }

  /* ---------- Surface Design ---------- */
  /**
   * Step 1: the same tooth twice, cut open at the landmark. In the first picture the score falls with the
   * distance along the surface, in the second with the straight one, which passes through the wall.
   */
  score(p) {
    const { tags, stage, mark } = this, u = this.tooth.u, wall = this.openWall(), grow = part(p, 0.3, 0.7), go = part(p, 0.44, 0.78), told = part(p, 0.76, 0.84);
    this.wallCut.show(this.tooth, part(p, 0.08, 0.32), part(p, 0.26, 0.36));
    stage.even = 0.8 * part(p, 0, 0.3);
    u.uHeat.value = u.uExact.value = 1;
    stage.sides = side => {
      u.uThrough.value = side;
      u.uReveal.value = side ? 99 : 6 * grow;
      u.uBall.value = side ? 6 * grow : 99;
      this.skins.forEach((line, i) => line.show(i === side ? part(grow, 0, 0.1) : 0, grow));
      this.routes.forEach((line, i) => line.show(+(i === side), go));
    };
    stage.sides(0);
    this.flag.put(mark, this.up, Math.min(104, 2.4 / stage.unit));
    this.put(this.start, wall.inner, 7, part(p, 0.38, 0.48));
    const tight = stage.areas.pair.size < 330, { spot, ...side } = tight ? { spot: wall.inner, x: -12, y: 24 } : this.freest(this.sides(mark, wall.inner), []);
    tags.show("far", `${wall.far.toFixed(1)} mm`, wall.along[Math.round(wall.along.length * 0.75)], { x: tight ? -36 : -48, alpha: told, kind: "navy big" });
    tags.show("near", `${wall.near.toFixed(1)} mm`, spot, { ...side, alpha: told, kind: "navy big", twin: true });
    // the tip hangs below the tooth and points into it
    const { el, width, height, tail } = this.tip, into = vec(0, 0, 1), { x } = stage.project(into), left = Math.max(8, x - width / 2);
    el.style.setProperty("--tail", `${(x - left).toFixed(1)}px`);
    tags.show("tip", null, into, { x: left + width / 2 - x, y: tail - 4 + height / 2, alpha: part(p, 0.86, 0.94) });
  }
  /** The closest point of the inner face to the landmark, both ways to get there, and the edge of the cut in the colors of both scores. */
  openWall() {
    if (this.wall) return this.wall;
    const { surface: s, mark, out, k } = this, D = s.toMark[k], plane = new T.Plane().setFromNormalAndCoplanarPoint(vec(out.y, -out.x, 0), mark);
    this.wallCut.load(s, plane, D);
    const { parts } = this.wallCut;
    let inner, near = Infinity;
    for (const { a, b, outside } of parts) {
      if (outside) continue;
      const way = b.clone().sub(a), p = a.clone().addScaledVector(way, clamp(mark.clone().sub(a).dot(way) / way.lengthSq())), d = p.distanceTo(mark);
      if (d < near) [inner, near] = [p, d];
    }
    const { face, point } = s.nearest(inner), { path, faces } = s.descend(D, s.marks[k], face, point), inwards = inner.clone().sub(mark).normalize();
    const along = path.map((p, i) => p.clone().addScaledVector(s.smoothNormal(faces[i], p), 0.16)).reverse();
    [along, [mark, inner]].forEach((way, i) => this.routes[i].path(way));
    [c => c.values, c => [c.a, c.b].map(p => p.distanceTo(mark))].forEach((far, i) => {
      const lit = parts.map(c => ({ ...c, d: far(c) })).filter(c => Math.min(...c.d) < LIT).sort((a, b) => a.d[0] - b.d[0]);
      this.skins[i].load(lit.flatMap(c => [c.a, c.b]), lit.flatMap(c => c.d.map(d => this.tint(0.6 + 0.4 * clamp((score(d) / HEAT.top - 0.1) / 0.8)))));
    });
    return (this.wall = { inner, near, along, far: path.slice(1).reduce((sum, p, i) => sum + p.distanceTo(path[i]), 0), from: plane.normal.clone().addScaledVector(inwards, 0.3) });
  }
  /** Step 2: a rising cut-off leaves the vertex with the highest score. */
  cutOff(p) {
    const { tags, stage } = this, u = this.tooth.u, d = this.example.design, byHand = this.level !== undefined, before = byHand ? 0 : 1 - part(p, 0, 0.12);
    u.uHeat.value = 1;
    if (before) { // the two pictures of step 1 close and become one again
      this.openWall();
      this.wallCut.show(this.tooth, before, 0);
      u.uExact.value = before;
      stage.even = 0.8 * before;
      stage.sides = side => (u.uThrough.value = side);
    }
    u.uCut.value = Math.min(this.level ?? d.top * part(p, 0.2, 0.76), d.top * 0.9995);
    const one = byHand ? +(this.above(u.uCut.value) < 2) : part(p, 0.74, 0.82), left = byHand ? one : part(p, 0.85, 0.95);
    this.put(this.start, d.p0, 8, one);
    const beyond = this.beside(d.mark, d.p0), side = this.beside(d.mark, d.p0, beyond.x < 0 ? 3 : 1); // the free side of the line: below it, or left of the flag
    tags.show("start", "start", d.p0, { x: 0.75 * beyond.x, y: 0.75 * beyond.y, alpha: one, kind: "ink" });
    this.rest.path(d.before.path).show(left, left);
    tags.show("left", `${d.before.length.toFixed(2)} mm`, d.p0.clone().lerp(d.mark, 0.5), { ...side, alpha: left, kind: "blue big" });
  }
  /** What steps 3 to 6 share: the neighbourhood of the start vertex under the lens. */
  near(heat, wires, ring) {
    const { tooth, stage } = this, u = tooth.u, d = this.example.design;
    tooth.shine = 0;
    u.uHeat.value = 0.9 * heat;
    u.uSoft.value = 1;
    u.uDim.value = heat;
    u.uRing.value = ring > 0.01 ? ring : 0;
    this.wire.visible = wires > 0;
    this.wire.material.opacity = wires;
    this.facing = clamp(5 * d.n0.dot(stage.camera.position.clone().sub(d.p0).normalize())); // votes hide once the tooth is turned over
    this.flag.front = this.facing > 0.9;
  }
  dots(ring, alpha = 1) {
    const d = this.example.design, px = this.stage.unit;
    this.voters.start(alpha);
    d.voters.forEach((q, i) => {
      const size = 5.4 * Math.sqrt(q.weight / d.top) * (i === this.vote ? 1.7 : 1) * ease(clamp((1.13 * ring - q.from) / 0.12));
      if (size > 0) this.voters.add(q.point.clone().addScaledVector(d.n0, 0.004), q.turn, vec(1, 1, 1).multiplyScalar(size * px), this.tint(q.weight / d.top));
    });
    this.voters.end();
  }
  ballot(q, size, color = this.orange) {
    const d = this.example.design, px = this.stage.unit, at = d.p0.clone().add(q.vote);
    this.rims.add(at, d.turn, vec(1, 1, 1).multiplyScalar((size + 1.3) * px), this.white);
    this.votes.add(at, d.turn, vec(1, 1, 1).multiplyScalar(size * px), color);
    return at;
  }
  /** Step 3: the ring opens to 1 mm and every vertex inside sends a vote. */
  collect(p) {
    const { tags, stage } = this, d = this.example.design, reach = RADIUS * part(p, 0.08, 0.3), n = d.sent.length;
    const ring = { spot: d.p0.clone().addScaledVector(d.arrow.clone().normalize(), -0.55), x: 0, y: 20 }, label = ({ spot, x, y }) => { const at = stage.project(spot); return { x: at.x + x, y: at.y + y, w: 32, h: 12 }; };
    this.near(part(p, 0, 0.12), part(p, 0.02, 0.16), reach);
    this.dots(reach);
    this.radius.show(part(p, 0.24, 0.32));
    tags.show("ring", "1 mm", ring.spot, { y: ring.y, alpha: part(p, 0.26, 0.34), kind: "navy" });
    this.arrows.start(stage.unit, 0.8 * this.facing);
    this.rims.start(this.facing);
    this.votes.start(this.facing);
    d.sent.forEach((q, i) => {
      const begin = i < 3 ? 0.38 + 0.075 * i : 0.63 + (0.24 * (i - 3)) / n, send = part(p, begin, begin + 0.07);
      if (!send) return;
      this.arrows.add(q.point, q.point.clone().lerp(d.p0.clone().add(q.vote), send), 1.6, this.rust);
      if (send > 0.8) this.ballot(q, 4 * ease((send - 0.8) / 0.2));
    });
    [this.arrows, this.rims, this.votes].forEach(c => c.end());
    this.put(this.start, d.p0, 8);
    const { point, vote } = d.sent[0], end = d.p0.clone().add(d.arrow), one = this.freest(this.sides(point, d.p0.clone().add(vote), [0.25, 0.4, 0.55]), [d.p0, end, label(ring)]);
    tags.show("start", "start", d.p0, { ...this.freest([[-40, -14], [40, -14], [-40, 14], [40, 14]].map(([x, y]) => ({ spot: d.p0, x, y })), [end, label(one)]), kind: "ink" });
    tags.show("vote", "one vote", one.spot, { x: one.x, y: one.y, alpha: part(p, 0.42, 0.45) * (1 - part(p, 0.58, 0.64)), kind: "orange" });
    this.inspect();
  }
  /** Step 4: the votes are counted from the highest score down; the arrow is their running weighted average. */
  weigh(p) {
    const { tags, stage } = this, d = this.example.design, px = stage.unit, n = d.counted.length, done = part(p, 0.88, 0.98);
    const count = p < 0.42 ? 6 * clamp((p - 0.12) / 0.3) : 6 + (n - 6) * ease(clamp((p - 0.42) / 0.44)), whole = Math.min(n, Math.floor(count)), tip = d.tally[whole].clone().lerp(d.tally[Math.min(n, whole + 1)], ease(count - whole)).add(d.p0);
    this.near(1, 1, RADIUS);
    this.dots(9);
    this.arrows.start(px, 0.8 * this.facing * (1 - part(p, 0, 0.1)));
    if (p < 0.1) for (const q of d.voters) this.arrows.add(q.point, d.p0.clone().add(q.vote), 1.6, this.rust);
    this.strings.start(px, 0.75 * this.facing);
    this.rims.start(this.facing * (1 - 0.45 * done));
    this.votes.start(this.facing * (1 - 0.45 * done));
    d.counted.forEach((q, i) => {
      const share = q.weight / d.top, fresh = i < count ? 1 - clamp((count - i - 1) / 3) : 0, at = this.ballot(q, mix(4, 5.6 * share, part(p, 0, 0.1)) * (1 + 0.5 * fresh), i < count || p < 0.1 ? this.orange : this.pale);
      if (fresh && done < 1) this.strings.add(q.point, at, 3 * fresh * (1 - done), this.rust, true);
    });
    [this.arrows, this.strings, this.rims, this.votes].forEach(c => c.end());
    this.main.start(px, this.facing);
    if (count > 0.02) this.main.add(d.p0, tip, 4.6, this.rust);
    this.main.end();
    this.put(this.start, d.p0, 8);
    const end = d.p0.clone().add(d.arrow), { spot: middle, ...side } = this.freest(this.sides(d.p0, end, [0.45]), [end]), beyond = this.beside(end, d.p0);
    tags.show("start", "start", d.p0, { x: 0.72 * beyond.x, y: 0.8 * beyond.y, kind: "ink" });
    tags.show("count", `${whole} of ${n} votes`, middle, { x: 1.3 * side.x, y: side.y, alpha: part(p, 0.12, 0.16) * (1 - done), kind: "orange" });
    tags.show("mean", `${d.arrow.length().toFixed(2)} mm`, middle, { ...side, alpha: done, kind: "orange big" });
    this.inspect();
  }
  /** The vote under the pointer. */
  inspect() {
    const d = this.example.design, q = d.voters[this.vote];
    if (!q) return;
    this.main.start(this.stage.unit, 1);
    this.main.add(q.point, d.p0.clone().add(q.vote), 3.4, this.rust);
    this.main.end();
    this.tags.show("inspect", `score ${q.weight.toFixed(2)}`, q.point, { y: 26, kind: "navy" });
  }
  /** A cross over a marble that is in the wrong place, drawn stroke by stroke. */
  crossOut(at, drawn, alpha) {
    const { stage } = this, [right, up] = [0, 1].map(i => vec(0, 0, 0).setFromMatrixColumn(stage.camera.matrixWorld, i).multiplyScalar(1.05 * BIG * stage.unit));
    const strokes = [-1, 1].flatMap((side, i) => {
      const from = at.clone().addScaledVector(right, side).add(up), to = at.clone().addScaledVector(right, -side).sub(up);
      return [from, from.clone().lerp(to, ease(clamp(2 * drawn - i)))];
    });
    for (const line of [this.crossEdge, this.cross]) line.load(strokes).show(drawn > 0 ? alpha : 0, drawn > 0.5 ? 1 : 0.5);
  }
  /** Step 5: the arrow is flat, the tooth is not. A marble that flies along it ends off the tooth; one that rolls covers the same length on the surface. */
  roll(p) {
    const { tags, stage, surface } = this, d = this.example.design, px = stage.unit, tip = d.p0.clone().add(d.arrow), roll = clamp((p - 0.56) / 0.34), gone = part(p, 0.54, 0.66);
    this.near(1, 1, RADIUS);
    this.rollCut.show(this.tooth, part(p, 0.05, 0.28), part(p, 0.24, 0.32));
    this.dots(9, 1 - part(p, 0, 0.08));
    this.main.start(px, 1 - 0.5 * gone);
    this.main.add(d.p0, tip, 4.6, this.rust);
    this.main.end();
    const flown = d.p0.clone().lerp(tip, part(p, 0.28, 0.38)), [a, b] = [tip, d.answer].map(q => stage.project(q)), clash = gone * (1 - clamp(((Math.hypot(a.x - b.x, a.y - b.y) * stage.px) / (BIG * px) - 0.8) / 0.6)); // too close to the rolled one to show both
    this.lay(this.gray, flown, d.n0, part(p, 0.26, 0.3) * (1 - clash), BIG);
    this.crossOut(flown.clone().addScaledVector(d.n0, BIG * px), clamp((p - 0.44) / 0.1), 1 - clash);
    this.measure(tip, d.below, this.rollCut.plane.normal, part(p, 0.42, 0.48));
    const outwards = this.beside(d.p0, d.p0.clone().add(d.n0)), onwards = this.beside(d.p0, d.p0.clone().add(d.arrow)), above = (out, on) => ({ spot: tip, x: out * outwards.x + on * onwards.x, y: out * outwards.y + on * onwards.y });
    tags.show("lift", `${d.lift.toFixed(2)} mm off`, tip, { ...this.freest([above(1.7, 0), above(1.3, 1.2), above(1.3, -1.2)], []), alpha: part(p, 0.44, 0.5), kind: "orange big" });
    const r = BIG * px;
    if (!this.rollTrack || (Math.abs(this.rollTrack.radius / r - 1) > 0.02 && !stage.flight)) this.rollTrack = new Track(surface, d.roll, r);
    this.rollTrack.put(this.ball, ease(roll));
    this.ball.visible = p > 0.5;
    this.ball.renderOrder = 9;
    Object.assign(this.ball.material, { opacity: part(p, 0.5, 0.55), depthTest: false });
    tags.show("same", `${d.arrow.length().toFixed(2)} mm`, d.p0.clone().lerp(d.answer, 0.6), { x: -outwards.x, y: -outwards.y, alpha: part(p, 0.9, 0.98), kind: "orange big" });
    this.way.show(roll > 0, ease(roll));
    this.put(this.start, d.p0, 7);
    tags.show("start", "start", d.p0, { x: -0.72 * outwards.x, y: -0.85 * outwards.y, kind: "ink" });
  }
  /** Step 6: the answer is stored as a triangle and three weights. */
  store(p) {
    const { tags, stage, surface } = this, d = this.example.design, seen = part(p, 0.3, 0.46), left = part(p, 0.7, 0.9), middle = stage.project(d.answer);
    this.near(1 - part(p, 0.05, 0.3), 1, 0);
    this.rollCut.show(this.tooth, 1 - part(p, 0, 0.26), 1 - part(p, 0, 0.06));
    this.lay(this.ball, d.answer, surface.smoothNormal(d.face, d.answer), 1, mix(BIG, 7, part(p, 0.2, 0.4)));
    this.way.show(1 - part(p, 0, 0.12));
    this.triangle.show(seen);
    this.shares.show(seen * 0.8);
    const shares = d.corners.map((c, i) => {
      const q = stage.project(c), far = Math.hypot(q.x - middle.x, q.y - middle.y) || 1, x = (26 * (q.x - middle.x)) / far, y = (20 * (q.y - middle.y)) / far;
      tags.show("share" + i, d.bary[i].toFixed(2), c, { x, y, alpha: part(p, 0.42, 0.58), kind: "orange" });
      return { x: q.x + x, y: q.y + y, w: 19, h: 11 };
    });
    this.rest.path(d.rest).show(left, left);
    const { spot, ...side } = this.freest(this.sides(d.answer, d.mark, [0.35, 0.5, 0.65, 0.8, 0.95]), [...d.corners, ...shares]);
    tags.show("left", `${d.error.toFixed(2)} mm`, spot, { ...side, alpha: left, kind: "blue big" });
  }
}
