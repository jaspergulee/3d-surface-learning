// Tabs, steps, playback and the marble on the first screen.

const $ = (q, root = document) => root.querySelector(q), $$ = (q, root = document) => [...root.querySelectorAll(q)];
const TABS = ["overview", "voting", "design", "results"];
const SECONDS = { voting: [5.4, 3, 4.6, 4], design: [7.4, 4.9, 6.6, 5.4, 6.4, 3.2] }; // length of each step's animation
const PACE = 0.12, REST = 0.5; // before the next step comes: seconds for every word of the text, and a pause
const DESIGN_EXTRA = 1.5; // seconds added to every step of the Surface Design tab only
const TOUR = { // seconds on Results
  first: 4.8, // the first landmark
  next: 2.7, // each of the others
  end: 2.6, // the look at all nine
  together: 5, // after a click on a row: all nine at once with Surface Design
  gray: 3.4, // the same with offset voting
};
const FIRST = 8; // landmark of the first screen (0-8); the examples of the demo tabs are listed in predict.js
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** The words of a tab. They need no 3D and are there from the start. */
function showTab(tab) {
  document.body.dataset.tab = tab;
  for (const t of TABS) {
    const on = t === tab, b = $(`#tab-${t}`);
    $("#" + t).hidden = !on;
    b.setAttribute("aria-selected", on);
    b.tabIndex = on ? 0 : -1;
  }
  const player = $(".player");
  player.hidden = tab === "overview" || (tab === "results" && calm.matches);
  if (tab in SECONDS && player.previousElementSibling !== $(".steps", $("#" + tab))) $(".steps", $("#" + tab)).after(player);
  if (tab === "results" && player.parentNode.id !== "stage") $("#stage").append(player); // only its middle button is shown there
  const b = $(`#tab-${tab}`);
  $(".here").style.transform = `translateX(${b.offsetLeft + b.offsetWidth / 2}px) translateY(8px) rotate(${b.offsetLeft * 4}deg)`;
}
const linked = () => TABS.find(t => "#" + t === location.hash); // page.html#design opens that tab

class App {
  constructor() {
    this.stage = new Stage($("#stage"));
    this.surface = new Surface(TOOTH);
    this.demo = new Demo(this.stage, this.surface);
    Object.assign(this, { tab: "overview", step: 0, clock: 0, playing: false, roll: null, hint: 0, still: 0 });
    this.demo.tags.adopt("tip", $("#tip"));
    this.demo.results = new Results(this.demo, $("#tally"));
    this.chart();
    this.wire();
    this.layout();
    this.open(linked() ?? "overview", 0);
    this.stage.prepare().then(() => {
      this.welcome();
      const loop = now => {
        this.frame(now);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      const { host } = this.stage;
      host.classList.remove("wait");
      host.removeAttribute("aria-busy");
      this.ready = true;
    });
  }

  /* ---------- layout ---------- */
  layout() {
    const { host } = this.stage, w = host.clientWidth, h = host.clientHeight, stacked = getComputedStyle(host).position === "sticky"; // see style.css
    const left = stacked ? 8 : $("main").offsetWidth + 14, right = w - (stacked ? 8 : 28), top = stacked ? 8 : $("header").getBoundingClientRect().bottom + 9, bottom = stacked ? h - 8 : $("footer").getBoundingClientRect().top - 8;
    const wide = right - left, high = bottom - top, r = Math.min(high, wide - Math.max(stacked ? 0 : 64, wide * (stacked ? 0.1 : 0.15))) / 2 - 3, lens = { x: left + r + 3 + Math.max(0, wide - 2 * r - 220) * 0.4, y: bottom - r - 3 - (high / 2 - r - 3) * (stacked ? 0 : 1), r };
    const strip = this.tab === "results" ? parseFloat(getComputedStyle(document.body).getPropertyValue("--strip")) : 0; // on Results the ruler lies above the tooth
    let small = 280, corner; // the whole tooth takes what the lens leaves free in the upper right
    do corner = { x: right - small / 2, y: top + (stacked ? 8 : 14) + small / 2, size: (small -= 4) };
    while (small > 60 && Math.hypot(corner.x - lens.x, corner.y - lens.y) < r + small * 0.5 + (stacked ? 2 : 16));
    // a pair, with its names above and the tip below; the tooth reaches 0.45 of its size up and 0.26 down to where the tip points
    const full = { left, right, top: top + strip, bottom, x: left + wide / 2, y: top + (high + strip) / 2, size: Math.min(wide, high - strip) }, names = $(".pair"), above = names.offsetHeight, tip = $("#tip"), tail = parseFloat(getComputedStyle(tip, "::before").height), below = tail + tip.offsetHeight;
    const size = Math.min(wide / 2, (high - above - below) / 0.71), pair = { x: left + wide / 4, y: top + (high + 0.19 * size + above - below) / 2, size, apart: wide / 2 };
    const button = stacked ? 34 : 42, spot = this.demo.results.tally.layout({ x: full.x, y: top + strip - (stacked ? 22 : 27), wide: stacked ? w - 2 * parseFloat(getComputedStyle($("main")).paddingLeft) : wide, button, small: stacked });
    Object.assign($(".player").style, strip ? { left: spot.x + "px", top: spot.y - button / 2 + "px" } : { left: "", top: "" });
    this.demo.tip = { el: tip, width: tip.offsetWidth, height: tip.offsetHeight, tail };
    if (strip) lens.r = Math.max(0.31 * full.size, Math.min(96, full.size / 2));
    this.stage.resize({ full, lens, corner, pair });
    Object.assign(names.style, { left: left + "px", width: wide + "px", top: pair.y - 0.45 * size - above + "px" });
    Object.assign($("#hint").style, { left: (stacked ? Math.max(8, full.x - 0.55 * full.size) : full.x - 0.5 * full.size) + "px", top: (stacked ? 8 : full.y - 0.47 * full.size) + "px" });
    const list = $(".steps", $("#" + this.tab)), tall = e => e.getBoundingClientRect().height;
    if (list) { // as tall as its longest step, so that the buttons below stay in place
      list.style.minHeight = "";
      list.style.minHeight = tall(list) - $$(".more", list).reduce((sum, e) => sum + tall(e), 0) + Math.max(...$$(".more > div", list).map(e => e.scrollHeight)) + "px";
    }
    this.stage.controls.enableZoom = !stacked;
    this.stage.renderer.domElement.style.touchAction = stacked ? "pan-y" : "none";
    showTab(this.tab);
  }

  /* ---------- tabs and steps ---------- */
  /** Every tab opens with its own first example, whatever was shown before. */
  open(tab, ms = 1300) {
    this.tab = tab;
    this.hover(-1);
    showTab(tab); // first, because the layout measures the open panel
    history.replaceState(null, "", tab === "overview" ? location.pathname + location.search : "#" + tab);
    this.load(0);
    this.layout();
    if (tab === "results") {
      this.demo.results.discs.fill(0);
      this.pick(["diffusionnet", "design"]);
    }
    this.playing = !calm.matches;
    this.go(tab === "results" && calm.matches ? ALL : 0, ms);
    if (this.ready) this.welcome(ms);
  }
  go(step, ms = 1300) {
    this.step = step;
    this.clock = calm.matches ? 1e3 : 0;
    this.demo.level = undefined;
    this.demo.vote = -1;
    this.stage.host.classList.toggle("two", this.tab === "design" && !step);
    if (this.tab in SECONDS) {
      const items = $$(".steps li", $("#" + this.tab));
      items.forEach((li, i) => {
        li.classList.toggle("on", i === step);
        li.style.setProperty("--done", i < step ? 1 : 0);
        $("button", li).setAttribute("aria-expanded", i === step);
      });
      const words = $("p", items[step]).textContent.split(/\s+/).length;
      this.length = Math.max(this.seconds + 1.4, 0.6 * this.seconds + PACE * words + REST) + (this.tab === "design" ? DESIGN_EXTRA : 0); // one watches and reads partly at the same time
      $(".back").disabled = step === 0;
      $(".next").disabled = step === items.length - 1;
    }
    if (this.tab === "results") {
      this.length = this.seconds;
      this.demo.results.near = false;
      if (step < ALL) {
        this.demo.choose(TURN[step]);
        ms = Math.min(ms, 1000 * WHEN.turn * this.seconds);
      }
    }
    this.look(calm.matches ? 0 : ms);
    this.state();
    this.pose();
    this.hints();
  }
  look(ms) {
    this.stage.fly(this.demo.view(this.tab, this.step), ms);
  }
  state() {
    $(".player").classList.toggle("still", !this.playing);
    $(".play").setAttribute("aria-label", this.playing ? "Pause" : "Play");
  }
  /** Length of the animation of this step. */
  get seconds() {
    if (this.tab !== "results") return SECONDS[this.tab][this.step];
    if (this.step === TOGETHER) return this.demo.results.method === "design" ? TOUR.together : TOUR.gray;
    return this.step === ALL ? TOUR.end : this.step ? TOUR.next : TOUR.first;
  }
  get timed() {
    return this.tab !== "overview";
  }
  get last() {
    return this.tab === "results" ? this.step >= ALL : this.step === SECONDS[this.tab].length - 1;
  }
  pose() {
    const p = this.timed ? clamp(this.clock / this.seconds) : 1, near = this.tab === "results" && this.step < ALL && p > WHEN.lens;
    if (near !== this.demo.results.near) {
      this.demo.results.near = near;
      this.look(this.playing ? 150 * this.seconds : 0);
    }
    this.demo.pose(this.tab, this.step, p);
    if (this.tab in SECONDS) {
      $$(".steps li", $("#" + this.tab))[this.step].style.setProperty("--done", clamp(this.clock / this.length).toFixed(3));
      if (this.tab === "design" && this.step === 1) this.gauge();
    }
    if (this.tab === "overview") this.poseRoll();
  }
  gauge() {
    const u = this.demo.tooth.u, cut = u.uCut.value, input = $(".level input"), n = this.demo.above(cut);
    if (document.activeElement !== input || this.demo.level === undefined) input.value = (1000 * cut) / u.uTop.value;
    $(".level output").textContent = `cut-off ${cut.toFixed(2)}: ${n.toLocaleString("en")} ${n === 1 ? "vertex" : "vertices"}`;
  }

  /* ---------- examples ---------- */
  load(i) {
    const [k, seed] = (EXAMPLES[this.tab] ?? [[FIRST]])[i];
    this.shown = i;
    this.roll = null;
    this.demo.choose(k, this.tab, seed);
    this.showExample();
  }
  showExample({ voting: v, design: d } = this.demo.example) {
    const mm = x => x.toFixed(2) + " mm", live = {};
    if (v) Object.assign(live, { gap: mm(v.gap), side: v.outward ? "off the tooth" : "inside the tooth", left: mm(v.left) });
    if (d) Object.assign(live, { before: mm(d.before.length), count: d.voters.length, lift: mm(d.lift), error: mm(d.error) });
    for (const e of $$("[data-live]")) e.textContent = live[e.dataset.live] ?? "";
  }
  another() {
    this.load((this.shown + 1) % EXAMPLES[this.tab].length);
    this.playing = !calm.matches;
    this.go(0);
  }
  landmark(k) {
    this.demo.choose(k);
    this.look(calm.matches ? 0 : 1100);
    this.roll = null;
    this.pose();
  }

  /* ---------- the marble on the first screen ---------- */
  rollFrom(face, point) {
    const { surface: s, demo } = this, k = demo.k, way = s.descend(s.toMark[k], s.marks[k], face, point), track = new Track(s, way, MARBLE);
    this.roll = { track, t0: performance.now(), ms: calm.matches ? 1 : 500 + track.length * 260 };
    demo.setTrail(track, 0.075);
  }
  poseRoll() {
    const r = this.roll, { demo } = this;
    demo.ball.visible = true;
    if (!r) {
      demo.ball.position.copy(demo.mark).addScaledVector(demo.up, MARBLE);
      demo.ball.scale.setScalar(MARBLE);
      return;
    }
    const f = clamp((performance.now() - r.t0) / r.ms), e = f < 0.5 ? 2 * f * f : 1 - (2 - 2 * f) ** 2 / 2;
    r.track.put(demo.ball, e);
    demo.showTrail(e);
    demo.ghost.visible = true;
    demo.ghost.material.opacity = 0.32;
    r.track.put(demo.ghost, 0);
    r.done = f === 1;
    this.hints();
  }
  /** What to try on the first screen, one thing at a time, while the marble is at rest. */
  hints() {
    const texts = $$("#hint > span");
    texts.forEach((t, i) => (t.hidden = i !== Math.min(this.hint, texts.length - 1)));
    $("#hint").classList.toggle("on", this.tab === "overview" && this.hint < texts.length && !!this.roll?.done);
  }
  /** The first roll happens by itself, from low on the side facing the viewer. */
  welcome(ms = 0) {
    if (this.tab !== "overview") return;
    const { surface: s, demo } = this, out = demo.out.clone().applyAxisAngle(vec(0, 0, 1), 0.12), side = vec(-out.y, out.x, 0);
    let best = 0, score = -Infinity;
    for (let f = 0; f < s.F.length / 3; f++) {
      const p = s.point(s.F[3 * f]);
      if (!s.outside[s.F[3 * f]]) continue;
      const q = p.dot(out) - 2.2 * Math.abs(p.z - 2.6) - 2 * Math.abs(p.dot(side));
      if (q > score) [best, score] = [f, q];
    }
    const c = s.corners(best);
    this.rollFrom(best, c[0].add(c[1]).add(c[2]).divideScalar(3));
    this.roll.t0 += Math.max(500, 0.7 * ms);
  }
  /** Numbers on the contour lines, placed where the viewer can read them once the tooth is at rest. */
  numberLines() {
    const { surface: s, demo, stage } = this, D = s.toMark[demo.k], eye = stage.camera.position, home = stage.project(demo.mark), spots = [];
    for (let mm = 1; mm <= 5; mm++) {
      let best = null;
      for (let v = 0; v < s.n; v++) {
        if (Math.abs(D[v] - mm) > 0.07 || !s.outside[v]) continue;
        const p = s.point(v), facing = s.normal(v).dot(eye.clone().sub(p).normalize());
        if (facing < 0.4) continue;
        const q = stage.project(p), angle = Math.atan2(q.y - home.y, q.x - home.x), score = facing - 1.1 * Math.abs(angle - 0.75);
        if (!best || score > best.score) best = { v, p, score };
      }
      if (!best) continue;
      const ray = new T.Raycaster(eye, best.p.clone().sub(eye).normalize()), hit = ray.intersectObject(demo.tooth.solid)[0];
      if (hit && hit.distance > eye.distanceTo(best.p) - 0.25) spots.push([mm, best.p]);
    }
    this.lineNumbers = spots;
  }

  /* ---------- results ---------- */
  chart() {
    const rows = [["voting", "Offset voting"], ["snapped", "+ snapping"], ["design", "Surface Design"]], names = { pointnet: "PointNet", diffusionnet: "DiffusionNet" }, x = v => 12 + v * 380, box = $("#chart");
    const lane = (v, now) => `<svg viewBox="0 0 250 34" preserveAspectRatio="xMinYMid meet" aria-hidden="true"><path d="M12 27V8l11 4-11 4" class="flag"/><path d="M12 27H${x(v)}" class="lane ${now ? "now" : ""}"/><circle cx="${x(v)}" cy="${20}" r="7.5" class="marble ${now ? "" : "gray"}"/><text x="${x(v) + 13}" y="22.5">${v.toFixed(3)}</text></svg>`;
    box.className = "chart";
    box.innerHTML = `<span class="head"></span><span class="head">average error, mm from the flag</span><span class="head">within 0.5&nbsp;mm</span><span class="head">gap, mm</span>` +
      Object.entries(names).map(([net, name]) => `<h3>${name}</h3>` + rows.map(([id, label]) => {
        const r = RESULTS[net][id];
        return `<button data-net="${net}" data-row="${id}" class="${id === "design" ? "new" : ""}" aria-label="${label}, ${name}: average error ${r.mean} mm, ${r.within05}% within 0.5 mm, gap ${r.gap} mm"><span>${label}</span>${lane(r.mean, id === "design")}<span>${r.within05.toFixed(0)}%</span><span>${r.gap ? r.gap.toFixed(2) : "0"}</span></button>`;
      }).join("")).join("");
    for (const b of $$("button", box)) b.onclick = () => this.compare([b.dataset.net, b.dataset.row]);
  }
  /** One row of the chart, with all nine landmarks at once. */
  compare(row) {
    this.pick(row);
    this.playing = !calm.matches;
    this.go(TOGETHER, 900);
  }
  pick([net, row]) {
    for (const b of $$("#chart button")) b.setAttribute("aria-pressed", b.dataset.net === net && b.dataset.row === row);
    this.demo.results.load(RESULTS[net][row], row);
  }

  /* ---------- input ---------- */
  wire() {
    for (const b of $$("nav button")) b.onclick = () => this.open(b.dataset.tab);
    for (const b of $$("[data-go]")) b.onclick = () => this.open(b.dataset.go);
    $("nav").onkeydown = e => {
      const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!move) return;
      const t = TABS[(TABS.indexOf(this.tab) + move + TABS.length) % TABS.length];
      this.open(t);
      $(`#tab-${t}`).focus();
    };
    for (const tab of Object.keys(SECONDS)) $$(".steps li", $("#" + tab)).forEach((li, i) => (li.onclick = e => !e.target.closest(".more") && this.go(i)));
    $(".back").onclick = () => this.go(this.step - 1);
    $(".next").onclick = () => this.go(this.step + 1);
    $(".again").onclick = () => this.another();
    $(".play").onclick = () => {
      this.playing = !this.playing;
      if (this.playing && this.last && this.clock >= this.length) this.go(this.step === TOGETHER ? TOGETHER : 0);
      else if (this.playing && this.tab === "results") this.look(500); // back from wherever the visitor has turned the tooth
      this.state();
    };
    $(".level input").oninput = e => {
      this.playing = false;
      this.state();
      this.demo.level = (e.target.value / 1000) * this.demo.example.design.top;
      this.clock = SECONDS.design[1];
      this.pose();
    };
    addEventListener("resize", () => this.layout());
    addEventListener("hashchange", () => linked() && linked() !== this.tab && this.open(linked()));
    document.fonts?.ready.then(() => this.layout());

    const canvas = this.stage.renderer.domElement;
    let down = null;
    canvas.addEventListener("pointerdown", e => (down = [e.clientX, e.clientY]));
    canvas.addEventListener("pointerup", e => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 7) this.click(e);
      down = null;
    });
    canvas.addEventListener("pointermove", e => {
      if (!e.buttons && e.pointerType === "mouse") this.pointer = e;
      if (down && e.buttons && Math.abs(e.clientX - down[0]) > 7) this.hold();
    });
    canvas.addEventListener("pointercancel", () => (down = null));
    canvas.addEventListener("pointerleave", e => e.pointerType === "mouse" && ((this.pointer = null), this.hover(-1))); // a finger leaves after every tap
    $("#stage").onkeydown = e => {
      const turn = { ArrowLeft: [0.2, 0], ArrowRight: [-0.2, 0], ArrowUp: [0, 0.14], ArrowDown: [0, -0.14] }[e.key];
      if (turn) {
        this.hold();
        const { stage } = this, { from } = stage.now().main, c = stage.controls, flat = Math.atan2(from.y, from.x) - turn[0], high = clamp(Math.acos(from.z) - turn[1], c.minPolarAngle, c.maxPolarAngle);
        if (!stage.flight) stage.turn(vec(Math.sin(high) * Math.cos(flat), Math.sin(high) * Math.sin(flat), Math.cos(high)));
        e.preventDefault();
      } else if (e.key === "Enter" && this.tab === "overview") {
        const b = canvas.getBoundingClientRect(), a = this.stage.areas.full;
        this.click({ clientX: b.left + a.x, clientY: b.top + a.y + a.size * 0.12 });
      }
    };
  }
  /** Whoever turns the tooth on Results stops the tour; the button continues it. */
  hold() {
    if (this.tab !== "results" || !this.playing) return;
    this.playing = false;
    this.state();
  }
  hit(e) {
    return this.stage.ray(e).intersectObject(this.demo.tooth.solid)[0];
  }
  /** Landmark under the pointer, or -1. */
  mark(hit, reach) {
    if (!hit) return -1;
    const at = this.surface.marks.map(v => this.surface.point(v).distanceTo(hit.point)), k = at.indexOf(Math.min(...at));
    return at[k] < reach ? k : -1;
  }
  click(e) {
    const hit = this.hit(e);
    if (this.tab === "design" && [2, 3].includes(this.step)) this.vote(e);
    if (this.tab === "results" && this.clock < this.length) $(".play").click(); // pauses like a video
    if (!hit || this.tab !== "overview") return;
    const k = this.mark(hit, 0.42);
    if (k >= 0 && k !== this.demo.k) {
      this.landmark(k);
      this.hint = 2;
    } else {
      this.rollFrom(hit.faceIndex, hit.point);
      this.hint = Math.max(this.hint, 1);
    }
    this.hints();
  }
  hover(k) {
    this.over = this.demo.results.over = k;
    this.demo.vote = -1;
    this.stage.dirty = true;
  }
  /** The vote whose vertex is under the pointer. */
  vote(e) {
    const b = this.stage.host.getBoundingClientRect(), { lens } = this.stage.areas, x = e.clientX - b.left, y = e.clientY - b.top, far = this.demo.example.design.voters.map(q => {
      const p = this.stage.project(q.point);
      return Math.hypot(p.x - x, p.y - y);
    });
    const i = far.indexOf(Math.min(...far)), found = far[i] < 16 && Math.hypot(lens.x - x, lens.y - y) < lens.r ? i : -1;
    if (found !== this.demo.vote) this.stage.dirty = true;
    this.demo.vote = found;
  }
  look3d() {
    const e = this.pointer;
    this.pointer = null;
    if (!e) return;
    if (this.tab === "design" && [2, 3].includes(this.step)) return this.vote(e);
    if (this.tab !== "overview" && !(this.tab === "results" && this.step >= ALL)) return;
    const hit = this.hit(e);
    this.stage.host.classList.toggle("on", !!hit && this.tab === "overview");
    const k = this.mark(hit, this.tab === "results" ? 0.62 : 0.42);
    if (k !== this.over) this.hover(k);
  }

  /* ---------- every frame ---------- */
  frame(now) {
    const dt = Math.min(0.1, (now - (this.before ?? now)) / 1000), { stage, demo } = this;
    this.before = now;
    const moving = stage.update(now) || stage.dirty;
    let changed = moving;
    this.look3d();
    if (this.timed && this.playing) {
      this.clock += dt;
      changed = true;
      if (this.clock >= this.length) {
        if (this.last) {
          this.playing = false;
          this.state();
        } else this.go(this.step + 1);
      }
    }
    if (this.tab === "overview" && this.roll && !this.roll.done) changed = true;
    this.still = moving ? 0 : this.still + 1;
    if (this.tab === "overview" && this.still === 6) {
      this.numberLines();
      changed = true;
    }
    if (moving && this.still === 0 && !stage.dirty) this.lineNumbers = null;
    if (!changed && !stage.dirty) return;
    if (stage.flight || moving) this.lineNumbers = this.still === 0 ? null : this.lineNumbers;
    this.pose();
    const over = this.over ?? -1;
    if (this.tab === "overview") {
      demo.tooth.u.uHover.value = over;
      if (over >= 0 && over !== demo.k) demo.tags.show("over", `Landmark ${over + 1}`, this.surface.point(this.surface.marks[over]), { y: -26, kind: "blue" });
      this.lineNumbers?.forEach(([mm, p]) => demo.tags.show("mm" + mm, mm + (mm === 4 ? " mm" : ""), p, { kind: "line" }));
    }
    demo.flag.face(stage.camera);
    stage.draw();
    demo.tags.place();
    this.scaleBar();
    stage.dirty = false;
  }
  scaleBar() {
    const px = this.stage.px, mm = [5, 2, 1, 0.5, 0.2, 0.1, 0.05].find(x => x / px < 130) ?? 0.05, bar = $(".scale"), { lens } = this.stage.state;
    $("i", bar).style.width = (mm / px).toFixed(1) + "px";
    $("span", bar).textContent = mm + " mm";
    bar.classList.toggle("in", !!lens);
    bar.style.opacity = lens ? clamp((lens.r / this.stage.areas.lens.r - 0.6) / 0.3) : +(this.tab !== "results" || this.step >= ALL);
    bar.style.transform = lens ? `translate(${lens.x.toFixed(1)}px, ${(lens.y + lens.r - 14).toFixed(1)}px) translate(-50%, -100%)` : "";
  }
}

/** Without WebGL there is no tooth to show: the same words and numbers, on one page. */
function plain() {
  const s = new Surface(TOOTH), { chart, showExample } = App.prototype, design = surfaceDesign(s, ...EXAMPLES.design[0]);
  document.body.classList.add("plain");
  for (const t of TABS) $("#" + t).hidden = false;
  showExample({ voting: offsetVoting(s, ...EXAMPLES.voting[0]), design: { ...design, before: { length: design.before } } });
  chart.call({ compare() {} });
}

showTab(linked() ?? "overview");
if (document.createElement("canvas").getContext("webgl2")) requestAnimationFrame(() => setTimeout(() => (window.app = new App()))); // after the words are on the screen
else plain();
