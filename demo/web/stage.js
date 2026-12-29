// The 3-D stage: renderer, camera flights, lights, and the pieces the scenes are built from.

const INK = 0x1f2a33, BLUE = 0x257de0, NAVY = 0x0b3f94, ORANGE = 0xf47230;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);
/** Progress of the stretch from a to b while p runs from 0 to 1. */
const part = (p, a, b) => ease(clamp((p - a) / (b - a)));
const UP = vec(0, 1, 0);

/**
 * Renderer, cameras and lights. A pose says how a camera sees the scene: { aim, from, d, x, y } is the
 * point it looks at, the direction back to the camera, the distance in mm, and where the point sits on
 * the page in px. Close views are shown in a lens, with the whole tooth kept small beside it. A pair
 * shows the same view twice, side by side, in two versions (twin: 0 one picture, 1 both in their places).
 */
const TAN = Math.tan((12.5 * Math.PI) / 180); // half the field of view
const WHOLE = { aim: [0, 0, 3.6], span: 14.5 };
const FRONT = new T.Quaternion().setFromAxisAngle(vec(1, 0, 0), Math.PI / 2);

class Stage {
  constructor(host) {
    this.host = host;
    const r = (this.renderer = new T.WebGLRenderer({ antialias: true, alpha: true }));
    r.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    r.toneMapping = T.NeutralToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFShadowMap;
    r.localClippingEnabled = true;
    r.autoClear = false;
    host.append((this.disc = Object.assign(document.createElement("i"), { className: "disc" })), r.domElement);
    host.insertAdjacentHTML("beforeend", '<svg class="lens" aria-hidden="true"><circle/><circle/><path/></svg>');
    this.rim = host.lastChild;

    this.scene = new T.Scene();
    this.scene.environment = new T.PMREMGenerator(r).fromScene(new T.RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    this.lamp = new T.DirectionalLight(0xfffaf2, 2.9);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(2048, 2048);
    this.lamp.shadow.radius = 5;
    this.scene.add(this.lamp, this.lamp.target);

    this.camera = new T.PerspectiveCamera(25, 1, 0.05, 500);
    this.camera.up.set(0, 0, 1);
    this.wide = this.camera.clone(); // the whole tooth beside the lens
    this.probe = this.camera.clone();
    const c = (this.controls = new T.OrbitControls(this.camera, r.domElement));
    Object.assign(c, { enablePan: false, enableDamping: true, dampingFactor: 0.12, rotateSpeed: 0.8, minPolarAngle: 0.12, maxPolarAngle: 1.75 });
    c.addEventListener("change", () => (this.dirty = true));

    // keeps what was drawn inside the lens, clears the rest, and closes the inside for what comes next
    const cut = new T.ShaderMaterial({
      uniforms: { uLens: { value: vec(0, 0, 0) } },
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0., 1.); }",
      fragmentShader: "uniform vec3 uLens; void main() { float d = uLens.z - distance(gl_FragCoord.xy, uLens.xy); gl_FragColor = vec4(0., 0., 0., clamp(d + .5, 0., 1.)); gl_FragDepth = d > 0. ? 0. : 1.; }",
      transparent: true, blending: T.CustomBlending, blendSrc: T.ZeroFactor, blendDst: T.SrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.SrcAlphaFactor, depthFunc: T.AlwaysDepth,
    });
    this.mask = new T.Scene();
    this.mask.add(new T.Mesh(new T.PlaneGeometry(2, 2), cut));
    this.mask.children[0].frustumCulled = false;
    this.uLens = cut.uniforms.uLens.value;
    this.extras = []; // drawn on the small tooth only
    this.even = 0; // 1: light as under the lens, also without it
    this.sides = null; // side => {...} changes the scene to what the first (0) or second (1) of a pair shows
    this.dirty = true;
  }

  /** Free areas of the page, each { x, y } at its center: full (size), lens (r), corner (size), and the first of a pair (size, and how far apart the second is). */
  resize(areas) {
    const w = this.host.clientWidth, h = this.host.clientHeight, changed = w !== this.width || h !== this.height;
    Object.assign(this, { areas, width: w, height: h });
    if (changed) this.renderer.setSize(w, h);
    if (changed && this.view) this.fly({ ...this.view, from: this.now().main.from }, 0);
  }
  /** Distance at which span mm fill size px. */
  distance(span, size) {
    return (span * this.height) / (2 * TAN * size);
  }

  /* ---------- poses ---------- */
  /** What a view { aim, from, span, lens, pair } looks like once the camera has arrived. */
  goal(view) {
    const { full, lens, corner, pair } = this.areas, aim = view.aim, from = view.from.clone().normalize(), place = view.pair ? pair : full;
    if (view.over) { // the lens is held over the spot it magnifies, on the whole tooth
      const { left, right, top, bottom } = full, { r } = lens, wide = { aim: vec(...WHOLE.aim), from, d: this.distance(view.over, full.size), x: full.x, y: full.y }, at = this.spot(wide, aim), x = clamp(at.x, left + r, right - r), y = clamp(at.y, top + r, bottom - r);
      return { main: { aim, from, d: this.distance(view.span, 2 * r), x, y }, wide, lens: { x, y, r }, twin: 0 };
    }
    if (!view.lens) return { main: { aim, from, d: this.distance(view.span, place.size), x: place.x, y: place.y }, twin: +!!view.pair };
    return {
      main: { aim, from, d: this.distance(view.span, 2 * lens.r), x: lens.x, y: lens.y },
      wide: { aim: vec(...WHOLE.aim), from, d: this.distance(WHOLE.span, corner.size), x: corner.x, y: corner.y },
      lens: { ...lens },
      twin: 0,
    };
  }
  /** What it looks like at this moment, after any turning or zooming by hand. */
  now() {
    const back = this.camera.position.clone().sub(this.controls.target), d = back.length(), from = back.divideScalar(d);
    return { main: { ...this.state.main, aim: this.controls.target.clone(), from, d }, wide: this.state.wide && { ...this.state.wide, from }, lens: this.state.lens, twin: this.state.twin };
  }
  /** Look from another direction, keeping the distance. */
  turn(from) {
    const state = this.now();
    state.main.from = from;
    this.show(state);
  }
  set(camera, { aim, from, d, x, y }) {
    const { width: w, height: h } = this;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, w / 2 - x, h / 2 - y, w, h);
    camera.position.copy(aim).addScaledVector(from, d);
    camera.lookAt(aim);
    camera.updateMatrixWorld();
  }
  show(state) {
    const { controls: c } = this, { aim, d } = state.main;
    this.state = state;
    this.set(this.camera, state.main);
    c.target.copy(aim);
    Object.assign(c, { minDistance: d * (state.twin ? 0.9 : 0.45), maxDistance: d * 1.5 });
    c.update();
    this.dirty = true;
  }
  /** Screen position and depth of a point for a camera in the given pose. */
  spot(pose, point) {
    this.set(this.probe, pose);
    const { x, y } = this.project(point, this.probe);
    return { aim: point, x, y, d: this.probe.position.clone().sub(point).dot(pose.from) };
  }

  /** Move to a view. A lens grows out of the spot it magnifies, and shrinks back to it. */
  fly(view, ms = 1200) {
    const b = this.goal(view);
    this.view = view;
    this.flight = null;
    if (!ms || !this.state) return void this.show(b);
    const a = this.now();
    if (!a.lens && b.lens) {
      a.wide = a.main;
      a.main = { ...a.main, ...this.spot(a.wide, b.main.aim) };
      a.lens = { x: a.main.x, y: a.main.y, r: (b.lens.r * b.main.d) / a.main.d };
    } else if (a.lens && !b.lens) {
      b.wide = b.main;
      b.main = { ...b.main, ...this.spot(b.wide, a.main.aim) };
      b.lens = { x: b.main.x, y: b.main.y, r: (a.lens.r * a.main.d) / b.main.d };
    }
    this.flight = { t0: performance.now(), ms, a, b };
  }
  /** Advance the flight, or the damping of a turn by hand. Returns true while the camera moves. */
  update(now) {
    const f = this.flight;
    this.controls.enabled = !f;
    if (!f) return this.controls.update();
    const { a, b } = f, t = clamp((now - f.t0) / f.ms), e = ease(t), turn = new T.Quaternion().slerp(new T.Quaternion().setFromUnitVectors(a.main.from, b.main.from), e);
    const between = (p, q) => {
      const d = p.d * (q.d / p.d) ** e, far = Math.abs(q.d / p.d - 1) > 0.02 ? (d - q.d) / (p.d - q.d) : 1 - e; // keeps the zoom centered
      return { aim: q.aim.clone().lerp(p.aim, far), from: p.from.clone().applyQuaternion(turn), d, x: mix(p.x, q.x, e), y: mix(p.y, q.y, e) };
    };
    if (t < 1) this.show({ main: between(a.main, b.main), wide: a.wide && between(a.wide, b.wide), lens: a.lens && { x: mix(a.lens.x, b.lens.x, e), y: mix(a.lens.y, b.lens.y, e), r: a.lens.r * (b.lens.r / a.lens.r) ** e }, twin: mix(a.twin, b.twin, e) });
    else {
      this.flight = null;
      this.show(this.goal(this.view));
    }
    return true;
  }

  /* ---------- drawing ---------- */
  /** Let the graphics card prepare everything, also what is not in view yet, without holding up the page. */
  prepare() {
    return Promise.all([this.scene, this.mask].map(s => this.renderer.compileAsync(s, this.camera)));
  }
  /** Millimeters per screen pixel at the point the camera looks at. */
  get px() {
    return this.pixel(this.camera.position.distanceTo(this.controls.target));
  }
  /** The same for marks (flag, dots, arrows), which shrink a little on small screens. */
  get unit() {
    return this.px * this.shrunk;
  }
  get shrunk() {
    return clamp(mix(this.areas.full.size, this.areas.pair.size, this.state.twin) / 640, 0.62, 1);
  }
  /** How far the second picture of a pair is from the first, in px. */
  get apart() {
    return this.state.twin * this.areas.pair.apart;
  }
  pixel(depth) {
    return (2 * TAN * depth) / this.height;
  }
  draw() {
    // the lamp stays above the viewer's left shoulder, its shadow map covers what is in view
    const { renderer: r, scene, camera, wide, lamp } = this, aim = this.controls.target, size = clamp(this.px * 620, 0.5, 9.5), [right, up, back] = [0, 1, 2].map(i => vec(0, 0, 0).setFromMatrixColumn(camera.matrixWorld, i));
    lamp.target.position.copy(aim);
    Object.assign(lamp.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 5, far: 50 });
    lamp.shadow.camera.updateProjectionMatrix();
    lamp.shadow.normalBias = 0.004 * size;
    lamp.shadow.bias = -0.0004;

    // softer light, more from the front, under the lens, where marks matter more than form; the bright side of the room is then behind the viewer
    const light = soft => {
      scene.environmentRotation.setFromQuaternion(new T.Quaternion().slerp(camera.quaternion.clone().multiply(FRONT), soft));
      lamp.position.copy(aim).addScaledVector(right, mix(-20, -12, soft)).addScaledVector(up, mix(17, 13, soft)).addScaledVector(back, mix(11, 23, soft));
      lamp.intensity = mix(2.9, 1.5, soft);
      lamp.shadow.intensity = mix(1, 0.3, soft);
      scene.environmentIntensity = mix(0.42, 0.9, soft);
    };
    const { lens, wide: pose } = this.state, fit = (px, scale, small) => scene.children.forEach(c => c.userData.fit?.(px, scale, small));
    r.clear();
    light(lens ? clamp(lens.r / this.areas.lens.r) : this.even);
    fit(this.unit, 1);
    if (lens) r.render(scene, camera);
    else this.whole(camera);
    this.disc.hidden = !lens;
    this.rim.style.display = lens ? "" : "none";
    if (!lens) return;
    this.uLens.set(lens.x, this.height - lens.y, lens.r).multiplyScalar(r.getPixelRatio());
    r.render(this.mask, camera);

    this.set(wide, { ...pose, from: camera.position.clone().sub(aim).normalize() });
    const px = this.pixel(pose.d), others = scene.children.filter(c => c.visible && !c.isLight && !c.userData.wide);
    others.forEach(c => (c.visible = false));
    this.extras.forEach(c => (c.visible = c.userData.on));
    fit(px, Math.min(1, this.pixel(this.distance(WHOLE.span, this.areas.full.size)) / px) ** 0.9 * (this.view.over ? this.shrunk : 1), true);
    r.shadowMap.autoUpdate = false;
    light(0);
    this.whole(wide);
    r.shadowMap.autoUpdate = true;
    others.forEach(c => (c.visible = true));
    this.extras.forEach(c => (c.visible = false));

    // the same circle on the small tooth, joined to the lens
    const spot = this.project(aim, wide), ring = (lens.r * this.px) / this.pixel(wide.position.clone().sub(aim).dot(back)), dx = lens.x - spot.x, dy = lens.y - spot.y, apart = Math.hypot(dx, dy), [big, small, lines] = this.rim.children;
    const place = (c, x, y, r) => Object.entries({ cx: x, cy: y, r }).forEach(([k, v]) => c.setAttribute(k, v.toFixed(1)));
    place(big, lens.x, lens.y, lens.r);
    place(small, spot.x, spot.y, apart > lens.r ? ring : 0); // not needed under the lens itself
    const flat = Math.atan2(dy, dx), open = Math.acos(clamp((ring - lens.r) / apart, -1, 1));
    lines.setAttribute("d", apart > lens.r + 4 ? [1, -1].map(s => `M${[[spot, ring], [lens, lens.r]].map(([c, r]) => [(c.x + r * Math.cos(flat + s * open)).toFixed(1), (c.y + r * Math.sin(flat + s * open)).toFixed(1)]).join("L")}`).join("") : "");
    Object.assign(this.disc.style, { width: 2 * lens.r + "px", height: 2 * lens.r + "px", transform: `translate(${lens.x - lens.r}px, ${lens.y - lens.r}px)` });
  }
  /** The whole tooth: one picture, or the two of a pair. */
  whole(camera) {
    const { renderer: r, scene, mask, width: w, height: h } = this;
    r.render(scene, camera);
    if (!this.apart) return;
    if (this.state.lens) { // start again with an empty depth, but keep the inside of the lens closed
      const { material } = mask.children[0];
      material.colorWrite = false;
      r.render(mask, camera);
      material.colorWrite = true;
    } else r.clearDepth();
    const { offsetX: x, offsetY: y } = camera.view, { autoUpdate } = r.shadowMap;
    r.shadowMap.autoUpdate = false;
    camera.setViewOffset(w, h, x - this.apart, y, w, h);
    this.sides?.(1);
    r.render(scene, camera);
    this.sides?.(0);
    camera.setViewOffset(w, h, x, y, w, h);
    r.shadowMap.autoUpdate = autoUpdate;
  }
  /** Screen position of a point: {x, y, front}. */
  project(p, camera = this.camera) {
    const q = p.clone().project(camera);
    return { x: ((q.x + 1) / 2) * this.width, y: ((1 - q.y) / 2) * this.height, front: q.z < 1 };
  }
  ray(event) {
    const b = this.renderer.domElement.getBoundingClientRect(), caster = new T.Raycaster();
    caster.setFromCamera(new T.Vector2(((event.clientX - b.left) / b.width) * 2 - 1, 1 - ((event.clientY - b.top) / b.height) * 2), this.camera);
    return caster;
  }
}

/** The tooth: enamel with contour lines, scores, discs and a cutting plane drawn by its shader. */
class ToothModel {
  constructor(surface) {
    const g = (this.geometry = new T.BufferGeometry()), n = surface.n;
    const add = (name, array, size) => g.setAttribute(name, new T.BufferAttribute(array, size));
    add("position", surface.V, 3);
    add("normal", surface.N, 3);
    add("light", surface.light, 1);
    add("dist", new Float32Array(n), 1);
    add("heat", new Float32Array(n), 1);
    add("from", new Float32Array(n).fill(99), 1);
    g.setIndex(new T.BufferAttribute(surface.F, 1));

    const color = hex => ({ value: new T.Color(hex) }), number = value => ({ value });
    this.u = {
      uGroove: color(0xa98a6c), uBlue: color(BLUE), uNavy: color(NAVY), uSky: color(0x9ccaf8), uOrange: color(ORANGE), uInk: color(INK), uDust: color(0xe9e3d8),
      uLine: number(1), uReach: number(6.6), uHeat: number(0), uSoft: number(0), uTop: number(1), uCut: number(0), uReveal: number(99), uRing: number(0), uDim: number(0), uGlass: number(0.2),
      uBall: number(99), uThrough: number(0), uExact: number(0), uFlag: { value: vec(0, 0, 0) }, uPlane: { value: [0, 0, 1, 0] },
      uDots: number(1), uChosen: number(-1), uHover: number(-1), uDiscs: number(0), uDisc: { value: new Array(9).fill(0) }, uMark: { value: surface.marks.map(v => surface.point(v)) },
    };
    this.plane = new T.Plane(vec(0, 0, 1), 1e3);
    this.solid = new T.Mesh(g, this.material(false));
    this.glass = new T.Mesh(g, this.material(true));
    this.veil = new T.Mesh(g, new T.MeshBasicMaterial({ colorWrite: false })); // depth only, so that no inner wall shows through while the tooth fades
    this.fade = new T.Mesh(g, this.material(true, (this.uFade = number(1))));
    this.cap = new T.Mesh(g, this.section());
    this.gone = new T.Mesh(g, this.material(true, number(0.12))); // the part that was cut away
    this.gone.material.clippingPlanes = [(this.other = new T.Plane())];
    this.gone.visible = false;
    this.solid.castShadow = this.solid.receiveShadow = true;
    this.glass.renderOrder = this.gone.renderOrder = 1;
    this.veil.renderOrder = 1.1;
    this.fade.renderOrder = 1.2;
    this.group = new T.Group().add(this.solid, this.glass, this.veil, this.fade, this.cap, this.gone);
    this.group.userData.wide = true;
    this.opacity = 1;
    this.cut(null);
  }
  material(glass, alpha) {
    const m = new T.MeshPhysicalMaterial({ color: 0xfbf5ea, roughness: 0.36, clearcoat: 0.5, clearcoatRoughness: 0.3, clippingPlanes: [this.plane], transparent: glass, depthWrite: !glass });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.u, alpha && { uGlass: alpha });
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float light, dist, heat, from; varying float vLight, vDist, vHeat, vFrom; varying vec3 vSpot;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLight = light; vDist = dist; vHeat = heat; vFrom = from; vSpot = position;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>
          varying float vLight, vDist, vHeat, vFrom; varying vec3 vSpot;
          uniform vec3 uGroove, uBlue, uNavy, uSky, uOrange, uInk, uDust, uFlag; uniform float uBall, uThrough, uExact, uLine, uReach, uHeat, uSoft, uTop, uCut, uReveal, uRing, uDim, uGlass, uDots, uChosen, uHover, uDiscs, uDisc[9]; uniform vec3 uMark[9];
          float stroke(float d, float w, float px) { return 1. - smoothstep(px - .6, px + .6, abs(d) / w); }
          float every(float x, float px) { return stroke(fract(x + .5) - .5, fwidth(x), px); }
          float fill(float d, float w) { return smoothstep(-w, w, d); }`)
        .replace("#include <color_fragment>", `#include <color_fragment>
          vec3 c = diffuseColor.rgb * mix(uGroove, vec3(1.), smoothstep(.12, .95, vLight));
          // score of every vertex: tooth color, sky, blue, navy. From the network, or exact, by the distance along the surface or the straight one
          float straight = distance(vSpot, uFlag), heat = mix(vHeat, uTop * exp((${HEAT.round} - length(vec2(mix(vDist, straight, uThrough), ${HEAT.round}))) / ${HEAT.width}), uExact);
          float t = clamp(heat / uTop, 0., 1.), shown = uHeat * fill(heat - uCut, fwidth(heat)) * (1. - smoothstep(uReveal - .5, uReveal, vDist)) * (1. - smoothstep(uBall - .5, uBall, straight));
          vec3 h = mix(mix(c, uSky * c, smoothstep(.03, .3, t)), mix(uBlue, uNavy, smoothstep(.7, 1., t)), smoothstep(.22, .72, t));
          h = mix(h, mix(vec3(.80, .89, .99), vec3(.36, .61, .96), smoothstep(.55, 1., t)) * (.6 + .4 * vLight), uSoft);
          h = mix(h, uNavy, .25 * every(heat * 10., .5));
          c = mix(c, h, shown);
          c = mix(c, uNavy, uHeat * step(.001, uCut) * stroke(heat - uCut, fwidth(heat), 1.1));
          // contour lines: distance to the landmark along the surface, every millimeter
          float edge = 1. - smoothstep(uReach - 1.4, uReach, vDist);
          c = mix(c, uBlue, uLine * edge * step(.4, vDist) * .85 * every(vDist, .85));
          // the voting ring
          c = mix(c, uDust * (.72 + .28 * vLight), uDim * smoothstep(0., .5, vFrom - uRing));
          c = mix(c, uNavy, step(.001, uRing) * stroke(vFrom - uRing, fwidth(vFrom), 1.3));
          // the nine landmarks as dots, or as discs with the size of the average error
          int k = 0; float near = 99.; for (int i = 0; i < 9; i++) { float q = distance(vSpot, uMark[i]); if (q < near) { near = q; k = i; } }
          float w = fwidth(near), r = float(k) == uHover ? .27 : .19, dots = uDots * (float(k) == uChosen ? 0. : 1.);
          c = mix(c, vec3(1.), dots * fill(r + .07 - near, w)); c = mix(c, uBlue, dots * fill(r - near, w));
          float R = uDisc[k]; c = mix(c, mix(c, uOrange, .62), uDiscs * fill(R - near, w)); c = mix(c, uOrange * .72, uDiscs * step(.001, R) * stroke(near - R, w, 1.2)); c = mix(c, uBlue, uDiscs * fill(.075 - near, w));
          diffuseColor.rgb = c;`);
      if (glass)
        s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\ndiffuseColor.a = mix(uGlass, 1., .75 * (1. - uGlass) * pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.2));");
    };
    m.customProgramCacheKey = () => (glass ? "glass" : "solid");
    return m;
  }
  /** The cut face. What is seen through the cut are the back faces; the point on the plane in front of them is found along the view. */
  section() {
    const m = new T.MeshBasicMaterial({ color: 0xf4ead6, side: T.BackSide, clippingPlanes: [this.plane] });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vSpot;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvSpot = position;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vSpot; uniform vec3 uFlag, uBlue, uNavy, uSky; uniform vec4 uPlane; uniform float uThrough, uBall;")
        .replace("#include <color_fragment>", `#include <color_fragment>
          vec3 ray = vSpot - cameraPosition; float d = distance(cameraPosition - ray * (dot(uPlane.xyz, cameraPosition) + uPlane.w) / dot(uPlane.xyz, ray), uFlag), w = fwidth(d);
          float t = exp((${HEAT.round} - length(vec2(d, ${HEAT.round}))) / ${HEAT.width}), shown = uThrough * (1. - smoothstep(uBall - .5, uBall, d));
          vec3 h = mix(mix(diffuseColor.rgb, uSky, smoothstep(.03, .35, t)), uBlue, .85 * smoothstep(.25, 1., t));
          h = mix(h, uNavy, .55 * step(.4, d) * (1. - smoothstep(.3, 1.5, abs(fract(d + .5) - .5) / w)) * smoothstep(.03, .2, t));
          diffuseColor.rgb = mix(diffuseColor.rgb, h, shown);`);
    };
    m.customProgramCacheKey = () => "section";
    return m;
  }
  set(name, array, most = 99) {
    const a = this.geometry.getAttribute(name);
    for (let i = 0; i < a.array.length; i++) a.array[i] = Math.min(most, array[i]);
    a.needsUpdate = true;
  }
  /** Enamel shines on the whole tooth; under the lens it is matt, so that marks on it stay readable. */
  set shine(value) {
    Object.assign(this.solid.material, { roughness: mix(0.82, 0.36, value), clearcoat: mix(0.001, 0.5, value) });
  }
  /** 0: glass, 1: solid tooth. */
  set opacity(value) {
    this.solid.visible = value > 0.999;
    this.glass.visible = !this.solid.visible;
    this.veil.visible = this.fade.visible = this.glass.visible && value > 0.001;
    this.uFade.value = value;
  }
  /** Remove everything on the positive side of a plane (null: whole tooth). */
  cut(plane) {
    this.cap.visible = this.gone.userData.on = !!plane;
    if (plane) this.plane.copy(this.other.copy(plane)).negate();
    else this.plane.set(vec(0, 0, 1), 1e3);
    this.u.uPlane.value = [...this.plane.normal, this.plane.constant];
  }
}

/** A glass marble with a paler swirl, so that its rolling can be seen. */
function marble(a = [244, 114, 48], b = [255, 196, 150]) {
  const w = 256, h = 128, canvas = Object.assign(document.createElement("canvas"), { width: w, height: h }), pen = canvas.getContext("2d"), img = pen.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (2 * Math.PI * x) / w, v = (Math.PI * y) / h, [dx, dy, dz] = [Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u)];
      const s = Math.sin(3.2 * dy + 2.3 * dx + 1.6 * Math.sin(2.6 * dz + 1.3 * dx)), t = clamp((s - 0.55) / 0.25);
      for (let i = 0; i < 3; i++) img.data[4 * (y * w + x) + i] = mix(a[i], b[i], ease(t) * 0.85);
      img.data[4 * (y * w + x) + 3] = 255;
    }
  pen.putImageData(img, 0, 0);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = T.RepeatWrapping;
  const m = new T.Mesh(new T.SphereGeometry(1, 48, 32), new T.MeshPhysicalMaterial({ map, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.06, transparent: true }));
  m.castShadow = true;
  return m;
}

/** A round mark that always faces the viewer. */
function ring(fill, edge = fill, width = 0) {
  const canvas = Object.assign(document.createElement("canvas"), { width: 128, height: 128 }), pen = canvas.getContext("2d");
  for (const [color, r] of [[edge, 62], [fill, 62 * (1 - width)]]) {
    pen.fillStyle = color;
    pen.beginPath();
    pen.arc(64, 64, r, 0, 7);
    pen.fill();
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return new T.Sprite(new T.SpriteMaterial({ map, depthTest: false, toneMapped: false }));
}

/** Position, triangle and turning of a marble rolling along a path on the surface. */
class Track {
  constructor(surface, { path, faces }, radius) {
    // even steps along the path
    const at = [0];
    for (let i = 1; i < path.length; i++) at.push(at[i - 1] + path[i].distanceTo(path[i - 1]));
    this.length = at.at(-1);
    this.radius = radius;
    const n = Math.max(12, Math.ceil(this.length / Math.min(0.06, radius / 3)));
    let i = 0;
    this.ground = [];
    const raised = [];
    for (let s = 0; s <= n; s++) {
      const d = (this.length * s) / n;
      while (i < path.length - 2 && at[i + 1] < d) i++;
      const t = at[i + 1] > at[i] ? (d - at[i]) / (at[i + 1] - at[i]) : 0, p = path[i].clone().lerp(path[i + 1] ?? path[i], clamp(t));
      this.ground.push(p);
      raised.push({ p: p.clone().addScaledVector(surface.smoothNormal(faces[i], p), radius), g: p });
    }
    // a marble cannot sink into a groove narrower than itself: push it out until it only touches
    if (radius > 0.15) {
      const reach = this.length / 2 + 3 * radius, middle = path[0].clone().lerp(path.at(-1), 0.5), close = [];
      for (let v = 0; v < surface.n; v++) if (surface.outside[v] && surface.point(v).distanceTo(middle) < reach + 2) close.push(surface.point(v));
      for (const q of raised) {
        const local = close.filter(c => c.distanceTo(q.g) < 2.4 * radius);
        for (let round = 0; round < 5; round++) for (const c of local) {
          const away = q.p.clone().sub(c), d = away.length();
          if (d < radius) q.p.addScaledVector(away, (radius - d) / d / 2);
        }
      }
    }
    let line = raised.map(q => q.p);
    for (let round = 0; round < 6; round++) line = line.map((p, j) => (j && j < line.length - 1 ? p.clone().multiplyScalar(2).add(line[j - 1]).add(line[j + 1]).multiplyScalar(0.25) : p));
    this.center = line;
    this.turn = [new T.Quaternion()];
    for (let j = 1; j < line.length; j++) {
      const step = line[j].clone().sub(line[j - 1]), n = line[j].clone().sub(this.ground[j]).normalize(), axis = n.cross(step), size = axis.length();
      this.turn.push(size > 1e-9 ? new T.Quaternion().setFromAxisAngle(axis.divideScalar(size), step.length() / radius).multiply(this.turn[j - 1]) : this.turn[j - 1].clone());
    }
  }
  /** Where the marble touches at the share f of the way, and its center. */
  spot(f) {
    const x = clamp(f) * (this.center.length - 1), i = Math.min(this.center.length - 2, Math.floor(x));
    return { at: this.ground[i].clone().lerp(this.ground[i + 1], x - i), center: this.center[i].clone().lerp(this.center[i + 1], x - i) };
  }
  /** Put a mesh at the share f of the way. */
  put(mesh, f) {
    const x = clamp(f) * (this.center.length - 1), i = Math.min(this.center.length - 2, Math.floor(x));
    mesh.position.copy(this.center[i]).lerp(this.center[i + 1], x - i);
    mesh.quaternion.copy(this.turn[i]).slerp(this.turn[i + 1], x - i);
    mesh.scale.setScalar(this.radius);
  }
}

/** Flag marking the true landmark. Its size on screen stays the same. */
class Flag {
  constructor() {
    const stick = new T.Mesh(new T.CylinderGeometry(0.018, 0.018, 1, 12), new T.MeshStandardMaterial({ color: INK, roughness: 0.6 }));
    stick.position.y = 0.5;
    stick.castShadow = true;
    const shape = new T.Shape(), corners = [[0, 0], [0.46, -0.15], [0, -0.3]], middle = [0.109, -0.15], paint = color => new T.MeshBasicMaterial({ color, side: T.DoubleSide, toneMapped: false });
    corners.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
    const cloth = new T.Mesh(new T.ShapeGeometry(shape), paint(BLUE)), edge = new T.Mesh(cloth.geometry, paint(0xffffff));
    edge.scale.setScalar(1.2);
    edge.position.set(-0.2 * middle[0], -0.2 * middle[1], -0.1);
    this.cloth = new T.Group().add(cloth, edge);
    this.group = new T.Group().add(stick);
    this.root = new T.Group().add(this.group, this.cloth);
    this.root.userData = { wide: true, fit: (px, scale) => this.fit(this.height * px * scale) };
  }
  /** Stand at p, height in px. */
  put(p, n, height) {
    this.foot = p;
    this.up = n.clone().lerp(vec(0, 0, 1), 0.45).normalize();
    this.height = height;
    this.group.position.copy(p);
    this.group.quaternion.setFromUnitVectors(UP, this.up);
  }
  fit(size) {
    this.group.scale.setScalar(size);
    this.cloth.position.copy(this.foot).addScaledVector(this.up, size);
    this.cloth.scale.setScalar(size);
  }
  face(camera) {
    this.cloth.quaternion.copy(camera.quaternion);
  }
  /** Drawn over everything else, or among it. */
  set front(value) {
    this.root.traverse(o => {
      if (!o.isMesh) return;
      o.renderOrder = value ? 8 + o.position.z : 0;
      Object.assign(o.material, { depthTest: !value, transparent: value });
    });
  }
}

/** The cloud of votes: one dot per vertex, moved by the graphics card. */
class Swarm {
  constructor(surface) {
    const g = new T.BufferGeometry(), draw = random(5);
    g.setAttribute("position", new T.BufferAttribute(surface.V, 3));
    g.setAttribute("normal", new T.BufferAttribute(surface.N, 3));
    g.setAttribute("goal", (this.goal = new T.BufferAttribute(new Float32Array(3 * surface.n), 3)));
    g.setAttribute("delay", new T.BufferAttribute(Float32Array.from({ length: surface.n }, () => draw()), 1));
    this.u = { uMove: { value: 0 }, uPull: { value: 0 }, uAlpha: { value: 0 }, uSize: { value: 1 }, uCenter: { value: vec(0, 0, 0) }, uDark: { value: new T.Color(0xc2480f) }, uLight: { value: new T.Color(0xff9a5c) } };
    const m = new T.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `attribute vec3 goal; attribute float delay; uniform float uMove, uPull, uSize; uniform vec3 uCenter; varying float vShade;
        float soft(float t) { t = clamp(t, 0., 1.); return t * t * (3. - 2. * t); }
        void main() { vec3 p = mix(position, goal, soft(uMove * 1.25 - delay * .25)); p = mix(p, uCenter, soft(uPull * 1.4 - delay * .4));
          vec4 q = modelViewMatrix * vec4(p, 1.); vec3 n = normalize(normalMatrix * normal); vShade = clamp(.5 + .5 * dot(n, normalize(vec3(-.55, .6, .6))), 0., 1.) * (n.z > 0. ? 1. : .55);
          gl_PointSize = uSize; gl_Position = projectionMatrix * q; }`,
      fragmentShader: `uniform float uAlpha; uniform vec3 uDark, uLight; varying float vShade;
        void main() { vec2 q = gl_PointCoord * 2. - 1.; if (dot(q, q) > 1.) discard; gl_FragColor = vec4(mix(uDark, uLight, vShade), uAlpha * (.35 + .65 * vShade));
          #include <colorspace_fragment>
        }`,
    });
    this.points = new T.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.surface = surface;
  }
  /** Where the vote of vertex v is right now, as in the shader above. */
  at(v) {
    const t = this.u.uMove.value * 1.25 - this.points.geometry.attributes.delay.array[v] * 0.25;
    return this.surface.point(v).lerp(vec(0, 0, 0).fromArray(this.goal.array, 3 * v), ease(clamp(t)));
  }
  load(votes, center) {
    this.goal.array.set(votes);
    this.goal.needsUpdate = true;
    this.u.uCenter.value.copy(center);
  }
}

/** Lines with a fixed width in pixels. */
class Lines {
  constructor(color, width, { front = true, many = false } = {}) {
    this.material = new T.LineMaterial({ color, linewidth: width, transparent: true, depthTest: !front, vertexColors: many, toneMapped: false });
    this.mesh = new T.LineSegments2(new T.LineSegmentsGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = front ? 6 : 4;
    this.mesh.visible = false;
  }
  /** Pairs of points, one segment each, and a color for every point if the lines have many. */
  load(pairs, colors) {
    this.mesh.geometry.dispose();
    this.mesh.geometry = new T.LineSegmentsGeometry().setPositions(pairs.flatMap(p => [p.x, p.y, p.z]));
    if (colors) this.mesh.geometry.setColors(colors.flatMap(c => c.toArray()));
    this.count = pairs.length / 2;
    return this;
  }
  path(points) {
    return this.load(points.slice(1).flatMap((p, i) => [points[i], p]));
  }
  show(alpha, share = 1) {
    const n = Math.round(this.count * share);
    this.mesh.visible = alpha > 0.003 && n > 0;
    this.material.opacity = alpha;
    this.mesh.geometry.instanceCount = n;
  }
}

/** Many copies of one shape. */
class Copies {
  constructor(geometry, material, count) {
    this.mesh = new T.InstancedMesh(geometry, material, count);
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, new T.Color(0xffffff));
    this.used = 0;
  }
  start(alpha = 1) {
    this.used = 0;
    this.mesh.material.opacity = alpha;
  }
  add(position, quaternion, scale, color) {
    const i = this.used++;
    if (i >= this.mesh.instanceMatrix.count) return;
    this.mesh.setMatrixAt(i, Copies.box.compose(position, quaternion, scale));
    if (color) this.mesh.setColorAt(i, color);
  }
  end() {
    this.mesh.count = Math.min(this.used, this.mesh.instanceMatrix.count);
    this.mesh.visible = this.used > 0;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor.needsUpdate = true;
  }
}
Copies.box = new T.Matrix4();

/** Arrows sized in pixels. */
class Arrows {
  constructor(count, front = false) {
    const m = () => new T.MeshBasicMaterial({ toneMapped: false, transparent: true, depthTest: !front, depthWrite: false });
    const cone = new T.ConeGeometry(1, 1, 14).translate(0, -0.5, 0), rod = new T.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0);
    this.rods = new Copies(rod, m(), count);
    this.heads = new Copies(cone, m(), count);
    this.group = new T.Group().add(this.rods.mesh, this.heads.mesh);
    this.rods.mesh.renderOrder = this.heads.mesh.renderOrder = front ? 5.5 : 5;
  }
  start(px, alpha = 1) {
    this.px = px;
    this.rods.start(alpha);
    this.heads.start(alpha);
  }
  add(a, b, width, color, headless = false) {
    const d = b.clone().sub(a), length = d.length();
    if (length < 1e-5) return;
    const turn = new T.Quaternion().setFromUnitVectors(UP, d.divideScalar(length)), w = width * this.px, head = headless ? 0 : Math.min(length * 0.6, 5.5 * w);
    this.rods.add(a, turn, vec(w / 2, length - head * 0.9, w / 2), color);
    if (!headless) this.heads.add(b, turn, vec(head * 0.36, head, head * 0.36), color);
  }
  end() {
    this.rods.end();
    this.heads.end();
  }
}

/** Labels tied to points of the scene. Every frame lists the ones it wants. Those with twin belong to the second picture of a pair. */
class Tags {
  constructor(stage) {
    this.stage = stage;
    this.box = Object.assign(document.createElement("div"), { className: "tags" });
    this.list = new Map();
    stage.host.append(this.box);
  }
  begin() {
    for (const t of this.list.values()) t.alpha = 0;
  }
  /** Use an element of the page, with its own words, as a label. */
  adopt(id, el) {
    this.box.append(el);
    this.list.set(id, { el, text: null, kind: "", alpha: 0 });
  }
  show(id, text, point, { x = 0, y = 0, alpha = 1, kind = "", twin = false } = {}) {
    let t = this.list.get(id);
    if (!t) {
      t = { el: document.createElement("span") };
      this.box.append(t.el);
      this.list.set(id, t);
    }
    if (t.text !== text) t.el.innerHTML = t.text = text;
    if (t.kind !== kind) t.el.className = t.kind = kind;
    Object.assign(t, { point: point.clone(), x, y, alpha, twin });
  }
  /** Half the size of a label, or of this usual one until it has been shown. */
  half(id, usual) {
    const el = this.list.get(id)?.el;
    return el?.offsetWidth ? { w: el.offsetWidth / 2, h: el.offsetHeight / 2 } : usual;
  }
  place() {
    for (const t of this.list.values()) {
      if (t.alpha > 0.01) {
        const q = this.stage.project(t.point);
        t.el.style.transform = `translate(${(q.x + t.x + (t.twin ? this.stage.apart : 0)).toFixed(1)}px, ${(q.y + t.y).toFixed(1)}px) translate(-50%, -50%)`;
      }
      t.el.style.opacity = t.alpha > 0.01 ? t.alpha : 0;
    }
  }
}
