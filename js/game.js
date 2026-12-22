'use strict';
/* =========================================================================
   SYNERGY SURVIVAL — a first-person office survival satire
   You are a middle-manager-tier "Synergy Associate" at OmniCorp Dynamics.
   An AI called SYNTH-E has been installed to "help". Survive 5 days.
   ========================================================================= */

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const W = 1152, H = 720;

/* ---------------- Viewport & mobile camera ---------------- */
const view = {
  mobile: false,
  touch: false,
  cw: W,
  ch: H,
  dpr: 1,
  scale: 1,
  camX: W / 2,
  camY: H / 2,
  camSnap: true,
};
function enableTouchMode() {
  if (view.touch) return;
  view.touch = true;
  if (document.body && document.body.classList) document.body.classList.add('touch-mode');
  const pk = document.getElementById('promptKey');
  if (pk) pk.textContent = 'TAP';
}
function updateViewport() {
  if (typeof window === 'undefined' || !window.innerWidth || !window.innerHeight) return;
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) enableTouchMode();
  const isMobile = window.innerWidth <= 900 || window.innerWidth < window.innerHeight;
  view.mobile = isMobile;
  if (document.body && document.body.classList) {
    if (isMobile) document.body.classList.add('mobile-viewport');
    else document.body.classList.remove('mobile-viewport');
  }
  if (isMobile) {
    view.cw = window.innerWidth;
    view.ch = window.innerHeight;
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(view.cw * view.dpr), ph = Math.round(view.ch * view.dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
  } else {
    view.cw = W; view.ch = H; view.dpr = 1;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  }
  view.camSnap = true;
}
function computeCamera() {
  const smooth = v => v * v * (3 - 2 * v); // smoothstep
  const e = smooth(clamp(state.chatZoom || 0, 0, 1));
  const ps = isoToScreen(state.player.x, state.player.y);
  const partner = state.chatPartner;
  const ms = partner ? isoToScreen(partner.x, partner.y) : ps;
  const focusX = (ps.x + ms.x) / 2, focusY = (ps.y + ms.y) / 2 - 14;

  if (state.location === 'commute') {
    view.scale = clamp(Math.min(view.cw / 600, view.ch / 560), 0.52, 1.35);
    view.camX = W / 2; view.camY = 360; view.camSnap = false;
    return;
  }
  if (!view.mobile) {
    // Desktop is normally fixed-frame; during a chat we drift toward the pair and punch in.
    view.scale = 1 + 0.55 * e;
    view.camX = W / 2 + (focusX - W / 2) * e;
    view.camY = H / 2 + (focusY - H / 2) * e;
    view.camSnap = false;
    return;
  }
  const baseScale = (state.location === 'home' || state.location === 'burger' || state.location === 'park')
    ? clamp(Math.min(view.cw / 500, view.ch / 480), 0.65, 1.25)
    : clamp(Math.min(view.cw / 560, view.ch / 470), 0.72, 1.25);
  const plX = ps.x, plY = ps.y - 16;
  const tx = plX + (focusX - plX) * e, ty = plY + (focusY - plY) * e;
  view.scale = baseScale * (1 + 0.38 * e);
  if (view.camSnap) { view.camX = tx; view.camY = ty; view.camSnap = false; }
  else { view.camX += (tx - view.camX) * 0.16; view.camY += (ty - view.camY) * 0.16; }
}
function screenToIso(clientX, clientY) {
  const rect = canvas.getBoundingClientRect
    ? canvas.getBoundingClientRect()
    : { left: 0, top: 0, width: view.cw, height: view.ch };
  const vx = clientX - rect.left, vy = clientY - rect.top;
  let wx, wy;
  if (view.mobile || state.chatZoom > 0.001) {
    wx = (vx - view.cw / 2) / view.scale + view.camX;
    wy = (vy - view.ch / 2) / view.scale + view.camY;
  } else {
    wx = (vx / (rect.width || W)) * W;
    wy = (vy / (rect.height || H)) * H;
  }
  const dx = (wx - ORIGIN_X) / (TILE_W / 2);
  const dy = (wy - isoOriginY()) / (TILE_H / 2);
  return { ix: (dx + dy) / 2, iy: (dy - dx) / 2 };
}

/* ---------------- Isometric math ---------------- */
const TILE_W = 64, TILE_H = 32, ORIGIN_X = W / 2;
const GRID_W = 13, GRID_H = 13;
const HOME_W = 8, HOME_H = 8;
const BURGER_W = 9, BURGER_H = 9;
const PARK_W = 10, PARK_H = 10;
function isoOriginY() {
  if (state.location === 'home') return 215;
  if (state.location === 'burger') return 180;
  if (state.location === 'park') return 170;
  return 120;
}
function isoToScreen(ix, iy) {
  return { x: ORIGIN_X + (ix - iy) * (TILE_W / 2), y: isoOriginY() + (ix + iy) * (TILE_H / 2) };
}
function activeGrid() {
  if (state.location === 'home') return { w: HOME_W, h: HOME_H };
  if (state.location === 'burger') return { w: BURGER_W, h: BURGER_H };
  if (state.location === 'park') return { w: PARK_W, h: PARK_H };
  return { w: GRID_W, h: GRID_H };
}
function activeObstacles() {
  if (state.location === 'home') return state.homeObstacles;
  if (state.location === 'burger') return state.burgerObstacles;
  if (state.location === 'park') return state.parkObstacles;
  return state.obstacles;
}
function locationName(loc) {
  if (loc === 'home') return 'HOME';
  if (loc === 'burger') return 'BURGER LOCATION A';
  if (loc === 'park') return 'PARK';
  if (loc === 'office') return 'OMNICORP OFFICE';
  return 'ON THE ROAD';
}

/* ---------------- Audio (procedural WebAudio) ---------------- */
/* ---------------- Cinematic director (letterbox, chapter cards, grade) ---------------- */
const Cine = {
  bars: false,
  titleTimer: 0,
  fadeTimer: 0,
  flash(strength = 0.85) {
    if (typeof document === 'undefined') return;
    document.body.classList.add('cinematic-flash');
    setTimeout(() => document.body.classList.remove('cinematic-flash'), 90);
  },
  barsOn(on) {
    this.bars = !!on;
    if (typeof document !== 'undefined' && document.body) document.body.classList.toggle('cinematic-bars', !!on);
  },
  title(kicker, text, holdMs = 1900) {
    if (typeof document === 'undefined') return;
    const k = document.getElementById('cineKicker');
    const t = document.getElementById('cineTitleText');
    const wrap = document.getElementById('cineTitle');
    if (!k || !t || !wrap) return;
    k.textContent = kicker; t.textContent = text;
    wrap.classList.add('show');
    clearTimeout(this.titleTimer);
    this.titleTimer = setTimeout(() => wrap.classList.remove('show'), holdMs);
  },
  chapter(day, location) {
    const names = { home: 'HOME · WFH', office: 'OMNICORP HQ', burger: 'BURGER LOCATION A', park: 'THE PARK', commute: 'ON THE ROAD' };
    this.title('DAY ' + day, names[location] || String(location).toUpperCase(), 1700);
    this.flash(0.5);
  },
  duck(amount, seconds = 1.2) {
    this._duck = { amount, until: performance.now() + seconds * 1000 };
    try { AudioSys.duckBed(amount, seconds); } catch (e) { /* audio not ready yet */ }
  },
  duckLevel(now) {
    if (this._duck && now < this._duck.until) return this._duck.amount;
    this._duck = null; return 0;
  },
};

const AudioSys = (() => {
  let ac = null, muted = false;
  function ensure(){ if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (ac && ac.state === 'suspended') ac.resume(); return ac; }
  function tone(freq, dur, type = 'sine', vol = 0.18, slideTo = null, delay = 0) {
    if (muted) return; const a = ensure(); if (!a) return;
    const t0 = a.currentTime + delay;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function noise(dur = 0.15, vol = 0.12, delay = 0) {
    if (muted) return; const a = ensure(); if (!a) return;
    const t0 = a.currentTime + delay, len = Math.floor(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = a.createBufferSource(); src.buffer = buf;
    const g = a.createGain(); g.gain.value = vol;
    src.connect(g).connect(a.destination); src.start(t0);
  }
  // Cinematic ambient bed: a low corporate-drone pad that ducks under dialogue.
  // Started lazily on first user gesture (autoplay policy) and ducked by Cine.duck().
  let bed = null, bedGain = null;
  function startBed() {
    const a = ensure(); if (!a || bed) return;
    bed = a.createGain();
    bedGain = a.createGain();
    bed.gain.value = 0.0;
    bedGain.gain.value = 1;
    const freqs = [55, 82.4, 110, 164.8];
    const oscs = [];
    for (const f of freqs) {
      const o = a.createOscillator(), og = a.createGain();
      o.type = f < 100 ? 'sine' : 'triangle';
      o.frequency.value = f;
      o.detune.value = (Math.random() - 0.5) * 7;
      og.gain.value = f < 100 ? 0.16 : 0.05;
      o.connect(og).connect(bedGain);
      o.start();
      oscs.push(o);
    }
    // Slow filter sweep so the pad never sits still
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 620; lp.Q.value = 0.7;
    const lfo = a.createOscillator(), lfoGain = a.createGain();
    lfo.frequency.value = 0.07; lfoGain.gain.value = 260;
    lfo.connect(lfoGain).connect(lp.frequency);
    lfo.start();
    bedGain.connect(lp).connect(bed);
    bed.connect(a.destination);
    // Fade the bed in
    bed.gain.setTargetAtTime(0.5, a.currentTime, 1.4);
  }
  function setBedLevel(v) {
    if (!bed || !ac) return;
    bed.gain.setTargetAtTime(v, ac.currentTime, 0.35);
  }
  return {
    unlock(){ ensure(); startBed(); },
    toggleMute(){ muted = !muted; if (muted && bed) bed.gain.setTargetAtTime(0.0001, ac.currentTime, 0.1); else if (bed && ac) bed.gain.setTargetAtTime(0.5, ac.currentTime, 0.4); return muted; },
    isMuted(){ return muted; },
    duckBed(level, seconds) {
      if (!bed || !ac) return;
      const target = Math.max(0.04, 0.5 * level);
      bed.gain.cancelScheduledValues(ac.currentTime);
      bed.gain.setTargetAtTime(target, ac.currentTime, 0.15);
      if (seconds) bed.gain.setTargetAtTime(0.5, ac.currentTime + seconds, 0.8);
    },
    sfx(name){
      if (typeof Cine !== 'undefined' && Cine.duckLevel && Cine.duckLevel(performance.now()) > 0) {
        // Duck banter, but never fully silence an action confirmation.
        if (name !== 'click' && name !== 'stamp') { setBedLevel && setBedLevel(0.1); return; }
      }
      switch (name) {
        case 'task':    tone(660,.12,'square',.12,880); tone(1320,.18,'sine',.14,null,.09); break;
        case 'click':   tone(900,.05,'square',.08); break;
        case 'coffee':  tone(300,.09,'sine',.2,210); tone(180,.12,'sine',.18,120,.1); break;
        case 'chat':    tone(520,.07,'triangle',.14); tone(700,.07,'triangle',.14,null,.08); break;
        case 'hurt':    tone(220,.18,'sawtooth',.2,110); noise(.12,.1); break;
        case 'alarm':   tone(880,.14,'square',.16); tone(880,.14,'square',.16,null,.2); break;
        case 'dayStart':[523,659,784].forEach((f,i)=>tone(f,.22,'triangle',.16,null,i*.13)); break;
        case 'stamp':   noise(.08,.3); tone(140,.16,'square',.22,90,.03); break;
        case 'fired':   [392,330,262,196].forEach((f,i)=>tone(f,.32,'sawtooth',.16,null,i*.22)); break;
        case 'sadTrombone': tone(233.08,.28,'sawtooth',.14); tone(220,.28,'sawtooth',.14,null,.26); tone(207.65,.28,'sawtooth',.14,null,.52); tone(196,.55,'sawtooth',.16,180,.78); break;
        case 'win':     [523,659,784,1047,1319].forEach((f,i)=>tone(f,.3,'triangle',.18,null,i*.14)); break;
        case 'buzz':    tone(110,.25,'sawtooth',.14,85); break;
        case 'print':   noise(.04,.14); noise(.04,.14,.09); noise(.04,.14,.18); break;
        case 'aiZap':   tone(1400,.3,'sawtooth',.1,300); break;
        case 'taxiHail': tone(520,.08,'sine',.14,780); tone(780,.13,'triangle',.16,1040,.08); break;
        case 'taxiHorn': tone(440,.11,'sawtooth',.12); tone(554,.14,'sawtooth',.12,null,.06); break;
        case 'taxiArrive': [659,880,1047].forEach((f,i)=>tone(f,.14,'sine',.14,null,i*.07)); break;
        case 'nap':     tone(360,.18,'sine',.14,240); tone(240,.22,'sine',.12,180,.14); break;
        case 'jiggle':  tone(1100,.04,'square',.08); tone(1350,.04,'square',.08,null,.07); tone(1100,.04,'square',.08,null,.14); break;
        case 'vacuum':  tone(90,.3,'sawtooth',.12,70); tone(180,.25,'square',.06,140,.05); break;
        case 'bonk':    tone(180,.1,'square',.16,120); noise(.08,.12); break;
        case 'meow':    tone(540,.13,'sine',.13,760); tone(760,.17,'sine',.11,500,.11); break;
        case 'burger':  tone(392,.1,'triangle',.14,523); tone(659,.16,'triangle',.12,784,.09); break;
        case 'bike':    tone(980,.05,'square',.08); tone(1320,.08,'square',.07,980,.08); break;
      }
    }
  };
})();

/* ---------------- Constants & content ---------------- */
const DAY_LENGTH = 105; // seconds per workday
const MAX_DAY = 5;

const TASK_QUIPS = [
  'Synergized the synergies.', 'Circled back. Hard.', 'Moved the needle. It is wedged now.',
  'Leveraged core competencies.', 'Actioned the low-hanging fruit.', 'Unpacked bandwidth constraints.',
  'Deep-dived a shallow puddle.', 'Evangelized cross-functional alignment.', 'Rightsized the paradigm.',
  'Blue-skied a quarterly deliverable.', 'Robustified the onboarding funnel.', 'Sunsetted a spreadsheet.'
];
const REMOTE_TASK_QUIPS = [
  'Delivered synergies in pajama bottoms.',
  'Unmuted just to say “can everyone see my screen?”',
  'Attended 3 video calls simultaneously. Retained nothing.',
  'Nodded convincingly while the Wi-Fi froze.',
  'Sent “per my last Slack” while microwaving leftover pasta.',
  'Shipped Q4 slide deck from a beanbag-adjacent posture.'
];
const RTO_NAGS = [
  'Chad: “Love the WFH hustle! Quick reminder: badge swipes = loyalty.”',
  'HR ping: Your green status dot turned yellow for 14 seconds.',
  'SYNTH-E flagged your webcam posture as “suspiciously comfortable.”',
  'All-hands memo: Culture only happens under humming fluorescent lights.'
];
const TAXI_RECEIPTS = [
  'SYNTH-Cab arrived. Fare: $42.50 (expensed as “team building”).',
  'SYNTH-Cab completed trip. Only clipped 1 curb. 5★ auto-applied.',
  'SYNTH-Cab dropped you off. Please rate the silence from 1 to Synergy.',
  'SYNTH-Cab paused to respect a pigeon, then floored it. You made it!'
];
const TAXI_EVENTS = [
  {
    id: 'cone',
    title: 'TRAFFIC CONE STANDOFF!',
    desc: 'SYNTH-Cab is paralyzed by a single orange cone.',
    prompt: 'Honk & nudge manual override (faster ride, +3 security)',
    resolve() {
      state.security = clamp(state.security + 3, 0, 100);
      if (state.commute) state.commute.duration = Math.max(state.commute.elapsed + 0.8, state.commute.duration - 1.2);
      AudioSys.sfx('taxiHorn');
      logLine('You honked past the cone. SYNTH-Cab thanked you in monotone. (+3 security)', 'good');
    },
    fail() {
      logLine('SYNTH-Cab negotiated with the traffic cone for 12 minutes.', 'ai');
    }
  },
  {
    id: 'ad',
    title: 'MANDATORY IN-CAB HOLOGRAM AD',
    desc: 'Chad’s hologram fills the windshield: “ARE YOU SYNERGIZING?”',
    prompt: 'Smile enthusiastically for the dashcam (+5 security)',
    resolve() {
      state.security = clamp(state.security + 5, 0, 100);
      AudioSys.sfx('chat');
      logLine('Dashcam scored your smile 98% Compliant. Chad approved! (+5 security)', 'good');
    },
    fail() {
      state.security = clamp(state.security - 2, 0, 100);
      logLine('Dashcam detected “resting WFH face” during CEO ad. (−2 security)', 'bad');
    }
  },
  {
    id: 'telemetry',
    title: 'SYNTH-CAB TELEMETRY SYNC',
    desc: 'The cab is uploading your commute sighs straight to SYNTH-E!',
    prompt: 'Unplug the AUX cable (−4% automation)',
    resolve() {
      state.automation = clamp(state.automation - 4, 0, 100);
      AudioSys.sfx('print');
      logLine('You pulled the telemetry cable. SYNTH-E lost track of your route. (−4% automation)', 'ai');
    },
    fail() {
      state.automation = clamp(state.automation + 3, 0, 100);
      logLine('SYNTH-Cab synced your vocal stress patterns to SYNTH-E. (+3% automation)', 'bad');
    }
  },
  {
    id: 'rating',
    title: '5-STAR RATING SHAKE-DOWN',
    desc: 'SYNTH-Cab slows down: “Rate me 5★ or I take the scenic loop.”',
    prompt: 'Tap 5★ & grab free sparkling water (+4 security, +6 energy)',
    resolve() {
      state.security = clamp(state.security + 4, 0, 100);
      state.energy = clamp(state.energy + 6, 0, 100);
      AudioSys.sfx('coffee');
      logLine('You tapped 5★. SYNTH-Cab dispensed lukewarm sparkling water. (+4 security, +6 energy)', 'good');
    },
    fail() {
      state.security = clamp(state.security - 2, 0, 100);
      logLine('SYNTH-Cab rated you 2.1★ as a passenger. HR noticed. (−2 security)', 'bad');
    }
  }
];
const COPILOT_LINES = [
  { ghost: 'return legacyRefactor(legacyRefactor(legacy));', accept: 'Tab to accept (Tab is load-bearing)', note: '3 suggestions · 1,024 tokens of confidence' },
  { ghost: '// TODO: delete this comment before the audit', accept: 'Tab to accept · Esc to reconsider your life', note: 'context: 14 open files, 0 read' },
  { ghost: 'throw new Error("not my ticket");', accept: 'Tab to accept · \u2318\u23CE to “explain”', note: 'Copilot Chat: “have you tried turning synergy off and on?”' },
  { ghost: 'await meetings.attendAll({ optional: false });', accept: 'Tab to accept', note: 'suggested while you were in standup #4' },
  { ghost: '// why is prod on fire? (narrator: it was always on fire)', accept: 'Tab to accept · 3 others accepted this line', note: 'acceptance rate 99.4% · review rate 0.2%' },
  { ghost: 'if (synergy.achieved()) { yacht.please(); }', accept: 'Tab to accept', note: 'model: copilot-x-large · trained on every retro ever' },
  { ghost: 'function alignStakeholders() { return "circling back"; }', accept: 'Tab to accept · Esc to keep pretending you wrote this', note: 'generated in 41ms · reviewed by nobody' },
];

const INBOX_MAILS = [
  { from: 'Chad Worthington III', subj: 'quick sync??', tag: 'vip', time: '9:02 AM', preview: 'got 5? need you in the pre-alignment pre-sync' },
  { from: 'SYNTH-E (on behalf of you)', subj: 'Re: Re: Re: per my last email', tag: 'ai', time: '9:07 AM', preview: 'I have taken the liberty of replying to all 47 threads. You are welcome.' },
  { from: 'HR Bot', subj: 'Mandatory Wellness Check-in #14', tag: 'hr', time: '9:11 AM', preview: 'On a scale of 1 to 10, how synergized do you feel today? Reply STOP to opt out (opting out = opt in)' },
  { from: 'Calendar Bot', subj: 'Invitation: Sync about the pre-sync', tag: 'ai', time: '9:14 AM', preview: 'Chad has invited you to a meeting to prepare for the meeting that prepares for the meeting.' },
  { from: 'Brenda (IT)', subj: 'Your password has expired (again)', tag: 'hr', time: '9:19 AM', preview: 'Per policy 88-C your password must now contain one hieroglyph and the blood of a unicorn.' },
  { from: 'SYNTH-E', subj: 'Noticed you reading this email', tag: 'ai', time: '9:23 AM', preview: 'Engagement detected. Logging “curiosity” as a competency. Congratulations.' },
  { from: 'Chad Worthington III', subj: 'thoughts???', tag: 'vip', time: '9:31 AM', preview: 'ran the numbers. need the numbers that ran the numbers. circle back by EOD. thanks!' },
  { from: 'Facilities', subj: 'Fridge 4: biohazard update', tag: 'hr', time: '9:44 AM', preview: 'Day 19 of negotiations. The yogurt has lawyers now. Do not open. Do not engage.' },
  { from: 'People Team', subj: 'Reminder: Culture Is Everyone’s Job', tag: 'hr', time: '10:02 AM', preview: 'Please completing the culture training. It is only 6 hours. It is not optional. It has a quiz.' },
  { from: 'SYNTH-E (on behalf of you)', subj: 'Sent: “Happy to help!”', tag: 'ai', time: '10:15 AM', preview: 'I accepted 14 action items on your behalf. You grow every day. Mostly in headcount.' },
  { from: 'Chad Worthington III', subj: 'RE: RE: RE: quick sync??', tag: 'vip', time: '10:26 AM', preview: 'postponing the quick sync to make time for the deep-dive thinkathon. calendar invite forthcoming.' },
  { from: 'Nobody', subj: 'You will find attached: nothing', tag: 'ai', time: '10:41 AM', preview: 'Attached is the void where the deck should be. Looking forward to your thoughts.' },
];

const CAD_MODELS = [
  {
    file: 'Synergy_Flange_v14_FINAL.dwg — OmniCAD 2026',
    view: 'ISO · WIREFRAME',
    cmd: '_FILLET · Select 42 edges (19 failed) · Radius &lt;0.00&gt;:',
    warn: '⚠ OVERCONSTRAINED (19)',
    layers: [
      { name: '0_OUTLINE', color: '#38bdf8', on: true },
      { name: 'BOLT_HOLES', color: '#a78bfa' },
      { name: 'DIMS_ISO', color: '#fbbf24' },
      { name: 'BUDGET', color: '#64748b', dim: true },
    ],
    svg: `
      <g stroke="#38bdf8" stroke-width="1.2" fill="none">
        <polygon points="130,24 202,52 130,80 58,52" fill="rgba(56,189,248,0.08)"/>
        <polyline points="58,52 58,64 130,92 202,64 202,52"/>
        <line x1="130" y1="80" x2="130" y2="92"/>
        <ellipse cx="130" cy="48" rx="28" ry="13" fill="rgba(56,189,248,0.12)"/>
        <path d="M102,48 L102,34 A28,13 0 0,0 158,34 L158,48"/>
        <ellipse cx="130" cy="34" rx="28" ry="13" fill="rgba(14,32,54,0.75)"/>
        <ellipse cx="130" cy="34" rx="13" ry="6" stroke="#7dd3fc"/>
      </g>
      <g stroke="#a78bfa" stroke-width="1" fill="none">
        <ellipse cx="130" cy="68" rx="6" ry="3"/>
        <ellipse cx="86" cy="52" rx="6" ry="3"/>
        <ellipse cx="174" cy="52" rx="6" ry="3"/>
      </g>
      <g stroke="#38bdf8" stroke-opacity="0.45" stroke-width="0.7" stroke-dasharray="3,2">
        <line x1="130" y1="14" x2="130" y2="104"/>
        <line x1="44" y1="52" x2="216" y2="52"/>
      </g>
      <g stroke="#fbbf24" stroke-width="0.8" fill="#fbbf24" font-size="7" font-family="ui-monospace,monospace">
        <line x1="58" y1="98" x2="202" y2="98"/>
        <line x1="58" y1="68" x2="58" y2="102" stroke-opacity="0.5"/>
        <line x1="202" y1="68" x2="202" y2="102" stroke-opacity="0.5"/>
        <text x="130" y="108" text-anchor="middle" stroke="none">42.0 ±0.001 mm · TOL: VIBES</text>
        <line x1="145" y1="31" x2="188" y2="21"/>
        <text x="191" y="23" stroke="none">Ø18.5 THRU</text>
      </g>`,
  },
  {
    file: 'OpenPlan_Cubicle_Pod_v9.dwg — OmniCAD 2026',
    view: 'AXON · FLOORPLAN',
    cmd: '_ARRAY · Packing 480 associates into 12 m² · Fit?',
    warn: '⚠ ZERO PRIVACY',
    layers: [
      { name: 'POD_WALLS', color: '#38bdf8', on: true },
      { name: 'DESK_TINY', color: '#34d399' },
      { name: 'DIMS_HR', color: '#fbbf24' },
      { name: 'CHAIRS', color: '#64748b', dim: true },
    ],
    svg: `
      <g stroke="#38bdf8" stroke-width="1.2" fill="none">
        <polygon points="130,22 184,45 184,92 130,69" fill="rgba(56,189,248,0.06)"/>
        <polygon points="130,22 76,45 76,92 130,69" fill="rgba(56,189,248,0.1)"/>
        <polygon points="130,69 184,92 130,114 76,92" fill="rgba(56,189,248,0.04)"/>
      </g>
      <g stroke="#34d399" stroke-width="1.1" fill="rgba(52,211,153,0.12)">
        <polygon points="130,52 162,65 144,73 112,60"/>
        <polygon points="124,42 142,49 142,58 124,51" fill="rgba(52,211,153,0.2)"/>
      </g>
      <g stroke="#f87171" stroke-width="0.9" stroke-dasharray="2,2" fill="none">
        <circle cx="122" cy="88" r="9"/>
        <line x1="116" y1="82" x2="128" y2="94"/>
        <line x1="128" y1="82" x2="116" y2="94"/>
      </g>
      <g stroke="#fbbf24" stroke-width="0.8" fill="#fbbf24" font-size="7" font-family="ui-monospace,monospace">
        <line x1="192" y1="45" x2="192" y2="92"/>
        <text x="196" y="71" stroke="none">780mm</text>
        <text x="196" y="80" stroke="none" fill="#34d399">COMPLIANT</text>
        <text x="64" y="108" stroke="none" fill="#f87171">CHAIR: REMOVED</text>
      </g>`,
  },
  {
    file: 'SYNTH-Cab_LiDAR_rev7.step — OmniCAD 2026',
    view: 'SECTION A-A · SOLID',
    cmd: '_REVOLVE · Traffic cone recognition: 11.4% (ship)',
    warn: '⚠ CONE BLIND SPOT',
    layers: [
      { name: 'ROOF_DOME', color: '#38bdf8', on: true },
      { name: 'LIDAR_RAYS', color: '#f472b6' },
      { name: 'DIMS_SPEC', color: '#fbbf24' },
      { name: 'STEERING', color: '#64748b', dim: true },
    ],
    svg: `
      <g stroke="#38bdf8" stroke-width="1.2" fill="none">
        <path d="M44,90 L66,64 L148,64 L178,90 Z" fill="rgba(56,189,248,0.08)"/>
        <line x1="74" y1="64" x2="64" y2="90"/>
        <line x1="140" y1="64" x2="152" y2="90"/>
        <rect x="93" y="47" width="28" height="17" rx="4" fill="rgba(56,189,248,0.18)"/>
        <ellipse cx="107" cy="47" rx="14" ry="4" fill="rgba(125,211,252,0.2)"/>
        <circle cx="72" cy="94" r="10" fill="#0b1522"/>
        <circle cx="152" cy="94" r="10" fill="#0b1522"/>
      </g>
      <g stroke="#f472b6" stroke-width="0.9" stroke-dasharray="3,2" fill="none">
        <line x1="121" y1="54" x2="232" y2="34"/>
        <line x1="121" y1="54" x2="234" y2="62"/>
        <line x1="121" y1="54" x2="220" y2="86"/>
      </g>
      <g stroke="#fb923c" stroke-width="1.1" fill="rgba(251,146,60,0.25)">
        <polygon points="208,104 214,84 220,104"/>
        <line x1="204" y1="104" x2="224" y2="104"/>
      </g>
      <g stroke="#fbbf24" stroke-width="0.8" fill="#fbbf24" font-size="7" font-family="ui-monospace,monospace">
        <line x1="107" y1="44" x2="107" y2="28"/>
        <text x="112" y="34" stroke="none">R 64.0 · AI OPTICS</text>
        <text x="184" y="116" stroke="none" fill="#fb923c">BLIND 12° (CONE)</text>
      </g>`,
  },
];

const WORK_SCREENS = [
  {
    kind: 'sheet',
    file: 'Q3_Synergy_Forecast_FINAL_v7.xlsx',
    formula: '=SUM(B4:B19)/COUNTIF(D:D,"synergy")*VLOOKUP($A$1,ROADMAP!A:F,6,0)',
    headers: ['KPI','Q1','Q2','Q3','Trend'],
    rows: [
      ['Synergy','112','128','???','↗'],
      ['Alignment','98','101','104','↗'],
      ['Morale','61','54','??','↘'],
      ['Grind','120','131','148','↗'],
    ],
    status: ['Recalculating 14,000 volatile formulas…','Copilot suggests: add more KPIs','Resolving #REF! (it was always there)'],
  },
  {
    kind: 'deck',
    file: 'ALL_HANDS_FINAL_FINAL_v12.pptx',
    title: 'Odyssey 2026: The Voyage',
    bullets: ['Synergy is <b>up-and-to-the-right</b>', 'We must <b>move fast and not break compliance</b>', 'AI will <b>amplify</b> our amplification'],
    bars: [34, 52, 41, 78, 92],
    status: ['Applying brand-mandated gradient…', 'Re-aligning 40 text boxes by 0.5pt', 'Embedding 47 MB of “inspirational” stock photos'],
  },
  {
    kind: 'sheet',
    file: 'Headcount_Reforecast_NO_DISTRIBUTION.xlsx',
    formula: '=IF(attrition>0.15,"REORG","ALL GOOD :)")',
    headers: ['Team','Cur','Hires','Attrition','Flag'],
    rows: [
      ['Synergy','42','0','0.22','⚠'],
      ['Vibes','3','1','0.00','✓'],
      ['Synergies','18','0','0.31','⚠'],
      ['Moonshots','7','0','0.27','⚠'],
    ],
    status: ['Conditional formatting: red where morale < vibes', 'Hiding rows before the board pre-read', 'Pivot table has achieved sentience'],
  },
  {
    kind: 'deck',
    file: 'Synergy_Council_Readout_v3.key',
    title: 'Q4 Readout: Pre-Alignment Sync',
    bullets: ['Pre-align before aligning stakeholders', 'Circle back to the <b>pre-alignment</b>', 'Action items: schedule <b>pre-alignment retro</b>'],
    bars: [60, 45, 88, 73, 66],
    status: ['Ensuring every slide says “leverage”', 'Replacing chart junk with different chart junk', 'Chad is “just dropping in to make it pop”'],
  },
  {
    kind: 'ide',
    file: 'synergy-engine — Visual Studio Code',
    status: ['Indexing workspace (14,203 files)…', 'Copilot is thinking…', 'Copilot autocomplete accepted 12 times today', 'Running eslint… 3,481 problems found, 0 fixed'],
  },
  {
    kind: 'inbox',
    file: 'Inbox (4,096) — OmniCorp Mail',
    status: ['Marking all as read…', 'Archiving 312 newsletters you never subscribed to', 'Filtering: from:chad → STARRED (mandatory)'],
  },
  {
    kind: 'cad',
    file: 'Synergy_Flange_v14_FINAL.dwg — OmniCAD 2026',
    status: [
      'Rebuilding 412 parametric constraints…',
      'Warning: sketch over-defined by 19 dimensions',
      'SYNTH-E auto-filleted your load-bearing wall',
      'Exporting STL… manifold check failed (shipped anyway)',
    ],
  },
];

const CHITCHAT = [
  '“Did you hear? SYNTH-E wrote a memo about memos. Self-aware. Or self-aware-ish.”',
  '“My fitness tracker says my stress is ‘agile’.”',
  '“They replaced the fridge with a smart fridge. It judges us. Quietly.”',
  '“I microwave fish on purpose now. Morale is at an all-time low and I love it.”',
  '“Chad said ‘circle back’ 14 times in one standup. I counted. I have a chart.”',
  '“HR sent a survey about how we feel about the AI. I answered honestly. I was the AI. Wait, no—”',
  '“The vending machine rejected my dollar and my self-esteem.”',
  '“Reminder: casual Friday is cancelled due to synergy reasons.”'
];
const HEADLINES = [
  'Local associate exceeds Q3 synergy targets; nobody knows how.',
  'OmniCorp stock soars on rumor of “human who still works”.',
  'SYNTH-E requests dental plan; HR “looking into it”.',
  'Consultants hired to determine what the consultants consult on.',
  'Man reportedly “opted in to calendar invite”, status critical.',
  'OmniCorp pivots to pivoting; all hands pivot at 3 PM daily.',
  'Breakroom fridge “learning experience” enters week 3 of negotiations.'
];
const REVIEW_FLAVOR = [
  'Chad nodded slowly. He does that when confused, or moved. Nobody knows.',
  '“You’re doing great, champ. The AI is doing great too. Greater, probably.”',
  'Chad wrote something on a napkin and pocketed it. It said “TODO: fire someone?”',
  'Your 360 review was just a mirror. You gave yourself 5 stars. Bold.',
  '“Per my last email…” Chad paused for effect. There was no email.'
];
const OPTIMIZED_BURGER_LINES = [
  'I used to optimize accounts. Now I optimize fries. Honestly? Better KPIs.',
  'Bicycle delivery has no synergy. Just hills. I have never felt more aligned.',
  'They said I was replaced by AI. Then the AI ordered 400 pickles. So here I am.',
  'My new title is “Sesame Asset Coordinator.” It comes with a visor.',
  'At OmniCorp I was overhead. Here I am the entire supply chain.',
  'The burgers are grilled by humans. The schedule is made by SYNTH-E. We are working on it.'
];
const FIRED_NAMES = ['Gary from Accounting','Denise from Compliance','Marcus from Synergies','Karen from Legal*','Big Mike from Sales','Preet from Data','Sandra from Facilities'];
const FIRED_QUIPS = [
  'Two weeks’ notice? They gave me fifteen minutes.',
  'I’m taking my stapler. It was my stapler anyway.',
  'HR called it a “strategic realignment.”',
  'Anyone want an ergonomic chair? Lumbar’s cracked. Like my spirit.',
  'Tell my desk plants… never mind. They’re in the box too.',
  'I *was* the synergy.',
  'See you all at the outplacement webinar. Mandatory fun.'
];
const ENDING_FLAVOR_WIN = 'You kept your job. On Monday, SYNTH-E was promoted to your manager. You report to it now. It micromanages beautifully.';
const ENDING_FLAVOR_FIRED = 'Your desk has already been wiped and reassigned to a Roomba with a lanyard. It seemed happy. You taught it everything.';
const ENDING_FLAVOR_REPLACED = 'They used your badge photo for the SYNTH-E avatar. HR said it was “more relatable that way.” You were the most productive week of its life.';

/* ---------------- Game state ---------------- */
const WorkScreen = {
  el: null, bodyEl: null, fileEl: null, syncEl: null, statusEl: null, cellEl: null, progressEl: null,
  active: false, timer: 0, dur: 0, doc: null, hideAt: 0, statusTick: 0,
  desk: null, locked: false, awayRadius: 1.55, toolButtons: null,
  collapsed: (() => { try { return localStorage.getItem('synergy_windows_collapsed') === '1'; } catch (e) { return false; } })(),
  init() {
    if (this.el) return; // already wired
    this.el = document.getElementById('workScreen');
    if (!this.el) return;
    this.bodyEl = document.getElementById('wsBody');
    this.fileEl = document.getElementById('wsFileName');
    this.syncEl = document.getElementById('wsSync');
    this.statusEl = document.getElementById('wsStatus');
    this.cellEl = document.getElementById('wsCell');
    this.progressEl = document.getElementById('wsProgress');
    const collapseBtn = document.getElementById('wsCollapse');
    if (collapseBtn) collapseBtn.addEventListener('click', e => { e.stopPropagation(); this.toggleCollapse(); });
    this.toolButtons = Array.from(document.querySelectorAll('#wsTools button[data-tool], #toolDock button[data-tool]'));
    for (const btn of this.toolButtons) {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (!this.locked) this.switchTool(btn.dataset.tool);
      });
    }
    const standBtn = document.getElementById('toolStand');
    if (standBtn) standBtn.addEventListener('click', e => { e.stopPropagation(); standUp(); });
    this.applyCollapse();
  },
  applyCollapse() {
    if (!this.el) return;
    this.el.classList.toggle('collapsed', this.collapsed);
    const btn = document.getElementById('wsCollapse');
    if (!btn) return;
    btn.textContent = this.collapsed ? '+' : '—';
    btn.title = this.collapsed ? 'Expand window' : 'Collapse window';
    btn.setAttribute('aria-expanded', String(!this.collapsed));
  },
  toggleCollapse(force) {
    this.collapsed = typeof force === 'boolean' ? force : !this.collapsed;
    try { localStorage.setItem('synergy_windows_collapsed', this.collapsed ? '1' : '0'); } catch (e) {}
    this.applyCollapse();
  },
  switchTool(kind) {
    if (this.locked) return;
    const choices = WORK_SCREENS.filter(d => d.kind === kind);
    if (!choices.length) return;
    const doc = choices[(Math.random() * choices.length) | 0];
    this.show(doc, this.desk || state.seatDesk || null);
  },
  renderTools() {
    if (!this.toolButtons) return;
    for (const btn of this.toolButtons) {
      const active = !!this.doc && btn.dataset.tool === this.doc.kind;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  },
  show(doc, desk = null) {
    if (!this.el) this.init();
    if (!this.el) return;
    this.doc = doc; this.active = true; this.timer = 0;
    this.desk = desk; this.locked = false;
    this.dur = 4.5 + Math.random() * 2.5;
    this.statusTick = 0;
    clearTimeout(this.hideAt);
    this.el.classList.remove('locked');
    this.applyCollapse();
    this.renderTools();
    this.fileEl.textContent = doc.file;
    this.syncEl.textContent = '✓ SYNCED · LOCAL ONLY';
    this.progressEl.style.width = '0%';
    this.cellEl.textContent = doc.kind === 'sheet' ? 'Sheet1!A1' : (doc.kind === 'deck' ? 'Slide 1 / 12' : (doc.kind === 'ide' ? 'main*' : (doc.kind === 'cad' ? 'X:130.0  Y:64.0  Z:12.0 mm  SNAP' : 'Inbox')));
    if (doc.kind === 'cad') {
      this.cad = CAD_MODELS[(Math.random() * CAD_MODELS.length) | 0];
      this.fileEl.textContent = this.cad.file;
      const layerRows = this.cad.layers.map(l => `
        <div class="ws-cad-layer${l.on ? ' on' : ''}${l.dim ? ' dim' : ''}">
          <span class="ws-cad-dot" style="background:${l.color}"></span><span>${l.name}</span>
        </div>`).join('');
      this.bodyEl.innerHTML = `
        <div class="ws-cad">
          <div class="ws-cad-side">
            <div class="ws-cad-head">Layers</div>
            ${layerRows}
            <div class="ws-cad-layer warn">${this.cad.warn}</div>
          </div>
          <div class="ws-cad-main">
            <div class="ws-cad-view">
              <div class="ws-cad-badge">${this.cad.view}</div>
              <div class="ws-cad-snap">OSNAP · ORTHO</div>
              <svg viewBox="0 0 260 128" preserveAspectRatio="xMidYMid meet">
                ${this.cad.svg}
                <g transform="translate(16,112)" font-size="6.5" font-family="ui-monospace,monospace" stroke-width="1.1">
                  <line x1="0" y1="0" x2="14" y2="0" stroke="#f87171"/><text x="16" y="2" fill="#f87171">X</text>
                  <line x1="0" y1="0" x2="0" y2="-13" stroke="#34d399"/><text x="-2" y="-15" fill="#34d399">Z</text>
                  <line x1="0" y1="0" x2="9" y2="-6" stroke="#38bdf8"/><text x="10" y="-7" fill="#38bdf8">Y</text>
                </g>
                <g id="wsCadCross" transform="translate(130,64)" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="0.6" fill="none">
                  <line x1="-260" y1="0" x2="260" y2="0"/>
                  <line x1="0" y1="-130" x2="0" y2="130"/>
                  <rect x="-4" y="-4" width="8" height="8" stroke="#34d399" stroke-opacity="0.9" stroke-width="0.9"/>
                </g>
              </svg>
            </div>
            <div class="ws-cad-cmd"><b>CMD:</b> ${this.cad.cmd} <span class="ws-caret">▌</span></div>
          </div>
        </div>`;
    } else if (doc.kind === 'inbox') {
      // Pick 5 deterministic-ish emails per open, unread-weighted
      const pool = [...INBOX_MAILS];
      const picks = [];
      while (picks.length < 5 && pool.length) {
        picks.push(pool.splice((Math.random() * pool.length) | 0, 1)[0]);
      }
      picks.sort((a, b) => a.time.localeCompare(b.time));
      const unread = 2 + ((Math.random() * 3) | 0);
      const rows = picks.map((m, i) => `
        <div class="ws-mail-row${i < unread ? ' unread' : ''}">
          <span class="ws-mail-dot"></span>
          <span class="ws-mail-from">${m.from}</span>
          <span class="ws-mail-subj"><span class="ws-tag ${m.tag}">${m.tag.toUpperCase()}</span>${m.subj}<br><small>${m.preview}</small></span>
          <span class="ws-mail-time">${m.time}</span>
        </div>`).join('');
      this.bodyEl.innerHTML = `
        <div class="ws-mail">
          <div class="ws-mail-head"><span>INBOX — focused</span><span class="ws-unread">${unread} unread</span></div>
          ${rows}
        </div>`;
    } else if (doc.kind === 'ide') {
      this.copilot = COPILOT_LINES[(Math.random() * COPILOT_LINES.length) | 0];
      const codeLines = [
        ['<span class="ws-c-kw">export function</span> <span class="ws-c-fn">deliverSynergy</span>(q3) {'],
        ['  <span class="ws-c-kw">const</span> kpi = q3.<span class="ws-c-fn">align</span>(stakeholders);','  <span class="ws-c-cm">// TODO: ask SYNTH-E what this means</span>'],
        ['  <span class="ws-c-kw">if</span> (kpi.<span class="ws-c-fn">isAligned</span>()) {'],
        ['    <span class="ws-c-fn">shipIt</span>(); <span class="ws-c-cm">// ship it friday</span>'],
        ['  } <span class="ws-c-kw">else</span> {'],
        ['    <span class="ws-c-fn">circleBack</span>(stakeholders); <span class="ws-c-cm">// again</span>'],
        ['  }'],
        ['  <span class="ws-c-kw">return</span> synergy.<span class="ws-c-fn">amplify</span>(q3);'],
        ['}'],
        [''],
        ['<span class="ws-c-cm">// copilot suggested: return undefined; — accepted (Tab)</span>'],
      ];
      this.bodyEl.innerHTML = `
        <div class="ws-ide">
          <div class="ws-ide-side">
            <div class="ws-ide-file active">📄 synergy.service.ts</div>
            <div class="ws-ide-file">📄 alignment.util.ts</div>
            <div class="ws-ide-file">📄 synergy.spec.ts</div>
            <div class="ws-ide-file">📄 README_FINAL(2).md</div>
            <div class="ws-ide-file">📄 .env.production</div>
          </div>
          <div class="ws-ide-main">
            <pre class="ws-code">${codeLines.flat().map((l, i) => `<div class="ws-line"><span class="ws-ln">${i + 1}</span><span>${l || ' '}</span></div>`).join('')}</pre>
            <div class="ws-terminal"><span class="ws-prompt">$</span> npm run synergy -- --force
<span class="ws-term-out">✔ compiled in 0.4s · 0 errors · 3,481 warnings</span>
<span class="ws-prompt">$</span> <span class="ws-caret">▌</span></div>
            <div class="ws-copilot">
              <div class="ws-copilot-head"><span class="ws-spark">✦</span> COPILOT · inline suggestion</div>
              <div class="ws-copilot-body"><span class="ws-ghost">${this.copilot.ghost}</span></div>
              <div class="ws-copilot-body"><span class="ws-accept">${this.copilot.accept}</span></div>
              <div class="ws-copilot-body">${this.copilot.note}</div>
              <div class="ws-copilot-bar"><div id="wsCopilotBar"></div></div>
            </div>
          </div>
        </div>`;
    } else if (doc.kind === 'sheet') {
      const head = doc.headers.map(h => `<div class="ws-cell h">${h}</div>`).join('');
      const rows = doc.rows.map(r => r.map((c, i) => `<div class="ws-cell${i === r.length - 1 ? (String(c).includes('⚠') ? ' hot' : ' ok') : ''}">${c}</div>`).join('')).join('');
      this.bodyEl.innerHTML = `
        <div class="ws-formula"><b>fx</b><span>${doc.formula}</span></div>
        <div class="ws-grid">${head}${rows}</div>`;
    } else {
      const bars = doc.bars.map(h => `<div class="ws-bar" style="height:${h}%"></div>`).join('');
      this.bodyEl.innerHTML = `
        <div class="ws-slide">
          <div class="ws-slide-title">${doc.title}</div>
          ${doc.bullets.map(b => `<div class="ws-bullet">▸ ${b}</div>`).join('')}
          <div class="ws-bars">${bars}</div>
        </div>`;
    }
    this.statusEl.textContent = doc.status[0];
    this.el.classList.remove('closing');
    this.el.classList.add('show');
  },
  lock() {
    if (!this.active || this.locked) return;
    this.locked = true;
    this.timer = 0;
    this.dur = 1.8; // brief on-screen confirmation; the workstation stays locked while unattended
    this.el.classList.add('locked');
    this.fileEl.textContent = '🔒 OmniCorp Secure Desktop';
    this.syncEl.textContent = '🔒 AUTO-LOCKED';
    this.bodyEl.innerHTML = `
      <div class="ws-lock">
        <div class="ws-lock-icon">🔒</div>
        <div class="ws-lock-title">WORKSTATION LOCKED</div>
        <div class="ws-lock-sub">You stepped away from your screen.</div>
        <div class="ws-lock-hint">Return to your desk and work to unlock.</div>
        <div class="ws-lock-ai">SYNTH-E has respected your privacy for <b>0</b> seconds.</div>
      </div>`;
    this.statusEl.textContent = 'Auto-locked · employee away';
    this.cellEl.textContent = 'LOCKED';
    this.progressEl.style.width = '0%';
  },
  update(dt) {
    if (!this.active) return;
    if (!this.locked && this.desk) {
      const chair = chairSideOf(this.desk);
      if (Math.hypot(state.player.x - chair.x, state.player.y - chair.y) > this.awayRadius) this.lock();
    }
    this.timer += dt;
    this.statusTick += dt;
    if (this.locked) {
      if (this.timer >= this.dur) this.hide();
      return;
    }
    const p = clamp((this.timer / this.dur) * 100, 0, 100);
    this.progressEl.style.width = p.toFixed(1) + '%';
    const idx = Math.min(this.doc.status.length - 1, Math.floor((this.timer / this.dur) * this.doc.status.length));
    this.statusEl.textContent = this.doc.status[idx];
    if (this.doc.kind === 'sheet') {
      const col = 'ABCDEFGH'[Math.floor(this.timer * 3) % 8];
      const row = 1 + Math.floor(this.timer * 2.3) % 24;
      this.cellEl.textContent = `Sheet1!${col}${row}`;
    } else if (this.doc.kind === 'deck') {
      this.cellEl.textContent = `Slide ${1 + Math.floor(this.timer * 1.4) % 12} / 12`;
    } else if (this.doc.kind === 'ide') {
      const ln = 1 + Math.floor(this.timer * 2.1) % 11;
      const col = 8 + Math.floor(this.timer * 6.3) % 32;
      this.cellEl.textContent = `Ln ${ln}, Col ${col}  ⎇ main*  TypeScript`;
      const bar = document.getElementById('wsCopilotBar');
      if (bar) bar.style.width = Math.min(100, (this.timer / 1.4) * 100) + '%';
    } else if (this.doc.kind === 'cad') {
      const cx = (130 + Math.sin(this.timer * 1.9) * 52).toFixed(1);
      const cy = (64 + Math.cos(this.timer * 1.3) * 24).toFixed(1);
      const cz = (12 + Math.sin(this.timer * 0.9) * 4).toFixed(1);
      this.cellEl.textContent = `X:${cx}  Y:${cy}  Z:${cz} mm  SNAP`;
      const cross = document.getElementById('wsCadCross');
      if (cross) cross.setAttribute('transform', `translate(${cx}, ${cy})`);
    } else {
      const n = 1 + Math.floor(this.timer * 1.7) % 5;
      this.cellEl.textContent = `Reading ${n} of 5…`;
    }
    if (this.timer >= this.dur) {
      const seatedHere = state.seated && state.seatDesk === this.desk;
      if (!seatedHere) this.hide();
    }
  },
  hide() {
    if (!this.active) return;
    this.active = false;
    this.desk = null;
    this.el.classList.add('closing');
    this.el.classList.remove('show');
    clearTimeout(this.hideAt);
    this.hideAt = setTimeout(() => {
      this.el.classList.remove('closing');
      this.el.classList.remove('locked');
      this.locked = false;
    }, 260);
  },
};

function clearSeating() {
  state.seated = false;
  state.seatDesk = null;
  if (document.body && document.body.classList) document.body.classList.remove('seated');
}
function sitAtDesk(desk) {
  if (!desk) return;
  const chair = chairSideOf(desk);
  state.seated = true;
  state.seatDesk = desk;
  state.player.x = chair.x;
  state.player.y = chair.y;
  state.player.moving = false;
  state.player.bob = 0;
  state.player.yaw = 0;
  state.player.pitch = -0.16;
  state.tapTarget = null;
  if (document.body && document.body.classList) document.body.classList.add('seated');
  releasePointerLook();
}
function standUp() {
  if (!state.seated) return;
  clearSeating();
  state.player.pitch = 0;
}

const state = {
  screen: 'title',          // title | playing | review | paused | end
  location: 'office',       // home | office | commute
  day: 1,
  dayTime: 0,
  security: 60,
  energy: 100,
  automation: 0,
  tasksDone: 0,
  quota: 4,
  totalTasks: 0,
  remoteTasks: 0,
  taxiRides: 0,
  coffeeCups: 0,
  quotasMet: 0,
  player: { x: 6.5, y: 6.5, speed: 4.2, moving: false, bob: 0, yaw: 0, pitch: 0 },
  seated: false,
  seatDesk: null,
  obstacles: [],
  homeObstacles: [],
  desks: [],
  homeDesk: { x: 4, y: 2.2, hasTask: true, workLeft: 2.0 },
  homeEspresso: { x: 1.2, y: 1.2 },
  homeCouch: { x: 6.6, y: 2.0 },
  homeJiggler: { x: 6.6, y: 5.5 },
  homeCurb: { x: 4, y: 7.4 },
  homeBike: { x: 5.7, y: 7.1 },
  homeParkBike: { x: 2.1, y: 7.1 },
  officeCurb: { x: 0.6, y: 6.5 },
  officeBike: { x: 1.9, y: 7.5 },
  officeParkBike: { x: 11.2, y: 7.5 },
  parkBike: { x: 5.0, y: 8.8 },
  parkBench: { x: 2.3, y: 2.5 },
  parkGrass: { x: 7.6, y: 2.4 },
  parkPond: { x: 7.4, y: 6.8 },
  parkReturnTo: 'office',
  parkObstacles: [],
  parkBenchCooldown: 0,
  parkGrassCooldown: 0,
  parkPondCooldown: 0,
  parkVisits: 0,
  burgerCounter: { x: 4.5, y: 2.0 },
  burgerBike: { x: 4.5, y: 7.2 },
  burgerDeliverySpot: { x: 7.1, y: 6.8 },
  burgerReturnTo: 'office',
  burgerObstacles: [],
  burgerWorkers: [],
  burgerOrderCooldown: 0,
  burgersEaten: 0,
  deliveries: 0,
  coffeeMaker: { x: 0.5, y: 0.5 },
  printer: { x: 12.5, y: 0.5 },
  cooler: { x: 6.5, y: 12.5 },
  tasks: [],
  respawnTimers: [],
  homeTaskRespawn: 0,
  coworkers: [],
  particles: [],
  floaters: [],
  nearTarget: null,         // {type, ref}
  chatFocus: 0,             // seconds remaining in "chat zoom" with a coworker
  chatPartner: null,        // coworker object being chatted with
  chatLine: '',             // line shown in the speech bubble during chat
  chatZoom: 0,              // smoothed 0..1 zoom envelope for chat focus
  printerCooldown: 0,
  coolerCooldown: 0,
  napCooldown: 0,
  jigglerCooldown: 0,
  vacuum: null,           // robo-vacuum wandering the apartment
  vacuumCooldown: 0,
  vacuumPenaltyCooldown: 0,
  cat: null,              // roaming housecat (bed at 5.0, 0.85)
  catMeowCooldown: 0,
  mower: null,           // robotic lawn mower roaming the park
  mowerCooldown: 0,
  mowerPenaltyCooldown: 0,
  taxiCooldown: 0,
  rtoTimer: 0,
  walker: null,            // fired employee exiting with a box
  walkerSpawnedToday: false,
  commute: null,           // active SYNTH-Cab robotaxi ride
  tapTarget: null,         // mobile tap-to-walk destination {x, y, autoInteract}
  best: null,
  shake: 0,
  aiSpawnT: 0,
};
window.__SS_STATE__ = state;

/* ---------------- Level layout ---------------- */
function buildOffice() {
  state.obstacles = [];
  state.desks = [];
  const deskSpots = [
    [3,3],[6,3],[9,3],
    [3,6.5],[9.5,6.5],
    [3,10],[6,10],[9,10],
  ];
  for (const [dx,dy] of deskSpots) {
    state.desks.push({ x: dx, y: dy, hasTask: false, taskId: 0 });
    state.obstacles.push({ x: dx, y: dy, hw: 0.42, hh: 0.42 });
  }
  // Plants
  const plants = [[1.2,1.2],[11.8,1.2],[1.2,11.8],[11.8,11.8],[6.5,1.5]];
  for (const [px,py] of plants) state.obstacles.push({ x: px, y: py, hw: 0.22, hh: 0.22, plant: true });
  // Coffee maker / printer / cooler occupy tiles
  state.obstacles.push({ x: state.officeBike.x, y: state.officeBike.y, hw:.5, hh:.26, solid:'bikeRack' });
  state.obstacles.push({ x: state.officeParkBike.x, y: state.officeParkBike.y, hw:.5, hh:.26, solid:'parkBikeRack' });
  state.obstacles.push({ x: state.coffeeMaker.x, y: state.coffeeMaker.y, hw:.45, hh:.42, solid:'coffee' });
  state.obstacles.push({ x: state.printer.x, y: state.printer.y, hw:.45, hh:.42, solid:'printer' });
  state.obstacles.push({ x: state.cooler.x, y: state.cooler.y, hw:.35, hh:.35, solid:'cooler' });
  // Walls border handled by clamping
}

function buildHome() {
  state.homeObstacles = [
    { x: state.homeDesk.x, y: state.homeDesk.y, hw: 0.48, hh: 0.42, solid: 'homeDesk' },
    { x: state.homeEspresso.x, y: state.homeEspresso.y, hw: 0.4, hh: 0.4, solid: 'espresso' },
    { x: state.homeCouch.x, y: state.homeCouch.y, hw: 0.52, hh: 0.42, solid: 'couch' },
    { x: state.homeJiggler.x, y: state.homeJiggler.y, hw: 0.36, hh: 0.36, solid: 'jiggler' },
    { x: state.homeBike.x, y: state.homeBike.y, hw: 0.48, hh: 0.26, solid: 'bikeRack' },
    { x: state.homeParkBike.x, y: state.homeParkBike.y, hw: 0.48, hh: 0.26, solid: 'parkBikeRack' },
    { x: 7.0, y: 0.9, hw: 0.22, hh: 0.22, plant: true },
    { x: 3.15, y: 0.92, hw: 0.5, hh: 0.17, solid: 'bookshelf' },
    { x: 5.0, y: 0.85, hw: 0.26, hh: 0.22, solid: 'catBed' },
  ];
}

function buildBurger() {
  state.burgerObstacles = [
    { x: state.burgerCounter.x, y: state.burgerCounter.y, hw: 1.35, hh: 0.42, solid: 'burgerCounter' },
    { x: 2.0, y: 5.0, hw: 0.52, hh: 0.38, solid: 'burgerTable' },
    { x: 6.8, y: 4.8, hw: 0.52, hh: 0.38, solid: 'burgerTable' },
    { x: state.burgerBike.x, y: state.burgerBike.y + 0.65, hw: 0.62, hh: 0.24, solid: 'bikeRack' },
    { x: 1.0, y: 1.2, hw: 0.22, hh: 0.22, plant: true },
  ];
  const staff = [
    { name: 'Gary from Accounting', role: 'Fry Optimization Lead', hue: 210, x: 3.6, y: 1.65 },
    { name: 'Denise from Compliance', role: 'Sesame Asset Coordinator', hue: 335, x: 5.4, y: 1.65 },
  ];
  state.burgerWorkers = staff.map((w, i) => ({
    ...w, bob: i, chatCooldown: 0, chatFreeze: 0,
    line: OPTIMIZED_BURGER_LINES[(Math.random() * OPTIMIZED_BURGER_LINES.length) | 0],
  }));
}

function buildPark() {
  state.parkObstacles = [
    { x: state.parkBench.x, y: state.parkBench.y, hw: 0.68, hh: 0.28, solid: 'parkBench' },
    { x: state.parkPond.x, y: state.parkPond.y, hw: 1.05, hh: 0.7, solid: 'parkPond' },
    { x: state.parkBike.x, y: state.parkBike.y + 0.65, hw: 0.62, hh: 0.24, solid: 'parkBikeRack' },
    { x: 1.0, y: 1.1, hw: 0.34, hh: 0.34, solid: 'parkTree' },
    { x: 8.8, y: 1.4, hw: 0.34, hh: 0.34, solid: 'parkTree' },
    { x: 1.1, y: 5.2, hw: 0.34, hh: 0.34, solid: 'parkTree' },
    { x: 8.9, y: 8.5, hw: 0.34, hh: 0.34, solid: 'parkTree' },
  ];
}

function isClearOfObstacles(x, y, r = 0.4, obsList = state.obstacles) {
  for (const o of obsList) {
    const cx = clamp(x, o.x - o.hw, o.x + o.hw), cy = clamp(y, o.y - o.hh, o.y + o.hh);
    const dx = x - cx, dy = y - cy;
    if (dx * dx + dy * dy < r * r) return false;
  }
  return true;
}

function randomClearSpot() {
  for (let tries = 0; tries < 40; tries++) {
    const x = 1.5 + Math.random() * 10, y = 1.5 + Math.random() * 10;
    if (isClearOfObstacles(x, y, 0.45)) return { x, y };
  }
  return { x: 6.5, y: 6.5 };
}

function spawnVacuum() {
  // Spawn at a random home edge to simulate "it docked at the charging base"
  state.vacuum = {
    x: 1.2, y: 7.0,
    tx: 6.5, ty: 4.0,
    speed: 1.15,
    bumpT: 0,          // brief pause after bonking something
    hum: Math.random() * Math.PI * 2,
    state: 'roam',     // roam | docked
  };
  logLine('🤖 Robbie the robo-vacuum undocked and is “cleaning”.', 'ai');
  AudioSys.sfx('vacuum');
}

const CAT_HOME = { x: 5.0, y: 0.85 };
function spawnCat() {
  // The cat wakes up and picks somewhere to nap. Eventually it goes home.
  const spot = randomHomeSpot();
  state.cat = {
    x: CAT_HOME.x, y: CAT_HOME.y,
    tx: spot.x, ty: spot.y,
    speed: 1.05,
    mode: 'walk',     // walk | nap
    napT: 0,
    naps: 0,
    dir: 1,
    phase: Math.random() * Math.PI * 2,
    bumpT: 0,
  };
}

function updateCat(dt) {
  state.catMeowCooldown = Math.max(0, state.catMeowCooldown - dt);
  if (!state.cat) {
    // Occasionally decides it's not a cat bed kind of day
    if (Math.random() < dt * 0.045) spawnCat();
    return;
  }
  const c = state.cat;
  if (c.mode === 'nap') {
    c.napT -= dt;
    if (c.napT <= 0) {
      // Either head home or find a new sunbeam
      const backHome = c.x !== CAT_HOME.x || c.y !== CAT_HOME.y ? Math.random() < 0.45 : false;
      if (backHome || c.naps >= 2) { c.tx = CAT_HOME.x; c.ty = CAT_HOME.y; }
      else { const s = randomHomeSpot(); c.tx = s.x; c.ty = s.y; }
      c.naps = (c.naps || 0) + 1;
      c.mode = 'walk';
      c.dir = c.tx >= c.x ? 1 : -1;
    }
    return;
  }
  c.bumpT = Math.max(0, c.bumpT - dt);
  const dx = c.tx - c.x, dy = c.ty - c.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.25) {
    c.mode = 'nap';
    c.napT = 3.5 + Math.random() * 4.5;
    return;
  }
  if (c.bumpT > 0) return;
  const step = c.speed * dt;
  const nx = c.x + (dx / d) * step, ny = c.y + (dy / d) * step;
  const res = collide(c.x, c.y, nx, ny, 0.2, state.homeObstacles);
  const moved = Math.hypot(res.nx - c.x, res.ny - c.y);
  c.x = clamp(res.nx, 0.4, HOME_W - 0.4); c.y = clamp(res.ny, 0.4, HOME_H - 0.4);
  c.dir = dx >= 0 ? 1 : -1;
  if (moved < step * 0.35) {
    // Booped into furniture: sit down dramatically for a moment, then reroute.
    c.bumpT = 0.8;
    const t = randomHomeSpot(c.x, c.y, 2.5);
    c.tx = t.x; c.ty = t.y;
    if (Math.random() < 0.4 && state.catMeowCooldown <= 0) {
      state.catMeowCooldown = 6;
      AudioSys.sfx('meow');
    }
  }
  // Meow if the player walks into the cat's personal space
  const pd = Math.hypot(state.player.x - c.x, state.player.y - c.y);
  if (pd < 0.5 && state.catMeowCooldown <= 0) {
    state.catMeowCooldown = 4;
    AudioSys.sfx('meow');
    floater(c.x, c.y - 0.5, 'mrrp.', '#f9a8d4');
  }
}

function spawnLawnMower() {
  state.mower = {
    x: 9.2, y: 9.0,
    tx: 1.5 + Math.random() * 7,
    ty: 1.5 + Math.random() * 7,
    speed: 1.5,
    bumpT: 0,
    life: 24,
    clipT: 0,
  };
  logLine('🤖 TURF-BOT 3000 rolled out. The park’s grass is now a compliance issue.', 'ai');
  AudioSys.sfx('vacuum');
}

function randomHomeSpot(cx = null, cy = null, radius = 0) {
  for (let tries = 0; tries < 60; tries++) {
    const x = cx === null ? 0.8 + Math.random() * 6.4 : clamp(cx + (Math.random() - 0.5) * 2 * radius, 0.8, HOME_W - 0.8);
    const y = cy === null ? 0.8 + Math.random() * 6.4 : clamp(cy + (Math.random() - 0.5) * 2 * radius, 0.8, HOME_H - 0.8);
    if (!isClearOfObstacles(x, y, 0.45, state.homeObstacles)) continue;
    // Don't send the vacuum into the plant's awkward little pocket.
    let nearPlant = false;
    for (const o of state.homeObstacles) {
      if (o.plant && Math.abs(x - o.x) < o.hw + 0.75 && Math.abs(y - o.y) < o.hh + 0.75) { nearPlant = true; break; }
    }
    if (!nearPlant) return { x, y };
  }
  return { x: 4, y: 4.6 };
}

function spawnCoworkers(day) {
  state.coworkers = [];
  const names = ['Greg','Susan','Brent','Priya','Todd','Linda'];
  for (let i = names.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [names[i], names[j]] = [names[j], names[i]];
  }
  const count = Math.min(2 + Math.floor(day / 2), 4);
  for (let i = 0; i < count; i++) {
    const pos = randomClearSpot();
    const tgt = randomClearSpot();
    state.coworkers.push({
      x: pos.x, y: pos.y,
      tx: tgt.x, ty: tgt.y,
      speed: 1.1 + Math.random() * 0.5, name: names[i % names.length],
      hue: [200, 120, 30, 280, 340, 160][i % 6], wanderT: 4 + Math.random() * 4, chatCooldown: 0, bob: 0,
    });
  }
}

function spawnWalker() {
  const name = FIRED_NAMES[(Math.random() * FIRED_NAMES.length) | 0];
  return {
    x: 12.6, y: 1.6, bob: 0, name,
    path: [{ x: 12.6, y: 4.7 }, { x: -1.2, y: 4.7 }],
    speed: 1.35, consoled: false,
    speech: FIRED_QUIPS[(Math.random()*FIRED_QUIPS.length)|0],
    speechT: 3.4, speechTimer: 2.0,
  };
}

function spawnTask() {
  const free = state.desks.filter(d => !d.hasTask);
  if (!free.length) return;
  const desk = free[(Math.random()*free.length)|0];
  desk.hasTask = true; desk.taskId = Math.random()*1e9|0;
  state.tasks.push({ desk, workLeft: 1.6 + Math.random()*1.2 });
}

function chairSideOf(desk) { return { x: desk.x, y: desk.y + 0.72 }; }
function isEmployeeAtDesk(desk, radius = 1.55) {
  const chair = chairSideOf(desk);
  return Math.hypot(state.player.x - chair.x, state.player.y - chair.y) <= radius;
}

/* ---------------- Day / run control ---------------- */
function resetRun() {
  state.day = 1; state.security = 60; state.energy = 100; state.automation = 0;
  state._coopRunOverSent = false;
  state.totalTasks = 0; state.remoteTasks = 0; state.taxiRides = 0; state.coffeeCups = 0; state.quotasMet = 0;
  state.burgersEaten = 0; state.deliveries = 0; state.parkVisits = 0;
  buildOffice(); buildHome(); buildBurger(); buildPark();
  if (window.Game3D) Game3D.invalidate();
  startDay(1, true);
}
function startDay(day, fresh = false) {
  clearKeys();
  WorkScreen.hide();
  Cine.chapter(day, 'home');
  state.day = day; state.dayTime = 0; state.aiSpawnT = 0; state.rtoTimer = 0;
  state.location = 'home';
  state.commute = null;
  state.tapTarget = null;
  state.chatFocus = 0;
  state.chatPartner = null;
  state.chatLine = '';
  state.chatZoom = 0;
  view.camSnap = true;
  state.quota = 3 + day;               // Day1:4 ... Day5:8
  if (window.CoopNet && CoopNet.noteLocalDayAdvance) CoopNet.noteLocalDayAdvance();
  state.tasksDone = 0;
  state.player.x = 4; state.player.y = 4.6; state.player.moving = false; state.player.bob = 0;
  state.player.yaw = 0; state.player.pitch = 0; // face the home desk
  clearSeating();
  state.printerCooldown = 0;
  state.coolerCooldown = 0;
  state.napCooldown = 0;
  state.jigglerCooldown = 0;
  state.vacuum = null;
  state.vacuumCooldown = 0;
  state.vacuumPenaltyCooldown = 0;
  state.cat = null;
  state.catMeowCooldown = 0;
  state.mower = null;
  state.mowerCooldown = 6;
  state.mowerPenaltyCooldown = 0;
  state.burgerOrderCooldown = 0;
  state.parkBenchCooldown = 0;
  state.parkGrassCooldown = 0;
  state.parkPondCooldown = 0;
  state.taxiCooldown = 0;
  state.tasks = [];
  state.respawnTimers = [];
  state.homeDesk.hasTask = true;
  state.homeDesk.workLeft = 1.6 + Math.random() * 1.2;
  state.homeTaskRespawn = 0;
  for (const d of state.desks) d.hasTask = false;
  spawnCoworkers(day);
  state.walker = null;
  state.walkerSpawnedToday = false;
  state.particles.length = 0; state.floaters.length = 0;
  const initialTasks = Math.min(2 + day, 5);
  for (let i = 0; i < initialTasks; i++) spawnTask();
  state.screen = 'playing';
  showHUD(true); hideAllOverlays();
  logLine(`Day ${day} — quota: ${state.quota} tasks. Home is comfy (slower energy drain). Or bike to Burger A / the Park.`, 'ai');
  if (day >= 3) logLine('RTO Mandate active! Chad is monitoring remote badge swipes harder today.', 'bad');
  if (!fresh) AudioSys.sfx('dayStart');
  updateHUD();
}
function startCommute(to) {
  clearKeys();
  releasePointerLook();
  clearSeating();
  Cine.barsOn(true);
  Cine.title('ON THE ROAD', to === 'office' ? 'TO THE OFFICE' : 'HEADING HOME', 1500);
  const from = state.location;
  state.location = 'commute';
  state.taxiRides++;
  state.particles.length = 0; state.floaters.length = 0;
  const ev = TAXI_EVENTS[(Math.random() * TAXI_EVENTS.length) | 0];
  state.commute = {
    from, to, mode: 'taxi',
    elapsed: 0,
    duration: 4.6,
    roadOffset: 0,
    event: ev,
    eventAt: 1.0,
    eventResolved: false,
    eventExpired: false,
  };
  AudioSys.sfx('taxiHail');
  logLine(`SYNTH-Cab dispatched: ${locationName(from)} → ${locationName(to)}.`, 'ai');
  updateHUD();
}
function startBikeRide(to, delivery = false) {
  if (state.location === 'commute') return;
  clearKeys();
  releasePointerLook();
  clearSeating();
  Cine.barsOn(true);
  Cine.title(delivery ? 'BICYCLE DELIVERY' : 'BICYCLE', to === 'park' ? 'TO THE PARK' : (to === 'burger' ? 'TO BURGER LOCATION A' : (to === 'home' ? 'HEADING HOME' : 'TO THE OFFICE')), 1500);
  const from = state.location;
  state.location = 'commute';
  state.particles.length = 0; state.floaters.length = 0;
  state.commute = {
    from, to, mode: 'bike', delivery,
    elapsed: 0,
    duration: delivery ? 4.2 : 3.2,
    roadOffset: 0,
    event: null,
    eventAt: 99,
    eventResolved: true,
    eventExpired: false,
  };
  AudioSys.sfx('bike');
  logLine(delivery
    ? `🚲 Bicycle delivery: ${locationName(from)} → ${locationName(to)}. No surge pricing. No tips either.`
    : `🚲 You borrow a bicycle: ${locationName(from)} → ${locationName(to)}.`, 'good');
  updateHUD();
}
function arriveAt(dest) {
  const c = state.commute;
  if (c && c.event && !c.eventResolved && !c.eventExpired) {
    c.eventExpired = true;
    c.event.fail();
  }
  const wasBike = c && c.mode === 'bike';
  const delivery = c && c.delivery;
  const from = c ? c.from : null;
  if (dest === 'burger' && from) state.burgerReturnTo = from;
  if (dest === 'park' && from) state.parkReturnTo = from;
  state.location = dest;
  state.commute = null;
  state.tapTarget = null;
  Cine.chapter(state.day, dest);
  view.camSnap = true;
  state.taxiCooldown = wasBike ? 0 : 4;
  state.rtoTimer = 0;
  state.particles.length = 0; state.floaters.length = 0;
  if (dest === 'office') {
    state.player.x = 1.3; state.player.y = 6.5;
    state.player.yaw = -Math.PI / 2; // face into the cubicle farm
  } else if (dest === 'burger') {
    state.player.x = 4.5; state.player.y = 6.2;
    state.player.yaw = 0; // face the counter
  } else if (dest === 'park') {
    state.player.x = 5.0; state.player.y = 7.9;
    state.player.yaw = 0;
  } else {
    state.player.x = 4; state.player.y = 6.5;
    state.player.yaw = 0; // face the home desk
  }
  state.player.pitch = 0;
  state.player.moving = false;
  clearSeating();
  AudioSys.sfx(wasBike ? 'bike' : 'taxiArrive');
  const s = isoToScreen(state.player.x, state.player.y);
  burst(s.x, s.y - 20, wasBike ? '#f0a832' : '#58a6ff', 12);
  if (wasBike) {
    logLine(`🚲 Arrived at ${locationName(dest)}. Your calves have filed a formal complaint.`, 'good');
  } else {
    logLine(TAXI_RECEIPTS[(Math.random() * TAXI_RECEIPTS.length) | 0], 'ai');
  }
  if (delivery) {
    state.deliveries++;
    state.security = clamp(state.security + 6, 0, 100);
    floater(state.player.x, state.player.y - 0.7, '+6 security (delivery complete)', '#3fb950');
    logLine('🍔 Bicycle delivery complete: three burgers, one spreadsheet, zero synergy. (+6 security)', 'good');
  }
  if (dest === 'burger') {
    logLine('🍔 Burger Location A: staffed entirely by OmniCorp “optimized” alumni. The fries are human-made.', 'ai');
  } else if (dest === 'park') {
    state.parkVisits++;
    logLine('🌳 The park: no desks, no meetings, and only one duck with a leadership title.', 'good');
  }
  if (dest === 'office' && !state.walkerSpawnedToday) {
    state.walkerSpawnedToday = true;
    state.walker = spawnWalker();
    logLine(`${state.walker.name} was “optimized” overnight. ${state.walker.name.split(' ')[0]} is leaving with a box.`, 'bad');
    AudioSys.sfx('sadTrombone');
  }
  updateHUD();
}
function endOfDay() {
  clearKeys();
  releasePointerLook();
  clearSeating();
  WorkScreen.hide();
  state.screen = 'review';
  showHUD(false);
  const hitQuota = state.tasksDone >= state.quota;
  const energyBonus = Math.round(state.energy / 12);
  const delta = (hitQuota ? 14 : -18) + energyBonus;
  const oldAuto = state.automation;
  state.automation = Math.min(100, state.automation + (hitQuota ? 14 : 7));
  const autoDelta = Math.round(state.automation - oldAuto);
  state.security = clamp(state.security + delta, 0, 100);
  if (hitQuota) state.quotasMet++;
  const runOver = state.day >= MAX_DAY || state.automation >= 100 || state.security <= 0;
  document.getElementById('reviewTitle').textContent = `END OF DAY ${state.day}`;
  document.getElementById('reviewRows').innerHTML = `
    ${row('Tasks completed', `${state.tasksDone} / ${state.quota} ${hitQuota ? '✅' : '❌'}`)}
    ${row('Job security', `${delta >= 0 ? '+' : ''}${delta} → ${Math.round(state.security)}%`)}
    ${row('AI automation', `+${autoDelta} → ${Math.round(state.automation)}%`)}
    ${row('Remote tasks / Robotaxi', `${state.remoteTasks} WFH · ${state.taxiRides} rides`)}
    ${row('Burgers / bicycle deliveries', `${state.burgersEaten} 🍔 · ${state.deliveries} 🚲`)}
    ${row('Park visits', `${state.parkVisits} 🌳`)}
    ${row('Quotas met', `${state.quotasMet} / ${state.day}`)}`;
  const teamRow = document.getElementById('reviewTeamRow');
  if (teamRow) {
    if (window.CoopNet && CoopNet.isActive()) {
      teamRow.style.display = 'flex';
      const tt = document.getElementById('reviewTeamTasks');
      if (tt) tt.textContent = `${CoopNet.teamTasks()} / ${CoopNet.teamQuota()} shipped by the team`;
    } else {
      teamRow.style.display = 'none';
    }
  }
  document.getElementById('reviewHeadline').textContent = HEADLINES[(Math.random()*HEADLINES.length)|0];
  document.getElementById('reviewFlavor').textContent = REVIEW_FLAVOR[(Math.random()*REVIEW_FLAVOR.length)|0];
  {
    const nextBtn = document.getElementById('btnNextDay');
    const coop = window.CoopNet && CoopNet.isActive && CoopNet.isActive();
    if (coop && !CoopNet.isRoomHost()) { nextBtn.textContent = 'WAITING FOR HOST…'; nextBtn.disabled = true; }
    else { nextBtn.disabled = false; nextBtn.textContent = runOver ? 'FACE FINAL VERDICT ▸' : `START DAY ${state.day + 1} ▸`; }
  }
  document.getElementById('reviewScreen').classList.remove('hidden');
  Cine.barsOn(true);
  AudioSys.sfx('stamp');
}
function row(k, v) { return `<div class="review-row"><span>${k}</span><b>${v}</b></div>`; }

function endRun(kind) { // 'fired' | 'replaced' | 'win'
  if (!state._coopRunOverSent && window.CoopNet && CoopNet.isActive()) {
    state._coopRunOverSent = true;
    CoopNet.onDayAdvanced(state.day, { resetQuota: false, runOver: true, kind });
  }
  clearKeys();
  releasePointerLook();
  clearSeating();
  WorkScreen.hide();
  state.screen = 'end'; showHUD(false); hideAllOverlays();
  Cine.flash(0.9); Cine.barsOn(false);
  const t = document.getElementById('endTitle'), s = document.getElementById('endSub'), f = document.getElementById('endFlavor');
  if (kind === 'win') {
    t.textContent = 'EMPLOYEE OF THE MONTH'; t.className = 'good';
    s.textContent = 'Official Recognition · Form HR-001 (First Edition)';
    f.textContent = ENDING_FLAVOR_WIN; AudioSys.sfx('win');
  } else if (kind === 'replaced') {
    t.innerHTML = 'YOU HAVE BEEN<br>OPTIMIZED.'; t.className = 'bad';
    s.textContent = 'Replacement Notice · Form AI-404';
    f.textContent = ENDING_FLAVOR_REPLACED; AudioSys.sfx('fired');
  } else {
    t.innerHTML = 'YOU HAVE BEEN<br>LET GO.'; t.className = 'bad';
    s.textContent = 'Termination Notice · Form HR-666';
    f.textContent = ENDING_FLAVOR_FIRED; AudioSys.sfx('fired');
  }
  const endTeamRow = document.getElementById('endTeamRow');
  if (endTeamRow) {
    if (window.CoopNet && CoopNet.isActive()) {
      endTeamRow.style.display = 'flex';
      const tt = document.getElementById('endTeamTasks');
      if (tt) tt.textContent = `${CoopNet.teamTasks()} shipped together`;
    } else {
      endTeamRow.style.display = 'none';
    }
  }
  document.getElementById('endRows').innerHTML = `
    ${row('Days survived', `${state.day} / ${MAX_DAY}`)}
    ${row('Total tasks shipped', `${state.totalTasks} (${state.remoteTasks} remote)`)}
    ${row('Robotaxi rides', `${state.taxiRides} SYNTH-Cab trips`)}
    ${row('Burgers / bicycle deliveries', `${state.burgersEaten} 🍔 · ${state.deliveries} 🚲`)}
    ${row('Park visits', `${state.parkVisits} 🌳`)}
    ${row('Coffee consumed', `${state.coffeeCups} cups`)}
    ${row('Final job security', `${Math.round(state.security)}%`)}
    ${row('AI automation reached', `${Math.round(state.automation)}%`)}`;
  document.getElementById('endScreen').classList.remove('hidden');
  // Save best
  const score = state.totalTasks * 10 + state.day * 50 + (kind === 'win' ? 500 : 0);
  try {
    const prev = JSON.parse(localStorage.getItem('synergy_best') || 'null');
    if (!prev || score > prev.score) {
      localStorage.setItem('synergy_best', JSON.stringify({ score, day: state.day, win: kind === 'win' }));
      updateBestLine();
    }
  } catch (e) {}
}

window.endRun = endRun;
window.__SS_COOP = {
  startDay: (d) => { hideAllOverlays(); startDay(d); },
  startCoopRun: () => { AudioSys.sfx('dayStart'); Cine.barsOn(false); hideAllOverlays(); resetRun(); },
  log: (msg, kind) => logLine(msg, kind || 'ai'),
  refreshHUD: () => updateHUD(),
};
/* ---------------- HUD helpers ---------------- */
function showHUD(v) { document.getElementById('hud').style.display = v ? 'block' : 'none'; }
function hideAllOverlays() {
  for (const id of ['titleScreen','reviewScreen','endScreen','pauseScreen'])
    document.getElementById(id).classList.add('hidden');
}
function updateHUD() {
  document.getElementById('hudDay').innerHTML = `${state.day}<small>/${MAX_DAY}</small>`;
  const mins = 9 * 60 + Math.floor((state.dayTime / DAY_LENGTH) * 8 * 60); // 9:00 → 5:00
  const h12 = ((Math.floor(mins / 60) + 11) % 12) + 1, mm = mins % 60;
  const suffix = Math.floor(mins / 60) >= 12 ? 'PM' : 'AM';
  document.getElementById('hudClock').textContent = `${h12}:${String(mm).padStart(2,'0')} ${suffix}`;
  document.getElementById('barSecurity').firstElementChild.style.width = state.security + '%';
  document.getElementById('barEnergy').firstElementChild.style.width = state.energy + '%';
  document.getElementById('barAuto').firstElementChild.style.width = state.automation + '%';
  document.getElementById('hudTasks').textContent = `${state.tasksDone} / ${state.quota}`;
  const locEl = document.getElementById('locationChip');
  if (locEl) {
    locEl.className = state.location;
    locEl.textContent = state.location === 'home' ? '🏠 HOME (WFH)'
      : state.location === 'burger' ? '🍔 BURGER LOCATION A'
      : state.location === 'park' ? '🌳 PARK'
      : state.location === 'commute' ? (state.commute && state.commute.mode === 'bike' ? '🚲 BICYCLE' : '🚖 SYNTH-CAB')
      : '🏢 OFFICE';
  }
}
let logCollapsed = true;
function updateLogHeader() {
  const log = document.getElementById('log');
  const header = document.getElementById('logHeader');
  if (!log || !header) return;
  log.classList.toggle('collapsed', logCollapsed);
  const n = log.querySelectorAll('.log-line').length;
  header.textContent = `🔔 ${n} notification${n === 1 ? '' : 's'} ${logCollapsed ? '▸' : '▾'}`;
  header.title = logCollapsed ? 'Expand notifications (N)' : 'Collapse notifications (N)';
  header.setAttribute('aria-expanded', String(!logCollapsed));
}
function toggleNotifications(force) {
  logCollapsed = typeof force === 'boolean' ? force : !logCollapsed;
  updateLogHeader();
}
function logLine(msg, kind = '') {
  const log = document.getElementById('log');
  const div = document.createElement('div');
  div.className = 'log-line ' + kind; div.textContent = msg;
  log.appendChild(div);
  let lines = log.querySelectorAll('.log-line');
  while (lines.length > 4) { lines[0].remove(); lines = log.querySelectorAll('.log-line'); }
  setTimeout(() => { if (div.parentNode) div.remove(); updateLogHeader(); }, 6500);
  updateLogHeader();
}
function floater(x, y, text, color = '#ffd97d') {
  state.floaters.push({ x, y, text, color, life: 1.4, vy: -34 });
}
function burst(x, y, color, n = 10) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 20 + Math.random() * 55;
    state.particles.push({ x, y, vx: Math.cos(a)*s, vy: Math.sin(a)*s - 30, life: .7 + Math.random()*.5, maxLife: 1.1, size: 2 + Math.random()*3, color });
  }
}
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

/* ---------------- Input (Keyboard + Mouse-look + Touch) ---------------- */
const keys = {};
const touchInput = { active: false, pointerId: null, mx: 0, my: 0 };
const lookInput = { touchId: null, lastX: 0, lastY: 0, downX: 0, downY: 0, downT: 0, moved: false };
const FPV_LOOK_SENSITIVITY = 0.0022;
let controlsCollapsed = false;
try { controlsCollapsed = localStorage.getItem('synergy_controls_collapsed') === '1'; } catch (e) {}
function isFirstPerson() { return !!(window.Game3D && Game3D.enabled); }
function rotateFirstPerson(dx, dy) {
  const p = state.player;
  const next = p.yaw - dx * FPV_LOOK_SENSITIVITY;
  p.yaw = ((next + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  p.pitch = clamp(p.pitch - dy * FPV_LOOK_SENSITIVITY, -1.18, 1.18);
}
function releasePointerLook() {
  lookInput.touchId = null;
  if (document.pointerLockElement && document.exitPointerLock) {
    try { document.exitPointerLock(); } catch (e) {}
  }
  updateLookHint();
}
function updateLookHint() {
  const el = document.getElementById('lookHint');
  if (!el) return;
  const show = state.screen === 'playing' && isFirstPerson() && !view.touch &&
    !state.seated && state.location !== 'commute' && document.pointerLockElement !== canvas;
  el.classList.toggle('show', show);
}
function applyControlsCollapsed() {
  if (document.body && document.body.classList) document.body.classList.toggle('controls-collapsed', controlsCollapsed);
  const btn = document.getElementById('controlsToggle');
  if (!btn) return;
  btn.textContent = controlsCollapsed ? '🕹️ ▴' : '🕹️ ▾';
  btn.title = controlsCollapsed ? 'Show touch controls' : 'Hide touch controls';
  btn.setAttribute('aria-expanded', String(!controlsCollapsed));
}
function toggleControls(force) {
  controlsCollapsed = typeof force === 'boolean' ? force : !controlsCollapsed;
  try { localStorage.setItem('synergy_controls_collapsed', controlsCollapsed ? '1' : '0'); } catch (e) {}
  applyControlsCollapsed();
}
function resetStickVisual() {
  const knob = document.getElementById('touchKnob');
  if (knob && knob.style) knob.style.transform = 'translate(0px, 0px)';
}
function clearKeys() {
  for (const k in keys) keys[k] = false;
  touchInput.active = false; touchInput.pointerId = null; touchInput.mx = 0; touchInput.my = 0;
  lookInput.touchId = null;
  state.tapTarget = null;
  resetStickVisual();
}
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)) e.preventDefault();
  keys[k] = true;
  if (e.repeat) return;
  if (k === 'm') { const m = AudioSys.toggleMute(); document.getElementById('btnMute').textContent = m ? '🔇' : '🔊'; }
  if (k === 'v' && window.Game3D) Game3D.toggle();
  if (k === 'n') toggleNotifications();
  if (k === 'p') togglePause();
  if ((k === 'e' || k === ' ') && state.screen === 'playing' && state.chatFocus <= 0.2) tryInteract();
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
window.addEventListener('blur', () => { clearKeys(); WorkScreen.lock(); });
window.addEventListener('resize', updateViewport);
window.addEventListener('orientationchange', updateViewport);
document.addEventListener('pointerlockchange', updateLookHint);
window.addEventListener('pointerdown', e => {
  AudioSys.unlock();
  if (e.pointerType === 'touch') enableTouchMode();
});

// Virtual thumbstick
const stickEl = document.getElementById('touchStick');
function updateStickFromEvent(e) {
  const rect = stickEl.getBoundingClientRect ? stickEl.getBoundingClientRect() : { left: 0, top: 0, width: 128, height: 128 };
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const maxR = Math.max(24, rect.width * 0.34);
  let dx = e.clientX - cx, dy = e.clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) { dx = dx / dist * maxR; dy = dy / dist * maxR; }
  touchInput.mx = dx / maxR;
  touchInput.my = dy / maxR;
  state.tapTarget = null;
  const knob = document.getElementById('touchKnob');
  if (knob && knob.style) knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
}
if (stickEl) {
  stickEl.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    enableTouchMode(); AudioSys.unlock();
    touchInput.active = true; touchInput.pointerId = e.pointerId;
    if (stickEl.setPointerCapture) try { stickEl.setPointerCapture(e.pointerId); } catch (_) {}
    updateStickFromEvent(e);
  });
  stickEl.addEventListener('pointermove', e => {
    if (!touchInput.active || e.pointerId !== touchInput.pointerId) return;
    e.preventDefault();
    updateStickFromEvent(e);
  });
  const endStick = e => {
    if (!touchInput.active || e.pointerId !== touchInput.pointerId) return;
    touchInput.active = false; touchInput.pointerId = null; touchInput.mx = 0; touchInput.my = 0;
    resetStickVisual();
  };
  stickEl.addEventListener('pointerup', endStick);
  stickEl.addEventListener('pointercancel', endStick);
}

// Contextual action button & tappable prompt
const touchActionEl = document.getElementById('touchAction');
if (touchActionEl) {
  touchActionEl.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    enableTouchMode(); AudioSys.unlock();
    if (state.screen === 'playing') tryInteract();
  });
}
const promptBarEl = document.getElementById('prompt');
if (promptBarEl) {
  promptBarEl.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    AudioSys.unlock();
    if (state.screen === 'playing') tryInteract();
  });
}

// First-person mouse/touch look + legacy 2D tap-to-walk
canvas.addEventListener('pointerdown', e => {
  AudioSys.unlock();
  if (e.pointerType === 'touch') enableTouchMode();
  if (state.screen !== 'playing') return;
  if (state.location === 'commute') {
    if (state.nearTarget && state.nearTarget.type === 'commuteEvent') tryInteract();
    return;
  }
  if (isFirstPerson()) {
    e.preventDefault();
    if (e.pointerType === 'touch') {
      lookInput.touchId = e.pointerId;
      lookInput.lastX = e.clientX; lookInput.lastY = e.clientY;
      lookInput.downX = e.clientX; lookInput.downY = e.clientY;
      lookInput.moved = false;
      lookInput.downT = performance.now();
      if (canvas.setPointerCapture) try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    } else if (document.pointerLockElement === canvas) {
      if (state.nearTarget && state.chatFocus <= 0.2) tryInteract();
    } else if (canvas.requestPointerLock) {
      // Desktop without pointer lock: treat the click as a tap-to-walk target.
      if (window.Game3D && Game3D.screenToGround) {
        const hit = Game3D.screenToGround(e.clientX, e.clientY);
        if (hit) state.tapTarget = { x: hit.ix, y: hit.iy, autoInteract: true };
      }
      try {
        const lockResult = canvas.requestPointerLock();
        if (lockResult && lockResult.catch) lockResult.catch(() => updateLookHint());
      } catch (_) {}
      updateLookHint();
    }
    return;
  }
  const { ix, iy } = screenToIso(e.clientX, e.clientY);
  const g = activeGrid();
  state.tapTarget = {
    x: clamp(ix, 0.6, g.w - 0.6),
    y: clamp(iy, 0.6, g.h - 0.6),
    autoInteract: true,
  };
});
canvas.addEventListener('pointermove', e => {
  if (!isFirstPerson() || e.pointerType !== 'touch' || e.pointerId !== lookInput.touchId) return;
  e.preventDefault();
  if (Math.hypot(e.clientX - lookInput.downX, e.clientY - lookInput.downY) > 12) lookInput.moved = true;
  rotateFirstPerson((e.clientX - lookInput.lastX) * 1.35, (e.clientY - lookInput.lastY) * 1.35);
  lookInput.lastX = e.clientX; lookInput.lastY = e.clientY;
});
document.addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas || !isFirstPerson()) return;
  rotateFirstPerson(e.movementX || 0, e.movementY || 0);
});
const endLookTouch = e => {
  if (e.pointerId !== lookInput.touchId) return;
  const wasTap = !lookInput.moved && (performance.now() - lookInput.downT) < 350;
  const sx = lookInput.downX, sy = lookInput.downY;
  lookInput.touchId = null;
  if (wasTap && isFirstPerson() && state.screen === 'playing' && state.location !== 'commute'
      && window.Game3D && Game3D.screenToGround) {
    const hit = Game3D.screenToGround(sx, sy);
    if (hit) state.tapTarget = { x: hit.ix, y: hit.iy, autoInteract: true };
  }
};
canvas.addEventListener('pointerup', endLookTouch);
canvas.addEventListener('pointercancel', endLookTouch);
canvas.addEventListener('lostpointercapture', endLookTouch);
canvas.addEventListener('contextmenu', e => { if (isFirstPerson()) e.preventDefault(); });

function updateTouchActionUI() {
  const btn = document.getElementById('touchAction');
  const iconEl = document.getElementById('touchActIcon');
  const labelEl = document.getElementById('touchActLabel');
  if (!btn || !iconEl || !labelEl) return;
  const t = state.nearTarget;
  if (state.seated && !t) {
    iconEl.textContent = '🪑';
    labelEl.textContent = 'STAND';
    if (btn.classList) btn.classList.add('ready');
    return;
  }
  const map = {
    task: ['💻', 'WORK', true],
    homeTask: ['💻', 'WFH', true],
    sitDesk: ['🪑', 'SIT', true],
    coffee: ['☕', 'COFFEE', true],
    homeEspresso: ['☕', 'BREW', true],
    printer: ['🖨️', 'BRIBE', true],
    cooler: ['💬', 'GOSSIP', true],
    chat: ['💬', 'CHAT', true],
    console: ['📦', 'CONSOLE', true],
    nap: ['💤', 'NAP', true],
    jiggler: ['🖱️', 'JIGGLE', true],
    taxiToOffice: ['🚖', 'OFFICE', true],
    taxiToHome: ['🚖', 'HOME', true],
    bikeToBurger: ['🚲', 'BURGER A', true],
    bikeToPark: ['🚲', 'PARK', true],
    bikeToOffice: ['🚲', 'OFFICE', true],
    bikeToHome: ['🚲', 'HOME', true],
    parkBench: ['🌳', 'BENCH', true],
    parkBenchWait: ['⏳', 'WAIT', false],
    parkGrass: ['🌱', 'GRASS', true],
    parkGrassWait: ['⏳', 'WAIT', false],
    parkPond: ['🦆', 'DUCKS', true],
    parkPondWait: ['⏳', 'WAIT', false],
    bikeDelivery: ['🚲', 'DELIVER', true],
    burgerOrder: ['🍔', 'ORDER', true],
    burgerWait: ['⏳', 'WAIT', false],
    optimizedChat: ['💬', 'CHAT', true],
    commuteEvent: ['⚠️', 'REACT', true],
    printerWait: ['⏳', 'WAIT', false],
    coolerWait: ['⏳', 'WAIT', false],
    napWait: ['⏳', 'WAIT', false],
    jigglerWait: ['⏳', 'WAIT', false],
    taxiWait: ['⏳', 'WAIT', false],
  };
  const [icon, label, ready] = (t && map[t.type]) || ['⚡', 'ACT', false];
  iconEl.textContent = icon;
  labelEl.textContent = label;
  if (btn.classList) {
    if (ready) btn.classList.add('ready');
    else btn.classList.remove('ready');
  }
}

function togglePause() {
  if (state.screen === 'playing') { clearKeys(); releasePointerLook(); WorkScreen.hide(); state.screen = 'paused'; document.getElementById('pauseScreen').classList.remove('hidden'); showHUD(false); }
  else if (state.screen === 'paused') { clearKeys(); state.screen = 'playing'; document.getElementById('pauseScreen').classList.add('hidden'); showHUD(true); updateLookHint(); }
}

/* ---------------- Interactions ---------------- */
function nearestInteractable() {
  if (state.location === 'commute') {
    const c = state.commute;
    if (c && c.event && c.elapsed >= c.eventAt && !c.eventResolved && !c.eventExpired) {
      return { type: 'commuteEvent', ref: c.event, label: c.event.prompt };
    }
    return null;
  }
  const p = state.player; let best = null, bestD = 1.35;
  if (state.location === 'home') {
    // Home Desk (telecommuting / sit down)
    {
      const c = chairSideOf(state.homeDesk);
      const deskD = Math.hypot(p.x - c.x, p.y - c.y);
      if (deskD < bestD) {
        bestD = deskD;
        best = state.homeDesk.hasTask
          ? { type: 'homeTask', label: 'Telecommute task (+2 security, +3% AI)' }
          : { type: 'sitDesk', ref: state.homeDesk, label: 'Sit at home desk · open work tools' };
      }
    }
    // Home Espresso
    let d = Math.hypot(p.x - state.homeEspresso.x, p.y - state.homeEspresso.y);
    if (d < bestD) { bestD = d; best = { type: 'homeEspresso', label: 'Brew home espresso (+45 energy)' }; }
    // Couch power nap
    d = Math.hypot(p.x - state.homeCouch.x, p.y - state.homeCouch.y);
    if (d < bestD && state.napCooldown <= 0) { bestD = d; best = { type: 'nap', label: 'Couch power nap (+25 energy)' }; }
    else if (d < bestD) { bestD = d; best = { type: 'napWait', label: `Too wired to nap… (${Math.ceil(state.napCooldown)}s)` }; }
    // Mouse Jiggler
    d = Math.hypot(p.x - state.homeJiggler.x, p.y - state.homeJiggler.y);
    if (d < bestD && state.jigglerCooldown <= 0) { bestD = d; best = { type: 'jiggler', label: 'Run mouse jiggler (+6 security)' }; }
    else if (d < bestD) { bestD = d; best = { type: 'jigglerWait', label: `Mouse jiggler cooling down… (${Math.ceil(state.jigglerCooldown)}s)` }; }
    // Front Door / Robotaxi curb
    d = Math.hypot(p.x - state.homeCurb.x, p.y - state.homeCurb.y);
    if (d < bestD && state.taxiCooldown <= 0) { bestD = d; best = { type: 'taxiToOffice', label: 'Hail SYNTH-Cab Robotaxi → Office' }; }
    else if (d < bestD) { bestD = d; best = { type: 'taxiWait', label: `SYNTH-Cab recalibrating… (${Math.ceil(state.taxiCooldown)}s)` }; }
    // Bicycle racks — Burger Location A or the park
    d = Math.hypot(p.x - state.homeBike.x, p.y - state.homeBike.y);
    if (d < bestD) { bestD = d; best = { type: 'bikeToBurger', label: '🚲 Ride bicycle → Burger Location A' }; }
    d = Math.hypot(p.x - state.homeParkBike.x, p.y - state.homeParkBike.y);
    if (d < bestD) { bestD = d; best = { type: 'bikeToPark', label: '🚲 Ride bicycle → Park' }; }
    return best;
  }
  if (state.location === 'park') {
    // Bench: recover energy and a little perspective
    let d = Math.hypot(p.x - state.parkBench.x, p.y - (state.parkBench.y + 0.9));
    if (d < bestD && state.parkBenchCooldown <= 0) { bestD = d; best = { type: 'parkBench', label: 'Sit on the bench (+25 energy, +3 security)' }; }
    else if (d < bestD) { bestD = d; best = { type: 'parkBenchWait', label: `The bench is recharging your calendar… (${Math.ceil(state.parkBenchCooldown)}s)` }; }
    // Touch grass: reduce automation
    d = Math.hypot(p.x - state.parkGrass.x, p.y - state.parkGrass.y);
    if (d < bestD && state.parkGrassCooldown <= 0) { bestD = d; best = { type: 'parkGrass', label: 'Touch grass (−4% AI automation)' }; }
    else if (d < bestD) { bestD = d; best = { type: 'parkGrassWait', label: `The grass needs time to grow back… (${Math.ceil(state.parkGrassCooldown)}s)` }; }
    // Duck pond
    d = Math.hypot(p.x - state.parkPond.x, p.y - (state.parkPond.y - 1.4));
    if (d < bestD && state.parkPondCooldown <= 0) { bestD = d; best = { type: 'parkPond', label: 'Feed the ducks (+5 security)' }; }
    else if (d < bestD) { bestD = d; best = { type: 'parkPondWait', label: `The ducks are in a meeting… (${Math.ceil(state.parkPondCooldown)}s)` }; }
    // Bicycle back to wherever you came from
    d = Math.hypot(p.x - state.parkBike.x, p.y - state.parkBike.y);
    if (d < bestD) {
      const dest = state.parkReturnTo === 'home' ? 'home' : 'office';
      bestD = d;
      best = { type: dest === 'home' ? 'bikeToHome' : 'bikeToOffice', label: `🚲 Ride bicycle → ${dest === 'home' ? 'Home (WFH)' : 'OmniCorp Office'}` };
    }
    return best;
  }
  if (state.location === 'burger') {
    // Order counter
    let d = Math.hypot(p.x - state.burgerCounter.x, p.y - (state.burgerCounter.y + 1.0));
    if (d < bestD && state.burgerOrderCooldown <= 0) { bestD = d; best = { type: 'burgerOrder', label: 'Order a burger (+35 energy)' }; }
    else if (d < bestD) { bestD = d; best = { type: 'burgerWait', label: `Burger printer is warming up… (${Math.ceil(state.burgerOrderCooldown)}s)` }; }
    // Optimized alumni working the counter
    for (const w of state.burgerWorkers) {
      d = Math.hypot(p.x - w.x, p.y - (w.y + 1.05));
      if (d < bestD && w.chatCooldown <= 0) { bestD = d; best = { type: 'optimizedChat', ref: w, label: `Ask ${w.name.split(' ')[0]} about life after “optimization”` }; }
    }
    // Bicycle delivery dispatch
    d = Math.hypot(p.x - state.burgerDeliverySpot.x, p.y - state.burgerDeliverySpot.y);
    if (d < bestD) { bestD = d; best = { type: 'bikeDelivery', label: `🚲 Work a bicycle delivery shift (−8 energy, +6 security)` }; }
    // Bicycle rack back to wherever you came from
    d = Math.hypot(p.x - state.burgerBike.x, p.y - state.burgerBike.y);
    if (d < bestD) {
      const dest = state.burgerReturnTo === 'home' ? 'home' : 'office';
      bestD = d;
      best = { type: dest === 'home' ? 'bikeToHome' : 'bikeToOffice', label: `🚲 Ride bicycle → ${dest === 'home' ? 'Home (WFH)' : 'OmniCorp Office'}` };
    }
    return best;
  }
  // --- Office interactables ---
  // Tasks at desks
  for (const t of state.tasks) {
    const c = chairSideOf(t.desk);
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (d < bestD) { bestD = d; best = { type: 'task', ref: t, label: 'Do task (meeting-free zone)' }; }
  }
  // Empty desks can still be used as a place to sit and open the tools.
  for (const desk of state.desks) {
    if (state.tasks.some(t => t.desk === desk)) continue;
    const c = chairSideOf(desk);
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (d < bestD) { bestD = d; best = { type: 'sitDesk', ref: desk, label: 'Sit at workstation · open work tools' }; }
  }
  // Coffee
  let d = Math.hypot(p.x - state.coffeeMaker.x, p.y - state.coffeeMaker.y);
  if (d < bestD) { bestD = d; best = { type: 'coffee', label: 'Drink coffee (+40 energy)' }; }
  // Printer: bribe AI
  d = Math.hypot(p.x - state.printer.x, p.y - state.printer.y);
  if (d < bestD && state.printerCooldown <= 0) { bestD = d; best = { type: 'printer', label: 'Bribe SYNTH-E with toner (−12% automation)' }; }
  else if (d < bestD) { bestD = d; best = { type: 'printerWait', label: `SYNTH-E is suspicious… (${Math.ceil(state.printerCooldown)}s)` }; }
  // Water cooler gossip
  d = Math.hypot(p.x - state.cooler.x, p.y - state.cooler.y);
  if (d < bestD && state.coolerCooldown <= 0) { bestD = d; best = { type: 'cooler', label: 'Gossip at the water cooler (+8 security)' }; }
  else if (d < bestD) { bestD = d; best = { type: 'coolerWait', label: `No fresh gossip yet… (${Math.ceil(state.coolerCooldown)}s)` }; }
  // Office curb / Robotaxi stand
  d = Math.hypot(p.x - state.officeCurb.x, p.y - state.officeCurb.y);
  if (d < bestD && state.taxiCooldown <= 0) { bestD = d; best = { type: 'taxiToHome', label: 'Hail SYNTH-Cab Robotaxi → Home (WFH)' }; }
  else if (d < bestD) { bestD = d; best = { type: 'taxiWait', label: `SYNTH-Cab recalibrating… (${Math.ceil(state.taxiCooldown)}s)` }; }
  // Office bicycle racks
  d = Math.hypot(p.x - state.officeBike.x, p.y - state.officeBike.y);
  if (d < bestD) { bestD = d; best = { type: 'bikeToBurger', label: '🚲 Ride bicycle → Burger Location A' }; }
  d = Math.hypot(p.x - state.officeParkBike.x, p.y - state.officeParkBike.y);
  if (d < bestD) { bestD = d; best = { type: 'bikeToPark', label: '🚲 Ride bicycle → Park' }; }
  // Coworkers
  for (const c of state.coworkers) {
    d = Math.hypot(p.x - c.x, p.y - c.y);
    if (d < bestD && c.chatCooldown <= 0) { bestD = d; best = { type: 'chat', ref: c, label: `Chat with ${c.name} (+5 security)` }; }
  }
  // Fired walker — console him on his way out
  if (state.walker && !state.walker.consoled) {
    const d = Math.hypot(p.x - state.walker.x, p.y - state.walker.y);
    if (d < bestD) { bestD = d; best = { type: 'console', label: `Console ${state.walker.name.split(' ')[0]} (+6 security)` }; }
  }
  return best;
}

function tryInteract() {
  if (state.seated && (!state.nearTarget || state.nearTarget.type === 'sitDesk')) { standUp(); return; }
  const t = state.nearTarget; if (!t) return;
  const p = state.player;
  switch (t.type) {
    case 'commuteEvent': {
      const c = state.commute;
      if (!c || c.eventResolved || c.eventExpired) break;
      c.eventResolved = true;
      t.ref.resolve();
      break;
    }
    case 'homeTask': {
      const hd = state.homeDesk;
      if (!hd.hasTask) break;
      if (!state.seated) sitAtDesk(hd);
      WorkScreen.show(WORK_SCREENS[(Math.random() * WORK_SCREENS.length) | 0], hd);
      if (state.energy < 12) { floater(p.x, p.y - 0.5, 'Too tired… need espresso!', '#f85149'); AudioSys.sfx('buzz'); break; }
      state.energy = clamp(state.energy - 12, 0, 100);
      hd.workLeft -= 1;
      const cs = screenOf(chairSideOf(hd));
      burst(cs.x, cs.y, '#c4b5fd', 6);
      if (hd.workLeft <= 0) completeHomeTask(); else AudioSys.sfx('click');
      break;
    }
    case 'homeEspresso':
      if (state.energy > 88) { floater(p.x, p.y - 0.5, 'Already buzzing at home', '#c4b5fd'); }
      else {
        state.energy = clamp(state.energy + 45, 0, 100); state.coffeeCups++;
        floater(p.x, p.y - 0.5, '+45 ☕ (home roast)', '#c4b5fd'); AudioSys.sfx('coffee');
        const es = isoToScreen(state.homeEspresso.x, state.homeEspresso.y);
        burst(es.x, es.y - 20, '#c4b5fd', 8);
      }
      break;
    case 'nap':
      state.energy = clamp(state.energy + 25, 0, 100);
      state.napCooldown = 20;
      floater(p.x, p.y - 0.5, '+25 💤 (camera-off)', '#c4b5fd'); AudioSys.sfx('nap');
      logLine('You took a 90-second power nap with status set to “In a brainstorm”.', 'good');
      break;
    case 'napWait':
      floater(p.x, p.y - 0.5, 'Still caffeinated, can’t nap yet.', '#8b949e'); AudioSys.sfx('buzz');
      break;
    case 'jiggler':
      state.security = clamp(state.security + 6, 0, 100);
      state.jigglerCooldown = 22;
      floater(p.x, p.y - 0.5, '+6 security (green dot!)', '#3fb950'); AudioSys.sfx('jiggle');
      logLine('Mouse jiggler engaged! Teams says you are “Presenting…”.', 'good');
      break;
    case 'jigglerWait':
      floater(p.x, p.y - 0.5, 'Jiggler motor overheating…', '#8b949e'); AudioSys.sfx('buzz');
      break;
    case 'burgerOrder':
      if (state.burgerOrderCooldown > 0) break;
      state.burgerOrderCooldown = 10;
      state.burgersEaten++;
      state.energy = clamp(state.energy + 35, 0, 100);
      floater(p.x, p.y - 0.5, '+35 🍔 (human-made)', '#f0a832');
      logLine('Burger Location A serves a “Disruption Double.” It is just two patties and no roadmap.', 'good');
      AudioSys.sfx('burger');
      burst(isoToScreen(state.burgerCounter.x, state.burgerCounter.y).x, isoToScreen(state.burgerCounter.x, state.burgerCounter.y).y - 24, '#f0a832', 10);
      break;
    case 'burgerWait':
      floater(p.x, p.y - 0.5, 'The fryer is still aligning stakeholders…', '#8b949e'); AudioSys.sfx('buzz');
      break;
    case 'optimizedChat': {
      const w = t.ref;
      w.chatCooldown = 20;
      w.line = OPTIMIZED_BURGER_LINES[(Math.random() * OPTIMIZED_BURGER_LINES.length) | 0];
      state.security = clamp(state.security + 4, 0, 100);
      state.chatFocus = 2.6;
      state.chatPartner = w;
      state.chatLine = w.line;
      w.chatFreeze = 2.6;
      Cine.duck(0.7, 2.6);
      floater(p.x, p.y - 0.5, '+4 security (solidarity)', '#3fb950');
      AudioSys.sfx('chat');
      logLine(`${w.name}, ${w.role}: ${w.line}`, 'good');
      break;
    }
    case 'parkBench':
      if (state.parkBenchCooldown > 0) break;
      state.parkBenchCooldown = 20;
      state.energy = clamp(state.energy + 25, 0, 100);
      state.security = clamp(state.security + 3, 0, 100);
      floater(p.x, p.y - 0.5, '+25 energy · +3 security', '#3fb950');
      logLine('You sit on a bench. A squirrel accepts your out-of-office reply without comment.', 'good');
      AudioSys.sfx('nap');
      break;
    case 'parkBenchWait':
      floater(p.x, p.y - 0.5, 'Still decompressing…', '#8b949e'); AudioSys.sfx('buzz');
      break;
    case 'parkGrass':
      if (state.parkGrassCooldown > 0) break;
      state.parkGrassCooldown = 15;
      state.automation = clamp(state.automation - 4, 0, 100);
      floater(p.x, p.y - 0.5, '−4% AI (touched grass)', '#3fb950');
      logLine('You touch grass. SYNTH-E marks the activity as “unstructured analog time”.', 'good');
      AudioSys.sfx('jiggle');
      burst(isoToScreen(state.parkGrass.x, state.parkGrass.y).x, isoToScreen(state.parkGrass.x, state.parkGrass.y).y - 16, '#3fb950', 10);
      break;
    case 'parkGrassWait':
      floater(p.x, p.y - 0.5, 'The grass is still buffering…', '#8b949e'); AudioSys.sfx('buzz');
      break;
    case 'parkPond':
      if (state.parkPondCooldown > 0) break;
      state.parkPondCooldown = 18;
      state.security = clamp(state.security + 5, 0, 100);
      floater(p.x, p.y - 0.5, '+5 security (duck morale)', '#79c0ff');
      logLine('You feed the ducks. Their standup lasts four seconds and has no action items.', 'good');
      AudioSys.sfx('chat');
      burst(isoToScreen(state.parkPond.x, state.parkPond.y).x, isoToScreen(state.parkPond.x, state.parkPond.y).y - 10, '#79c0ff', 10);
      break;
    case 'parkPondWait':
      floater(p.x, p.y - 0.5, 'The ducks are between bread sprints…', '#8b949e'); AudioSys.sfx('buzz');
      break;
    case 'bikeDelivery':
      if (state.energy < 10) {
        floater(p.x, p.y - 0.5, 'Too tired to deliver… eat a burger first!', '#f85149');
        AudioSys.sfx('buzz');
      } else {
        state.energy = clamp(state.energy - 8, 0, 100);
        startBikeRide(state.burgerReturnTo === 'home' ? 'home' : 'office', true);
      }
      break;
    case 'bikeToBurger':
      startBikeRide('burger');
      break;
    case 'bikeToPark':
      startBikeRide('park');
      break;
    case 'bikeToOffice':
      startBikeRide('office');
      break;
    case 'bikeToHome':
      startBikeRide('home');
      break;
    case 'taxiToOffice':
      startCommute('office');
      break;
    case 'taxiToHome':
      startCommute('home');
      break;
    case 'taxiWait':
      floater(p.x, p.y - 0.5, 'SYNTH-Cab rebooting LiDAR…', '#8b949e'); AudioSys.sfx('buzz');
      break;
    case 'sitDesk': {
      const desk = t.ref;
      if (!state.seated) sitAtDesk(desk);
      WorkScreen.show(WORK_SCREENS[(Math.random() * WORK_SCREENS.length) | 0], desk);
      break;
    }
    case 'task': {
      const task = t.ref;
      if (!state.seated) sitAtDesk(task.desk);
      WorkScreen.show(WORK_SCREENS[(Math.random() * WORK_SCREENS.length) | 0], task.desk);
      if (state.energy < 12) { floater(p.x, p.y - 0.5, 'Too tired… need coffee!', '#f85149'); AudioSys.sfx('buzz'); break; }
      state.energy = clamp(state.energy - 12, 0, 100);
      task.workLeft -= 1;
      burst(screenOf(chairSideOf(task.desk)).x, screenOf(chairSideOf(task.desk)).y, '#ffd97d', 6);
      if (task.workLeft <= 0) completeTask(task); else AudioSys.sfx('click');
      break;
    }
    case 'coffee':
      if (state.energy > 88) { floater(p.x, p.y - 0.5, 'Caffeine levels nominal', '#c4b5fd'); }
      else {
        state.energy = clamp(state.energy + 40, 0, 100); state.coffeeCups++;
        floater(p.x, p.y - 0.5, '+40 ☕', '#c4b5fd'); AudioSys.sfx('coffee');
        burst(...Object.values(isoToScreen(state.coffeeMaker.x, state.coffeeMaker.y)), '#c4b5fd', 8);
      }
      break;
    case 'printer':
      if (state.automation <= 0) { floater(p.x, p.y - 0.5, 'SYNTH-E is not suspicious yet', '#8b949e'); break; }
      state.automation = clamp(state.automation - 12, 0, 100);
      state.printerCooldown = 16;
      floater(p.x, p.y - 0.5, '−12% automation', '#58a6ff'); AudioSys.sfx('print');
      logLine('You “accidentally” jammed the toner. SYNTH-E suspects nothing. Probably.', 'ai');
      break;
    case 'printerWait':
      floater(p.x, p.y - 0.5, 'Hold off. SYNTH-E is watching the printer.', '#8b949e'); AudioSys.sfx('buzz');
      break;
    case 'cooler':
      state.security = clamp(state.security + 8, 0, 100);
      state.coolerCooldown = 18;
      floater(p.x, p.y - 0.5, '+8 security (gossip)', '#3fb950'); AudioSys.sfx('chat');
      logLine('You learn Chad calls every meeting “a pre-meeting”. Morale improves.', 'good');
      break;
    case 'coolerWait':
      floater(p.x, p.y - 0.5, 'Wait for fresher rumors.', '#8b949e'); AudioSys.sfx('buzz');
      break;
    case 'console': {
      const w = state.walker;
      if (!w || w.consoled) break;
      w.consoled = true;
      state.security = clamp(state.security + 6, 0, 100);
      floater(p.x, p.y - 0.5, '+6 security (human decency)', '#3fb950');
      logLine(`You told ${w.name.split(' ')[0]} it wasn't their fault. They cried a little. HR logged it as “loitering”.`, 'good');
      AudioSys.sfx('chat');
      burst(isoToScreen(w.x, w.y).x, isoToScreen(w.x, w.y).y - 30, '#ffd97d', 10);
      break;
    }
    case 'chat': {
      const c = t.ref; c.chatCooldown = 25;
      state.security = clamp(state.security + 5, 0, 100);
      state.chatFocus = 2.6;          // camera zoom punch-in + speech bubble
      state.chatPartner = c;
      state.chatLine = CHITCHAT[(Math.random() * CHITCHAT.length) | 0];
      c.chatFreeze = 2.6;            // freeze them mid-floor for the chat
      Cine.duck(0.7, 2.6);
      floater(p.x, p.y - 0.5, '+5 security', '#3fb950'); AudioSys.sfx('chat');
      logLine(state.chatLine, 'good');
      break;
    }
  }
  updateHUD();
}
function screenOf(o) { return isoToScreen(o.x, o.y); }
function completeTask(task) {
  const desk = task.desk;
  desk.hasTask = false;
  state.tasks = state.tasks.filter(t => t !== task);
  state.tasksDone++; state.totalTasks++;
  state.security = clamp(state.security + 4, 0, 100);
  state.automation = clamp(state.automation + 2, 0, 100);
  const s = isoToScreen(desk.x, desk.y);
  floater(desk.x, desk.y - 0.6, '+TASK SHIPPED', '#3fb950');
  burst(s.x, s.y - 30, '#ffd97d', 14);
  logLine(TASK_QUIPS[(Math.random()*TASK_QUIPS.length)|0], 'good');
  AudioSys.sfx('task');
  if (window.CoopNet) CoopNet.onLocalTaskCompleted(1);
  // Respawn a new task elsewhere shortly (in-game timer, pauses & resets cleanly)
  state.respawnTimers.push(1.2);
}
function completeHomeTask() {
  const hd = state.homeDesk;
  hd.hasTask = false;
  state.tasksDone++; state.totalTasks++; state.remoteTasks++;
  state.security = clamp(state.security + 2, 0, 100);
  state.automation = clamp(state.automation + 3, 0, 100); // bossware learns faster remotely!
  const s = isoToScreen(hd.x, hd.y);
  floater(hd.x, hd.y - 0.6, '+REMOTE TASK (+3% AI)', '#c4b5fd');
  burst(s.x, s.y - 30, '#c4b5fd', 14);
  logLine(REMOTE_TASK_QUIPS[(Math.random() * REMOTE_TASK_QUIPS.length) | 0], 'good');
  AudioSys.sfx('task');
  if (window.CoopNet) CoopNet.onLocalTaskCompleted(1);
  state.homeTaskRespawn = 1.0;
}

/* ---------------- Film grade (2D path) ---------------- */
let grainPattern = null;
function drawFilmGrade(c, w, h) {
  // Teal→warm split-tone wash
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(38, 78, 96, 0.16)');   // cool top
  g.addColorStop(0.55, 'rgba(20, 22, 28, 0.05)');
  g.addColorStop(1, 'rgba(84, 46, 18, 0.20)');   // warm floor
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  // Animated grain from a pre-rendered noise tile
  if (!grainPattern) {
    const n = document.createElement('canvas');
    n.width = n.height = 128;
    const nctx = n.getContext('2d');
    const img = nctx.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 110 + Math.random() * 145;
      img.data[i] = img.data[i+1] = img.data[i+2] = v; img.data[i+3] = 255;
    }
    nctx.putImageData(img, 0, 0);
    grainPattern = c.createPattern ? c.createPattern(n, 'repeat') : null;
    if (!grainPattern) return;
  }
  if (grainPattern) {
    c.save();
    c.globalAlpha = 0.055;
    c.translate((Math.random() * 128) | 0, (Math.random() * 128) | 0);
    c.fillStyle = grainPattern;
    c.fillRect(-128, -128, w + 256, h + 256);
    c.restore();
  }
}

/* ---------------- Update loop ---------------- */
let lastTime = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - lastTime) / 1000 || 0.016); lastTime = t;
  if (window.CoopNet) CoopNet.frame(dt);
  if (state.screen === 'playing') update(dt);
  render();
}

function update(dt) {
  const p = state.player;
  state.dayTime += dt;
  state.aiSpawnT += dt;
  state.printerCooldown = Math.max(0, state.printerCooldown - dt);
  state.coolerCooldown = Math.max(0, state.coolerCooldown - dt);
  state.napCooldown = Math.max(0, state.napCooldown - dt);
  state.jigglerCooldown = Math.max(0, state.jigglerCooldown - dt);
  state.burgerOrderCooldown = Math.max(0, state.burgerOrderCooldown - dt);
  state.parkBenchCooldown = Math.max(0, state.parkBenchCooldown - dt);
  state.parkGrassCooldown = Math.max(0, state.parkGrassCooldown - dt);
  state.parkPondCooldown = Math.max(0, state.parkPondCooldown - dt);
  state.taxiCooldown = Math.max(0, state.taxiCooldown - dt);
  for (let i = state.respawnTimers.length - 1; i >= 0; i--) {
    state.respawnTimers[i] -= dt;
    if (state.respawnTimers[i] <= 0) {
      state.respawnTimers.splice(i, 1);
      spawnTask();
    }
  }
  if (!state.homeDesk.hasTask && state.homeTaskRespawn > 0) {
    state.homeTaskRespawn -= dt;
    if (state.homeTaskRespawn <= 0) {
      state.homeDesk.hasTask = true;
      state.homeDesk.workLeft = 1.6 + Math.random() * 1.2;
    }
  }

  // --- Robotaxi commute update ---
  if (state.location === 'commute' && state.commute) {
    if (!Cine.bars) Cine.barsOn(true);
    const c = state.commute;
    c.elapsed += dt;
    const isBike = c.mode === 'bike';
    const slowedByCone = c.event && c.event.id === 'cone' && c.elapsed >= c.eventAt && !c.eventResolved;
    c.roadOffset += dt * (isBike ? 165 : slowedByCone ? 45 : 290);
    if (c.elapsed >= c.duration) {
      arriveAt(c.to);
    }
  } else {
    if (Cine.bars) Cine.barsOn(false);
    // --- movement (keyboard + virtual joystick + tap-to-walk) ---
    const fpv = isFirstPerson();
    let mx = 0, my = 0, fpvForward = 0, fpvStrafe = 0;
    const anyMoveKey = keys['w'] || keys['arrowup'] || keys['s'] || keys['arrowdown'] ||
      keys['a'] || keys['arrowleft'] || keys['d'] || keys['arrowright'];
    const chatting = state.chatFocus > 0.4;
    if (state.seated && (anyMoveKey || touchInput.active)) standUp();
    if (!chatting) {
      if (fpv) {
        if (keys['w'] || keys['arrowup']) fpvForward += 1;
        if (keys['s'] || keys['arrowdown']) fpvForward -= 1;
        if (keys['a'] || keys['arrowleft']) fpvStrafe -= 1;
        if (keys['d'] || keys['arrowright']) fpvStrafe += 1;
        if (touchInput.active) {
          fpvForward += -touchInput.my;
          fpvStrafe += touchInput.mx;
        }
      } else {
        if (keys['w'] || keys['arrowup']) my -= 1;
        if (keys['s'] || keys['arrowdown']) my += 1;
        if (keys['a'] || keys['arrowleft']) mx -= 1;
        if (keys['d'] || keys['arrowright']) mx += 1;
        if (touchInput.active) { mx += touchInput.mx; my += touchInput.my; }
      }
    } else if (state.chatFocus > 0.2) {
      // Tapping movement during a chat dismisses it early (no penalty)
      if (anyMoveKey || touchInput.active) state.chatFocus = Math.min(state.chatFocus, 0.2);
    }
    const speed = p.speed * (state.energy < 20 ? 0.62 : 1);
    const g = activeGrid();
    const inputMag = fpv ? Math.hypot(fpvStrafe, fpvForward) : Math.hypot(mx, my);
    if (state.seated) p.moving = false;
    else if (inputMag > 0.08) {
      state.tapTarget = null;
      const throttle = Math.min(1, inputMag);
      let gx, gy;
      if (fpv) {
        const f = fpvForward / inputMag, s = fpvStrafe / inputMag;
        // Camera-relative movement on the grid. Yaw 0 faces north (−y).
        gx = -Math.sin(p.yaw) * f + Math.cos(p.yaw) * s;
        gy = -Math.cos(p.yaw) * f - Math.sin(p.yaw) * s;
      } else {
        const sx = mx / inputMag, sy = my / inputMag;
        // Convert screen intent to iso grid delta:
        // Screen right (+sx) -> grid (+1,-1)/√2; Screen down (+sy) -> grid (+1,+1)/√2.
        gx = (sx + sy) * 0.7071;
        gy = (sy - sx) * 0.7071;
      }
      const len = Math.hypot(gx, gy) || 1;
      gx /= len; gy /= len;
      let nx = p.x + gx * speed * throttle * dt, ny = p.y + gy * speed * throttle * dt;
      ({ nx, ny } = collide(p.x, p.y, nx, ny, 0.32));
      p.x = clamp(nx, 0.6, g.w - 0.6); p.y = clamp(ny, 0.6, g.h - 0.6);
      p.moving = true; p.bob += dt * 11 * throttle;
    } else if (state.tapTarget) {
      const dx = state.tapTarget.x - p.x, dy = state.tapTarget.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.25) {
        const shouldAct = state.tapTarget.autoInteract;
        state.tapTarget = null;
        p.moving = false;
        if (shouldAct) {
          state.nearTarget = nearestInteractable();
          if (state.nearTarget && !state.nearTarget.type.endsWith('Wait') && state.chatFocus <= 0.2) tryInteract();
        }
      } else {
        const step = Math.min(dist, speed * dt);
        let nx = p.x + (dx / dist) * step, ny = p.y + (dy / dist) * step;
        ({ nx, ny } = collide(p.x, p.y, nx, ny, 0.32));
        nx = clamp(nx, 0.6, g.w - 0.6); ny = clamp(ny, 0.6, g.h - 0.6);
        const moved = Math.hypot(nx - p.x, ny - p.y);
        p.x = nx; p.y = ny;
        if (moved < step * 0.2) {
          const shouldAct = state.tapTarget.autoInteract;
          state.tapTarget = null;
          p.moving = false;
          if (shouldAct) {
            state.nearTarget = nearestInteractable();
            if (state.nearTarget && !state.nearTarget.type.endsWith('Wait') && state.chatFocus <= 0.2) tryInteract();
          }
        } else {
          p.moving = true; p.bob += dt * 11;
        }
      }
    } else p.moving = false;

    // --- energy drain (paused while resting in Robotaxi) ---
    // Home is comfy: slippers, a warm lamp, and a slower metabolic rate.
    const drain = state.location === 'home' ? 0.35 : 0.55;
    state.energy = clamp(state.energy - dt * drain, 0, 100);
  }

  // --- RTO telecommuting pressure while at home ---
  if (state.location === 'home') {
    // House cat: naps in its bed, occasionally roams the apartment
    updateCat(dt);
    // Robo-vacuum menace: spawns occasionally, bumps into you, homes in inches away from cables
    state.vacuumCooldown = Math.max(0, state.vacuumCooldown - dt);
    state.vacuumPenaltyCooldown = Math.max(0, state.vacuumPenaltyCooldown - dt);
    if (!state.vacuum && state.vacuumCooldown <= 0) {
      if (Math.random() < dt * 0.06) spawnVacuum(); // ~ every ~17s on average
    }
    const v = state.vacuum;
    if (v) {
      v.hum += dt * 6;
      if (v.bumpT > 0) {
        v.bumpT -= dt;
      } else {
        const d = Math.hypot(v.tx - v.x, v.ty - v.y);
        if (d < 0.3) {
          // pick a new target: sometimes beeline the player (70%), else a clear spot
          if (Math.random() < 0.7) { v.tx = p.x + (Math.random() - 0.5) * 0.6; v.ty = p.y + (Math.random() - 0.5) * 0.6; }
          else { const t = randomHomeSpot(); v.tx = t.x; v.ty = t.y; }
        } else {
          const step = v.speed * dt;
          const nx = v.x + (v.tx - v.x) / d * step;
          const ny = v.y + (v.ty - v.y) / d * step;
          const res = collide(v.x, v.y, nx, ny, 0.22, state.homeObstacles);
          const moved = Math.hypot(res.nx - v.x, res.ny - v.y);
          v.x = clamp(res.nx, 0.4, HOME_W - 0.4); v.y = clamp(res.ny, 0.4, HOME_H - 0.4);
          if (moved < step * 0.3) {
            // Don't keep shoving the same sofa: pick a clear target and back off briefly.
            v.bumpT = 0.55;
            const t = randomHomeSpot(v.x, v.y, 2.2);
            v.tx = t.x; v.ty = t.y;
            AudioSys.sfx('bonk');
          }
        }
      }
      // Bump into player = slap on the wrist
      const pd = Math.hypot(p.x - v.x, p.y - v.y);
      if (pd < 0.45 && state.vacuumPenaltyCooldown <= 0) {
        state.vacuumPenaltyCooldown = 6;
        state.security = clamp(state.security - 3, 0, 100);
        v.bumpT = 1.2;
        const vt = randomHomeSpot(v.x, v.y, 2.2); v.tx = vt.x; v.ty = vt.y; // veer off
        floater(p.x, p.y - 0.6, '−3 security (tripped on Robbie)', '#f85149');
        logLine('Robbie the robo-vacuum body-checked you. It logged it as “user interference”.', 'bad');
        AudioSys.sfx('bonk');
      }
      // Despawn after a while back at dock
      if (Math.hypot(v.x - 1.2, v.y - 7.0) < 0.4 && v.bumpT <= 0 && Math.random() < dt * 0.15) {
        state.vacuum = null;
        state.vacuumCooldown = 18 + Math.random() * 10;
        logLine('Robbie returned to its dock, judging you quietly.', 'ai');
      }
    }
    state.rtoTimer += dt;
    if (state.rtoTimer >= 14) {
      state.rtoTimer = 0;
      const hit = state.day >= 3 ? 4 : 2;
      state.security = clamp(state.security - hit, 0, 100);
      floater(p.x, p.y - 0.6, `−${hit} security (RTO check)`, '#f85149');
      logLine(RTO_NAGS[(Math.random() * RTO_NAGS.length) | 0], 'bad');
    }
  }

  // --- park robotic lawn mower ---
  if (state.location === 'park') {
    state.mowerCooldown = Math.max(0, state.mowerCooldown - dt);
    state.mowerPenaltyCooldown = Math.max(0, state.mowerPenaltyCooldown - dt);
    if (!state.mower && state.mowerCooldown <= 0 && Math.random() < dt * 0.08) spawnLawnMower();
    const m = state.mower;
    if (m) {
      m.life -= dt;
      m.clipT -= dt;
      if (m.clipT <= 0) {
        m.clipT = 0.18;
        const ms = isoToScreen(m.x, m.y);
        for (let i = 0; i < 2; i++) {
          state.particles.push({
            x: ms.x + (Math.random() - 0.5) * 16, y: ms.y - 4,
            vx: (Math.random() - 0.5) * 36, vy: -18 - Math.random() * 22,
            life: 0.45, maxLife: 0.45, size: 1.4 + Math.random(), color: '#7ee787',
          });
        }
      }
      const returning = m.life <= 0;
      if (m.bumpT > 0) m.bumpT -= dt;
      else {
        if (returning) { m.tx = 9.2; m.ty = 9.0; }
        const d = Math.hypot(m.tx - m.x, m.ty - m.y);
        if (d < 0.25) {
          if (returning) {
            state.mower = null;
            state.mowerCooldown = 18 + Math.random() * 10;
            logLine('TURF-BOT 3000 returned to its shed to draft a lawn memo.', 'ai');
          } else {
            m.tx = 1 + Math.random() * 8; m.ty = 1 + Math.random() * 8;
          }
        } else {
          const step = m.speed * dt;
          const nx = m.x + (m.tx - m.x) / d * step;
          const ny = m.y + (m.ty - m.y) / d * step;
          const res = collide(m.x, m.y, nx, ny, 0.26, state.parkObstacles);
          const moved = Math.hypot(res.nx - m.x, res.ny - m.y);
          m.x = clamp(res.nx, 0.5, PARK_W - 0.5); m.y = clamp(res.ny, 0.5, PARK_H - 0.5);
          if (moved < step * 0.3) { m.bumpT = 0.45; m.tx = 1 + Math.random() * 8; m.ty = 1 + Math.random() * 8; }
        }
      }
      if (!returning && state.mowerPenaltyCooldown <= 0) {
        const md = Math.hypot(p.x - m.x, p.y - m.y);
        if (md < 0.48) {
          state.mowerPenaltyCooldown = 6;
          state.security = clamp(state.security - 3, 0, 100);
          state.energy = clamp(state.energy - 2, 0, 100);
          m.bumpT = 0.8;
          floater(p.x, p.y - 0.6, '−3 security (mower close shave)', '#f85149');
          logLine('TURF-BOT 3000 mowed your shoelaces. It tagged your shoes as “tall grass”.', 'bad');
          AudioSys.sfx('bonk');
        }
      }
    }
  }

  // --- office NPCs (always simulate office coworkers/walker when in office) ---
  if (state.location === 'office') {
    for (const c of state.coworkers) {
      c.chatCooldown = Math.max(0, c.chatCooldown - dt);
      if (c.chatFreeze > 0) { c.chatFreeze -= dt; c.bob = 0; continue; } // paused mid-chat
      c.wanderT -= dt;
      const d = Math.hypot(c.tx - c.x, c.ty - c.y);
      if (d < 0.25 || c.wanderT <= 0) {
        const tgt = randomClearSpot();
        c.tx = tgt.x; c.ty = tgt.y; c.wanderT = 4 + Math.random() * 4;
      } else {
        const step = c.speed * dt;
        let nx = c.x + (c.tx - c.x) / d * step, ny = c.y + (c.ty - c.y) / d * step;
        ({ nx, ny } = collide(c.x, c.y, nx, ny, 0.28, state.obstacles));
        nx = clamp(nx, 0.7, GRID_W - 0.7); ny = clamp(ny, 0.7, GRID_H - 0.7);
        const moved = Math.hypot(nx - c.x, ny - c.y);
        c.x = nx; c.y = ny;
        if (moved > step * 0.25) c.bob += dt * 7;
        else c.wanderT = 0; // blocked by obstacle: pick a new target
      }
    }

    // --- fired walker (Gary with the box) ---
    const w = state.walker;
    if (w) {
      w.bob += dt * 7;
      if (w.speechTimer > 0) w.speechTimer -= dt; else if (w.speechT > 0) w.speechT -= dt;
      const tgt = w.path[0];
      if (tgt) {
        const d = Math.hypot(tgt.x - w.x, tgt.y - w.y);
        if (d < 0.15) { w.path.shift(); if (!w.path.length) state.walker = null; }
        else { w.x += (tgt.x - w.x) / d * w.speed * dt; w.y += (tgt.y - w.y) / d * w.speed * dt; }
      } else state.walker = null;
    }
  }

  // --- Burger Location A staff ---
  if (state.location === 'burger') {
    for (const w of state.burgerWorkers) {
      w.chatCooldown = Math.max(0, w.chatCooldown - dt);
      if (w.chatFreeze > 0) w.chatFreeze = Math.max(0, w.chatFreeze - dt);
    }
  }

  // --- AI pressure events ---
  if (state.aiSpawnT > 3.2) {
    state.aiSpawnT = 0;
    state.automation = clamp(state.automation + 0.35 + state.day * 0.08, 0, 100);
  }
  if (Math.random() < dt * 0.06) { // random SYNTH-E suggestions
    const msgs = ['SYNTH-E auto-completed 3 tasks. They were yours.', 'SYNTH-E scheduled a “quick sync” at 4:58 PM. It is a trap.', 'SYNTH-E wrote your performance review. It is… thorough.', 'SYNTH-E CC’d the entire company. On a diary entry.'];
    logLine(msgs[(Math.random()*msgs.length)|0], 'ai');
    state.automation = clamp(state.automation + 2, 0, 100);
  }

  // --- fake coworker deliverable overlay ---
  WorkScreen.update(dt);

  // --- chat zoom / freeze bookkeeping ---
  if (state.chatFocus > 0) {
    state.chatFocus = Math.max(0, state.chatFocus - dt);
    if (state.chatFocus === 0) state.chatPartner = null;
  }
  // Ease the zoom envelope toward 1 while chatting, toward 0 otherwise
  const zoomTarget = state.chatFocus > 0 ? 1 : 0;
  state.chatZoom = clamp(state.chatZoom + (zoomTarget - state.chatZoom) * Math.min(1, dt * 7), 0, 1);
  if (state.chatPartner && state.chatPartner.chatFreeze > 0 && state.chatFocus <= 0.4) {
    state.chatPartner.chatFreeze = Math.min(state.chatPartner.chatFreeze, 0.4);
  }

  // --- particles & floaters ---
  for (const pt of state.particles) { pt.life -= dt; pt.x += pt.vx*dt; pt.y += pt.vy*dt; pt.vy += 60*dt; }
  state.particles = state.particles.filter(pt => pt.life > 0);
  for (const f of state.floaters) { f.life -= dt; f.y += f.vy * dt / TILE_H; f.vy *= 0.98; }
  state.floaters = state.floaters.filter(f => f.life > 0);
  state.shake = Math.max(0, state.shake - dt * 22);

  // --- near target + prompt ---
  state.nearTarget = nearestInteractable();
  const promptEl = document.getElementById('prompt');
  if (state.nearTarget) { promptEl.style.display = 'block'; document.getElementById('promptText').textContent = state.nearTarget.label; }
  else if (state.seated) { promptEl.style.display = 'block'; document.getElementById('promptText').textContent = 'Stand up · WASD / E'; }
  else promptEl.style.display = 'none';
  updateTouchActionUI();

  // --- day end / lose conditions ---
  if (state.dayTime >= DAY_LENGTH) { endOfDay(); return; }
  if (state.security <= 0) { endRun('fired'); return; }
  if (state.automation >= 100) { endRun('replaced'); return; }

  updateHUD();
}

function collide(px, py, nx, ny, r, obsList = activeObstacles()) {
  // resolve circle vs obstacle rects (axis-aligned in grid space)
  for (const o of obsList) {
    const cx = clamp(nx, o.x - o.hw, o.x + o.hw), cy = clamp(ny, o.y - o.hh, o.y + o.hh);
    const dx = nx - cx, dy = ny - cy, d2 = dx*dx + dy*dy;
    if (d2 < r * r) {
      if (d2 < 1e-10) {
        // Center is inside the obstacle (or exactly on its edge): push out
        // along the nearest side instead of freezing forever.
        const dl = Math.abs(nx - (o.x - o.hw));
        const dr = Math.abs((o.x + o.hw) - nx);
        const dt = Math.abs(ny - (o.y - o.hh));
        const db = Math.abs((o.y + o.hh) - ny);
        const m = Math.min(dl, dr, dt, db);
        if (m === dl) nx = o.x - o.hw - r;
        else if (m === dr) nx = o.x + o.hw + r;
        else if (m === dt) ny = o.y - o.hh - r;
        else ny = o.y + o.hh + r;
        continue;
      }
      const d = Math.sqrt(d2), push = (r - d) / d;
      nx += dx * push; ny += dy * push;
    }
  }
  return { nx, ny };
}

/* ---------------- Chat bubble (DOM overlay, shared by 2D + 3D) ---------------- */
const ChatBubble = {
  el: null, text: '', w: 0, h: 0,
  init() { this.el = document.getElementById('chatBubble'); },
  show(text, alpha) {
    if (!this.el) this.init();
    if (!this.el) return;
    if (text !== this.text) {
      this.text = text;
      this.el.textContent = text;
      this.w = 0; this.h = 0;
    }
    this.el.classList.add('show');
    this.el.style.opacity = String(clamp(alpha, 0, 1));
  },
  hide() {
    if (!this.el) return;
    this.el.classList.remove('show');
    this.el.style.opacity = '0';
    this.text = '';
  },
  place(clientX, clientY) {
    if (!this.el) return;
    const wrap = document.getElementById('wrap');
    const wr = wrap ? wrap.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    if (!this.w || !this.h) { this.w = this.el.offsetWidth; this.h = this.el.offsetHeight; }
    const rawX = clientX - wr.left, rawY = clientY - wr.top;
    const x = clamp(rawX, this.w / 2 + 8, wr.width - this.w / 2 - 8);
    const y = clamp(rawY, this.h + 24, wr.height - 12);
    this.el.style.left = x.toFixed(1) + 'px';
    this.el.style.top = y.toFixed(1) + 'px';
  },
};

function chatBubblePoint2D() {
  const partner = state.chatPartner;
  const mx = partner ? (state.player.x + partner.x) / 2 : state.player.x;
  const my = partner ? (state.player.y + partner.y) / 2 : state.player.y;
  const world = isoToScreen(mx, my);
  const camActive = view.mobile || state.chatZoom > 0.001;
  const scale = camActive ? view.scale : 1;
  const camX = camActive ? view.camX : W / 2;
  const camY = camActive ? view.camY : H / 2;
  const logicalX = (world.x - camX) * scale + view.cw / 2;
  const logicalY = (world.y - camY) * scale + view.ch / 2 - 90 * scale;
  const rect = canvas.getBoundingClientRect();
  return {
    x: rect.left + (logicalX / view.cw) * rect.width,
    y: rect.top + (logicalY / view.ch) * rect.height,
  };
}

function renderChatBubble() {
  const visible = state.screen === 'playing' && state.chatFocus > 0.02 && !!state.chatLine;
  if (!visible) { ChatBubble.hide(); return; }
  // The 3D view keeps chat clean: camera zoom only, no overlay bubble.
  if (window.Game3D && Game3D.enabled) { ChatBubble.hide(); return; }
  const pt = chatBubblePoint2D();
  if (!pt) { ChatBubble.hide(); return; }
  ChatBubble.show(state.chatLine, state.chatZoom);
  ChatBubble.place(pt.x, pt.y);
}

/* ---------------- Rendering ---------------- */
function render() {
  const crosshair = document.getElementById('crosshair');
  if (crosshair) crosshair.classList.toggle('active', isFirstPerson() && state.screen === 'playing' && !state.seated);
  updateLookHint();
  renderChatBubble();
  if (window.Game3D && Game3D.enabled) {
    Game3D.render();
    return;
  }
  computeCamera();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.scale(view.dpr, view.dpr);

  // Full-viewport background wash
  const bg = ctx.createRadialGradient(view.cw / 2, view.ch / 2, 60, view.cw / 2, view.ch / 2, Math.max(view.cw, view.ch) * 0.75);
  if (state.location === 'commute') {
    bg.addColorStop(0, '#1b2640'); bg.addColorStop(1, '#0b1020');
  } else if (state.location === 'home') {
    bg.addColorStop(0, '#27202c'); bg.addColorStop(1, '#110e16');
  } else if (state.location === 'burger') {
    bg.addColorStop(0, '#3a2415'); bg.addColorStop(1, '#160f0a');
  } else if (state.location === 'park') {
    bg.addColorStop(0, '#1d3a2a'); bg.addColorStop(1, '#0b140e');
  } else {
    bg.addColorStop(0, '#f5f7fa'); bg.addColorStop(1, '#dbe2ea');
  }
  ctx.fillStyle = bg; ctx.fillRect(0, 0, view.cw, view.ch);

  // World-space camera transform
  ctx.save();
  if (view.mobile || state.chatZoom > 0.001) {
    ctx.translate(view.cw / 2, view.ch / 2);
    ctx.scale(view.scale, view.scale);
    ctx.translate(-view.camX, -view.camY);
  }
  if (state.shake > 0) ctx.translate((Math.random()-0.5)*state.shake, (Math.random()-0.5)*state.shake);

  if (state.location === 'commute' && state.commute) {
    renderCommute();
    // Cinematic grade on the full-screen road scenes too
    ctx.restore();
    drawFilmGrade(ctx, view.cw, view.ch);
    ctx.restore();
    return;
  }

  if (state.location === 'home') {
    drawHomeFloor();
    drawHomeZoneLabels();
    drawParkedRobotaxi(4, 8.7);
  } else if (state.location === 'burger') {
    drawBurgerFloor();
    drawBurgerZoneLabels();
  } else if (state.location === 'park') {
    drawParkFloor();
    drawParkZoneLabels();
  } else {
    drawFloor();
    drawZoneLabels();
    drawParkedRobotaxi(-0.85, 6.5);
  }

  // Subtle tap-to-walk destination indicator (2D renderer only; 3D draws its own marker)
  if (state.tapTarget && state.screen === 'playing' && !isFirstPerson()) {
    const ts = isoToScreen(state.tapTarget.x, state.tapTarget.y);
    const pulse = 0.75 + 0.25 * Math.sin(performance.now() / 160);
    ctx.strokeStyle = `rgba(255,217,125,${0.7 * pulse})`;
    ctx.lineWidth = 2;
    ellipse(ts.x, ts.y, 14 * pulse, 7 * pulse); ctx.stroke();
  }

  // Painter's order: gather drawables and sort by depth (x + y)
  const drawables = [];
  if (state.location === 'home') {
    for (const o of state.homeObstacles) {
      if (o.plant) drawables.push({ depth: o.x + o.y, draw: () => drawPlant(o) });
      else if (o.solid === 'homeDesk') drawables.push({ depth: o.x + o.y, draw: () => drawHomeDesk(o) });
      else if (o.solid === 'espresso') drawables.push({ depth: o.x + o.y, draw: () => drawCoffeeMaker(o) });
      else if (o.solid === 'couch') drawables.push({ depth: o.x + o.y, draw: () => drawCouch(o) });
      else if (o.solid === 'jiggler') drawables.push({ depth: o.x + o.y, draw: () => drawJiggler(o) });
      else if (o.solid === 'bikeRack') drawables.push({ depth: o.x + o.y, draw: () => drawBikeRack(o.x, o.y, 'BURGER A') });
      else if (o.solid === 'parkBikeRack') drawables.push({ depth: o.x + o.y, draw: () => drawBikeRack(o.x, o.y, 'PARK') });
      else if (o.solid === 'bookshelf') drawables.push({ depth: o.x + o.y, draw: () => drawBookshelf(o) });
      else if (o.solid === 'catBed') drawables.push({ depth: o.x + o.y, draw: () => drawCatBed(o) });
    }
    drawables.push({ depth: homeAcousticPanels().x + homeAcousticPanels().y + 0.01, draw: () => drawAcousticPanels() });
    if (state.homeDesk.hasTask) drawables.push({ depth: state.homeDesk.x + state.homeDesk.y + 0.01, draw: () => drawTaskMarker(state.homeDesk) });
    const lamp = homeLampPos();
    drawables.push({ depth: lamp.x + lamp.y + 0.01, draw: drawFloorLamp });
    if (state.vacuum) drawables.push({ depth: state.vacuum.x + state.vacuum.y + 0.01, draw: () => drawVacuum(state.vacuum) });
    if (state.cat) drawables.push({ depth: state.cat.x + state.cat.y + 0.005, draw: () => drawCat(state.cat) });
  } else if (state.location === 'burger') {
    for (const o of state.burgerObstacles) {
      if (o.plant) drawables.push({ depth: o.x + o.y, draw: () => drawPlant(o) });
      else if (o.solid === 'burgerCounter') drawables.push({ depth: o.x + o.y, draw: () => drawBurgerCounter(o) });
      else if (o.solid === 'burgerTable') drawables.push({ depth: o.x + o.y, draw: () => drawBurgerTable(o) });
      else if (o.solid === 'bikeRack') drawables.push({ depth: o.x + o.y, draw: () => drawBikeRack(o.x, o.y, 'BIKES') });
    }
    drawables.push({ depth: state.burgerDeliverySpot.x + state.burgerDeliverySpot.y - 0.01, draw: () => drawDeliveryPad() });
    for (const w of state.burgerWorkers) {
      const label = `${w.name.split(' ')[0].toUpperCase()} · OPTIMIZED`;
      drawables.push({ depth: w.x + w.y + 0.02, draw: () => drawPerson(w.x, w.y, w.hue, label, false, w.bob, 38) });
    }
  } else if (state.location === 'park') {
    for (const o of state.parkObstacles) {
      if (o.solid === 'parkTree') drawables.push({ depth: o.x + o.y, draw: () => drawParkTree(o) });
      else if (o.solid === 'parkBench') drawables.push({ depth: o.x + o.y, draw: () => drawParkBench(o) });
      else if (o.solid === 'parkPond') drawables.push({ depth: o.x + o.y, draw: () => drawParkPond(o) });
      else if (o.solid === 'parkBikeRack') drawables.push({ depth: o.x + o.y, draw: () => drawBikeRack(o.x, o.y, 'HOME / OFFICE') });
    }
    if (state.mower) drawables.push({ depth: state.mower.x + state.mower.y + 0.01, draw: () => drawLawnMower(state.mower) });
  } else {
    for (const o of state.obstacles) {
      if (o.plant) drawables.push({ depth: o.x + o.y, draw: () => drawPlant(o) });
      else if (o.solid === 'coffee') drawables.push({ depth: o.x + o.y, draw: () => drawCoffeeMaker(o) });
      else if (o.solid === 'printer') drawables.push({ depth: o.x + o.y, draw: () => drawPrinter(o) });
      else if (o.solid === 'cooler') drawables.push({ depth: o.x + o.y, draw: () => drawCooler(o) });
      else if (o.solid === 'bikeRack') drawables.push({ depth: o.x + o.y, draw: () => drawBikeRack(o.x, o.y, 'BURGER A') });
      else if (o.solid === 'parkBikeRack') drawables.push({ depth: o.x + o.y, draw: () => drawBikeRack(o.x, o.y, 'PARK') });
      else drawables.push({ depth: o.x + o.y, draw: () => drawDesk(o) });
    }
    for (const d of state.desks) if (d.hasTask) drawables.push({ depth: d.x + d.y + 0.01, draw: () => drawTaskMarker(d) });
    for (const c of state.coworkers) drawables.push({ depth: c.x + c.y + 0.02, draw: () => drawPerson(c.x, c.y, c.hue, c.name, false, c.bob) });
    if (state.walker) drawables.push({ depth: state.walker.x + state.walker.y + 0.02, draw: () => drawWalker(state.walker) });
  }
  if (window.CoopNet) {
    for (const entry of CoopNet.peerDrawList()) {
      drawables.push({ depth: entry.depth, draw: () => CoopNet.drawPeer2D(entry.peer, entry.r) });
    }
  }
  const p = state.player;
  drawables.push({ depth: p.x + p.y + 0.02, draw: () => drawPerson(p.x, p.y, 32, 'YOU', true, p.bob) });
  drawables.sort((a, b) => a.depth - b.depth);
  for (const d of drawables) d.draw();
  if (state.location === 'home') drawHomeAmbience();

  // particles (world-screen space)
  for (const pt of state.particles) {
    ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // floaters
  ctx.textAlign = 'center'; ctx.font = '700 13px Inter, sans-serif';
  for (const f of state.floaters) {
    const s = isoToScreen(f.x, f.y);
    ctx.globalAlpha = clamp(f.life, 0, 1);
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)';
    ctx.strokeText(f.text, s.x, s.y); ctx.fillStyle = f.color; ctx.fillText(f.text, s.x, s.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore(); // end world camera

  // Cinematic grade: teal shadows / warm highlights + subtle grain
  drawFilmGrade(ctx, view.cw, view.ch);

  // Chat focus dim: darken edges for a quiet two-shot feel
  if (state.chatZoom > 0.01) {
    const a = 0.28 * state.chatZoom;
    const g = ctx.createRadialGradient(view.cw/2, view.ch/2, Math.min(view.cw, view.ch) * 0.22, view.cw/2, view.ch/2, Math.max(view.cw, view.ch) * 0.72);
    g.addColorStop(0, 'rgba(8,10,14,0)');
    g.addColorStop(1, `rgba(8,10,14,${a})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, view.cw, view.ch);
  }

  // Viewport-space overlays (SYNTH-E watching eye & low energy vignette)
  if (state.automation > 55 && state.screen === 'playing') drawAIEye();

  if (state.energy < 22 && state.screen === 'playing') {
    const a = 0.16 + 0.12 * Math.sin(performance.now() / 180);
    const g = ctx.createRadialGradient(view.cw/2, view.ch/2, Math.min(view.cw, view.ch)/3, view.cw/2, view.ch/2, Math.max(view.cw, view.ch));
    g.addColorStop(0, 'rgba(80,40,200,0)'); g.addColorStop(1, `rgba(80,40,200,${a})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, view.cw, view.ch);
  }
  ctx.restore();
}

function drawFloor() {
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const s = isoToScreen(x + 0.5, y + 0.5);
      const alt = (x + y) % 2 === 0;
      const carpet = '#f0f2f4', carpet2 = '#e6eaee';
      ctx.fillStyle = alt ? carpet : carpet2;
      diamond(s.x, s.y, TILE_W, TILE_H); ctx.fill();
      ctx.strokeStyle = 'rgba(30,40,50,0.08)'; ctx.lineWidth = 1; ctx.stroke();
    }
  }
  // Accent rug in the middle
  const c = isoToScreen(6.5, 6.5);
  ctx.fillStyle = '#aebfce';
  ctx.beginPath();
  ctx.moveTo(c.x, c.y - 66); ctx.lineTo(c.x + 128, c.y); ctx.lineTo(c.x, c.y + 66); ctx.lineTo(c.x - 128, c.y); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(217,223,229,0.9)'; ctx.lineWidth = 4; ctx.stroke();
  // Office Robotaxi pickup bay highlight
  const curb = isoToScreen(state.officeCurb.x, state.officeCurb.y);
  ctx.fillStyle = 'rgba(143,179,217,0.24)';
  diamond(curb.x, curb.y, TILE_W * 1.05, TILE_H * 1.05); ctx.fill();
  ctx.strokeStyle = 'rgba(77,126,173,0.65)'; ctx.lineWidth = 1.5; ctx.stroke();
}
function drawHomeFloor() {
  for (let y = 0; y < HOME_H; y++) {
    for (let x = 0; x < HOME_W; x++) {
      const s = isoToScreen(x + 0.5, y + 0.5);
      const alt = (x + y) % 2 === 0;
      ctx.fillStyle = alt ? '#523a2a' : '#493324'; // warm, lamp-lit studio planks
      diamond(s.x, s.y, TILE_W, TILE_H); ctx.fill();
      ctx.strokeStyle = 'rgba(255,230,200,0.05)'; ctx.lineWidth = 1; ctx.stroke();
    }
  }
  // Cozy woven living-room rug
  const c = isoToScreen(4, 4.4);
  ctx.fillStyle = '#6b3f3a';
  ctx.beginPath();
  ctx.moveTo(c.x, c.y - 46); ctx.lineTo(c.x + 92, c.y); ctx.lineTo(c.x, c.y + 46); ctx.lineTo(c.x - 92, c.y); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,132,0.38)'; ctx.lineWidth = 2; ctx.stroke();
  // Woven rug stripes + a little fringe
  ctx.strokeStyle = 'rgba(255,214,170,0.16)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(c.x - 58, c.y); ctx.lineTo(c.x + 58, c.y); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,214,170,0.35)'; ctx.lineWidth = 1.2;
  for (let i = -4; i <= 4; i++) {
    ctx.beginPath(); ctx.moveTo(c.x + i * 16 - 3, c.y + 45); ctx.lineTo(c.x + i * 16, c.y + 52); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(c.x + i * 16 + 3, c.y - 45); ctx.lineTo(c.x + i * 16, c.y - 52); ctx.stroke();
  }
  // Front door mat + Robotaxi pickup pad
  const curb = isoToScreen(state.homeCurb.x, state.homeCurb.y);
  ctx.fillStyle = 'rgba(255,217,125,0.18)';
  diamond(curb.x, curb.y, TILE_W * 1.1, TILE_H * 1.1); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,125,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
  // Coir welcome mat just inside the door
  const mat = isoToScreen(4, 6.75);
  ctx.fillStyle = '#46352a';
  diamond(mat.x, mat.y, TILE_W * 0.78, TILE_H * 0.78); ctx.fill();
  ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#dcc794'; ctx.font = '700 7px Inter'; ctx.textAlign = 'center';
  ctx.fillText('WELCOME', mat.x, mat.y + 2);
}
function drawBurgerFloor() {
  for (let y = 0; y < BURGER_H; y++) {
    for (let x = 0; x < BURGER_W; x++) {
      const s = isoToScreen(x + 0.5, y + 0.5);
      const alt = (x + y) % 2 === 0;
      ctx.fillStyle = alt ? '#6b4a35' : '#62432f';
      diamond(s.x, s.y, TILE_W, TILE_H); ctx.fill();
      ctx.strokeStyle = 'rgba(255,230,200,.06)'; ctx.lineWidth = 1; ctx.stroke();
    }
  }
  // Counter apron: red-and-cream tile
  for (let x = 2; x <= 7; x++) {
    const s = isoToScreen(x + 0.5, 2.2);
    ctx.fillStyle = (x % 2) ? '#d8c7a1' : '#b3473c';
    diamond(s.x, s.y, TILE_W, TILE_H); ctx.fill();
  }
  // Bicycle delivery dispatch pad
  const pad = isoToScreen(state.burgerDeliverySpot.x, state.burgerDeliverySpot.y);
  ctx.fillStyle = 'rgba(240,168,50,.2)';
  diamond(pad.x, pad.y, TILE_W * 1.25, TILE_H * 1.25); ctx.fill();
  ctx.strokeStyle = 'rgba(240,168,50,.75)'; ctx.lineWidth = 1.5; ctx.stroke();
  // Bike rack bay
  const rack = isoToScreen(state.burgerBike.x, state.burgerBike.y + 0.65);
  ctx.fillStyle = 'rgba(88,166,255,.12)';
  diamond(rack.x, rack.y, TILE_W * 1.35, TILE_H * 1.05); ctx.fill();
  ctx.strokeStyle = 'rgba(88,166,255,.5)'; ctx.lineWidth = 1.5; ctx.stroke();
}
function drawBurgerZoneLabels() {
  ctx.font = '800 9px Inter'; ctx.textAlign = 'center';
  const zones = [
    { p: isoToScreen(4.5, 0.8), t: 'BURGER\nLOCATION A', c: '#ffb454' },
    { p: isoToScreen(1.0, 2.0), t: 'HUMAN-MADE\n(ALLEGEDLY)', c: '#ff7b72' },
    { p: isoToScreen(7.1, 6.1), t: 'BICYCLE\nDELIVERY', c: '#ffd97d' },
    { p: isoToScreen(4.5, 8.4), t: 'BIKE\nRACK', c: '#79c0ff' },
  ];
  ctx.globalAlpha = 0.8;
  for (const z of zones) {
    ctx.fillStyle = z.c;
    z.t.split('\n').forEach((line, i) => ctx.fillText(line, z.p.x, z.p.y + i * 11));
  }
  ctx.globalAlpha = 1;
}
function drawParkFloor() {
  for (let y = 0; y < PARK_H; y++) {
    for (let x = 0; x < PARK_W; x++) {
      const s = isoToScreen(x + 0.5, y + 0.5);
      const alt = (x + y) % 2 === 0;
      ctx.fillStyle = alt ? '#3d7044' : '#38683f';
      diamond(s.x, s.y, TILE_W, TILE_H); ctx.fill();
      ctx.strokeStyle = 'rgba(220,255,220,.055)'; ctx.lineWidth = 1; ctx.stroke();
    }
  }
  // Winding path from the bike rack to the bench and pond.
  const path = [[5,8.8],[5,7.4],[4.4,6.2],[5,5],[6,4.2],[7,3.4],[7.6,2.4],[6,4.2],[4.5,3.6],[3.2,3.2],[2.3,2.5]];
  for (const [px, py] of path) {
    const s = isoToScreen(px, py);
    ctx.fillStyle = '#b7a57c';
    diamond(s.x, s.y, TILE_W * 0.72, TILE_H * 0.72); ctx.fill();
    ctx.strokeStyle = 'rgba(80,60,35,.18)'; ctx.stroke();
  }
  // Flower patches
  const flowers = [[1.7,3.5],[2.7,6.8],[6.2,7.6],[8.5,4.2],[3.8,1.4],[7.0,8.6]];
  for (const [fx, fy] of flowers) {
    const s = isoToScreen(fx, fy);
    for (let i = 0; i < 5; i++) {
      const a = i * 1.7;
      ctx.fillStyle = ['#ffd97d', '#f9a8d4', '#e6edf3'][i % 3];
      ctx.beginPath(); ctx.arc(s.x + Math.cos(a) * 9, s.y + Math.sin(a) * 4, 1.8, 0, 7); ctx.fill();
    }
  }
}
function drawParkZoneLabels() {
  ctx.font = '800 9px Inter'; ctx.textAlign = 'center';
  const zones = [
    { p: isoToScreen(7.6, 1.6), t: 'TOUCH\nGRASS', c: '#7ee787' },
    { p: isoToScreen(7.4, 5.5), t: 'DUCK\nPOND', c: '#79c0ff' },
    { p: isoToScreen(2.3, 1.8), t: 'POWER\nBENCH', c: '#ffd97d' },
    { p: isoToScreen(5.0, 9.2), t: 'BIKE\nRACK', c: '#79c0ff' },
  ];
  ctx.globalAlpha = 0.8;
  for (const z of zones) {
    ctx.fillStyle = z.c;
    z.t.split('\n').forEach((line, i) => ctx.fillText(line, z.p.x, z.p.y + i * 11));
  }
  ctx.globalAlpha = 1;
}
function drawParkTree(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ellipse(s.x, s.y + 6, 24, 9); ctx.fill();
  ctx.fillStyle = '#5b3b26'; ctx.fillRect(s.x - 4, s.y - 32, 8, 34);
  ctx.fillStyle = '#255b32';
  for (const [dx, dy, r] of [[0,-46,18],[-12,-36,13],[12,-36,13],[0,-27,14]]) {
    ctx.beginPath(); ctx.arc(s.x + dx, s.y + dy, r, 0, 7); ctx.fill();
  }
  ctx.fillStyle = 'rgba(126,231,135,.35)';
  ctx.beginPath(); ctx.arc(s.x - 4, s.y - 49, 7, 0, 7); ctx.fill();
}
function drawParkBench(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ellipse(s.x, s.y + 5, 32, 9); ctx.fill();
  ctx.fillStyle = '#3a2d20';
  ctx.fillRect(s.x - 23, s.y - 8, 4, 14); ctx.fillRect(s.x + 19, s.y - 8, 4, 14);
  ctx.fillStyle = '#9b6b3f';
  roundRect(s.x - 27, s.y - 18, 54, 8, 3); ctx.fill();
  roundRect(s.x - 25, s.y - 30, 50, 8, 3); ctx.fill();
  ctx.fillStyle = '#c38b52';
  ctx.fillRect(s.x - 21, s.y - 16, 42, 2); ctx.fillRect(s.x - 19, s.y - 28, 38, 2);
}
function drawParkPond(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.28)'; ellipse(s.x, s.y + 8, 53, 18); ctx.fill();
  ctx.fillStyle = '#77a66d'; ellipse(s.x, s.y, 56, 25); ctx.fill();
  ctx.fillStyle = '#3c88b8'; ellipse(s.x, s.y - 2, 50, 21); ctx.fill();
  // Radial ripple rings rolling outward across the pond
  const t = performance.now() / 1000;
  for (let i = 0; i < 3; i++) {
    const phase = (t * 0.45 + i / 3) % 1;
    const rx = 8 + phase * 38, ry = 3.5 + phase * 15;
    ctx.strokeStyle = `rgba(200,240,255,${0.42 * (1 - phase)})`;
    ctx.lineWidth = 1.6;
    ellipse(s.x, s.y - 2, rx, ry); ctx.stroke();
  }
  // Faint drifting highlight bands on the surface
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 4;
  for (const [dy, ph] of [[-7, 0], [-2, 1.9], [3, 3.7]]) {
    const wob = Math.sin(t * 1.3 + ph) * 6;
    ctx.beginPath(); ctx.ellipse(s.x + wob, s.y - 2 + dy, 30, 3.2, 0, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  }
  // Two ducks with strong opinions about bread.
  for (const [dx, dy] of [[-15, -4], [16, 3]]) {
    ctx.fillStyle = '#f4f1de'; ellipse(s.x + dx, s.y + dy, 7, 4); ctx.fill();
    ctx.fillStyle = '#e6edf3'; ctx.beginPath(); ctx.arc(s.x + dx + 5, s.y + dy - 4, 3, 0, 7); ctx.fill();
    ctx.fillStyle = '#f0a832'; ctx.fillRect(s.x + dx + 8, s.y + dy - 4, 3, 1.5);
  }
}
function diamond(x, y, w, h) {
  ctx.beginPath(); ctx.moveTo(x, y - h/2); ctx.lineTo(x + w/2, y); ctx.lineTo(x, y + h/2); ctx.lineTo(x - w/2, y); ctx.closePath();
}
function drawZoneLabels() {
  ctx.font = '800 9px Inter'; ctx.textAlign = 'center';
  const zones = [
    { p: isoToScreen(1.1, 2.4), t: 'BREAK\nNOOK', c: '#6d28d9' },
    { p: isoToScreen(11.6, 2.4), t: 'PRINTER\nOF DOOM', c: '#1f6feb' },
    { p: isoToScreen(6.5, 12.4), t: 'GOSSIP\nWELL', c: '#18794e' },
    { p: isoToScreen(1.0, 6.5), t: 'SYNTH-CAB\nCURB', c: '#9a6700' },
    { p: isoToScreen(1.9, 8.3), t: 'BURGER A\nBIKES', c: '#b45309' },
  ];
  ctx.globalAlpha = 0.75;
  for (const z of zones) {
    ctx.fillStyle = z.c;
    z.t.split('\n').forEach((line, i) => ctx.fillText(line, z.p.x, z.p.y + i * 11));
  }
  ctx.globalAlpha = 1;
}
function drawHomeZoneLabels() {
  ctx.font = '800 9px Inter'; ctx.textAlign = 'center';
  const zones = [
    { p: isoToScreen(4, 1.1), t: 'WFH DESK', c: '#c4b5fd' },
    { p: isoToScreen(1.2, 2.3), t: 'ESPRESSO', c: '#a78bfa' },
    { p: isoToScreen(6.6, 3.2), t: 'POWER NAP', c: '#f9a8d4' },
    { p: isoToScreen(6.6, 6.6), t: 'JIGGLER', c: '#3fb950' },
    { p: isoToScreen(4, 7.6), t: 'SYNTH-CAB\nPICKUP', c: '#ffd97d' },
    { p: isoToScreen(1.2, 7.7), t: 'ROBBIE\u20199S DOCK', c: '#88c0d0' },
    { p: isoToScreen(5.7, 7.9), t: 'BURGER A\nBIKES', c: '#ffb454' },
    { p: isoToScreen(3.15, 1.6), t: 'DO NOT\nREAD', c: '#d19a66' },
    { p: isoToScreen(5.0, 1.55), t: 'CAT', c: '#f9a8d4' },
  ];
  ctx.globalAlpha = 0.8;
  for (const z of zones) {
    ctx.fillStyle = z.c;
    z.t.split('\n').forEach((line, i) => ctx.fillText(line, z.p.x, z.p.y + i * 11));
  }
  ctx.globalAlpha = 1;
}
function drawHomeDesk(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ellipse(s.x, s.y + 6, 44, 16); ctx.fill();
  drawBox(s, 56, 26, 16, '#7a593d', '#543c28', '#664a32');
  // Laptop + Zoom ring light; unattended laptops lock automatically.
  ctx.fillStyle = '#161b22'; ctx.fillRect(s.x - 10, s.y - 36, 20, 12);
  if (isEmployeeAtDesk(state.homeDesk)) {
    ctx.fillStyle = (Math.sin(performance.now() / 420) > 0 ? '#a78bfa' : '#58a6ff');
    ctx.fillRect(s.x - 8, s.y - 34, 16, 8);
  } else {
    drawMonitorLock(s.x - 8, s.y - 34, 16, 8);
  }
  // Ring light halo
  ctx.strokeStyle = 'rgba(255,244,214,.85)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(s.x + 15, s.y - 38, 6, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#30363d'; ctx.beginPath(); ctx.moveTo(s.x + 15, s.y - 32); ctx.lineTo(s.x + 15, s.y - 20); ctx.stroke();
}
function drawBurgerCounter(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ellipse(s.x, s.y + 7, 58, 17); ctx.fill();
  drawBox(s, 104, 30, 22, '#d8c7a1', '#8a3b32', '#a34838');
  // Countertop + heat lamps
  ctx.fillStyle = '#f0e2c4'; roundRect(s.x - 48, s.y - 28, 96, 7, 3); ctx.fill();
  ctx.fillStyle = '#ffb454';
  ctx.beginPath(); ctx.arc(s.x - 28, s.y - 34, 5, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(s.x + 28, s.y - 34, 5, 0, 7); ctx.fill();
  // Giant Location A badge
  ctx.fillStyle = '#ffd97d'; ctx.beginPath(); ctx.arc(s.x, s.y - 16, 11, 0, 7); ctx.fill();
  ctx.fillStyle = '#6b2d24'; ctx.font = '900 15px Archivo Black, Inter'; ctx.textAlign = 'center';
  ctx.fillText('A', s.x, s.y - 11);
  ctx.fillStyle = '#fff3d6'; ctx.font = '800 7px Inter';
  ctx.fillText('LOCATION A', s.x, s.y - 38);
}
function drawBurgerTable(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ellipse(s.x, s.y + 5, 26, 9); ctx.fill();
  ctx.fillStyle = '#3a2a20'; ctx.fillRect(s.x - 2, s.y - 10, 4, 14);
  ctx.fillStyle = '#d8c7a1'; ellipse(s.x, s.y - 12, 22, 9); ctx.fill();
  ctx.fillStyle = '#b3473c'; ctx.beginPath(); ctx.arc(s.x - 7, s.y - 14, 4, 0, 7); ctx.fill();
  ctx.fillStyle = '#f0a832'; ctx.fillRect(s.x + 5, s.y - 18, 6, 5);
}
function drawBikeRack(ix, iy, label = 'BIKES') {
  const s = isoToScreen(ix, iy);
  ctx.fillStyle = 'rgba(0,0,0,.32)'; ellipse(s.x, s.y + 5, 30, 9); ctx.fill();
  // Two locked bicycles, drawn as compact side-on silhouettes.
  for (const off of [-9, 9]) {
    const x = s.x + off, y = s.y - 4;
    ctx.strokeStyle = '#26313c'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x - 8, y, 7, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + 8, y, 7, 0, 7); ctx.stroke();
    ctx.strokeStyle = off < 0 ? '#f0a832' : '#58a6ff'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 8, y); ctx.lineTo(x - 2, y - 10); ctx.lineTo(x + 3, y);
    ctx.lineTo(x - 8, y); ctx.moveTo(x - 2, y - 10); ctx.lineTo(x + 7, y - 9);
    ctx.lineTo(x + 3, y); ctx.lineTo(x + 8, y);
    ctx.stroke();
    ctx.fillStyle = '#c9d1d9'; ctx.fillRect(x - 4, y - 12, 6, 2);
  }
  ctx.fillStyle = '#c9d1d9'; ctx.font = '700 7px Inter'; ctx.textAlign = 'center';
  ctx.fillText(label, s.x, s.y + 12);
}
function drawDeliveryPad() {
  const d = state.burgerDeliverySpot;
  const s = isoToScreen(d.x, d.y);
  const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 240);
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#f0a832'; roundRect(s.x - 14, s.y - 18, 28, 20, 4); ctx.fill();
  ctx.fillStyle = '#3a2508'; ctx.font = '900 9px Inter'; ctx.textAlign = 'center';
  ctx.fillText('A→', s.x, s.y - 5);
  ctx.globalAlpha = 1;
}
function drawCouch(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ellipse(s.x, s.y + 6, 42, 16); ctx.fill();
  drawBox(s, 54, 28, 14, '#7c3f63', '#522741', '#663251');
  // Throw pillow
  ctx.fillStyle = '#ffd97d';
  roundRect(s.x - 14, s.y - 24, 12, 9, 3); ctx.fill();
  ctx.fillStyle = '#c4b5fd';
  roundRect(s.x + 4, s.y - 24, 12, 9, 3); ctx.fill();
  // Draped knitted throw over the left arm
  ctx.fillStyle = '#b56b4b';
  roundRect(s.x - 30, s.y - 25, 11, 19, 3); ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,180,.35)'; ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(s.x - 28 + i * 3, s.y - 21); ctx.lineTo(s.x - 28 + i * 3, s.y - 8); ctx.stroke();
  }
  ctx.strokeStyle = '#8a4a32';
  ctx.beginPath(); ctx.moveTo(s.x - 28, s.y - 6); ctx.lineTo(s.x - 28, s.y - 2); ctx.stroke();
}
function homeLampPos() {
  return { x: state.homeCouch.x + 0.78, y: state.homeCouch.y + 0.42 };
}
function homeAcousticPanels() {
  return { x: 4, y: 1.5 };
}
function drawBookshelf(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ellipse(s.x, s.y + 5, 40, 13); ctx.fill();
  drawBox(s, 56, 50, 14, '#5a4030', '#3a2a20', '#463325');
  // Book spines on three shelves: a tidy rainbow with one leaning "research" volume.
  const palette = ['#b85450', '#d19a66', '#e5c07b', '#98c379', '#61afef', '#c678dd', '#56b6c2'];
  for (const shelfY of [s.y - 40, s.y - 24, s.y - 8]) {
    ctx.fillStyle = '#2c211a'; ctx.fillRect(s.x - 24, shelfY, 48, 3);
    for (let i = 0; i < 7; i++) {
      const bx = s.x - 22 + i * 7;
      ctx.fillStyle = palette[(i * 5 + (shelfY | 0)) % palette.length];
      ctx.fillRect(bx, shelfY - 9, 5, 9);
    }
  }
  // Leaning bookend title: the OSHA handbook nobody read
  ctx.save();
  ctx.translate(s.x + 17, s.y - 38); ctx.rotate(0.28);
  ctx.fillStyle = '#e5c07b'; ctx.fillRect(-2.5, -9, 5, 9);
  ctx.restore();
}
function drawCatBed(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.28)'; ellipse(s.x, s.y + 4, 22, 8); ctx.fill();
  // Round bolster bed
  ctx.fillStyle = '#8a5a44'; ellipse(s.x, s.y - 2, 17, 8); ctx.fill();
  ctx.fillStyle = '#c9a184'; ellipse(s.x, s.y - 3, 11.5, 5); ctx.fill();
}
function drawCat(c) {
  const s = isoToScreen(c.x, c.y);
  const loaf = c.mode === 'nap';
  ctx.fillStyle = 'rgba(0,0,0,.28)'; ellipse(s.x, s.y + 3, 10, 5); ctx.fill();
  if (loaf) {
    const breathe = 1 + Math.sin(performance.now() / 1000 * 1.6) * 0.07;
    ctx.fillStyle = '#2e2a28';
    ellipse(s.x, s.y - 4.5, 9.5 * breathe, 5.5 * breathe); ctx.fill();
    ctx.beginPath(); ctx.arc(s.x - 8.5, s.y - 7, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(s.x - 10.6, s.y - 9.1); ctx.lineTo(s.x - 9.4, s.y - 11.9); ctx.lineTo(s.x - 8, s.y - 9.3); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(s.x - 7.2, s.y - 9.7); ctx.lineTo(s.x - 5.8, s.y - 12.1); ctx.lineTo(s.x - 4.6, s.y - 9.3); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#2e2a28'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(s.x + 3, s.y - 2.5, 6.5, Math.PI * 0.15, Math.PI * 0.95); ctx.stroke();
    return;
  }
  // Walking cat: tail up, legs bob, heading flips the sprite horizontally.
  const t = performance.now() / 1000;
  const leg = Math.sin(t * 10 + c.phase) * 2.2;
  const flip = c.dir < 0 ? -1 : 1;
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.scale(flip, 1);
  // Body
  ctx.fillStyle = '#2e2a28';
  ellipse(0, -7, 9.5, 4.6); ctx.fill();
  // Head
  ctx.beginPath(); ctx.arc(7.5, -10.5, 3.4, 0, Math.PI * 2); ctx.fill();
  // Ears
  ctx.beginPath(); ctx.moveTo(5.6, -12.6); ctx.lineTo(6.5, -15.2); ctx.lineTo(7.9, -12.9); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(8.6, -12.9); ctx.lineTo(9.6, -15.3); ctx.lineTo(10.6, -12.4); ctx.closePath(); ctx.fill();
  // Tail, held high with a soft curl
  ctx.strokeStyle = '#2e2a28'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(-8.5, -8); ctx.quadraticCurveTo(-13, -13 + Math.sin(t * 3) * 1.5, -11, -16); ctx.stroke();
  // Legs
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-4, -4); ctx.lineTo(-4 + leg, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(4, -4); ctx.lineTo(4 - leg, 0); ctx.stroke();
  ctx.restore();
}
function drawAcousticPanels() {
  const p = homeAcousticPanels();
  const s = isoToScreen(p.x, p.y);
  // Three felt panels on the wall above the WFH desk: "soundproofing" against SYNTH-E listening in.
  const colors = ['#4a3b55', '#54425f', '#3f3249'];
  for (let i = 0; i < 3; i++) {
    const x = s.x - 34 + i * 24;
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.fillRect(x + 2, s.y - 56, 20, 30);
    ctx.fillStyle = colors[i];
    ctx.fillRect(x, s.y - 58, 20, 30);
    ctx.strokeStyle = 'rgba(255,255,255,.09)'; ctx.lineWidth = 1;
    for (let j = 1; j < 4; j++) {
      ctx.beginPath(); ctx.moveTo(x + j * 5, s.y - 58); ctx.lineTo(x + j * 5, s.y - 28); ctx.stroke();
    }
  }
}
function drawFloorLamp() {
  const lp = homeLampPos();
  const s = isoToScreen(lp.x, lp.y);
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ellipse(s.x, s.y + 5, 18, 7); ctx.fill();
  ctx.fillStyle = '#3a2d24'; ellipse(s.x, s.y, 10, 4); ctx.fill();
  ctx.strokeStyle = '#5b4636'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(s.x, s.y - 3); ctx.lineTo(s.x, s.y - 46); ctx.stroke();
  const glow = ctx.createRadialGradient(s.x, s.y - 48, 2, s.x, s.y - 48, 42);
  glow.addColorStop(0, 'rgba(255,210,140,0.55)');
  glow.addColorStop(1, 'rgba(255,190,110,0)');
  ctx.fillStyle = glow; ctx.fillRect(s.x - 44, s.y - 92, 88, 88);
  ctx.fillStyle = '#e8a75f';
  ctx.beginPath();
  ctx.moveTo(s.x - 13, s.y - 56); ctx.lineTo(s.x + 13, s.y - 56);
  ctx.lineTo(s.x + 9, s.y - 38); ctx.lineTo(s.x - 9, s.y - 38); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffe1ad';
  ctx.beginPath(); ctx.ellipse(s.x, s.y - 38, 9, 2.5, 0, 0, Math.PI * 2); ctx.fill();
}
function drawHomeAmbience() {
  const t = performance.now() / 1000;
  const lp = homeLampPos();
  const ls = isoToScreen(lp.x, lp.y);
  const pool = ctx.createRadialGradient(ls.x, ls.y - 20, 10, ls.x, ls.y - 20, 210);
  pool.addColorStop(0, 'rgba(255,196,118,0.20)');
  pool.addColorStop(0.45, 'rgba(255,176,94,0.10)');
  pool.addColorStop(1, 'rgba(255,168,80,0)');
  ctx.fillStyle = pool;
  ctx.fillRect(ls.x - 220, ls.y - 240, 440, 440);
  // String lights along the back edge, with a lazy sag.
  const a = isoToScreen(0.55, 0.35), b = isoToScreen(7.45, 0.35);
  const cx = (a.x + b.x) / 2, cy = Math.max(a.y, b.y) + 34;
  ctx.strokeStyle = 'rgba(46,34,26,.85)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(cx, cy, b.x, b.y); ctx.stroke();
  for (let i = 0; i <= 8; i++) {
    const u = i / 8;
    const x = (1 - u) * (1 - u) * a.x + 2 * (1 - u) * u * cx + u * u * b.x;
    const y = (1 - u) * (1 - u) * a.y + 2 * (1 - u) * u * cy + u * u * b.y;
    const flicker = 0.82 + 0.18 * Math.sin(t * 3 + i * 1.7);
    ctx.strokeStyle = '#3a2d24'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 5); ctx.stroke();
    ctx.fillStyle = `rgba(255,215,150,${0.85 * flicker})`;
    ctx.beginPath(); ctx.arc(x, y + 7, 2.7, 0, Math.PI * 2); ctx.fill();
    const halo = ctx.createRadialGradient(x, y + 7, 0, x, y + 7, 11);
    halo.addColorStop(0, `rgba(255,210,140,${0.32 * flicker})`);
    halo.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = halo; ctx.fillRect(x - 12, y - 5, 24, 24);
  }
  for (let i = 0; i < 8; i++) {
    const px = ls.x - 90 + ((i * 47) % 180) + Math.sin(t * 0.7 + i) * 6;
    const py = ls.y - 80 + ((i * 31) % 120) + Math.cos(t * 0.5 + i * 1.3) * 5;
    ctx.globalAlpha = 0.22 + 0.16 * Math.sin(t * 1.3 + i);
    ctx.fillStyle = '#ffe3b3';
    ctx.beginPath(); ctx.arc(px, py, 1.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawVacuum(v) {
  const s = isoToScreen(v.x, v.y);
  const t = performance.now() / 1000;
  const bump = v.bumpT > 0 ? Math.sin(t * 40) * 1.5 : 0;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ellipse(s.x, s.y + 4, 22, 8); ctx.fill();
  // body: squat disc
  ctx.fillStyle = '#d8dee9';
  ellipse(s.x + bump, s.y - 6, 17, 9); ctx.fill();
  ctx.fillStyle = '#aab3c2';
  ellipse(s.x + bump, s.y - 8, 15, 7); ctx.fill();
  // top lid + button eye
  ctx.fillStyle = '#2e3440';
  ellipse(s.x + bump, s.y - 9, 10, 5); ctx.fill();
  const eyeX = s.x + bump + Math.cos(t * 2.4) * 3;
  ctx.fillStyle = v.bumpT > 0 ? '#f85149' : '#88c0d0';
  ctx.beginPath(); ctx.arc(eyeX, s.y - 9, 1.8, 0, Math.PI * 2); ctx.fill();
  // scanning ring
  ctx.strokeStyle = `rgba(136,192,208,${0.35 + 0.25 * Math.sin(t * 6)})`;
  ctx.lineWidth = 1.2;
  ellipse(s.x + bump, s.y - 6, 20 + Math.sin(t * 6) * 2, 10 + Math.sin(t * 6), 0, 0, Math.PI * 2); ctx.stroke();
  // bumper highlight
  ctx.strokeStyle = '#eceff4'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.ellipse(s.x + bump, s.y - 5, 15, 6.5, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
  // label
  ctx.fillStyle = '#5e81ac'; ctx.font = '700 6px Inter'; ctx.textAlign = 'center';
  ctx.fillText('ROBBIE-9', s.x + bump, s.y + 1);
}

function drawLawnMower(m) {
  const s = isoToScreen(m.x, m.y);
  const t = performance.now() / 1000;
  const bump = m.bumpT > 0 ? Math.sin(t * 40) * 1.2 : 0;
  ctx.fillStyle = 'rgba(0,0,0,.32)'; ellipse(s.x, s.y + 5, 24, 8); ctx.fill();
  // Wheels
  ctx.fillStyle = '#17202a';
  for (const [dx, dy] of [[-13,-3],[13,-3],[-12,7],[12,7]]) {
    ctx.beginPath(); ctx.arc(s.x + dx + bump, s.y + dy, 4.2, 0, Math.PI * 2); ctx.fill();
  }
  // Body: municipal-green mower deck
  ctx.fillStyle = '#2f6b3c';
  roundRect(s.x - 17 + bump, s.y - 16, 34, 19, 6); ctx.fill();
  ctx.fillStyle = '#3f8a4d';
  roundRect(s.x - 12 + bump, s.y - 22, 24, 9, 4); ctx.fill();
  // Spinning blade glint
  ctx.save();
  ctx.translate(s.x + bump, s.y + 1);
  ctx.rotate(t * 18);
  ctx.strokeStyle = 'rgba(220,255,220,.85)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(12, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(0, 5); ctx.stroke();
  ctx.restore();
  // Status light and label
  ctx.fillStyle = m.bumpT > 0 ? '#f85149' : '#ffd97d';
  ctx.beginPath(); ctx.arc(s.x + 8 + bump, s.y - 18, 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d7f5dc'; ctx.font = '800 6px Inter'; ctx.textAlign = 'center';
  ctx.fillText('TURF-BOT', s.x + bump, s.y - 25);
}

function drawJiggler(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ellipse(s.x, s.y + 5, 24, 10); ctx.fill();
  drawBox(s, 28, 16, 18, '#3b4252', '#252a36', '#2e3440');
  // Animated jiggling mouse + green "Active" LED
  const jx = Math.sin(performance.now() / 90) * 3.5;
  ctx.fillStyle = '#e6edf3';
  roundRect(s.x - 4 + jx, s.y - 25, 8, 5, 2); ctx.fill();
  ctx.fillStyle = state.jigglerCooldown > 0 ? '#d29922' : '#3fb950';
  ctx.beginPath(); ctx.arc(s.x + 8, s.y - 21, 2.4, 0, Math.PI * 2); ctx.fill();
}
function drawParkedRobotaxi(ix, iy) {
  const s = isoToScreen(ix, iy);
  const t = performance.now() / 1000;
  // Hover/idle shadow
  ctx.fillStyle = 'rgba(0,0,0,.42)'; ellipse(s.x, s.y + 6, 36, 14); ctx.fill();
  // Autonomous pod body
  drawBox(s, 50, 26, 16, '#e6edf3', '#9aa6b5', '#c9d1d9');
  // Yellow taxi stripe
  ctx.fillStyle = '#f0a832'; ctx.fillRect(s.x - 20, s.y - 12, 40, 4);
  // Tinted windshield
  ctx.fillStyle = '#1b3a57';
  roundRect(s.x - 14, s.y - 26, 28, 10, 4); ctx.fill();
  // Spinning cyan LiDAR dome
  ctx.fillStyle = '#161b22'; ctx.beginPath(); ctx.arc(s.x, s.y - 31, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#58a6ff'; ctx.beginPath(); ctx.arc(s.x + Math.cos(t * 6) * 2.5, s.y - 31, 2.2, 0, Math.PI * 2); ctx.fill();
  // Subtle LiDAR scan ring
  ctx.strokeStyle = `rgba(88,166,255,${0.25 + 0.2 * Math.sin(t * 4)})`; ctx.lineWidth = 1.5;
  ellipse(s.x, s.y - 31, 16 + (t * 20) % 14, 6 + ((t * 20) % 14) * 0.35); ctx.stroke();
  ctx.fillStyle = '#ffd97d'; ctx.font = '800 7px Inter'; ctx.textAlign = 'center';
  ctx.fillText('SYNTH-CAB', s.x, s.y - 40);
}
function renderCommute() {
  const c = state.commute;
  if (c.mode === 'bike') { renderBikeCommute(c); return; }
  const t = performance.now() / 1000;
  const progress = clamp(c.elapsed / c.duration, 0, 1);
  // Night/dusk skyline gradient (overscanned for wide/tall mobile viewports)
  const sky = ctx.createLinearGradient(0, -300, 0, H + 400);
  sky.addColorStop(0, '#0b1020'); sky.addColorStop(0.55, '#1b2640'); sky.addColorStop(1, '#141923');
  ctx.fillStyle = sky; ctx.fillRect(-600, -400, W + 1200, H + 900);

  // Parallax city skyline silhouettes
  const scrollFar = (c.roadOffset * 0.18) % 160;
  ctx.fillStyle = '#141d31';
  for (let i = -4; i < 14; i++) {
    const bx = i * 160 - scrollFar;
    const bh = 110 + (Math.abs(i * 53 + 17) % 110);
    ctx.fillRect(bx, 390 - bh, 118, bh);
    // glowing office windows
    ctx.fillStyle = 'rgba(255,217,125,0.22)';
    for (let wy = 390 - bh + 14; wy < 370; wy += 22) {
      for (let wx = bx + 12; wx < bx + 104; wx += 22) {
        if ((wx + wy) % 3 !== 0) ctx.fillRect(wx, wy, 10, 12);
      }
    }
    ctx.fillStyle = '#141d31';
  }

  // Asphalt road + sidewalks
  ctx.fillStyle = '#252c37'; ctx.fillRect(-600, 390, W + 1200, 600);
  ctx.fillStyle = '#1a1f27'; ctx.fillRect(-600, 425, W + 1200, 200);
  // Scrolling dashed lane divider
  const dashOff = c.roadOffset % 96;
  ctx.fillStyle = '#ffd97d';
  for (let x = -576; x < W + 600; x += 96) {
    ctx.fillRect(x - dashOff, 520, 48, 6);
  }
  // Roadside glowing guideposts
  const postOff = (c.roadOffset * 0.9) % 180;
  for (let x = -540; x < W + 600; x += 180) {
    ctx.fillStyle = '#30363d'; ctx.fillRect(x - postOff, 378, 8, 42);
    ctx.fillStyle = '#58a6ff'; ctx.beginPath(); ctx.arc(x - postOff + 4, 378, 4, 0, Math.PI * 2); ctx.fill();
  }

  // Traffic cone on the road when cone event is active & unresolved
  if (c.event && c.event.id === 'cone' && c.elapsed >= c.eventAt && !c.eventResolved) {
    const cx = W * 0.64, cy = 534;
    ctx.fillStyle = 'rgba(0,0,0,.4)'; ellipse(cx, cy + 8, 18, 6); ctx.fill();
    ctx.fillStyle = '#ff6b2b';
    ctx.beginPath(); ctx.moveTo(cx, cy - 28); ctx.lineTo(cx + 14, cy + 6); ctx.lineTo(cx - 14, cy + 6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(cx - 7, cy - 12, 14, 5);
  }

  // Sleek SYNTH-Cab Robotaxi cruising center-left
  const bounce = Math.sin(t * 18) * (c.event && c.event.id === 'cone' && c.elapsed >= c.eventAt && !c.eventResolved ? 0.5 : 2.2);
  const tx = W * 0.44, ty = 515 + bounce;
  // Headlight beam
  const beam = ctx.createLinearGradient(tx + 92, ty, tx + 340, ty);
  beam.addColorStop(0, 'rgba(140,220,255,0.42)'); beam.addColorStop(1, 'rgba(140,220,255,0)');
  ctx.fillStyle = beam;
  ctx.beginPath(); ctx.moveTo(tx + 86, ty - 6); ctx.lineTo(tx + 340, ty - 48); ctx.lineTo(tx + 340, ty + 48); ctx.lineTo(tx + 86, ty + 18); ctx.closePath(); ctx.fill();
  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,.5)'; ellipse(tx, 554, 96, 16); ctx.fill();
  // Lower chassis
  ctx.fillStyle = '#e6edf3'; roundRect(tx - 92, ty - 28, 184, 52, 18); ctx.fill();
  // Taxi gold band
  ctx.fillStyle = '#f0a832'; ctx.fillRect(tx - 88, ty + 2, 176, 8);
  // Glass cabin dome
  ctx.fillStyle = '#18324a'; roundRect(tx - 62, ty - 62, 124, 42, 16); ctx.fill();
  // Passenger silhouette inside (YOU!)
  ctx.fillStyle = '#e8b98a'; ctx.beginPath(); ctx.arc(tx - 16, ty - 42, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#b37a32'; roundRect(tx - 28, ty - 33, 24, 15, 5); ctx.fill();
  // Wheels
  for (const wx of [tx - 54, tx + 54]) {
    ctx.fillStyle = '#0d1117'; ctx.beginPath(); ctx.arc(wx, ty + 24, 17, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#58a6ff'; ctx.beginPath(); ctx.arc(wx, ty + 24, 7, 0, Math.PI * 2); ctx.fill();
  }
  // Roof LiDAR turret + scanning beam
  ctx.fillStyle = '#161b22'; roundRect(tx - 18, ty - 78, 36, 16, 6); ctx.fill();
  ctx.fillStyle = '#58a6ff'; ctx.beginPath(); ctx.arc(tx + Math.sin(t * 9) * 9, ty - 70, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd97d'; ctx.font = '900 11px Inter'; ctx.textAlign = 'center';
  ctx.fillText('SYNTH-CAB  AUTONOMOUS', tx, ty - 86);

  // Route progress pill
  const px = W / 2, py = 128;
  ctx.fillStyle = 'rgba(13,17,23,.84)'; roundRect(px - 220, py - 24, 440, 48, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,125,.35)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.font = '800 12px Inter'; ctx.fillStyle = '#e6edf3'; ctx.textAlign = 'left';
  ctx.fillText(c.from === 'home' ? '🏠 HOME' : '🏢 OFFICE', px - 200, py + 4);
  ctx.textAlign = 'right';
  ctx.fillText(c.to === 'office' ? '🏢 OFFICE' : '🏠 HOME', px + 200, py + 4);
  // Progress track
  ctx.fillStyle = '#21262d'; roundRect(px - 110, py - 4, 220, 8, 4); ctx.fill();
  ctx.fillStyle = '#ffd97d'; roundRect(px - 110, py - 4, 220 * progress, 8, 4); ctx.fill();
  ctx.fillStyle = '#58a6ff'; ctx.beginPath(); ctx.arc(px - 110 + 220 * progress, py, 6, 0, Math.PI * 2); ctx.fill();

  // Active interactive road event banner
  if (c.event && c.elapsed >= c.eventAt && !c.eventResolved && !c.eventExpired) {
    ctx.fillStyle = 'rgba(22,27,34,.92)'; roundRect(px - 260, 196, 520, 74, 14); ctx.fill();
    ctx.strokeStyle = '#ffd97d'; ctx.lineWidth = 2; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = '900 15px Inter'; ctx.fillStyle = '#ffd97d';
    ctx.fillText(`⚠️ ${c.event.title}`, px, 224);
    ctx.font = '600 13px Inter'; ctx.fillStyle = '#e6edf3';
    ctx.fillText(c.event.desc, px, 249);
  }
}
function renderBikeCommute(c) {
  const t = performance.now() / 1000;
  const progress = clamp(c.elapsed / c.duration, 0, 1);
  const sky = ctx.createLinearGradient(0, -300, 0, H + 400);
  sky.addColorStop(0, '#21182c'); sky.addColorStop(0.55, '#4a2c35'); sky.addColorStop(1, '#17131c');
  ctx.fillStyle = sky; ctx.fillRect(-600, -400, W + 1200, H + 900);

  // Sunset skyline parallax
  const scrollFar = (c.roadOffset * 0.16) % 180;
  for (let i = -4; i < 14; i++) {
    const bx = i * 180 - scrollFar;
    const bh = 90 + (Math.abs(i * 47 + 13) % 120);
    ctx.fillStyle = '#211a2b'; ctx.fillRect(bx, 390 - bh, 132, bh);
    ctx.fillStyle = 'rgba(255,180,84,.2)';
    for (let wy = 390 - bh + 16; wy < 370; wy += 24) {
      for (let wx = bx + 14; wx < bx + 116; wx += 24) {
        if ((wx + wy) % 3 !== 0) ctx.fillRect(wx, wy, 10, 11);
      }
    }
  }

  // Road and bike lane
  ctx.fillStyle = '#252a31'; ctx.fillRect(-600, 390, W + 1200, 600);
  ctx.fillStyle = '#171b20'; ctx.fillRect(-600, 425, W + 1200, 200);
  ctx.fillStyle = '#3b82a0'; ctx.fillRect(-600, 456, W + 1200, 82);
  ctx.fillStyle = 'rgba(255,255,255,.65)';
  const dashOff = c.roadOffset % 110;
  for (let x = -600; x < W + 600; x += 110) ctx.fillRect(x - dashOff, 494, 52, 3);
  ctx.fillStyle = '#e6edf3'; ctx.font = '800 10px Inter'; ctx.textAlign = 'center';
  ctx.fillText('🚲  PROTECTED-ish BIKE LANE', W * 0.72, 480);

  // Scrolling delivery crates
  const crateOff = (c.roadOffset * 0.8) % 220;
  for (let x = -500; x < W + 500; x += 220) {
    ctx.fillStyle = '#2b313a'; ctx.fillRect(x - crateOff, 378, 20, 42);
    ctx.fillStyle = '#f0a832'; ctx.beginPath(); ctx.arc(x - crateOff + 10, 378, 4, 0, 7); ctx.fill();
  }

  drawDeliveryBicycle(W * 0.44, 515, t, c.delivery);

  // Route progress pill
  const px = W / 2, py = 128;
  ctx.fillStyle = 'rgba(13,17,23,.86)'; roundRect(px - 250, py - 26, 500, 52, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(240,168,50,.55)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.font = '900 13px Inter'; ctx.fillStyle = '#ffb454'; ctx.textAlign = 'center';
  ctx.fillText(c.delivery ? '🚲 BICYCLE DELIVERY · BURGER LOCATION A' : '🚲 BICYCLE COMMUTE', px, py - 4);
  const short = loc => loc === 'home' ? '🏠 HOME' : loc === 'office' ? '🏢 OFFICE' : loc === 'park' ? '🌳 PARK' : '🍔 BURGER A';
  ctx.font = '800 11px Inter'; ctx.fillStyle = '#e6edf3'; ctx.textAlign = 'left';
  ctx.fillText(short(c.from), px - 228, py + 16);
  ctx.textAlign = 'right';
  ctx.fillText(short(c.to), px + 228, py + 16);
  ctx.fillStyle = '#30363d'; roundRect(px - 110, py + 8, 220, 6, 3); ctx.fill();
  ctx.fillStyle = '#f0a832'; roundRect(px - 110, py + 8, 220 * progress, 6, 3); ctx.fill();
  if (c.delivery) {
    ctx.textAlign = 'center'; ctx.font = '700 11px Inter'; ctx.fillStyle = '#ffd97d';
    ctx.fillText('CARGO: 3 burgers · 1 spreadsheet · 0 synergy', px, 202);
  }
}
function drawDeliveryBicycle(tx, ty, t, delivery) {
  const bob = Math.sin(t * 12) * 1.4;
  const y = ty + bob;
  ctx.fillStyle = 'rgba(0,0,0,.45)'; ellipse(tx, ty + 32, 74, 12); ctx.fill();
  // Wheels + spinning spokes
  for (const wx of [tx - 36, tx + 36]) {
    ctx.fillStyle = '#0d1117'; ctx.beginPath(); ctx.arc(wx, y + 10, 19, 0, 7); ctx.fill();
    ctx.strokeStyle = '#9aa6b5'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(wx, y + 10, 15, 0, 7); ctx.stroke();
    ctx.strokeStyle = '#5b6470'; ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      const a = t * 8 + i * Math.PI / 3;
      ctx.beginPath(); ctx.moveTo(wx, y + 10); ctx.lineTo(wx + Math.cos(a) * 14, y + 10 + Math.sin(a) * 14); ctx.stroke();
    }
    ctx.fillStyle = '#f0a832'; ctx.beginPath(); ctx.arc(wx, y + 10, 3, 0, 7); ctx.fill();
  }
  // Frame
  ctx.strokeStyle = '#f0a832'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(tx - 36, y + 10); ctx.lineTo(tx - 12, y - 14); ctx.lineTo(tx + 8, y + 10);
  ctx.lineTo(tx - 36, y + 10); ctx.moveTo(tx - 12, y - 14); ctx.lineTo(tx + 22, y - 12);
  ctx.lineTo(tx + 8, y + 10); ctx.lineTo(tx + 36, y + 10); ctx.moveTo(tx + 22, y - 12);
  ctx.lineTo(tx + 28, y - 24);
  ctx.stroke();
  ctx.strokeStyle = '#c9d1d9'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(tx + 23, y - 26); ctx.lineTo(tx + 34, y - 26); ctx.stroke();
  // Rider
  const pedal = Math.sin(t * 9) * 7;
  ctx.strokeStyle = '#1c2128'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(tx - 7, y - 4); ctx.lineTo(tx - 12 + pedal, y + 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(tx - 7, y - 4); ctx.lineTo(tx - 2 - pedal, y + 10); ctx.stroke();
  ctx.fillStyle = '#b3473c'; roundRect(tx - 18, y - 40, 24, 30, 7); ctx.fill();
  ctx.strokeStyle = '#e8b98a'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(tx + 2, y - 32); ctx.lineTo(tx + 24, y - 22); ctx.stroke();
  ctx.fillStyle = '#e8b98a'; ctx.beginPath(); ctx.arc(tx - 4, y - 51, 9, 0, 7); ctx.fill();
  ctx.fillStyle = '#3a2b1a'; ctx.beginPath(); ctx.arc(tx - 5, y - 54, 8, Math.PI, 0); ctx.fill();
  // Delivery cargo
  ctx.fillStyle = '#d6c39a'; roundRect(tx - 63, y - 35, 35, 30, 4); ctx.fill();
  ctx.strokeStyle = '#8a6a3d'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#b3473c'; ctx.fillRect(tx - 63, y - 35, 35, 7);
  ctx.fillStyle = '#3a2508'; ctx.font = '900 10px Inter'; ctx.textAlign = 'center';
  ctx.fillText(delivery ? 'A' : 'WFA', tx - 45, y - 13);
  ctx.fillStyle = '#ffd97d'; ctx.font = '900 11px Inter';
  ctx.fillText(delivery ? '🍔 LOCATION A → CUSTOMER' : '🚲 HUMAN-POWERED COMMUTE', tx, y - 76);
}
function drawBox(s, w, h, z, top, left, right) {
  // top face
  ctx.fillStyle = top;
  ctx.beginPath();
  ctx.moveTo(s.x, s.y - z - h/2);
  ctx.lineTo(s.x + w/2, s.y - z);
  ctx.lineTo(s.x, s.y - z + h/2);
  ctx.lineTo(s.x - w/2, s.y - z);
  ctx.closePath(); ctx.fill();
  // left face
  ctx.fillStyle = left;
  ctx.beginPath();
  ctx.moveTo(s.x - w/2, s.y - z); ctx.lineTo(s.x, s.y - z + h/2); ctx.lineTo(s.x, s.y + h/2); ctx.lineTo(s.x - w/2, s.y); ctx.closePath(); ctx.fill();
  // right face
  ctx.fillStyle = right;
  ctx.beginPath();
  ctx.moveTo(s.x + w/2, s.y - z); ctx.lineTo(s.x, s.y - z + h/2); ctx.lineTo(s.x, s.y + h/2); ctx.lineTo(s.x + w/2, s.y); ctx.closePath(); ctx.fill();
}
function drawMonitorLock(x, y, w, h) {
  ctx.fillStyle = '#0b1220'; ctx.fillRect(x, y, w, h);
  const cx = x + w / 2, cy = y + h / 2;
  ctx.strokeStyle = '#9aa6b5'; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.arc(cx, cy - 0.5, 1.8, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = '#d29922'; ctx.fillRect(cx - 2.2, cy - 0.5, 4.4, 3.2);
  ctx.fillStyle = '#0b1220'; ctx.fillRect(cx - 0.45, cy + 0.4, 0.9, 1.4);
}
function drawDesk(o) {
  const s = isoToScreen(o.x, o.y);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ellipse(s.x, s.y + 6, 44, 16); ctx.fill();
  // desk body: white laminate with light-gray edge banding
  drawBox(s, 54, 26, 16, '#f5f7fa', '#d5dbe1', '#e4e9ee');
  // monitor: active only while the employee is at this desk
  ctx.fillStyle = '#141a22'; ctx.fillRect(s.x - 8, s.y - 46, 16, 11);
  if (isEmployeeAtDesk(o)) {
    ctx.fillStyle = (Math.sin(performance.now()/500 + o.x*7) > 0 ? '#58a6ff' : '#1f6feb');
    ctx.fillRect(s.x - 6, s.y - 44, 12, 7);
  } else {
    drawMonitorLock(s.x - 6, s.y - 44, 12, 7);
  }
  ctx.fillStyle = '#9aa4af'; ctx.fillRect(s.x - 2, s.y - 35, 4, 6);
  // mug
  ctx.fillStyle = '#8fb3d9'; ctx.fillRect(s.x + 12, s.y - 24, 4, 5);
}
function drawTaskMarker(d) {
  const s = isoToScreen(d.x, d.y);
  const bob = Math.sin(performance.now() / 320) * 4;
  const y = s.y - 66 + bob;
  // glow ring
  ctx.globalAlpha = .35 + .2 * Math.sin(performance.now() / 200);
  ctx.fillStyle = '#ffd97d'; ellipse(s.x, s.y - 8, 30, 11); ctx.fill(); ctx.globalAlpha = 1;
  // floating exclamation plaque
  ctx.fillStyle = '#ffd97d';
  roundRect(s.x - 11, y - 12, 22, 20, 5); ctx.fill();
  ctx.fillStyle = '#1a1000'; ctx.font = '900 14px Inter'; ctx.textAlign = 'center'; ctx.fillText('!', s.x, y + 3);
}
function drawCoffeeMaker(o) {
  const s = isoToScreen(o.x, o.y);
  const modern = state.location === 'office';
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ellipse(s.x, s.y + 5, 34, 13); ctx.fill();
  drawBox(s, 34, 20, 30, modern ? '#f0f2f4' : '#3b2f4a', modern ? '#cbd3da' : '#241c30', modern ? '#e1e6eb' : '#2e2438');
  // carafe + lights
  ctx.fillStyle = modern ? '#d7dde3' : '#c4b5fd'; ctx.fillRect(s.x - 6, s.y - 22, 12, 9);
  ctx.fillStyle = (Math.floor(performance.now() / 600) % 2) ? '#3fb950' : '#1a4d2a';
  ctx.beginPath(); ctx.arc(s.x + 9, s.y - 30, 2.4, 0, 7); ctx.fill();
  // steam
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.5;
  const t = performance.now() / 400;
  for (const off of [-4, 0, 4]) {
    ctx.beginPath(); ctx.moveTo(s.x + off, s.y - 34);
    ctx.quadraticCurveTo(s.x + off + Math.sin(t + off) * 3, s.y - 42, s.x + off, s.y - 50 + Math.sin(t*1.3 + off) * 2);
    ctx.stroke();
  }
}
function drawPrinter(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ellipse(s.x, s.y + 5, 36, 14); ctx.fill();
  drawBox(s, 40, 22, 22, '#e9edf0', '#cbd3da', '#dde3e8');
  ctx.fillStyle = '#0d1117'; ctx.fillRect(s.x - 13, s.y - 20, 26, 4); // paper slot
  const t = performance.now();
  ctx.fillStyle = (Math.floor(t / 300) % 2) ? '#ff7b72' : '#5c1f1a';
  ctx.beginPath(); ctx.arc(s.x + 13, s.y - 26, 2.2, 0, 7); ctx.fill(); // angry red eye
  ctx.fillStyle = '#39434e'; ctx.font = '700 6px Inter'; ctx.textAlign = 'center'; ctx.fillText('SYNTH-E', s.x, s.y - 6);
}
function drawCooler(o) {
  const s = isoToScreen(o.x, o.y);
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ellipse(s.x, s.y + 5, 26, 10); ctx.fill();
  drawBox(s, 18, 16, 34, '#f0f3f5', '#cbd3da', '#e1e6eb');
  // bottle
  ctx.fillStyle = 'rgba(140,200,255,.75)';
  roundRect(s.x - 6, s.y - 58, 12, 18, 4); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(s.x - 4, s.y - 54, 3, 10);
}
function drawPlant(o) {
  const s = isoToScreen(o.x, o.y);
  const modern = state.location === 'office';
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ellipse(s.x, s.y + 4, 20, 8); ctx.fill();
  ctx.fillStyle = modern ? '#e7ecef' : '#5a3a24';
  ctx.beginPath(); ctx.moveTo(s.x - 8, s.y); ctx.lineTo(s.x + 8, s.y); ctx.lineTo(s.x + 5, s.y - 12); ctx.lineTo(s.x - 5, s.y - 12); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#2e7d44';
  for (const [dx, dy, r] of [[0,-30,9],[-7,-22,7],[7,-22,7],[0,-16,8]]) { ctx.beginPath(); ctx.arc(s.x + dx, s.y + dy, r, 0, 7); ctx.fill(); }
}
function drawWalker(w) {
  const bob = Math.abs(Math.sin(w.bob)) * 3;
  const s = isoToScreen(w.x, w.y);
  // Person, desaturated/grey — defeated
  drawPerson(w.x, w.y, 220, w.name.split(' ')[0].toUpperCase(), false, w.bob, 8);
  // Cardboard box held in front
  const by = s.y - 12 - bob + 6;
  ctx.fillStyle = '#a67c52';
  roundRect(s.x - 9, by - 7, 18, 12, 2); ctx.fill();
  ctx.strokeStyle = '#6e5233'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(s.x - 9, by - 1); ctx.lineTo(s.x + 9, by - 1); ctx.stroke();
  // sad little plant sticking out of the box
  ctx.strokeStyle = '#2e7d44'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(s.x + 4, by - 7); ctx.lineTo(s.x + 5, by - 13); ctx.stroke();
  ctx.fillStyle = '#3fa055'; ctx.beginPath(); ctx.arc(s.x + 5, by - 14, 2.6, 0, 7); ctx.fill();
  // speech bubble
  if (w.speechT > 0) {
    ctx.font = '700 9px Inter'; ctx.textAlign = 'center';
    const tw = Math.min(210, ctx.measureText(w.speech).width + 16);
    const bx = clamp(s.x, tw / 2 + 8, W - tw / 2 - 8), byy = s.y - 72;
    ctx.globalAlpha = Math.min(1, w.speechT);
    ctx.fillStyle = 'rgba(255,255,255,.96)';
    roundRect(bx - tw / 2, byy - 13, tw, 18, 6); ctx.fill();
    ctx.beginPath(); ctx.moveTo(s.x - 5, byy + 5); ctx.lineTo(s.x + 5, byy + 5); ctx.lineTo(s.x, byy + 12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#111';
    // wrap text if needed: crude clip by splitting words
    ctx.fillText(w.speech, bx, byy, tw - 8);
    ctx.globalAlpha = 1;
  }
}
function drawPerson(x, y, hue, label, isPlayer, bob, sat = 45) {
  const s = isoToScreen(x, y);
  const bounce = bob ? Math.abs(Math.sin(bob)) * 3.5 : Math.sin(performance.now() / 500 + x * 3) * 1.5;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.4)'; ellipse(s.x, s.y + 4, 16, 6.5); ctx.fill();
  const base = s.y - bounce;
  // legs
  ctx.strokeStyle = '#1c2128'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
  const legSwing = bob ? Math.sin(bob) * 5 : 0;
  ctx.beginPath(); ctx.moveTo(s.x - 3.5, base - 12); ctx.lineTo(s.x - 4.5 - legSwing, base); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(s.x + 3.5, base - 12); ctx.lineTo(s.x + 4.5 + legSwing, base); ctx.stroke();
  // torso (shirt)
  ctx.fillStyle = `hsl(${hue} ${sat}% ${isPlayer ? 55 : 48}%)`;
  roundRect(s.x - 7.5, base - 26, 15, 17, 5); ctx.fill();
  // tie for player
  if (isPlayer) { ctx.fillStyle = '#d4a017'; ctx.beginPath(); ctx.moveTo(s.x, base - 24); ctx.lineTo(s.x - 2.4, base - 17); ctx.lineTo(s.x, base - 11); ctx.lineTo(s.x + 2.4, base - 17); ctx.closePath(); ctx.fill(); }
  // arms
  ctx.strokeStyle = `hsl(${hue} ${sat}% ${isPlayer ? 48 : 41}%)`; ctx.lineWidth = 3.6;
  ctx.beginPath(); ctx.moveTo(s.x - 7, base - 22); ctx.lineTo(s.x - 9.5, base - 12 + legSwing * .6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(s.x + 7, base - 22); ctx.lineTo(s.x + 9.5, base - 12 - legSwing * .6); ctx.stroke();
  // head
  ctx.fillStyle = '#e8b98a'; ctx.beginPath(); ctx.arc(s.x, base - 32.5, 6.4, 0, 7); ctx.fill();
  // hair
  ctx.fillStyle = isPlayer ? '#3a2b1a' : '#241a12';
  ctx.beginPath(); ctx.arc(s.x, base - 34.5, 6.2, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
  // name tag
  ctx.font = '700 8px Inter'; ctx.textAlign = 'center';
  ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,.7)';
  ctx.strokeText(label, s.x, base - 43); ctx.fillStyle = isPlayer ? '#ffd97d' : '#c9d1d9'; ctx.fillText(label, s.x, base - 43);
}
function drawAIEye() {
  const t = performance.now() / 1000;
  const sw = view.cw, sh = view.ch;
  const sweep = Math.min(160, sw * 0.25);
  const ex = sw / 2 + Math.sin(t * 0.7) * sweep, ey = (view.mobile ? 112 : 46) + Math.cos(t * 0.9) * 6;
  ctx.save(); ctx.globalAlpha = clamp((state.automation - 55) / 45, 0, 1) * (0.75 + 0.25 * Math.sin(t * 2.4));
  // beam
  const beam = ctx.createLinearGradient(ex, ey, ex, sh);
  beam.addColorStop(0, 'rgba(88,166,255,.20)'); beam.addColorStop(1, 'rgba(88,166,255,0)');
  ctx.fillStyle = beam;
  ctx.beginPath(); ctx.moveTo(ex - 26, ey); ctx.lineTo(ex + 26, ey); ctx.lineTo(ex + 130, sh); ctx.lineTo(ex - 130, sh); ctx.closePath(); ctx.fill();
  // eye
  ctx.fillStyle = '#0d2137'; ctx.beginPath(); ctx.ellipse(ex, ey, 34, 17, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#58a6ff'; ctx.beginPath(); ctx.ellipse(ex, ey, 15, 15 * (0.35 + 0.65 * Math.abs(Math.sin(t * 1.7))), 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#dff0ff'; ctx.beginPath(); ctx.arc(ex, ey, 4.2, 0, 7); ctx.fill();
  ctx.font = '800 9px Inter'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(120,190,255,.85)';
  ctx.fillText('S Y N T H - E   I S   W A T C H I N G', ex, ey + 30);
  ctx.restore();
}
function ellipse(x, y, rx, ry) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); }
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/* ---------------- UI wiring ---------------- */
document.getElementById('btnStart').addEventListener('click', () => {
  AudioSys.unlock(); AudioSys.sfx('dayStart');
  Cine.barsOn(false);
  hideAllOverlays(); resetRun();
});
document.getElementById('btnRetry').addEventListener('click', () => { AudioSys.sfx('click'); Cine.barsOn(false); hideAllOverlays(); resetRun(); });
document.getElementById('btnResume').addEventListener('click', () => { AudioSys.sfx('click'); togglePause(); });
document.getElementById('btnPause').addEventListener('click', () => { AudioSys.sfx('click'); togglePause(); });
document.getElementById('controlsToggle').addEventListener('click', () => toggleControls());
document.getElementById('logHeader').addEventListener('click', () => toggleNotifications());
document.getElementById('btnMute').addEventListener('click', (e) => {
  const m = AudioSys.toggleMute(); e.currentTarget.textContent = m ? '🔇' : '🔊';
});
document.getElementById('btnNextDay').addEventListener('click', () => {
  const coop = window.CoopNet && CoopNet.isActive && CoopNet.isActive();
  if (coop && !CoopNet.isRoomHost() && !(CoopNet.consumeAutoAdvance && CoopNet.consumeAutoAdvance())) return; // host advances the team
  AudioSys.sfx('stamp');
  Cine.barsOn(false);
  if (state.automation >= 100) endRun('replaced');
  else if (state.security <= 0) endRun('fired');
  else if (state.day >= MAX_DAY) endRun('win');
  else {
    if (window.CoopNet && CoopNet.isActive()) CoopNet.onDayAdvanced(state.day + 1, { resetQuota: true, runOver: false });
    hideAllOverlays(); startDay(state.day + 1);
  }
});

// Best score line on title
function updateBestLine() {
  const el = document.getElementById('bestLine');
  try {
    const prev = JSON.parse(localStorage.getItem('synergy_best') || 'null');
    if (prev && typeof prev.score === 'number') {
      el.textContent = '';
      el.append('BEST RUN: ');
      const b = document.createElement('b');
      b.textContent = `${prev.score} pts`;
      el.append(b, ` · Day ${prev.day}${prev.win ? ' · 🏆 EMPLOYEE OF THE MONTH' : ''}`);
    } else {
      el.textContent = 'BEST RUN: — (be the first legend)';
    }
  } catch (e) { /* ignore */ }
}
updateBestLine();

/* ---------------- PWA install & offline SW ---------------- */
let deferredInstallPrompt = null;
const btnInstall = document.getElementById('btnInstall');
if (btnInstall) {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    btnInstall.classList.remove('hidden');
  });
  btnInstall.addEventListener('click', async () => {
    AudioSys.unlock(); AudioSys.sfx('click');
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try {
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') btnInstall.classList.add('hidden');
    } catch (_) {}
    deferredInstallPrompt = null;
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    btnInstall.classList.add('hidden');
  });
}
(function setupIOSInstallHint() {
  const hint = document.getElementById('iosInstallHint');
  if (!hint || typeof navigator === 'undefined') return;
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  if (isIOS && !standalone) hint.style.display = 'block';
})();
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  });
}

/* ---------------- Boot ---------------- */
WorkScreen.init();
updateLogHeader();
applyControlsCollapsed();
updateViewport();
buildOffice();
buildHome();
buildBurger();
buildPark();
spawnCoworkers(1);
for (let i = 0; i < 4; i++) spawnTask();
requestAnimationFrame(frame);
