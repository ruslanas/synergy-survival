'use strict';
/* =========================================================================
   SYNERGY SURVIVAL — optional real-time 3D renderer (Three.js)
   The simulation, input, HUD, and DOM overlays remain in game.js; this module
   mirrors the same world state into a small 3D scene. Toggle with V or the
   3D/2D button. Falls back to the original canvas renderer if WebGL is absent.
   ========================================================================= */
const Game3D = (() => {
  if (!window.THREE) {
    return { get enabled() { return false; }, render() {}, toggle() {}, invalidate() {}, screenToGround() { return null; } };
  }
  const T = window.THREE;
  const api = {};
  let enabled = true;
  let failed = false;
  let renderer = null, scene = null, camera = null, canvas = null;
  let staticRoot = null, dynamicRoot = null, currentStatic = null, currentLoc = null;
  let viewBtn = null;
  let lastW = 0, lastH = 0, lastDpr = 0, lastTime = 0;
  const staticCache = Object.create(null);
  const entities = new Map();
  const camTarget = new T.Vector3(0, 0, 0);
  const raycaster = new T.Raycaster();
  const groundPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);
  const ndc = new T.Vector2();
  const hitPoint = new T.Vector3();

  function storedView() {
    try { return localStorage.getItem('synergy_view'); } catch (e) { return null; }
  }
  function storeView() {
    try { localStorage.setItem('synergy_view', enabled ? '3d' : '2d'); } catch (e) {}
  }
  function material(color, extra = {}) {
    return new T.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.04, ...extra });
  }
  function box(parent, w, h, d, color, x = 0, y = 0, z = 0, extra = {}) {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), material(color, extra));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  function cylinder(parent, rt, rb, h, color, x = 0, y = 0, z = 0, segments = 12, extra = {}) {
    const mesh = new T.Mesh(new T.CylinderGeometry(rt, rb, h, segments), material(color, extra));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  function sphere(parent, r, color, x = 0, y = 0, z = 0, extra = {}) {
    const mesh = new T.Mesh(new T.SphereGeometry(r, 14, 10), material(color, extra));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }
  function beam(parent, a, b, r, color) {
    const dir = new T.Vector3().subVectors(b, a);
    const len = dir.length();
    const mesh = new T.Mesh(new T.CylinderGeometry(r, r, len, 7), material(color));
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }
  function makeLabel(text, color = '#e6edf3', width = 512, height = 128, scale = 1) {
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    const x = c.getContext('2d');
    x.clearRect(0, 0, width, height);
    x.font = `800 ${Math.floor(height * 0.36)}px Inter, sans-serif`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.lineWidth = 8; x.strokeStyle = 'rgba(0,0,0,.82)';
    x.strokeText(text, width / 2, height / 2, width - 20);
    x.fillStyle = color; x.fillText(text, width / 2, height / 2, width - 20);
    const tex = new T.CanvasTexture(c);
    tex.minFilter = T.LinearFilter;
    const sprite = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set((width / height) * 0.42 * scale, 0.42 * scale, 1);
    sprite.renderOrder = 20;
    return sprite;
  }
  function makeSign(text, bg = '#161b22', fg = '#ffd97d', scaleX = 1.7, scaleY = 0.48) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = bg; x.fillRect(0, 0, 512, 128);
    x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 6; x.strokeRect(3, 3, 506, 122);
    x.font = '900 48px Inter, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = fg; x.fillText(text, 256, 66, 480);
    const tex = new T.CanvasTexture(c);
    tex.minFilter = T.LinearFilter;
    const sprite = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true }));
    sprite.scale.set(scaleX, scaleY, 1);
    return sprite;
  }
  function makeChatBubble(text) {
    const font = '600 28px Inter, sans-serif';
    const maxTextW = 540, lh = 38, padX = 28, padY = 20, tailH = 18, tailW = 14, margin = 8, r = 22;
    const measure = document.createElement('canvas').getContext('2d');
    measure.font = font;
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    for (const w of words) {
      const next = cur ? cur + ' ' + w : w;
      if (cur && measure.measureText(next).width > maxTextW) {
        lines.push(cur);
        cur = w;
      } else {
        cur = next;
      }
    }
    if (cur) lines.push(cur);
    if (!lines.length) lines.push('');
    const textW = Math.max(140, ...lines.map(l => measure.measureText(l).width));
    const bw = Math.ceil(textW + padX * 2);
    const bh = Math.ceil(lines.length * lh + padY * 2);
    const cw = bw + margin * 2;
    const ch = bh + tailH + margin * 2;
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const x = c.getContext('2d');
    const bx = margin, by = margin;
    const rr = Math.min(r, bw / 2, bh / 2);
    x.beginPath();
    x.moveTo(bx + rr, by);
    x.lineTo(bx + bw - rr, by);
    x.quadraticCurveTo(bx + bw, by, bx + bw, by + rr);
    x.lineTo(bx + bw, by + bh - rr);
    x.quadraticCurveTo(bx + bw, by + bh, bx + bw - rr, by + bh);
    x.lineTo(cw / 2 + tailW, by + bh);
    x.lineTo(cw / 2, by + bh + tailH);
    x.lineTo(cw / 2 - tailW, by + bh);
    x.lineTo(bx + rr, by + bh);
    x.quadraticCurveTo(bx, by + bh, bx, by + bh - rr);
    x.lineTo(bx, by + rr);
    x.quadraticCurveTo(bx, by, bx + rr, by);
    x.closePath();
    x.fillStyle = 'rgba(13,17,23,0.94)';
    x.fill();
    x.strokeStyle = 'rgba(255,217,125,0.82)';
    x.lineWidth = 4;
    x.lineJoin = 'round';
    x.stroke();
    x.font = font;
    x.fillStyle = '#ffd97d';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    for (let i = 0; i < lines.length; i++) {
      x.fillText(lines[i], cw / 2, by + padY + lh * (i + 0.5));
    }
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    tex.minFilter = T.LinearFilter;
    tex.magFilter = T.LinearFilter;
    const sprite = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    const unitsPerPx = 1 / 160;
    sprite.scale.set(cw * unitsPerPx, ch * unitsPerPx, 1);
    sprite.center.set(0.5, 0);
    sprite.renderOrder = 25;
    return sprite;
  }
  function worldPos(g, x, y) {
    return new T.Vector3(x - g.w / 2, 0, y - g.h / 2);
  }
  function disposeObject(obj) {
    if (!obj) return;
    obj.traverse(child => {
      if (child.geometry) child.geometry.dispose();
      if (!child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    });
  }

  /* ---------------- Static furniture builders ---------------- */
  function makeDesk(o, home = false) {
    const g = new T.Group();
    box(g, home ? 1.15 : 1.0, 0.12, home ? 0.78 : 0.72, home ? 0x8a6242 : 0x6b5138, 0, 0.78, 0);
    for (const lx of [-0.4, 0.4]) for (const lz of [-0.25, 0.25]) {
      box(g, 0.09, 0.75, 0.09, 0x3a2c20, lx, 0.38, lz);
    }
    const screen = box(g, 0.44, 0.3, 0.07, 0x141a22, 0, 1.13, -0.08);
    const screenMat = material(0x1f6feb, { emissive: 0x0b2b55, emissiveIntensity: 0.8 });
    const display = new T.Mesh(new T.BoxGeometry(0.35, 0.22, 0.015), screenMat);
    display.position.set(0, 1.13, -0.037);
    g.add(display);
    box(g, 0.06, 0.22, 0.06, 0x0d1117, 0, 0.94, -0.08);
    g.userData.screenMat = screenMat;
    g.userData.deskRef = o;
    return g;
  }
  function makePlant(o) {
    const g = new T.Group();
    cylinder(g, 0.17, 0.12, 0.28, 0x5a3a24, 0, 0.14, 0);
    for (const [x, y, z, r] of [[0,.55,0,.25],[-.16,.42,.04,.18],[.16,.43,-.03,.18],[0,.36,.14,.17]]) {
      sphere(g, r, 0x2e7d44, x, y, z);
    }
    return g;
  }
  function makeParkTree() {
    const g = new T.Group();
    cylinder(g, 0.12, 0.17, 0.9, 0x5b3b26, 0, 0.45, 0, 10);
    sphere(g, 0.55, 0x255b32, 0, 1.15, 0);
    sphere(g, 0.38, 0x2f7040, -0.32, 1.0, 0.06);
    sphere(g, 0.4, 0x2f7040, 0.3, 1.02, -0.04);
    sphere(g, 0.32, 0x3f8a4d, 0, 1.48, 0);
    return g;
  }
  function makeParkBench() {
    const g = new T.Group();
    for (const x of [-0.42, 0.42]) {
      box(g, 0.08, 0.42, 0.08, 0x3a2d20, x, 0.21, 0);
      box(g, 0.08, 0.55, 0.08, 0x3a2d20, x, 0.55, -0.22);
    }
    box(g, 1.05, 0.09, 0.32, 0x9b6b3f, 0, 0.46, 0);
    box(g, 1.05, 0.28, 0.07, 0x9b6b3f, 0, 0.76, -0.22);
    for (const y of [0.68, 0.8]) box(g, 0.98, 0.025, 0.02, 0xc38b52, 0, y, -0.175);
    return g;
  }
  function makeParkPond() {
    const g = new T.Group();
    const rim = cylinder(g, 1.15, 1.22, 0.12, 0x77a66d, 0, 0.04, 0, 28);
    rim.scale.z = 0.72;
    const water = cylinder(g, 1.02, 1.02, 0.08, 0x3c88b8, 0, 0.12, 0, 28, { transparent: true, opacity: 0.82, roughness: 0.25 });
    water.scale.z = 0.72;
    for (const [x, z] of [[-0.32, -0.08], [0.35, 0.1]]) {
      const duck = new T.Group();
      sphere(duck, 0.11, 0xf4f1de, 0, 0.27, 0);
      sphere(duck, 0.065, 0xe6edf3, 0.09, 0.34, 0);
      box(duck, 0.07, 0.025, 0.04, 0xf0a832, 0.16, 0.34, 0);
      duck.position.set(x, 0, z);
      g.add(duck);
    }
    return g;
  }
  function makeCoffee() {
    const g = new T.Group();
    box(g, 0.68, 0.8, 0.58, 0x3b2f4a, 0, 0.4, 0);
    box(g, 0.36, 0.25, 0.05, 0x15101d, 0, 0.48, 0.31);
    cylinder(g, 0.11, 0.11, 0.18, 0xc4b5fd, 0.18, 0.36, 0.34);
    sphere(g, 0.035, 0x3fb950, 0.23, 0.7, 0.31);
    return g;
  }
  function makePrinter() {
    const g = new T.Group();
    box(g, 0.9, 0.56, 0.7, 0x2c3a4a, 0, 0.3, 0);
    box(g, 0.62, 0.08, 0.4, 0x111820, 0, 0.62, 0);
    box(g, 0.5, 0.025, 0.06, 0x080b10, 0, 0.34, 0.36);
    sphere(g, 0.035, 0xff5f57, 0.3, 0.47, 0.36, { emissive: 0xaa1111, emissiveIntensity: 1 });
    const label = makeLabel('SYNTH-E', '#c9d1d9', 256, 80, 0.7);
    label.position.set(0, 0.42, 0.38);
    g.add(label);
    return g;
  }
  function makeCooler() {
    const g = new T.Group();
    cylinder(g, 0.25, 0.28, 0.55, 0xbcd8e6, 0, 0.28, 0);
    cylinder(g, 0.17, 0.17, 0.3, 0x79c0ff, 0, 0.72, 0, 12, { transparent: true, opacity: 0.75 });
    return g;
  }
  function makeCouch() {
    const g = new T.Group();
    box(g, 1.25, 0.32, 0.72, 0x7c3f63, 0, 0.28, 0);
    box(g, 1.25, 0.5, 0.2, 0x522741, 0, 0.62, -0.27);
    box(g, 0.54, 0.12, 0.56, 0x9a547e, -0.32, 0.49, 0.04);
    box(g, 0.54, 0.12, 0.56, 0x9a547e, 0.32, 0.49, 0.04);
    box(g, 0.22, 0.14, 0.16, 0xffd97d, -0.38, 0.62, 0.07);
    box(g, 0.22, 0.14, 0.16, 0xc4b5fd, 0.38, 0.62, 0.07);
    return g;
  }
  function makeJiggler() {
    const g = new T.Group();
    box(g, 0.48, 0.2, 0.4, 0x3b4252, 0, 0.12, 0);
    box(g, 0.15, 0.07, 0.22, 0xe6edf3, 0, 0.27, 0);
    sphere(g, 0.025, 0x3fb950, 0.17, 0.23, 0.14, { emissive: 0x3fb950, emissiveIntensity: 1 });
    return g;
  }
  function makeBike(delivery = false) {
    const g = new T.Group();
    const wheelY = 0.34;
    for (const x of [-0.42, 0.42]) {
      const wheel = new T.Mesh(new T.TorusGeometry(0.29, 0.025, 7, 20), material(0x151a20));
      wheel.position.set(x, wheelY, 0);
      wheel.castShadow = true;
      g.add(wheel);
      const hub = cylinder(g, 0.035, 0.035, 0.05, 0xf0a832, x, wheelY, 0, 10);
      hub.rotation.x = Math.PI / 2;
    }
    const frameMat = material(0xf0a832, { metalness: 0.35 });
    const frame = new T.Group();
    g.add(frame);
    const pts = {
      rear: new T.Vector3(-0.42, wheelY, 0), front: new T.Vector3(0.42, wheelY, 0),
      crank: new T.Vector3(-0.04, wheelY, 0), seat: new T.Vector3(-0.18, 0.82, 0),
      bars: new T.Vector3(0.28, 0.88, 0),
    };
    const bar = (a, b, r = 0.025) => {
      const dir = new T.Vector3().subVectors(b, a);
      const m = new T.Mesh(new T.CylinderGeometry(r, r, dir.length(), 7), frameMat);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
      frame.add(m);
    };
    bar(pts.rear, pts.seat); bar(pts.seat, pts.crank); bar(pts.crank, pts.rear);
    bar(pts.seat, pts.bars); bar(pts.bars, pts.front); bar(pts.crank, pts.front);
    box(g, 0.22, 0.045, 0.12, 0x1c2128, -0.19, 0.87, 0);
    box(g, 0.05, 0.05, 0.34, 0xc9d1d9, 0.28, 0.9, 0);
    if (delivery) {
      box(g, 0.44, 0.38, 0.42, 0xd6c39a, -0.55, 0.88, 0);
      box(g, 0.45, 0.08, 0.43, 0xb3473c, -0.55, 1.02, 0);
      const cargo = makeLabel('A', '#3a2508', 128, 96, 0.6);
      cargo.position.set(-0.55, 0.9, 0.23);
      g.add(cargo);
    }
    return g;
  }
  function makeBikeRack(label) {
    const g = new T.Group();
    box(g, 1.15, 0.06, 0.5, 0x26313c, 0, 0.06, 0);
    for (const x of [-0.34, 0.34]) {
      box(g, 0.06, 0.55, 0.06, 0x6e7b88, x, 0.31, 0);
    }
    const b1 = makeBike(false); b1.position.set(-0.3, 0, 0); b1.scale.setScalar(0.75); g.add(b1);
    const b2 = makeBike(false); b2.position.set(0.3, 0, 0.05); b2.scale.setScalar(0.75); b2.rotation.y = Math.PI; g.add(b2);
    const sign = makeSign(label || 'BIKES', '#17202b', '#79c0ff', 1.2, 0.3);
    sign.position.set(0, 1.15, 0);
    g.add(sign);
    return g;
  }
  function makeBurgerCounter() {
    const g = new T.Group();
    box(g, 2.8, 0.85, 0.85, 0xa34838, 0, 0.43, 0);
    box(g, 2.95, 0.1, 0.98, 0xf0e2c4, 0, 0.91, 0);
    for (const x of [-0.95, 0.95]) {
      cylinder(g, 0.03, 0.03, 0.42, 0x3a332c, x, 1.16, 0);
      sphere(g, 0.1, 0xffb454, x, 1.39, 0, { emissive: 0xff8c32, emissiveIntensity: 1.2 });
    }
    const sign = makeSign('BURGER LOCATION A', '#6b2d24', '#ffd97d', 2.2, 0.55);
    sign.position.set(0, 1.75, -0.1);
    g.add(sign);
    const a = makeLabel('A', '#3a2508', 128, 96, 0.9);
    a.position.set(0, 1.02, 0.45);
    g.add(a);
    return g;
  }
  function makeBurgerTable() {
    const g = new T.Group();
    cylinder(g, 0.08, 0.1, 0.45, 0x3a2a20, 0, 0.23, 0);
    cylinder(g, 0.55, 0.55, 0.08, 0xd8c7a1, 0, 0.5, 0, 18);
    box(g, 0.25, 0.05, 0.2, 0xb3473c, -0.15, 0.57, 0.05);
    box(g, 0.16, 0.15, 0.16, 0xf0a832, 0.2, 0.62, -0.05);
    return g;
  }
  function makeTaxi() {
    const g = new T.Group();
    box(g, 1.45, 0.42, 0.78, 0xe6edf3, 0, 0.55, 0);
    box(g, 1.47, 0.1, 0.79, 0xf0a832, 0, 0.48, 0);
    box(g, 0.85, 0.38, 0.66, 0x18324a, -0.08, 0.9, 0, { metalness: 0.25, roughness: 0.25 });
    for (const x of [-0.5, 0.5]) for (const z of [-0.4, 0.4]) {
      const wheel = cylinder(g, 0.18, 0.18, 0.1, 0x0d1117, x, 0.28, z, 14);
      wheel.rotation.x = Math.PI / 2;
      cylinder(g, 0.08, 0.08, 0.11, 0x58a6ff, x, 0.28, z, 12).rotation.x = Math.PI / 2;
    }
    cylinder(g, 0.16, 0.18, 0.12, 0x161b22, 0, 1.18, 0);
    sphere(g, 0.07, 0x58a6ff, 0, 1.27, 0, { emissive: 0x58a6ff, emissiveIntensity: 1.5 });
    const label = makeLabel('SYNTH-CAB', '#ffd97d', 384, 80, 0.7);
    label.position.set(0, 1.58, 0);
    g.add(label);
    return g;
  }
  function makePerson(hue, label, isPlayer) {
    const g = new T.Group();
    const shirt = new T.Color(`hsl(${hue}, ${isPlayer ? 55 : 45}%, ${isPlayer ? 50 : 46}%)`);
    const pants = 0x1c2128;
    const skin = 0xe8b98a;
    box(g, 0.12, 0.48, 0.13, pants, -0.12, 0.25, 0);
    box(g, 0.12, 0.48, 0.13, pants, 0.12, 0.25, 0);
    box(g, 0.46, 0.52, 0.26, shirt, 0, 0.76, 0);
    box(g, 0.1, 0.42, 0.11, shirt, -0.3, 0.75, 0);
    box(g, 0.1, 0.42, 0.11, shirt, 0.3, 0.75, 0);
    sphere(g, 0.18, skin, 0, 1.17, 0);
    const hair = new T.Mesh(new T.SphereGeometry(0.185, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), material(isPlayer ? 0x3a2b1a : 0x241a12));
    hair.position.set(0, 1.22, 0);
    g.add(hair);
    if (isPlayer) {
      const tie = new T.Mesh(new T.ConeGeometry(0.055, 0.28, 4), material(0xd4a017));
      tie.position.set(0, 0.77, 0.15);
      tie.rotation.x = Math.PI;
      g.add(tie);
    }
    const tag = makeLabel(label, isPlayer ? '#ffd97d' : '#c9d1d9', 512, 112, label.length > 18 ? 1.35 : 1);
    tag.position.set(0, 1.63, 0);
    g.add(tag);
    return g;
  }
  function makeTaskMarker() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#ffd97d';
    x.beginPath(); x.arc(64, 64, 52, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#1a1000'; x.font = '900 86px Inter, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('!', 64, 70);
    const tex = new T.CanvasTexture(c);
    const sprite = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set(0.55, 0.55, 1);
    sprite.renderOrder = 15;
    return sprite;
  }
  function makeVacuum() {
    const g = new T.Group();
    cylinder(g, 0.34, 0.38, 0.18, 0xd8dee9, 0, 0.13, 0, 20);
    cylinder(g, 0.25, 0.25, 0.08, 0x2e3440, 0, 0.25, 0, 20);
    sphere(g, 0.055, 0x88c0d0, 0.12, 0.3, 0, { emissive: 0x88c0d0, emissiveIntensity: 1 });
    const tag = makeLabel('ROBBIE-9', '#88c0d0', 256, 80, 0.6);
    tag.position.set(0, 0.65, 0);
    g.add(tag);
    return g;
  }

  function makeLawnMower() {
    const g = new T.Group();
    box(g, 0.78, 0.16, 0.58, 0x2f6b3c, 0, 0.16, 0);
    box(g, 0.56, 0.2, 0.42, 0x3f8a4d, 0, 0.32, 0);
    for (const [x, z] of [[-0.32,-0.24],[0.32,-0.24],[-0.32,0.24],[0.32,0.24]]) {
      const wheel = cylinder(g, 0.09, 0.09, 0.07, 0x17202a, x, 0.09, z, 10);
      wheel.rotation.z = Math.PI / 2;
    }
    const blade = box(g, 0.46, 0.02, 0.05, 0xd7f5dc, 0, 0.05, 0, { emissive: 0x7ee787, emissiveIntensity: 0.25 });
    blade.rotation.y = 0.6;
    const tag = makeLabel('TURF-BOT', '#7ee787', 256, 80, 0.6);
    tag.position.set(0, 0.68, 0);
    g.add(tag);
    return g;
  }

  /* ---------------- Static map construction ---------------- */
  function addFloor(root, w, h, colors, loc) {
    const geo = new T.BoxGeometry(0.98, 0.12, 0.98);
    const mats = [material(colors[0]), material(colors[1])];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const tile = new T.Mesh(geo, mats[(x + y) % 2]);
        tile.position.set(x + 0.5 - w / 2, -0.06, y + 0.5 - h / 2);
        tile.receiveShadow = true;
        root.add(tile);
      }
    }
    if (loc === 'office') {
      const rug = box(root, 3.1, 0.025, 1.65, 0x31404f, 0, 0.015, 0);
      rug.receiveShadow = true;
      const curb = worldPos({ w, h }, state.officeCurb.x, state.officeCurb.y);
      box(root, 1.15, 0.035, 1.15, 0x6b5b2d, curb.x, 0.02, curb.z);
    } else if (loc === 'home') {
      box(root, 2.8, 0.025, 1.6, 0x6b3f3a, 0, 0.015, 0.25);
      const curb = worldPos({ w, h }, state.homeCurb.x, state.homeCurb.y);
      box(root, 1.15, 0.035, 1.15, 0x6b5b2d, curb.x, 0.02, curb.z);
      // Warm floor lamp beside the couch + a knitted throw over the arm
      const lp = worldPos({ w, h }, state.homeCouch.x + 0.78, state.homeCouch.y + 0.42);
      cylinder(root, 0.12, 0.15, 0.06, 0x3a2d24, lp.x, 0.03, lp.z, 14);
      cylinder(root, 0.025, 0.025, 0.95, 0x5b4636, lp.x, 0.5, lp.z, 8);
      sphere(root, 0.2, 0xe8a75f, lp.x, 1.0, lp.z, { emissive: 0xff9a4a, emissiveIntensity: 0.65 });
      const lampLight = new T.PointLight(0xffb46b, 1.5, 7, 2);
      lampLight.position.set(lp.x, 1.15, lp.z);
      root.add(lampLight);
      const couch = worldPos({ w, h }, state.homeCouch.x, state.homeCouch.y);
      const throwBlanket = box(root, 0.28, 0.05, 0.55, 0xb56b4b, couch.x - 0.43, 0.84, couch.z, { roughness: 1 });
      throwBlanket.rotation.z = -0.12;
    } else if (loc === 'burger') {
      for (let x = 2; x <= 7; x++) {
        const p = worldPos({ w, h }, x, 2.2);
        box(root, 0.96, 0.025, 0.96, x % 2 ? 0xd8c7a1 : 0xb3473c, p.x, 0.015, p.z);
      }
      const pad = worldPos({ w, h }, state.burgerDeliverySpot.x, state.burgerDeliverySpot.y);
      const padMesh = box(root, 1.35, 0.035, 1.35, 0xf0a832, pad.x, 0.025, pad.z, { transparent: true, opacity: 0.5 });
      const deliveryLabel = makeSign('BICYCLE DELIVERY', '#5c3a0b', '#ffd97d', 1.8, 0.42);
      deliveryLabel.position.set(pad.x, 0.65, pad.z);
      root.add(deliveryLabel);
      root.userData.pulse = padMesh;
      const rack = worldPos({ w, h }, state.burgerBike.x, state.burgerBike.y + 0.65);
      box(root, 1.4, 0.025, 1.1, 0x274258, rack.x, 0.02, rack.z);
    } else if (loc === 'park') {
      const path = [[5,8.8],[5,7.4],[4.4,6.2],[5,5],[6,4.2],[7,3.4],[7.6,2.4],[6,4.2],[4.5,3.6],[3.2,3.2],[2.3,2.5]];
      for (const [px, py] of path) {
        const p = worldPos({ w, h }, px, py);
        box(root, 0.7, 0.025, 0.7, 0xb7a57c, p.x, 0.015, p.z);
      }
      const rack = worldPos({ w, h }, state.parkBike.x, state.parkBike.y + 0.65);
      box(root, 1.4, 0.025, 1.1, 0x274258, rack.x, 0.02, rack.z);
      const sign = makeSign('PARK', '#1d3a2a', '#7ee787', 1.4, 0.42);
      sign.position.set(0, 1.0, -4.4);
      root.add(sign);
    }
  }
  function buildMap(loc) {
    const root = new T.Group();
    root.userData.monitors = [];
    if (loc === 'commute') return buildCommute(root);
    const w = loc === 'home' ? HOME_W : loc === 'burger' ? BURGER_W : loc === 'park' ? PARK_W : GRID_W;
    const h = loc === 'home' ? HOME_H : loc === 'burger' ? BURGER_H : loc === 'park' ? PARK_H : GRID_H;
    const floorColors = loc === 'home' ? [0x523a2a, 0x493324]
      : loc === 'burger' ? [0x6b4a35, 0x62432f]
      : loc === 'park' ? [0x3d7044, 0x38683f]
      : [0x2a3242, 0x262e3d];
    addFloor(root, w, h, floorColors, loc);
    const obstacles = loc === 'home' ? state.homeObstacles
      : loc === 'burger' ? state.burgerObstacles
      : loc === 'park' ? state.parkObstacles
      : state.obstacles;
    for (const o of obstacles) {
      let obj = null;
      if (o.plant) obj = makePlant(o);
      else if (o.solid === 'homeDesk') { obj = makeDesk(o, true); root.userData.monitors.push({ mat: obj.userData.screenMat, desk: o }); }
      else if (o.solid === 'espresso') obj = makeCoffee();
      else if (o.solid === 'couch') obj = makeCouch();
      else if (o.solid === 'jiggler') obj = makeJiggler();
      else if (o.solid === 'bikeRack') obj = makeBikeRack(loc === 'burger' ? 'BIKES' : 'BURGER A');
      else if (o.solid === 'parkBikeRack') obj = makeBikeRack(loc === 'park' ? 'HOME / OFFICE' : 'PARK');
      else if (o.solid === 'parkTree') obj = makeParkTree();
      else if (o.solid === 'parkBench') obj = makeParkBench();
      else if (o.solid === 'parkPond') obj = makeParkPond();
      else if (o.solid === 'burgerCounter') obj = makeBurgerCounter();
      else if (o.solid === 'burgerTable') obj = makeBurgerTable();
      else if (o.solid === 'coffee') obj = makeCoffee();
      else if (o.solid === 'printer') obj = makePrinter();
      else if (o.solid === 'cooler') obj = makeCooler();
      else { obj = makeDesk(o, false); root.userData.monitors.push({ mat: obj.userData.screenMat, desk: o }); }
      if (!obj) continue;
      const p = worldPos({ w, h }, o.x, o.y);
      obj.position.set(p.x, 0, p.z);
      root.add(obj);
    }
    if (loc === 'office') {
      const taxi = makeTaxi();
      const p = worldPos({ w, h }, -0.85, 6.5);
      taxi.position.set(p.x, 0, p.z);
      taxi.rotation.y = Math.PI / 2;
      root.add(taxi);
    } else if (loc === 'home') {
      const taxi = makeTaxi();
      const p = worldPos({ w, h }, 4, 8.7);
      taxi.position.set(p.x, 0, p.z);
      root.add(taxi);
    }
    return root;
  }
  function buildCommute(root) {
    const ground = box(root, 80, 0.2, 30, 0x151a22, 0, -0.15, 0);
    ground.receiveShadow = true;
    box(root, 80, 0.12, 8, 0x252c37, 0, 0, 0);
    box(root, 80, 0.14, 3.2, 0x1a1f27, 0, 0.02, 2.5);
    box(root, 80, 0.14, 3.2, 0x3b82a0, 0, 0.02, -2.8);
    const dashes = [];
    for (let i = 0; i < 18; i++) {
      const dash = box(root, 2, 0.025, 0.09, 0xffd97d, -36 + i * 4.2, 0.1, 0);
      dashes.push(dash);
    }
    const buildings = [];
    for (let i = -8; i <= 8; i++) {
      const bh = 1.8 + (Math.abs(i * 37) % 5);
      const building = new T.Group();
      building.position.set(i * 3.2, 0, -6.5 - (i % 3) * 0.5);
      building.userData.baseX = i * 3.2;
      box(building, 1.4, bh, 1.1, 0x141d31, 0, bh / 2, 0);
      if (i % 2 === 0) box(building, 0.18, 0.18, 0.05, 0xffd97d, 0, bh * 0.65, 0.57);
      root.add(building);
      buildings.push(building);
    }
    const taxi = makeTaxi();
    taxi.position.set(0, 0.12, 0);
    taxi.rotation.y = Math.PI / 2;
    root.add(taxi);
    const bike = makeBike(true);
    bike.position.set(0, 0.12, -2.8);
    bike.scale.setScalar(1.25);
    root.add(bike);
    root.userData.taxi = taxi;
    root.userData.bike = bike;
    root.userData.dashes = dashes;
    root.userData.buildings = buildings;
    return root;
  }

  /* ---------------- Dynamic entities ---------------- */
  function ensure(key, factory) {
    let obj = entities.get(key);
    if (!obj) {
      obj = factory();
      entities.set(key, obj);
      dynamicRoot.add(obj);
    }
    return obj;
  }
  function placeAt(obj, g, x, y, z) {
    obj.position.set(x - g.w / 2, y, z - g.h / 2);
  }
  function syncDynamic() {
    const needed = new Set();
    const loc = state.location;
    const g = activeGrid();
    if (loc !== 'commute') {
      const player = ensure('player', () => makePerson(32, 'YOU', true));
      needed.add('player');
      placeAt(player, g, state.player.x, Math.abs(Math.sin(state.player.bob)) * 0.035, state.player.y);
      player.rotation.y = state.player.moving ? Math.sin(state.player.bob * 0.5) * 0.12 : 0;
    }

    if (loc === 'office') {
      state.coworkers.forEach((c, i) => {
        const key = `coworker-${i}-${c.name}`;
        const obj = ensure(key, () => makePerson(c.hue, c.name.toUpperCase(), false));
        needed.add(key);
        placeAt(obj, g, c.x, 0, c.y);
      });
      if (state.walker) {
        const w = state.walker;
        const key = `walker-${w.name}`;
        const obj = ensure(key, () => makePerson(220, w.name.split(' ')[0].toUpperCase(), false));
        needed.add(key);
        placeAt(obj, g, w.x, 0, w.y);
      }
    } else if (loc === 'burger') {
      state.burgerWorkers.forEach((w, i) => {
        const label = `${w.name.split(' ')[0].toUpperCase()} · OPTIMIZED`;
        const key = `burger-worker-${i}-${label}`;
        const obj = ensure(key, () => makePerson(w.hue, label, false));
        needed.add(key);
        placeAt(obj, g, w.x, 0, w.y);
      });
    } else if (loc === 'home' && state.vacuum) {
      const v = state.vacuum;
      const obj = ensure('vacuum', makeVacuum);
      needed.add('vacuum');
      placeAt(obj, g, v.x, 0, v.y);
      obj.rotation.y += 0.04;
    } else if (loc === 'park' && state.mower) {
      const m = state.mower;
      const obj = ensure('lawnMower', makeLawnMower);
      needed.add('lawnMower');
      placeAt(obj, g, m.x, 0, m.y);
      obj.rotation.y = Math.sin(performance.now() / 700) * 0.08;
    }

    if (loc === 'office') {
      state.tasks.forEach((t, i) => {
        const key = `task-${state.desks.indexOf(t.desk)}-${i}`;
        const marker = ensure(key, makeTaskMarker);
        needed.add(key);
        placeAt(marker, g, t.desk.x, 1.65 + Math.sin(performance.now() / 300 + i) * 0.12, t.desk.y);
      });
    } else if (loc === 'home' && state.homeDesk.hasTask) {
      const marker = ensure('home-task', makeTaskMarker);
      needed.add('home-task');
      placeAt(marker, g, state.homeDesk.x, 1.65 + Math.sin(performance.now() / 300) * 0.12, state.homeDesk.y);
    }

    if (state.chatFocus > 0.02 && state.chatLine && state.chatPartner) {
      const key = 'chat-bubble';
      let bubble = entities.get(key);
      if (!bubble || bubble.userData.line !== state.chatLine) {
        if (bubble) { dynamicRoot.remove(bubble); disposeObject(bubble); entities.delete(key); }
        bubble = makeChatBubble(state.chatLine);
        bubble.userData.line = state.chatLine;
        entities.set(key, bubble);
        dynamicRoot.add(bubble);
      }
      needed.add(key);
      bubble.material.opacity = clamp(state.chatZoom, 0, 1);
      const px = (state.player.x + state.chatPartner.x) / 2;
      const py = (state.player.y + state.chatPartner.y) / 2;
      placeAt(bubble, g, px, 1.85, py);
    }

    for (const [key, obj] of entities) {
      if (!needed.has(key)) {
        dynamicRoot.remove(obj);
        disposeObject(obj);
        entities.delete(key);
      }
    }
  }
  function syncStatic() {
    const loc = state.location;
    if (loc !== currentLoc) {
      if (currentStatic) staticRoot.remove(currentStatic);
      if (!staticCache[loc]) staticCache[loc] = buildMap(loc);
      currentStatic = staticCache[loc];
      currentLoc = loc;
      staticRoot.add(currentStatic);
    }
    if (!currentStatic) return;
    for (const m of currentStatic.userData.monitors || []) {
      const active = typeof isEmployeeAtDesk === 'function' ? isEmployeeAtDesk(m.desk) : true;
      m.mat.color.setHex(active ? 0x2f81f7 : 0x0b1220);
      m.mat.emissive.setHex(active ? 0x0b2b55 : 0x000000);
    }
    if (currentStatic.userData.pulse) {
      const pulse = 0.55 + 0.25 * Math.sin(performance.now() / 240);
      currentStatic.userData.pulse.material.opacity = pulse;
    }
    if (loc === 'commute' && state.commute) {
      const c = state.commute;
      currentStatic.userData.taxi.visible = c.mode !== 'bike';
      currentStatic.userData.bike.visible = c.mode === 'bike';
      currentStatic.userData.bike.userData.delivery = !!c.delivery;
      for (let i = 0; i < currentStatic.userData.dashes.length; i++) {
        const dash = currentStatic.userData.dashes[i];
        dash.position.x = ((i * 4.2 - c.roadOffset * 0.055 + 37.8) % 75.6) - 37.8;
      }
      // Parallax skyline: distant buildings drift slower than the road.
      if (currentStatic.userData.buildings) {
        const span = 17 * 3.2;
        const shift = c.roadOffset * 0.02;
        for (const b of currentStatic.userData.buildings) {
          const bx = b.userData.baseX - shift;
          b.position.x = ((bx + span / 2) % span + span) % span - span / 2;
        }
      }
    }
  }

  /* ---------------- Camera, sizing, and public API ---------------- */
  function resize() {
    const w = view.cw || 1152, h = view.ch || 720, dpr = view.dpr || 1;
    if (w === lastW && h === lastH && dpr === lastDpr) return;
    lastW = w; lastH = h; lastDpr = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  function updateCamera(dt) {
    const loc = state.location;
    const desired = new T.Vector3(0, 13, 11);
    const target = new T.Vector3(0, 0, 0);
    if (loc === 'commute') {
      desired.set(0, 8.5, 11.5);
    } else {
      const g = activeGrid();
      if (view.mobile) {
        target.set(state.player.x - g.w / 2, 0.35, state.player.y - g.h / 2);
        desired.set(target.x, 10.5, target.z + 8.2);
      } else {
        const dist = loc === 'office' ? 15.5 : 12.5;
        desired.set(0, dist, dist * 0.78);
        target.set(0, 0, 0);
      }
      if (state.chatZoom > 0.001 && state.chatPartner) {
        // Chat zoom should be a consistent proportion of the normal view
        // (home and office use different default distances).
        const e = clamp(state.chatZoom, 0, 1);
        const px = (state.player.x + state.chatPartner.x) / 2 - g.w / 2;
        const pz = (state.player.y + state.chatPartner.y) / 2 - g.h / 2;
        const base = view.mobile ? 10.5 : (loc === 'office' ? 15.5 : 12.5);
        const chatTarget = new T.Vector3(px, 0.8, pz);
        const chatDesired = new T.Vector3(px, base * 0.72, pz + base * 0.78 * 0.72);
        target.lerpVectors(target, chatTarget, e);
        desired.lerpVectors(desired, chatDesired, e);
      }
    }
    const blend = 1 - Math.pow(0.002, Math.max(0.001, dt));
    camera.position.lerp(desired, blend);
    camTarget.lerp(target, blend);
    camera.lookAt(camTarget);
  }
  function applyEnabled() {
    const fallback = document.getElementById('gameCanvas');
    if (fallback) fallback.style.opacity = enabled && renderer ? '0' : '1';
    if (canvas) canvas.style.display = enabled && renderer ? 'block' : 'none';
    if (viewBtn) {
      viewBtn.textContent = enabled && renderer ? '3D' : '2D';
      viewBtn.title = enabled && renderer ? '3D view (V to switch to 2D)' : '2D view (V to switch to 3D)';
    }
  }
  function setEnabled(value) {
    if (failed) return;
    enabled = !!value;
    applyEnabled();
    storeView();
  }
  function init() {
    try {
      const wrap = document.getElementById('wrap');
      const fallback = document.getElementById('gameCanvas');
      if (!wrap || !fallback) throw new Error('game canvas not found');
      canvas = document.createElement('canvas');
      canvas.id = 'game3d';
      canvas.setAttribute('aria-hidden', 'true');
      wrap.insertBefore(canvas, document.getElementById('vignette'));
      renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      renderer.outputColorSpace = T.SRGBColorSpace;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      scene = new T.Scene();
      scene.background = new T.Color(0x10141b);
      scene.fog = new T.Fog(0x10141b, 25, 60);
      camera = new T.PerspectiveCamera(44, 16 / 10, 0.1, 140);
      camera.position.set(0, 13, 11);
      staticRoot = new T.Group();
      dynamicRoot = new T.Group();
      scene.add(staticRoot, dynamicRoot);
      scene.add(new T.HemisphereLight(0xd8ecff, 0x4a3427, 1.65));
      const sun = new T.DirectionalLight(0xfff2d9, 2.1);
      sun.position.set(6, 15, 9);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -16; sun.shadow.camera.right = 16;
      sun.shadow.camera.top = 16; sun.shadow.camera.bottom = -16;
      sun.shadow.camera.near = 1; sun.shadow.camera.far = 45;
      scene.add(sun);
      enabled = storedView() !== '2d';
      viewBtn = document.getElementById('btnView');
      if (viewBtn) {
        viewBtn.addEventListener('click', () => {
          if (window.AudioSys && AudioSys.sfx) AudioSys.sfx('click');
          setEnabled(!enabled);
        });
      }
      window.addEventListener('resize', () => { lastW = 0; });
      applyEnabled();
    } catch (err) {
      failed = true;
      enabled = false;
      if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
      canvas = null;
      console.warn('3D renderer unavailable; using the 2D canvas.', err);
      applyEnabled();
    }
  }

  api.get = undefined;
  Object.defineProperty(api, 'enabled', { get() { return enabled && !!renderer; } });
  api.render = function render() {
    if (!enabled || !renderer) return;
    resize();
    syncStatic();
    syncDynamic();
    const now = performance.now();
    const dt = Math.min(0.05, (now - (lastTime || now)) / 1000 || 0.016);
    lastTime = now;
    updateCamera(dt);
    renderer.render(scene, camera);
  };
  api.toggle = function toggle() { setEnabled(!enabled); };
  api.setEnabled = setEnabled;
  api.invalidate = function invalidate() {
    if (staticRoot) {
      for (const child of [...staticRoot.children]) {
        staticRoot.remove(child);
        disposeObject(child);
      }
    }
    for (const key of Object.keys(staticCache)) delete staticCache[key];
    currentLoc = null;
    currentStatic = null;
    for (const [key, obj] of entities) {
      dynamicRoot.remove(obj);
      disposeObject(obj);
      entities.delete(key);
    }
  };
  api.screenToGround = function screenToGround(clientX, clientY) {
    if (!renderer || !camera) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    if (!raycaster.ray.intersectPlane(groundPlane, hitPoint)) return null;
    const g = activeGrid();
    return {
      ix: Math.max(0.6, Math.min(g.w - 0.6, hitPoint.x + g.w / 2)),
      iy: Math.max(0.6, Math.min(g.h - 0.6, hitPoint.z + g.h / 2)),
    };
  };
  init();
  return api;
})();
window.Game3D = Game3D;