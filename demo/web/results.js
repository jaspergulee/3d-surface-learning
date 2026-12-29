// The Results tab: one answer for each of the nine landmarks, exactly as far from it as a method is on average,
// and a ruler on which the nine distances become their average.

const TURN = [8, 3, 4, 1, 5, 2, 6, 7, 0]; // the landmarks (0-8) in the order in which the camera passes them, once around the tooth
const ALL = TURN.length, TOGETHER = ALL + 1; // the steps after the nine: a look at all of them, and all of them at once
// what happens while it is a landmark's turn, as shares of that time (TOUR in main.js has the seconds)
const WHEN = {
  turn: 0.28, // the tooth has turned
  heat: [0.19, 0.35], // the scores spread
  lens: 0.36, // the lens opens
  pick: [0.38, 0.57], // the scores shrink to the highest one
  start: [0.555, 0.6], // a ring marks its vertex
  arrow: [0.63, 0.7],
  ball: [0.66, 0.7], // the marble appears
  roll: [0.7, 0.83],
  disc: [0.83, 0.88], // the average error as a circle around the landmark
  told: [0.85, 0.92], // the distance in mm
  ruler: [0.88, 1], // it is carried to the ruler
};

class Results {
  constructor(demo, svg) {
    const { stage, surface: s } = demo, { scene } = stage;
    Object.assign(this, { demo, stage, surface: s, tally: new Tally(svg), discs: new Array(9).fill(0), near: false, over: -1 });
    this.arrows = new Arrows(9);
    scene.add(this.arrows.group);
    this.places = s.marks.map((v, k) => {
      const mark = s.point(v), up = s.normal(v), eye = vec(mark.x, mark.y, 0).normalize().add(vec(0, 0, k < 4 ? 0.3 : 1.05)).normalize();
      const line = (color, width) => new Lines(color, width, { front: false }), own = { ball: demo.ball.clone(), gray: demo.gray.clone(), start: ring("#fff", "#1f2a33", 0.3), way: line(ORANGE, 5), rest: line(BLUE, 3.6), drop: line(RUST, 2.4) };
      for (const part of Object.values(own)) scene.add(part.mesh ?? part);
      own.way.mesh.userData.wide = own.rest.mesh.userData.wide = true;
      own.start.material.depthTest = true; // the marble covers it
      own.start.renderOrder = 5.5;
      const place = { k, mark, up, eye, ...own };
      for (const ball of [own.ball, own.gray]) ball.userData = { wide: true, fit: (px, scale, small) => ball.visible && this.seat(ball, place, px * scale * (small ? 1 : this.grown)) };
      return place;
    });
    this.nearest = Float32Array.from({ length: s.n }, (_, v) => Math.min(...s.toMark.map(D => D[v])));
  }

  /** Take over the averages of one row of the chart: { each, mean, gap }. The discs of the row before shrink away first. */
  load(row, method) {
    this.before = [...this.discs];
    Object.assign(this, { row, method, answers: [], lit: null });
    this.tally.load(row, method === "design");
  }
  /** The simulated answer for landmark k, and its lines on the tooth. */
  answer(k) {
    if (this.answers[k]) return this.answers[k];
    const { surface: s, method, row, places } = this, place = places[k], a = (this.answers[k] = method === "design" ? rollTo(s, k, place.eye, row.each[k]) : floatAt(s, k, place.eye, row.each[k], method === "voting" ? row.gap : RESULTS.pointnet.voting.gap, method === "snapped"));
    const above = ({ path, faces }, by) => path.map((p, i) => p.clone().addScaledVector(s.smoothNormal(faces[Math.min(i, faces.length - 1)], p), by));
    if (a.roll) place.way.path(above(a.roll, 0.012));
    place.rest.path(above(s.descend(s.toMark[k], s.marks[k], a.face, a.ground), 0.02));
    place.drop.load([a.ground, a.high ?? a.ground]);
    return a;
  }

  /** A marble touches the surface at one point; its size on the screen stays the same. */
  seat(ball, { touch, lean, size }, px) {
    ball.position.copy(touch).addScaledVector(lean, size * px);
    ball.scale.setScalar(size * px);
  }
  /** The whole tooth, turned so that the landmark faces the viewer, with a lens over it once `near` is set. */
  view(step) {
    const aim = vec(0, 0, 3.6), span = 12.2;
    if (step >= ALL) return { aim, from: vec(0.62, 0.42, 0.85), span };
    const { k, mark, eye } = this.places[TURN[step]], a = this.answer(k);
    if (!this.near) return { aim, from: eye, span };
    return { aim: mark.clone().multiplyScalar(0.5).addScaledVector(a.p0, 0.3).addScaledVector(a.ground, 0.2), from: eye, span: 2.2, lens: true, over: span };
  }

  clear() {
    for (const m of this.places) {
      m.ball.visible = m.gray.visible = m.start.visible = false;
      for (const line of [m.way, m.rest, m.drop]) line.show(0);
    }
    this.arrows.start(1);
    this.arrows.end();
    this.tally.svg.style.opacity = 0;
  }

  /** Scores spread around the landmark, shrink to the highest one, and fade. */
  light(k, q) {
    const { demo, surface: s } = this, { tooth } = demo, { u } = tooth, key = k ?? "all";
    if (this.lit !== key) {
      const fields = (k === undefined ? TURN : [k]).map(i => this.answer(i).heat);
      tooth.set("heat", fields.length > 1 ? Float32Array.from({ length: s.n }, (_, v) => Math.max(...fields.map(h => h[v]))) : fields[0]);
      demo.measureFrom(k === undefined ? this.nearest : s.toMark[k]);
      this.lit = key;
    }
    u.uTop.value = 1;
    u.uHeat.value = 1 - part(q, ...WHEN.arrow);
    u.uReveal.value = 6 * part(q, ...WHEN.heat);
    u.uCut.value = q > WHEN.pick[0] ? mix(0.06, 0.9995, part(q, ...WHEN.pick)) : 0; // from where the score is too low to be seen
  }

  /** The distance under the lens: beside the disc with this radius in px, or as far out as the lens allows. */
  tellOne(m, a, ball, far, alpha) {
    const { stage, demo } = this, { mark } = m, { lens } = stage.state, home = stage.project(mark), size = demo.tags.half("each", { w: 42, h: 15 }), { w, h } = size, r = ball.scale.x / stage.px, scale = this.scale ??= stage.host.querySelector(".scale");
    const places = [1, 0.9, 0.8, 0.7, 0.6].flatMap(near => Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12).map(t => ({ spot: mark, x: near * Math.cos(t) * (far + w + 5), y: near * Math.sin(t) * (far + h + 5) })));
    const inside = lens ? places.filter(({ x, y }) => Math.hypot(Math.abs(home.x + x - lens.x) + w, Math.abs(home.y + y - lens.y) + h) < lens.r - 4) : [], others = [{ ...stage.project(ball.position), w: r, h: r }, a.p0, a.p0.clone().lerp(a.ground, 0.5)];
    if (lens) others.push({ x: lens.x, y: lens.y + lens.r - 14 - scale.offsetHeight / 2, w: scale.offsetWidth / 2, h: scale.offsetHeight / 2 });
    const { spot, x, y } = demo.freest(inside.length ? inside : places, others, size);
    demo.tags.show("each", this.row.each[m.k].toFixed(2) + " mm", spot, { x, y, alpha, kind: "blue big" });
  }
  /** The distances of all nine on the whole tooth, each on the side of its landmark that is away from its marble, or where it has room. */
  tellAll(seen, alpha) {
    const { stage, demo, row } = this, { tags } = demo, taken = seen.map(({ ball }) => ({ ...stage.project(ball.position), w: ball.scale.x / stage.px, h: ball.scale.x / stage.px }));
    for (const { m, a } of seen) {
      const { k, mark } = m, error = row.each[k].toFixed(2), far = row.each[k] / stage.px, home = stage.project(mark), at = stage.project(a.ground), away = Math.atan2(home.y - at.y, home.x - at.x), size = tags.half("each" + (k === this.over ? (k + 1) % 9 : k), { w: 22, h: 12 }), { w, h } = size;
      const place = demo.freest([0, 1, -1, 2, -2, 3, -3].map(i => away + (i * Math.PI) / 5).map(t => ({ spot: mark, x: Math.cos(t) * (far + w + 6), y: Math.sin(t) * (0.8 * far + h + 6), t })), taken, { ...size, flagged: false, enough: 3 });
      taken.push({ x: home.x + place.x, y: home.y + place.y, w, h });
      if (k !== this.over) tags.show("each" + k, error, mark, { x: place.x, y: place.y, alpha, kind: "blue" });
      else { // under the pointer it also says which landmark it is
        const wide = tags.half("over", { w: 84, h: 14 }).w, x = Math.cos(place.t) * (far + wide + 6);
        tags.show("over", `landmark ${k + 1}: ${error} mm`, mark, { x: clamp(home.x + x, wide + 6, stage.width - wide - 6) - home.x, y: place.y, alpha, kind: "blue" });
      }
    }
  }

  pose(step, p) {
    const { demo, stage, arrows, row, places } = this, { tooth } = demo, design = this.method === "design", tour = step < ALL, { lens } = stage.state, from = stage.camera.position.clone().sub(stage.controls.target).normalize();
    this.grown = lens ? mix(1, BIG / DOT, part(lens.r / stage.areas.lens.r, 0.3, 1)) : 1; // marbles are bigger under the lens
    const px = stage.unit, r = DOT * px * this.grown, all = clamp(mix(WHEN.heat[0], 1, p / 0.72)), progress = k => (step === TOGETHER ? all : TURN.indexOf(k) < step ? 1 : TURN.indexOf(k) === step ? p : 0);
    if (design && step !== ALL) this.light(tour ? TURN[step] : undefined, tour ? p : all);
    demo.flag.root.visible = tour;
    demo.flag.put(demo.mark, demo.up, 118 * part(p, 0, 0.09));
    arrows.start(px);
    const dots = [], inView = [];
    for (const m of places) {
      const { k } = m, q = progress(k), now = tour && k === TURN[step];
      this.discs[k] = row.each[k] * part(q, ...WHEN.disc) + this.before[k] * (1 - part(q, WHEN.heat[0], WHEN.heat[0] + 0.06));
      if (!q) continue;
      const a = this.answer(k), seen = m.up.dot(from) > 0.15, ball = design ? m.ball : m.gray;
      if (design) {
        const picked = part(q, ...WHEN.start), size = mix(20, 8, picked);
        demo.put(m.start, a.p0.clone().addScaledVector(a.n0, size * px), size, picked * (1 - part(q, ...WHEN.disc)));
        const grown = part(q, ...WHEN.arrow), wide = 4.4 * (1 - part(q, WHEN.roll[1] - 0.05, WHEN.roll[1]));
        if (grown > 0.02 && wide > 0.05) arrows.add(a.p0.clone().addScaledVector(a.n0, 0.05), a.p0.clone().addScaledVector(a.n0, 0.05).addScaledVector(a.arrow, grown), wide, demo.rust);
        const roll = clamp((q - WHEN.roll[0]) / (WHEN.roll[1] - WHEN.roll[0]));
        if (!a.track || (Math.abs(a.track.radius / r - 1) > 0.02 && !stage.flight)) a.track = new Track(this.surface, a.roll, r);
        if (q > WHEN.ball[0]) {
          a.track.put(ball, ease(roll));
          const { at, center } = a.track.spot(ease(roll));
          Object.assign(m, { touch: at, lean: roll === 1 ? a.up : center.sub(at).divideScalar(r), size: DOT * part(q, ...WHEN.ball) });
          ball.visible = true;
          this.seat(ball, m, px * this.grown);
          m.way.show(0.95, ease(roll));
        }
      } else {
        const down = a.snaps ? 0.54 : 0.7, fall = 1 - (1 - clamp((q - 0.2) / (down - 0.2))) ** 2, snap = a.snaps ? part(q, 0.66, 0.8) : 0;
        Object.assign(m, { touch: a.ground.clone().addScaledVector(a.up, a.gap * (1 - snap) + 1.2 * (1 - fall)), lean: a.up, size: DOT * part(q, 0.2, 0.3) });
        ball.visible = true;
        this.seat(ball, m, px * this.grown);
        m.drop.show(part(q, down - 0.02, down + 0.06) * (1 - snap));
      }
      const told = part(q, ...WHEN.told);
      m.rest.show(told);
      if (now && told) this.tellOne(m, a, ball, row.each[k] / stage.px, told);
      if (seen) inView.push({ m, a, ball });
      dots.push({ k, from: { ...stage.project(ball.position), r: r / stage.px }, share: part(q, ...WHEN.ruler) });
    }
    arrows.end();
    const told = step === ALL ? part(p, 0.4, 0.55) : part(all, ...WHEN.told);
    if (!tour && told) this.tellAll(inView, told);
    tooth.u.uDiscs.value = 1;
    tooth.u.uDisc.value = this.discs;
    this.tally.show(dots, tour ? 0 : step === ALL ? part(p, 0.5, 0.78) : part(p, 0.76, 0.9));
    const q = tour ? p : all, now = tour || p < 0.76, phase = design && now && step !== ALL ? [WHEN.heat[0], WHEN.pick[0], WHEN.arrow[0], WHEN.roll[0], WHEN.told[1]].findLastIndex(t => q >= t) : undefined;
    this.tally.say({ k: tour ? TURN[step] : undefined, phase, now, done: step === ALL ? part(p, 0.76, 0.86) : tour ? 0 : part(p, 0.88, 0.96) });
  }
}

/** A ruler with the flag at zero: the distances land on it one by one and come together at their average. */
class Tally {
  constructor(svg) {
    this.svg = svg;
    const add = (name, attributes) => Object.entries(attributes).reduce((e, [k, v]) => (e.setAttribute(k, v), e), svg.appendChild(document.createElementNS(svg.namespaceURI, name)));
    this.ruler = add("path", { class: "ruler" });
    this.flag = add("path", { class: "flag" });
    this.stay = TURN.map(() => add("circle", { class: "marble" })); // what stays when they have come together
    this.dots = TURN.map(() => add("circle", { class: "marble" }));
    this.all = add("circle", { class: "marble" });
    this.words = [...svg.querySelectorAll("text")]; // the average and the gap; the landmark or all nine, and what happens there
    this.half = add("text", { class: "half" });
    this.half.textContent = "0.5 mm";
  }
  /** Center the ruler and its words, with room for a button before them, on x; y is the line. Returns where the button goes. */
  layout({ x, y, wide, button, small }) {
    const words = this.words[0].getComputedTextLength(), rest = button + (small ? 12 : 20) + (small ? 12 : 20) + words, long = clamp(wide - rest, 100, 1.15 * words), left = x - (long + rest) / 2 + rest - words - (small ? 12 : 20);
    Object.assign(this, { left, y, mm: long / 0.6, r: small ? 4 : 5.6, big: small ? 8 : 11 });
    this.ruler.setAttribute("d", `M${left} ${y}h${long}` + Array.from({ length: 7 }, (_, i) => `M${left + (i * long) / 6} ${y}v${i % 5 ? 5 : 9}`).join(""));
    const f = small ? 0.8 : 1.1;
    this.flag.setAttribute("d", `M${left} ${y}v${-30 * f}l${14 * f} ${5.5 * f}l${-14 * f} ${5.5 * f}`);
    this.words.forEach(t => (t.setAttribute("x", left + long + (small ? 12 : 20)), t.setAttribute("y", y - (small ? 12 : 13) + (t.matches(".big") ? 0 : small ? 17 : 21))));
    this.half.setAttribute("x", left + (long * 5) / 6);
    this.half.setAttribute("y", y + (small ? 19 : 22));
    if (this.row) this.load(this.row, this.design);
    return { x: x - (long + rest) / 2, y: y - (small ? 9 : 10) };
  }
  load(row, design) {
    Object.assign(this, { row, design });
    const gray = design ? "marble" : "marble gray";
    for (const c of [...this.stay, ...this.dots, this.all]) c.setAttribute("class", gray);
    // a marble that finds its place taken lies on top of the others
    const lain = [];
    this.places = [];
    for (const k of TURN) {
      const x = this.left + row.each[k] * this.mm;
      let level = 0;
      while (lain.some(p => p.level === level && Math.abs(p.x - x) < 1.9 * this.r)) level++;
      lain.push({ x, level });
      this.places[k] = { x, y: this.y - (2 * level + 1) * this.r };
    }
    this.words[0].querySelector("tspan").textContent = row.mean.toFixed(3);
    this.words[1].querySelector("tspan").textContent = row.gap ? row.gap.toFixed(2) : "0";
  }
  /** Marbles on their way from the tooth (share 0) to the ruler (1), then on their way to the average. */
  show(dots, merged) {
    const put = (c, x, y, r) => Object.entries({ cx: x, cy: y, r }).forEach(([name, v]) => c.setAttribute(name, v.toFixed(1)));
    this.svg.style.opacity = 1;
    const middle = { x: this.left + this.row.mean * this.mm, y: this.y - this.big };
    this.dots.forEach((c, k) => {
      const d = dots.find(d => d.k === k), t = d?.share ?? 0;
      c.style.opacity = t && merged < 1 ? Math.min(1, 6 * t) : 0;
      if (!t) return;
      const to = this.places[k], x = mix(d.from.x, to.x, t), y = mix(d.from.y, to.y, t) - 60 * 4 * t * (1 - t), r = mix(d.from.r, this.r, t);
      put(c, mix(x, middle.x, merged), mix(y, middle.y, merged), r);
      put(this.stay[k], to.x, to.y, this.r);
    });
    this.all.style.opacity = merged > 0.02 ? 1 : 0;
    for (const c of this.stay) c.style.opacity = merged ? 0.35 : 0;
    put(this.all, middle.x, middle.y, this.big * part(merged, 0.5, 1));
  }
  /** Beside the ruler: which landmark it is and what happens there, and in the end the average. */
  say({ k, phase, now, done }) {
    const [mean, gap, one, all, phases] = this.words;
    mean.style.opacity = gap.style.opacity = done;
    one.style.opacity = +(now && k !== undefined);
    all.style.opacity = +(now && k === undefined);
    phases.style.opacity = +(phase !== undefined);
    if (k !== undefined) one.querySelector("tspan").textContent = k + 1;
    [...phases.children].forEach((t, i) => t.classList.toggle("on", i === phase));
  }
}
