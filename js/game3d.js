'use strict';
/* =========================================================================
   SYNERGY SURVIVAL — first-person 3D renderer (Three.js)
   The simulation, input, HUD, and DOM overlays remain in game.js; this module
   mirrors the same world state into a first-person 3D scene. Press V or the
   FPV/2D button to switch back to the original isometric canvas renderer.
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
  let fpViewRig = null;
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
    try { return localStorage.getItem('synergy_fpv_view'); } catch (e) { return null; }
  }
  function storeView() {
    try { localStorage.setItem('synergy_fpv_view', enabled ? 'fpv' : '2d'); } catch (e) {}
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
    if (home) {
      box(g, 1.15, 0.12, 0.78, 0x8a6242, 0, 0.78, 0);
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

    // Modern white workstation: thin laminate top, satin-metal legs,
    // slim monitor, wireless keyboard, and a compact task chair.
    box(g, 1.12, 0.07, 0.76, 0xf4f6f8, 0, 0.8, 0, { roughness: 0.38, metalness: 0.08 });
    for (const lx of [-0.46, 0.46]) for (const lz of [-0.27, 0.27]) {
      box(g, 0.055, 0.76, 0.055, 0x9aa4af, lx, 0.39, lz, { metalness: 0.62, roughness: 0.3 });
    }
    box(g, 0.95, 0.38, 0.035, 0xe1e5ea, 0, 0.53, 0.3);
    box(g, 0.48, 0.32, 0.055, 0xd7dde3, 0, 1.14, -0.08, { roughness: 0.35 });
    const screenMat = material(0x2f81f7, { emissive: 0x0b2b55, emissiveIntensity: 0.8, roughness: 0.22 });
    const display = new T.Mesh(new T.BoxGeometry(0.4, 0.245, 0.015), screenMat);
    display.position.set(0, 1.14, -0.047);
    g.add(display);
    box(g, 0.055, 0.2, 0.055, 0xaeb7c0, 0, 0.94, -0.08, { metalness: 0.5 });
    box(g, 0.28, 0.025, 0.1, 0xaeb7c0, 0, 0.83, -0.08, { metalness: 0.5 });
    box(g, 0.36, 0.018, 0.13, 0xe8ecef, 0, 0.845, 0.15, { roughness: 0.5 });
    // Chair: dark slate seat/back so it reads against the white floor.
    box(g, 0.48, 0.09, 0.44, 0x59636e, 0, 0.47, 0.72, { roughness: 0.72 });
    box(g, 0.46, 0.4, 0.08, 0x59636e, 0, 0.78, 0.91, { roughness: 0.72 });
    for (const cx of [-0.18, 0.18]) {
      box(g, 0.04, 0.42, 0.04, 0x8d98a3, cx, 0.23, 0.72, { metalness: 0.55 });
    }
    g.userData.screenMat = screenMat;
    g.userData.deskRef = o;
    return g;
  }
  function makePlant(o, modern = false) {
    const g = new T.Group();
    cylinder(g, 0.17, 0.12, 0.28, modern ? 0xe7ecef : 0x5a3a24, 0, 0.14, 0);
    if (modern) cylinder(g, 0.18, 0.18, 0.035, 0xf8fafc, 0, 0.28, 0);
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
  const POND_VERT = `
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
  // Rippled pond surface: concentric rings from a moving "drop" origin plus a fine
  // directional chop, shaded with a cheap fresnel-ish view-facing term.
  const POND_FRAG = `
uniform float uTime;
uniform vec3 uCamPos;
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vec2 p = vUv - 0.5;
  float t = uTime;
  // Layered ripples: two expanding drop rings + one ambient swell.
  float d1 = length(p - vec2(0.18 * sin(t * 0.6), 0.12 * cos(t * 0.5)));
  float d2 = length(p - vec2(-0.22 * cos(t * 0.45), -0.15 * sin(t * 0.7)));
  float ring1 = sin(d1 * 34.0 - t * 2.6) * exp(-d1 * 2.6);
  float ring2 = sin(d2 * 27.0 - t * 2.1 + 1.7) * exp(-d2 * 2.9);
  float swell = sin((p.x * 9.0 + p.y * 6.0) + t * 1.6) * 0.35;
  float h = ring1 * 0.75 + ring2 * 0.6 + swell * 0.35;
  vec3 deep = vec3(0.055, 0.23, 0.38);
  vec3 shallow = vec3(0.36, 0.66, 0.82);
  vec3 col = mix(deep, shallow, clamp(0.5 + h * 0.55, 0.0, 1.0));
  // View-dependent fresnel: edges reflect more sky than the center.
  vec3 viewDir = normalize(uCamPos - vWorldPos);
  float fresnel = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 3.0);
  col = mix(col, vec3(0.72, 0.83, 0.88), fresnel * 0.55);
  // Sparkle where ripple crests catch the light
  float crest = smoothstep(0.55, 0.95, h);
  col += vec3(0.55, 0.72, 0.78) * crest * 0.75;
  // Fake specular glint that sweeps across the surface
  float glint = pow(max(0.0, sin((p.x * 6.0 + p.y * 3.0) + t * 0.9)), 18.0);
  col += vec3(0.7, 0.85, 0.9) * glint * 0.5;
  gl_FragColor = vec4(col, 0.94);
}`;
  function makePondWater() {
    const geo = new T.CircleGeometry(1.02, 40);
    geo.rotateX(-Math.PI / 2);
    const mat = new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCamPos: { value: new T.Vector3() } },
      vertexShader: POND_VERT,
      fragmentShader: POND_FRAG,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.scale.set(1, 1, 0.72);
    mesh.position.y = 0.125;
    mesh.name = 'pondWater';
    return mesh;
  }
  function makeParkPond() {
    const g = new T.Group();
    const rim = cylinder(g, 1.15, 1.22, 0.12, 0x77a66d, 0, 0.04, 0, 28);
    rim.scale.z = 0.72;
    const water = makePondWater();
    g.add(water);
    g.userData.water = water;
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
  function makeCoffee(modern = false) {
    const g = new T.Group();
    box(g, 0.68, 0.8, 0.58, modern ? 0xf0f2f4 : 0x3b2f4a, 0, 0.4, 0, modern ? { roughness: 0.35 } : {});
    box(g, 0.36, 0.25, 0.05, modern ? 0x20262d : 0x15101d, 0, 0.48, 0.31);
    cylinder(g, 0.11, 0.11, 0.18, modern ? 0xd7dde3 : 0xc4b5fd, 0.18, 0.36, 0.34);
    sphere(g, 0.035, 0x3fb950, 0.23, 0.7, 0.31);
    return g;
  }
  function makePrinter() {
    const g = new T.Group();
    box(g, 0.9, 0.56, 0.7, 0xe9edf0, 0, 0.3, 0, { roughness: 0.38 });
    box(g, 0.62, 0.08, 0.4, 0xcbd3da, 0, 0.62, 0);
    box(g, 0.5, 0.025, 0.06, 0x20262d, 0, 0.34, 0.36);
    sphere(g, 0.035, 0xff5f57, 0.3, 0.47, 0.36, { emissive: 0xaa1111, emissiveIntensity: 1 });
    const label = makeLabel('SYNTH-E', '#39434e', 256, 80, 0.7);
    label.position.set(0, 0.42, 0.38);
    g.add(label);
    return g;
  }
  function makeCooler() {
    const g = new T.Group();
    cylinder(g, 0.25, 0.28, 0.55, 0xf0f3f5, 0, 0.28, 0);
    cylinder(g, 0.17, 0.17, 0.3, 0x79c0ff, 0, 0.72, 0, 12, { transparent: true, opacity: 0.75 });
    return g;
  }
  function makeBookshelf() {
  const g = new T.Group();
  box(g, 1.06, 1.22, 0.34, 0x5a4030, 0, 0.61, 0);
  box(g, 1.0, 0.06, 0.3, 0x3a2a20, 0, 0.1, 0.02);
  const palette = [0xb85450, 0xd19a66, 0xe5c07b, 0x98c379, 0x61afef, 0xc678dd, 0x56b6c2];
  for (const y of [0.42, 0.74, 1.06]) {
    box(g, 0.94, 0.045, 0.3, 0x3a2a20, 0, y - 0.12, 0.02);
    for (let i = 0; i < 6; i++) {
      const hgt = 0.2 + ((i * 37 + (y * 100 | 0)) % 10) * 0.008;
      box(g, 0.075, hgt, 0.2, palette[(i * 3 + (y * 10 | 0)) % palette.length], -0.36 + i * 0.14, y + hgt / 2 - 0.12, 0.03);
    }
  }
  return g;
}
function makeCatBed() {
  const g = new T.Group();
  cylinder(g, 0.27, 0.3, 0.14, 0x8a5a44, 0, 0.07, 0, 16);
  cylinder(g, 0.19, 0.19, 0.08, 0xc9a184, 0, 0, 0.15, 0, 16);
  return g;
}
function makeCat() {
  const g = new T.Group();
  const fur = 0x2e2a28;
  // Loaf-capable body (low and wide); legs slide in when standing/walking.
  const body = sphere(g, 0.16, fur, 0, 0.16, 0);
  body.scale.set(1.25, 0.62, 0.82);
  const head = sphere(g, 0.088, fur, 0.155, 0.21, 0);
  head.scale.set(1, 0.92, 0.9);
  for (const [ex, ez] of [[0.19, 0.055], [0.19, -0.055]]) {
    const ear = new T.Mesh(new T.ConeGeometry(0.026, 0.055, 6), material(fur));
    ear.position.set(ex, 0.285, ez);
    g.add(ear);
  }
  const tail = new T.Mesh(new T.TorusGeometry(0.075, 0.024, 6, 10, Math.PI * 1.15), material(fur));
  tail.position.set(-0.15, 0.16, 0.03);
  tail.rotation.x = Math.PI / 2.1;
  tail.rotation.z = 0.5;
  g.add(tail);
  const legs = [];
  for (const [lx, lz] of [[0.09, 0.06], [0.09, -0.06], [-0.09, 0.06], [-0.09, -0.06]]) {
    const leg = cylinder(g, 0.022, 0.022, 0.14, fur, lx, 0.07, lz, 6);
    legs.push(leg);
  }
  g.userData.legs = legs;
  g.userData.body = body;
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
  function makeFirstPersonRig() {
    const rig = new T.Group();
    const part = (w, h, d, color, x, y, z, rx = 0, rz = 0) => {
      const mat = new T.MeshBasicMaterial({
        color, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
      });
      const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, 0, rz);
      mesh.renderOrder = 100;
      rig.add(mesh);
      return mesh;
    };
    // Low-poly forearms at the bottom edge of the view. Keeping them as
    // camera children avoids clipping through nearby desks and walls.
    part(0.14, 0.14, 0.44, 0xb37a32, -0.32, -0.30, -0.57, -0.38, -0.12);
    part(0.12, 0.105, 0.20, 0xe8b98a, -0.28, -0.245, -0.84, -0.22, -0.08);
    part(0.14, 0.14, 0.44, 0xb37a32, 0.32, -0.30, -0.57, -0.38, 0.12);
    part(0.12, 0.105, 0.20, 0xe8b98a, 0.28, -0.245, -0.84, -0.22, 0.08);
    rig.visible = false;
    return rig;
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
  function makeTapMarker() {
    const g = new T.Group();
    const ring = new T.Mesh(
      new T.RingGeometry(0.26, 0.38, 32),
      new T.MeshBasicMaterial({ color: 0xffd97d, transparent: true, opacity: 0.9, side: T.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    g.add(ring);
    const dot = new T.Mesh(
      new T.CircleGeometry(0.075, 16),
      new T.MeshBasicMaterial({ color: 0xffd97d, transparent: true, opacity: 0.9, depthWrite: false })
    );
    dot.rotation.x = -Math.PI / 2;
    dot.position.y = 0.03;
    g.add(dot);
    g.userData.ring = ring;
    g.userData.dot = dot;
    return g;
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
  function addPerimeter(root, w, h, loc) {
    const wallH = loc === 'park' ? 0.9 : 2.8;
    const wallColor = loc === 'home' ? 0x6a5140 : loc === 'burger' ? 0x5b382d : loc === 'park' ? 0x294c32 : 0xf2f4f7;
    const trimColor = loc === 'home' ? 0x3a2c24 : loc === 'burger' ? 0x322019 : loc === 'park' ? 0x1d3524 : 0xd5dbe1;
    const t = 0.12;
    box(root, w + t * 2, wallH, t, wallColor, 0, wallH / 2, -h / 2 - t / 2);
    box(root, w + t * 2, wallH, t, wallColor, 0, wallH / 2, h / 2 + t / 2);
    box(root, t, wallH, h, wallColor, -w / 2 - t / 2, wallH / 2, 0);
    box(root, t, wallH, h, wallColor, w / 2 + t / 2, wallH / 2, 0);
    box(root, w + t * 2, 0.12, t + 0.04, trimColor, 0, 0.06, -h / 2 - t / 2);
    box(root, w + t * 2, 0.12, t + 0.04, trimColor, 0, 0.06, h / 2 + t / 2);
    box(root, t + 0.04, 0.12, h, trimColor, -w / 2 - t / 2, 0.06, 0);
    box(root, t + 0.04, 0.12, h, trimColor, w / 2 + t / 2, 0.06, 0);
  }
  function addOfficeArchitecture(root, w, h) {
    // Bright acoustic ceiling with recessed-looking light panels.
    const ceiling = box(root, w + 0.24, 0.08, h + 0.24, 0xf8fafc, 0, 2.84, 0);
    ceiling.castShadow = false;
    for (const x of [-4, 0, 4]) {
      for (const z of [-3, 3]) {
        for (const rx of [-0.62, 0.62]) box(root, 0.025, 0.12, 0.025, 0xb8c2cc, x + rx, 2.78, z);
        const panel = box(root, 1.7, 0.035, 0.55, 0xffffff, x, 2.72, z, {
          emissive: 0xffffff, emissiveIntensity: 1.05,
        });
        panel.castShadow = false;
      }
    }
    // Cool glazing and slim mullions along the north wall.
    for (const x of [-4, 0, 4]) {
      box(root, 2.5, 1.35, 0.025, 0xc8e0ee, x, 1.62, -h / 2 + 0.015, {
        emissive: 0x9fc7d8, emissiveIntensity: 0.28, roughness: 0.18,
      });
      for (const dx of [-1.25, 0, 1.25]) {
        box(root, 0.035, 1.35, 0.04, 0xf8fafc, x + dx, 1.62, -h / 2 + 0.035);
      }
    }
    box(root, 3.25, 0.9, 0.02, 0xe7eef4, 0, 2.18, -h / 2 + 0.03);
    const sign = makeSign('OMNICORP', '#ffffff', '#243447', 2.3, 0.48);
    sign.position.set(0, 2.18, -h / 2 + 0.09);
    root.add(sign);
  }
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
      box(root, 3.5, 0.02, 1.95, 0xd9dfe5, 0, 0.012, 0);
      const rug = box(root, 3.1, 0.025, 1.65, 0xaebfce, 0, 0.018, 0, { roughness: 0.95 });
      rug.receiveShadow = true;
      const curb = worldPos({ w, h }, state.officeCurb.x, state.officeCurb.y);
      box(root, 1.15, 0.035, 1.15, 0x8fb3d9, curb.x, 0.02, curb.z);
    } else if (loc === 'home') {
      box(root, 2.8, 0.025, 1.6, 0x6b3f3a, 0, 0.015, 0.25);
      const curb = worldPos({ w, h }, state.homeCurb.x, state.homeCurb.y);
      box(root, 1.15, 0.035, 1.15, 0x6b5b2d, curb.x, 0.02, curb.z);
      // Coir welcome mat just inside the door
      const mat = worldPos({ w, h }, 4, 6.75);
      box(root, 0.78, 0.03, 0.62, 0x46352a, mat.x, 0.018, mat.z);
      // Warm string lights sagging along the back wall
      const wire = new T.Mesh(new T.BufferGeometry().setFromPoints([
        new T.Vector3(-w / 2 + 0.4, 2.35, -h / 2 + 0.08),
        new T.Vector3(0, 1.95, -h / 2 + 0.14),
        new T.Vector3(w / 2 - 0.4, 2.35, -h / 2 + 0.08),
      ]), new T.LineBasicMaterial({ color: 0x2e221a }));
      root.add(wire);
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        const a = new T.Vector3(-w / 2 + 0.4, 2.35, -h / 2 + 0.08);
        const b = new T.Vector3(0, 1.95, -h / 2 + 0.14);
        const c = new T.Vector3(w / 2 - 0.4, 2.35, -h / 2 + 0.08);
        const p = new T.Vector3()
          .addScaledVector(a, (1 - u) * (1 - u))
          .addScaledVector(b, 2 * (1 - u) * u)
          .addScaledVector(c, u * u);
        sphere(root, 0.045, 0xffd796, p.x, p.y - 0.05, p.z, { emissive: 0xffc46b, emissiveIntensity: 1.4 });
      }
      // Acoustic felt panels above the WFH desk (anti-SYNTH-E listening)
      for (let i = -1; i <= 1; i++) {
        box(root, 0.46, 0.66, 0.05, [0x4a3b55, 0x54425f, 0x3f3249][i + 1], i * 0.62, 1.62, -h / 2 + 0.075);
      }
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
      : [0xf0f2f4, 0xe6eaee];
    addFloor(root, w, h, floorColors, loc);
    addPerimeter(root, w, h, loc);
    if (loc === 'office') addOfficeArchitecture(root, w, h);
    const obstacles = loc === 'home' ? state.homeObstacles
      : loc === 'burger' ? state.burgerObstacles
      : loc === 'park' ? state.parkObstacles
      : state.obstacles;
    for (const o of obstacles) {
      let obj = null;
      if (o.plant) obj = makePlant(o, loc === 'office');
      else if (o.solid === 'homeDesk') { obj = makeDesk(o, true); root.userData.monitors.push({ mat: obj.userData.screenMat, desk: o }); }
      else if (o.solid === 'espresso') obj = makeCoffee(false);
      else if (o.solid === 'couch') obj = makeCouch();
      else if (o.solid === 'jiggler') obj = makeJiggler();
      else if (o.solid === 'bookshelf') obj = makeBookshelf();
      else if (o.solid === 'catBed') obj = makeCatBed();
      else if (o.solid === 'bikeRack') obj = makeBikeRack(loc === 'burger' ? 'BIKES' : 'BURGER A');
      else if (o.solid === 'parkBikeRack') obj = makeBikeRack(loc === 'park' ? 'HOME / OFFICE' : 'PARK');
      else if (o.solid === 'parkTree') obj = makeParkTree();
      else if (o.solid === 'parkBench') obj = makeParkBench();
      else if (o.solid === 'parkPond') { obj = makeParkPond(); root.userData.water = obj.userData.water; }
      else if (o.solid === 'burgerCounter') obj = makeBurgerCounter();
      else if (o.solid === 'burgerTable') obj = makeBurgerTable();
      else if (o.solid === 'coffee') obj = makeCoffee(true);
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
  const peers = new Map(); // id -> { obj, target {x,y,yaw}, render {x,y,yaw,bob} }
  function syncPeers(list) {
    if (!dynamicRoot) return;
    const g = activeGrid();
    const seen = new Set();
    for (const p of list || []) {
      seen.add(p.id);
      let rec = peers.get(p.id);
      if (!rec) {
        const label = String(p.name || 'ALLY').split(' ')[0].toUpperCase().slice(0, 16);
        const obj = makePerson(p.hue == null ? 200 : p.hue, label, false);
        // Co-op teammates get a subtle ring underfoot so they read as allies
        const ringGeo = new T.RingGeometry(0.42, 0.55, 24);
        const ringMat = new T.MeshBasicMaterial({ color: 0x58a6ff, transparent: true, opacity: 0.65, side: T.DoubleSide, depthWrite: false });
        const ring = new T.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.02;
        obj.add(ring);
        rec = { obj, render: { x: p.x, y: p.y, yaw: p.yaw || 0, bob: 0 }, hue: p.hue };
        peers.set(p.id, rec);
        dynamicRoot.add(obj);
      }
      const r = rec.render;
      const k = 0.35;
      if (Math.hypot(p.x - r.x, p.y - r.y) > 6) { r.x = p.x; r.y = p.y; }
      else { r.x += (p.x - r.x) * k; r.y += (p.y - r.y) * k; }
      let dyaw = (p.yaw || 0) - r.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      r.yaw += dyaw * k;
      if (p.moving) r.bob += 0.18;
      const bob = p.moving ? Math.abs(Math.sin(r.bob)) * 0.05 : 0;
      placeAt(rec.obj, g, r.x, bob, r.y);
      rec.obj.rotation.y = r.yaw;
    }
    for (const [id, rec] of peers) {
      if (!seen.has(id)) {
        dynamicRoot.remove(rec.obj);
        disposeObject(rec.obj);
        peers.delete(id);
      }
    }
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
      // First-person camera sits where the head would be; the body is
      // represented by the camera-space forearms instead.
      player.visible = false;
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
    } else if (loc === 'home' && state.cat) {
      const c = state.cat;
      const obj = ensure('cat', makeCat);
      needed.add('cat');
      placeAt(obj, g, c.x, 0, c.y);
      const t = performance.now() / 1000;
      const napping = c.mode === 'nap';
      // Face travel direction (or settle facing the room) while napping
      const targetYaw = Math.atan2(-(c.ty - c.y), c.tx - c.x) + (napping ? 0 : 0);
      obj.rotation.y = targetYaw;
      if (napping) {
        obj.position.y = 0;
        obj.scale.set(1.15, 0.72, 1.05);
        obj.position.y = 0.02 + Math.sin(t * 1.6) * 0.008; // slow breathing
        for (const leg of obj.userData.legs) leg.visible = false;
      } else {
        obj.scale.set(1, 1, 1);
        obj.position.y = Math.abs(Math.sin(t * 9 + c.phase)) * 0.015;
        let i = 0;
        for (const leg of obj.userData.legs) {
          leg.visible = true;
          leg.rotation.x = Math.sin(t * 9 + c.phase + (i % 2) * Math.PI) * 0.55;
          i++;
        }
      }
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

    if (loc !== 'commute' && state.tapTarget) {
      const marker = ensure('tap-target', makeTapMarker);
      needed.add('tap-target');
      placeAt(marker, g, state.tapTarget.x, 0, state.tapTarget.y);
      const pulse = 1 + 0.18 * Math.sin(performance.now() / 150);
      marker.scale.set(pulse, 1, pulse);
      marker.userData.ring.material.opacity = 0.65 + 0.3 * Math.sin(performance.now() / 150);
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
      const office = loc === 'office';
      const backdrop = office ? 0xdfe6ed : 0x10141b;
      scene.background.setHex(backdrop);
      scene.fog.color.setHex(backdrop);
      scene.fog.near = office ? 30 : 25;
      scene.fog.far = office ? 75 : 60;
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
    if (currentStatic.userData.water) {
      const u = currentStatic.userData.water.material.uniforms;
      u.uTime.value = performance.now() / 1000;
      u.uCamPos.value.copy(camera.position);
    }
    if (loc === 'commute' && state.commute) {
      const c = state.commute;
      currentStatic.userData.taxi.visible = false;
      currentStatic.userData.bike.visible = false;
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
    const fovBlend = 1 - Math.pow(0.002, Math.max(0.001, dt));
    if (loc === 'commute') {
      const c = state.commute;
      const bike = c && c.mode === 'bike';
      const t = performance.now() / 1000;
      const y = (bike ? 1.42 : 1.3) + Math.sin(t * (bike ? 13 : 8)) * 0.015;
      camera.position.set(bike ? -0.2 : 0, y, bike ? -2.8 : 0);
      camTarget.set(camera.position.x + 12, y - 0.08, camera.position.z);
      camera.lookAt(camTarget);
      camera.fov += (74 - camera.fov) * fovBlend;
      camera.updateProjectionMatrix();
      return;
    }
    const g = activeGrid();
    const p = state.player;
    const seated = !!state.seated;
    const bob = !seated && p.moving ? Math.abs(Math.sin(p.bob)) * 0.04 : 0;
    const eyeX = p.x - g.w / 2;
    const eyeZ = p.y - g.h / 2;
    const eyeY = seated ? 1.12 : 1.55 + bob;
    if (seated) {
      const blend = 1 - Math.pow(0.001, Math.max(0.001, dt));
      camera.position.x += (eyeX - camera.position.x) * blend;
      camera.position.y += (eyeY - camera.position.y) * blend;
      camera.position.z += (eyeZ - camera.position.z) * blend;
    } else {
      camera.position.set(eyeX, eyeY, eyeZ);
    }
    camera.rotation.order = 'YXZ';
    // Micro handheld drift — barely perceptible, keeps frames alive
    {
      const ht = performance.now() / 1000;
      camera.rotation.y = (p.yaw || 0) + Math.sin(ht * 0.55) * 0.0035;
      camera.rotation.x = (p.pitch || 0) + Math.sin(ht * 0.83 + 1.3) * 0.0028;
      camera.rotation.z = Math.sin(ht * 0.42 + 0.6) * 0.0022;
    }
    const targetFov = state.chatZoom > 0.01 ? 62 : (seated ? 68 : 72);
    camera.fov += (targetFov - camera.fov) * fovBlend;
    camera.updateProjectionMatrix();
  }
  function updateFirstPersonRig() {
    if (!fpViewRig) return;
    const show = state.screen === 'playing' && state.location !== 'commute';
    fpViewRig.visible = show;
    if (!show) return;
    if (state.seated) {
      const t = performance.now() / 1000;
      fpViewRig.position.y = -0.055 + Math.sin(t * 9) * 0.004;
      fpViewRig.position.x = Math.sin(t * 4.5) * 0.003;
      return;
    }
    const moving = state.player.moving;
    fpViewRig.position.y = moving ? Math.sin(state.player.bob * 2) * 0.008 : 0;
    fpViewRig.position.x = moving ? Math.cos(state.player.bob) * 0.005 : 0;
  }
  function applyEnabled() {
    const fallback = document.getElementById('gameCanvas');
    if (fallback) fallback.style.opacity = enabled && renderer ? '0' : '1';
    if (canvas) canvas.style.display = enabled && renderer ? 'block' : 'none';
    if (viewBtn) {
      viewBtn.textContent = enabled && renderer ? 'FPV' : '2D';
      viewBtn.title = enabled && renderer ? 'First-person view (V to switch to 2D)' : '2D view (V to switch to first-person)';
    }
  }
  function setEnabled(value) {
    if (failed) return;
    enabled = !!value;
    if (!enabled && document.pointerLockElement && document.exitPointerLock) {
      try { document.exitPointerLock(); } catch (e) {}
    }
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
      renderer.toneMapping = T.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      scene = new T.Scene();
      scene.background = new T.Color(0x10141b);
      scene.fog = new T.Fog(0x10141b, 25, 60);
      camera = new T.PerspectiveCamera(72, 16 / 10, 0.05, 140);
      camera.rotation.order = 'YXZ';
      camera.position.set(0, 1.55, 0);
      staticRoot = new T.Group();
      dynamicRoot = new T.Group();
      scene.add(staticRoot, dynamicRoot);
      scene.add(camera);
      fpViewRig = makeFirstPersonRig();
      camera.add(fpViewRig);
      scene.add(new T.HemisphereLight(0xcfdcff, 0x3a2a20, 1.45));
      const fill = new T.DirectionalLight(0x8fb4ff, 0.55);
      fill.position.set(-7, 9, -6);
      scene.add(fill);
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
    updateFirstPersonRig();
    renderer.render(scene, camera);
  };
  api.toggle = function toggle() { setEnabled(!enabled); };
  api.setEnabled = setEnabled;
  api.syncPeers = syncPeers;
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