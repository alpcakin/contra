// The paper world of the Contra page: drawing a paper page, the flying pages (WebGL, no library) and the reader with the lens.
export const CALM = matchMedia("(prefers-reduced-motion: reduce)").matches;
const SERIF = '"STIX Two Text", "Times New Roman", Times, serif';
const PAPER = "#fdfcf9", INK = "#2b2925";

// ------------------------------------------------------------------ one page on a canvas
const IDLE_TEXT = `The results of the previous investigation lead to a very interesting conclusion, which is here to be deduced. I based that investigation on the Maxwell-Hertz equations for empty space, together with the Maxwellian expression for the electromagnetic energy of space, and in addition the principle that the laws by which the states of physical systems alter are independent of the alternative, to which of two systems of coordinates, in uniform motion of parallel translation relatively to each other, these alterations of state are referred (principle of relativity). With these principles as my basis I deduced inter alia the following result. Let a system of plane waves of light, referred to the system of co-ordinates, possess the energy l; let the direction of the ray make an angle with the axis of x of the system. If we introduce a new system of co-ordinates moving in uniform parallel translation with respect to the system, and having its origin of co-ordinates in motion along the axis of x with the velocity v, then this quantity of light possesses the energy measured in the new system, where c denotes the velocity of light. We shall make use of this result in what follows. Let there be a stationary body in the system, and let its energy be E. Let the energy of the body relative to the system moving as above with the velocity v be H. Let this body send out plane waves of light, and simultaneously an equal quantity of light in the opposite direction. Meanwhile the body remains at rest. The principle of energy must apply to this process, and in fact with respect to both systems of co-ordinates.`;   // Einstein 1905, translation of 1923 (public domain)
const IDLE_TITLE = "Does the Inertia of a Body Depend upon its Energy-Content?";

const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function wrap(c, text, width, max = 99) {
  const out = []; let line = "";
  for (const w of text.split(/\s+/)) {
    const next = line ? line + " " + w : w;
    if (line && c.measureText(next).width > width) { out.push(line); line = w; if (out.length >= max) return out; } else line = next;
  }
  if (line && out.length < max) out.push(line);
  return out;
}
// A short claim fills the page in large letters. It has one page only, so the reader does not turn it.
export const isShort = doc => !!doc && (doc.note || (!doc.title && (doc.text || "").length < 700));
// doc: {title, text, kind: 0 title page, 1 figure, 2 table, 3 text, note: true for the user's own sheet}
export function drawPage(cv, doc, seed = 7) {
  const W = cv.width, H = cv.height, c = cv.getContext("2d"), u = W / 448, r = rng(seed * 7919 + 13);
  const big = isShort(doc);
  c.fillStyle = doc.note ? "#fff0bd" : PAPER; c.fillRect(0, 0, W, H);
  c.fillStyle = INK; c.textBaseline = "alphabetic";
  const m = 40 * u; let y = 52 * u; const lines = [];
  if (big) {
    const size = (doc.text || "").length > 420 ? 13 : (doc.text || "").length > 160 ? 18 : 25;
    c.font = `${size * u}px ${SERIF}`;
    for (const l of wrap(c, (doc.text || "").slice(0, 3000), W - 2 * m)) { y += size * 1.42 * u; if (y > H - m) break; c.fillText(l, m, y); lines.push({x: m, y, w: c.measureText(l).width, h: size * u}); }
    return lines;
  }
  const kind = doc.kind ?? 0;
  if (kind === 0) {
    c.textAlign = "center"; c.font = `600 ${21 * u}px ${SERIF}`;
    for (const l of wrap(c, doc.title || "", W - 2.6 * m, 4)) { c.fillText(l, W / 2, y); y += 26 * u; }
    c.globalAlpha = .35; c.fillRect(W / 2 - 62 * u, y - 4 * u, 124 * u, 3.4 * u); c.fillRect(W / 2 - 40 * u, y + 6 * u, 80 * u, 3.4 * u); c.globalAlpha = 1;
    c.textAlign = "left"; y += 34 * u;
  }
  const gap = 18 * u, col = (W - 2 * m - gap) / 2, size = 8.6 * u, step = 11.6 * u, top = y;
  let words = (doc.text || "").replace(/\s+/g, " "), src = [];
  c.font = `${size}px ${SERIF}`;
  if (words) { if (kind) words = words.slice(Math.floor(r() * words.length * .4)).replace(/^\S*\s/, ""); src = wrap(c, words, col, 130); }
  let k = 0;
  for (let i = 0; i < 2; i++) {
    const x = m + i * (col + gap); y = top;
    const fig = kind === 1 && i === 1 ? "plot" : kind === 2 && i === 0 ? "table" : null;
    if (fig === "plot") {
      const h = col * .72; c.lineWidth = 1.1 * u; c.strokeStyle = INK; c.globalAlpha = .75; c.beginPath(); c.moveTo(x + 10 * u, y - 6 * u); c.lineTo(x + 10 * u, y + h); c.lineTo(x + col, y + h); c.stroke(); c.globalAlpha = 1;
      ["#2b2925", "#8c8378", "#b9b1a4"].forEach((s, j) => { c.strokeStyle = s; c.lineWidth = 1.7 * u; c.beginPath(); const a = .35 + r() * .5; for (let t = 0; t <= 1.001; t += .05) { const px = x + 12 * u + t * (col - 16 * u), py = y + h - 4 * u - h * .85 * (1 - Math.exp(-t * (2 + j * 1.6))) * a - Math.sin(t * 9 + j) * 2 * u; t ? c.lineTo(px, py) : c.moveTo(px, py); } c.stroke(); });
      y += h + 22 * u;
    } else if (fig === "table") {
      c.fillRect(x, y - 6 * u, col, 1.3 * u);
      for (let a = 0; a < 7; a++) { for (let b = 0; b < 4; b++) { c.globalAlpha = a ? .42 : .8; c.fillRect(x + b * col / 4 + 2 * u, y + 3 * u + a * 13 * u, (b ? 18 : 28) * u, 3.4 * u); } c.globalAlpha = 1; if (!a) c.fillRect(x, y + 12 * u, col, .7 * u); }
      y += 7 * 13 * u; c.fillRect(x, y, col, 1.3 * u); y += 22 * u;
    }
    for (let n = 0; y < H - 40 * u; n++, y += step) {
      if (src.length) {
        if (k >= src.length) k = 0;
        const l = src[k++]; c.globalAlpha = .88; c.fillText(l, x, y); c.globalAlpha = 1;
        lines.push({x, y, w: c.measureText(l).width, h: size});
      } else {                                     // no text available: plain bars, not invented words
        const end = n % 9 === 8, w = col * (end ? .3 + r() * .4 : .95 + r() * .05);
        c.globalAlpha = .3; c.fillRect(x, y - size * .5, w, size * .42); c.globalAlpha = 1; lines.push({x, y, w, h: size});
      }
    }
  }
  return lines;
}
export const idleDoc = i => ({title: IDLE_TITLE, text: IDLE_TEXT, kind: [0, 3, 1, 3, 2, 3, 1][i % 7]});

// ------------------------------------------------------------------ flying pages
const VS = `#version 300 es
in vec2 a; uniform mat4 P; uniform vec3 pos, rot; uniform vec4 bend; uniform float size, t; out vec2 uv; out vec3 n, w;
mat3 R(vec3 r){float a=cos(r.x),b=sin(r.x),c=cos(r.y),d=sin(r.y),e=cos(r.z),f=sin(r.z);
 return mat3(e,f,0.,-f,e,0.,0.,0.,1.)*mat3(c,0.,-d,0.,1.,0.,d,0.,c)*mat3(1.,0.,0.,0.,a,b,0.,-b,a);}
vec3 f(vec2 q){vec2 p=q*vec2(.707,1.);float s=dot(p,vec2(cos(bend.y),sin(bend.y)));
 return vec3(p,bend.x*s*s*1.5+bend.z*sin(s*5.+t*1.3+bend.w)*.05);}
void main(){vec3 p=f(a),dx=f(a+vec2(.02,0.))-p,dy=f(a+vec2(0.,.02))-p;mat3 r=R(rot);
 n=r*normalize(cross(dx,dy));w=r*p*size+pos;uv=vec2(a.x+.5,.5-a.y);gl_Position=P*vec4(w,1.);}`;
const FS = `#version 300 es
precision highp float; in vec2 uv; in vec3 n, w; uniform sampler2D tex; uniform vec3 bg; uniform float alpha, blur, veil, aspect; uniform vec2 res; out vec4 o;
void main(){vec3 N=normalize(n);bool front=gl_FrontFacing;if(!front)N=-N;
 vec3 c=front?texture(tex,uv,blur).rgb:mix(vec3(.985,.98,.965),texture(tex,uv,blur+2.5).rgb,.18);
 float l=dot(N,normalize(vec3(-.45,.75,.62)));c=mix(c,vec3(.992,.988,.976),.22);c*=.93+.085*l;c=mix(c,c*vec3(.97,.955,.93),smoothstep(.6,-.4,l));
 float fog=smoothstep(9.,22.,-w.z);c=mix(c,bg,fog*.8);
 vec2 s=(gl_FragCoord.xy/res-.5)*vec2(min(aspect,1.7),1.);float mid=1.-smoothstep(.24,.72,length(s*vec2(1.,1.1)));
 c=mix(c,bg,mid*veil);o=vec4(c,1.)*alpha;}`;

export class Sky {
  constructor(canvas) {
    this.cv = canvas; this.mode = "idle"; this.level = 1; this.veil = .78; this.mx = this.my = 0; this.cam = [0, 0];
    const gl = this.gl = canvas.getContext("webgl2", {alpha: true, antialias: true, premultipliedAlpha: true});
    if (!gl) return;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
    this.U = new Proxy({}, {get: (o, k) => o[k] ??= gl.getUniformLocation(pr, k)});
    const v = [], ix = [], nx = 14, ny = 18;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v.push(i / nx - .5, j / ny - .5);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; ix.push(a, a + 1, b, b, a + 1, b + 1); }
    this.count = ix.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, "a"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    this.page = Object.assign(document.createElement("canvas"), {width: 448, height: 634});
    this.resize(); addEventListener("resize", () => { this.resize(); if (CALM) this.frame(0); });
    addEventListener("pointermove", e => { this.mx = e.clientX / innerWidth - .5; this.my = e.clientY / innerHeight - .5; }, {passive: true});
    this.sheets = []; const n = innerWidth < 700 ? 10 : 20;
    for (let i = 0; i < n; i++) this.sheets.push(this.make(i, n));
    this.queue = []; this.t = 0; this.last = performance.now(); this.nextPaint = 0;
    const loop = now => { const dt = Math.min(.05, (now - this.last) / 1000); this.last = now; this.frame(dt); if (!CALM) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  make(i, n) {
    const z = -(9.6 + 10.5 * ((i * .618) % 1)), side = i % 2 ? 1 : -1, b = this.bounds(z), R = Math.random;
    const s = {i, p: [side * (.3 + .75 * R()) * b[0], (2 * ((i * .381) % 1) - 1) * b[1], z], v: [0, 0, 0], r: [(R() - .5) * 1.1, (R() - .5) * 1.3, (R() - .5) * 1.2],
      spin: [(R() - .5) * .22, (R() - .5) * .3, (R() - .5) * .12], bend: [(R() - .5) * .9, R() * 6.3, .5 + R(), R() * 6.3], a: 0, size: 1.9, ph: R() * 100, orbit: i / n * Math.PI * 2, tex: this.gl.createTexture()};
    this.paint(s, idleDoc(i)); return s;
  }
  paint(s, doc) {
    const gl = this.gl; drawPage(this.page, doc, s.i + 3);
    gl.bindTexture(gl.TEXTURE_2D, s.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.page); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }
  repaint() { if (this.gl) this.sheets.forEach(s => s.own || s.real || this.paint(s, idleDoc(s.i))); }
  resize() {
    const d = Math.min(devicePixelRatio || 1, 1.75); this.cv.width = innerWidth * d; this.cv.height = innerHeight * d; this.aspect = innerWidth / innerHeight;
    this.gl.viewport(0, 0, this.cv.width, this.cv.height); this.F = 1 / Math.tan(20 * Math.PI / 180);
  }
  bounds(z) { const h = -z / this.F; return [h * this.aspect, h]; }
  // A paper that Contra has downloaded: a flying page takes its title and its first words.
  addPaper(p) { if (this.gl && this.queue.length < 30) this.queue.push({title: p.title, text: p.text, kind: 0}); }
  // The user's sheet leaves the form (rect) and joins the others.
  send(rect, text) {
    if (!this.gl) return;
    this.sheets = this.sheets.filter(s => !s.own);
    const z = -7, b = this.bounds(z), x = (rect.left + rect.width / 2) / innerWidth * 2 - 1, y = 1 - (rect.top + rect.height / 2) / innerHeight * 2;
    const s = this.make(this.sheets.length, this.sheets.length + 1);
    Object.assign(s, {own: true, p: [x * b[0], y * b[1], z], r: [0, 0, 0], spin: [.1, .35, .05], bend: [.02, 1, .25, 0], a: 1, size: Math.min(2.3, rect.height / innerHeight * 2 * b[1] * 1.15), hold: .55});
    this.paint(s, {note: true, text}); this.sheets.push(s);
    this.mode = "work"; this.gust = 1;
  }
  set(mode) { this.mode = mode; if (mode === "idle" && this.sheets) this.sheets = this.sheets.filter(s => !s.own); if (mode === "done") this.gust = .8; if (CALM && this.gl) this.frame(0); }
  frame(dt) {
    const gl = this.gl, t = this.t += dt, work = this.mode === "work", done = this.mode === "done";
    this.gust = Math.max(0, (this.gust || 0) - dt * .55);
    this.level += ((done ? .42 : 1) - this.level) * Math.min(1, dt * 1.5 || 1); this.veil += ((done ? .95 : work ? .62 : .78) - this.veil) * Math.min(1, dt * 1.5 || 1);
    if (this.queue.length && t > this.nextPaint) {   // change the farthest pages first: the change stays out of sight
      const s = this.sheets.filter(x => !x.own).sort((a, b) => (a.real || 0) - (b.real || 0) || a.p[2] - b.p[2])[0];
      s.real = t + 1; this.paint(s, this.queue.shift()); this.nextPaint = t + .45;
    }
    for (const s of this.sheets) {
      if (s.hold > 0) { s.hold -= dt; s.p[2] -= dt * .4; continue; }
      const b = this.bounds(s.p[2]), q = s.ph, w = [Math.sin(t * .13 + q) * .34, Math.cos(t * .11 + q * 1.7) * .22, Math.sin(t * .09 + q * 2.3) * .42];
      let k = .8;
      if (work) {                                     // all pages turn slowly around the reader
        const a = s.orbit + t * .22, rx = Math.min(b[0] * .86, 6.2) + Math.sin(q) * .8, home = [Math.cos(a) * rx, Math.sin(a * 1 + q) * b[1] * .62, -13 + Math.sin(a) * 4.2];
        for (let j = 0; j < 3; j++) w[j] = w[j] * .5 + (home[j] - s.p[j]) * .75; k = s.own ? 1.1 : .9;
      } else {
        const side = Math.sign(s.p[0]) || 1, inner = b[0] * (done ? .95 : .36);
        if (Math.abs(s.p[0]) < inner) w[0] += side * (inner - Math.abs(s.p[0])) * (done ? .9 : .5);
        for (let j = 0; j < 2; j++) { const lim = b[j] * 1.08; if (Math.abs(s.p[j]) > lim) w[j] -= Math.sign(s.p[j]) * (Math.abs(s.p[j]) - lim) * .8; }
        if (s.p[2] > -9.6) w[2] -= (s.p[2] + 9.6) * 1.5; if (s.p[2] < -20.5) w[2] += (-20.5 - s.p[2]);
      }
      if (this.gust) { const g = this.gust * this.gust * 5; w[0] += -s.p[1] * g * .5 + Math.sign(s.p[0]) * g * .3; w[1] += s.p[0] * g * .22; if (!s.own) w[2] -= g * .4; }
      for (let j = 0; j < 3; j++) { s.v[j] += (w[j] - s.v[j]) * Math.min(1, dt * k * 1.6); s.p[j] += s.v[j] * dt; s.r[j] += s.spin[j] * dt * (1 + this.gust * 7); }
      s.a += (1 - s.a) * Math.min(1, dt * .9 || 1);
    }
    this.cam[0] += (this.mx * .5 - this.cam[0]) * Math.min(1, dt * 2); this.cam[1] += (-this.my * .3 - this.cam[1]) * Math.min(1, dt * 2);
    const n = 1, f = 60, F = this.F, P = [F / this.aspect, 0, 0, 0, 0, F, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0], U = this.U;
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(U.P, false, P); gl.uniform1f(U.t, t); gl.uniform1f(U.veil, this.veil); gl.uniform1f(U.aspect, this.aspect); gl.uniform2f(U.res, this.cv.width, this.cv.height); gl.uniform3fv(U.bg, this.bg || [.94, .925, .895]);
    for (const s of [...this.sheets].sort((a, b) => a.p[2] - b.p[2])) {
      gl.bindTexture(gl.TEXTURE_2D, s.tex); gl.uniform3f(U.pos, s.p[0] - this.cam[0] * (1 + 20 / (-s.p[2] * 4)), s.p[1] - this.cam[1], s.p[2]); gl.uniform3fv(U.rot, s.r); gl.uniform4fv(U.bend, s.bend);
      gl.uniform1f(U.veil, s.own ? this.veil * Math.min(1, s.age = (s.age || 0) + dt * .12) * .6 : this.veil); gl.uniform1f(U.size, s.size); gl.uniform1f(U.alpha, s.a * this.level); gl.uniform1f(U.blur, Math.max(0, Math.abs(-s.p[2] - 9.5) - 1.2) * .16);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    }
  }
}

// ------------------------------------------------------------------ the reader: a lens goes over the lines, then the page turns
export class Reader {
  constructor(root) {
    this.root = root; this.docs = []; this.n = 0; this.on = false; const W = 448, H = 634;
    const cv = c => Object.assign(document.createElement("canvas"), {width: W * 1.5, height: H * 1.5, className: c});
    this.under = cv("pg under"); this.top = cv("pg top"); this.zoom = Object.assign(document.createElement("canvas"), {width: 260, height: 260});
    this.lens = document.createElement("div"); this.lens.className = "lens"; this.lens.append(this.zoom);
    root.replaceChildren(this.under, this.top, this.lens);
  }
  show(docs) { this.docs = docs; this.n = 0; if (this.on && !this.top.style.transform) this.setUnder(); if (this.resting) this.rest(false); }
  // nothing new to read: the lens goes away and the page stays, until show() brings other pages
  rest(on) { this.resting = on; this.lens.classList.toggle("rest", on); if (!on) this.t0 = performance.now() - this.path.length * 1050; }
  add(doc) { this.docs.push(doc); }
  next() { const d = this.docs.length ? this.docs[this.n++ % this.docs.length] : idleDoc(this.n++); return d; }
  start(doc) {
    if (doc) this.docs = [doc]; this.n = 0; if (this.on) return; this.on = true; this.resting = false; this.lens.classList.remove("rest");
    this.lines = drawPage(this.top, this.next(), 5); this.setUnder(); this.t0 = performance.now(); this.from = [.5, .5]; this.plan();
    const loop = now => { if (!this.on) return; this.tick(Math.max(0, now - this.t0) / 1000); requestAnimationFrame(loop); };
    if (CALM) this.tick(1); else requestAnimationFrame(loop);
  }
  stop() { this.on = false; }
  setUnder() { this.nextLines = drawPage(this.under, this.next(), this.n + 5); }
  plan() { const L = this.lines.filter(l => l.y < this.top.height * .72), a = Math.floor(L.length * (.08 + Math.random() * .25)); this.path = [0, 1, 2].map(i => L[Math.min(L.length - 1, a + i * Math.max(1, Math.floor(L.length * .16)))]).filter(Boolean); }
  tick(t) {
    const W = this.top.width, H = this.top.height, S = 1.05, scan = this.path.length * S, ease = x => x < .5 ? 2 * x * x : 1 - (2 - 2 * x) ** 2 / 2;
    let p;
    if (t < scan) {
      const i = Math.min(this.path.length - 1, Math.floor(t / S)), k = (t % S) / S, l = this.path[i], prev = i ? this.path[i - 1] : null;
      const a = [l.x + l.w * .08, l.y - l.h * .3], b = [l.x + l.w * .95, l.y - l.h * .3], s = prev ? [prev.x + prev.w * .95, prev.y - prev.h * .3] : this.from.map((v, j) => v * [W, H][j]);
      p = k < .28 ? s.map((v, j) => v + (a[j] - v) * ease(k / .28)) : a.map((v, j) => v + (b[j] - v) * ease((k - .28) / .72));
      this.at = p;
    } else if (this.resting || (this.docs.length === 1 && isShort(this.docs[0]))) {
      if (!this.resting) this.rest(true);
      return;
    } else {
      const k = Math.min(1, (t - scan) / .7); p = this.at; this.top.style.transform = `rotateY(${-168 * ease(k)}deg)`; this.top.style.opacity = k > .55 ? 1 - (k - .55) / .45 : 1;
      if (k >= 1) {
        const c = this.top.getContext("2d"); c.drawImage(this.under, 0, 0); this.lines = this.nextLines; this.top.style.transform = ""; this.top.style.opacity = 1;
        this.from = [p[0] / W, p[1] / H]; this.setUnder(); this.plan(); this.t0 = performance.now();
      }
    }
    const z = this.zoom, c = z.getContext("2d"), src = t < scan ? this.top : this.under, R = z.width / 2.5;
    c.fillStyle = PAPER; c.fillRect(0, 0, z.width, z.height); c.drawImage(src, p[0] - R / 2, p[1] - R / 2, R, R, 0, 0, z.width, z.height);
    this.lens.style.left = p[0] / W * 100 + "%"; this.lens.style.top = p[1] / H * 100 + "%";
  }
}
