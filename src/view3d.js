import { normals } from './masks.js';
const VS = `#version 300 es
in vec3 p; in vec3 n; in vec2 uv; in float heat; uniform mat4 vp; uniform float lift; out vec3 vn, wp; out vec2 vuv; out float vh;
void main(){ vec3 q=p+n*lift; vn=n; wp=q; vuv=uv; vh=heat; gl_Position=vp*vec4(q,1.); }`;
const FS = `#version 300 es
precision highp float; in vec3 vn, wp; in vec2 vuv; in float vh; out vec4 o;
uniform vec3 eye, color; uniform int mode; uniform sampler2D tex; uniform float showHeat, shine;
vec3 ramp(float s){ vec3 a=vec3(.62,.82,.86), b=vec3(.98,.78,.25), c=vec3(.78,.06,.18); return s<.05?mix(a,b,s/.05):mix(b,c,clamp((s-.05)/.07,0.,1.)); }
void main(){
  vec4 base=vec4(color,1.);
  if(mode==1){ if(vuv.x<0.||vuv.y<0.||vuv.x>1.||vuv.y>1.) discard; base=texture(tex,vuv); if(base.a<.02) discard; if(showHeat>.5) base.rgb=ramp(vh)*base.a; }
  vec3 v=normalize(eye-wp), n=normalize(vn); bool back=dot(n,v)<0. && !gl_FrontFacing; if(mode==0&&back){ o=vec4(color*.16+vec3(.02,.03,.04),1.); return; }
  vec3 l=normalize(vec3(-.35,.75,.62)), l2=normalize(vec3(.8,.1,.25)), h=normalize(l+v);
  float d=max(dot(n,l),0.)*.42+max(dot(n,l2),0.)*.2+max(-n.x,0.)*.12+max(-n.z,0.)*.16+mix(.36,.56,n.y*.5+.5);
  float s=pow(max(dot(n,h),0.),70.)*shine+pow(1.-max(dot(n,v),0.),4.)*.12*shine;
  o=vec4(base.rgb*d+s*base.a,base.a);
}`;
const mul = (a, b) => { const r = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return r; };
const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export class View {
  constructor(canvas) {
    this.c = canvas; const gl = this.gl = canvas.getContext('webgl2', { antialias: true });
    if (!gl) throw new Error('This browser has no WebGL 2, so the 3D view cannot start.');
    const pr = this.pr = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(pr, h); }
    ['p', 'n', 'uv', 'heat'].forEach((a, i) => gl.bindAttribLocation(pr, i, a)); gl.linkProgram(pr); gl.useProgram(pr);
    this.u = {}; for (const n of ['vp', 'lift', 'eye', 'color', 'mode', 'showHeat', 'shine']) this.u[n] = gl.getUniformLocation(pr, n);
    this.yaw = .55; this.pitch = .14; this.dist = 780; this.items = new Map(); this.heat = false; this.color = [.95, .96, .96];
    new ResizeObserver(() => this.draw()).observe(canvas);
  }
  mesh(pos, nor, idx, uv, heat) {
    const gl = this.gl, vao = gl.createVertexArray(), bufs = []; gl.bindVertexArray(vao);
    [[pos, 3], [nor, 3], [uv, 2], [heat, 1]].forEach(([d, s], i) => { if (!d) return; const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, 0, 0); });
    const e = gl.createBuffer(); bufs.push(e); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null); return { vao, bufs, n: idx.length };
  }
  free(m) { if (!m) return; m.bufs.forEach(b => this.gl.deleteBuffer(b)); this.gl.deleteVertexArray(m.vao); }
  texture(t, cv) {
    const gl = this.gl; t = t || gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  setMask(m) {
    ['shell', 'rim', 'cage'].forEach(k => this.free(this[k])); this.shell = this.mesh(m.pos, m.nor, m.open);
    this.rim = m.rim && this.mesh(m.rim.pos, normals(new Float32Array(m.rim.pos), m.rim.idx), m.rim.idx); this.cage = m.cage && this.mesh(m.cage.pos, normals(new Float32Array(m.cage.pos), m.cage.idx), m.cage.idx);
  }
  setPatch(id, mask, flat, box) {
    this.drop(id, true); const P = [], N = [], uv = [];
    flat.verts.forEach((v, i) => { for (let k = 0; k < 3; k++) { P.push(mask.pos[v * 3 + k]); N.push(mask.nor[v * 3 + k]); } uv.push((flat.uv[i * 2] - box.x) / box.w, (flat.uv[i * 2 + 1] - box.y) / box.h); });
    const T = [], g = flat.verts; for (let t = 0; t < flat.tri.length; t += 3) { const [i, j, k] = [flat.tri[t], flat.tri[t + 1], flat.tri[t + 2]]; if (!mask.isVent(g[i], g[j], g[k])) T.push(i, j, k); } // the mask keeps its vents, only the sticker is solid
    this.items.set(id, { ...this.items.get(id), mesh: this.mesh(P, N, new Uint32Array(T), uv, flat.heat) });
  }
  setArt(id, cv) { // cv may be reused between calls
    const it = this.items.get(id); if (it) it.tex = this.texture(it.tex, cv); }
  drop(id, keepTex) { const it = this.items.get(id); if (!it) return; this.free(it.mesh); if (!keepTex) { if (it.tex) this.gl.deleteTexture(it.tex); this.items.delete(id); } }
  camera() {
    const cp = Math.cos(this.pitch), a = this.c.clientWidth / this.c.clientHeight || 1, t = [0, -14, 10], dist = this.dist * Math.max(1, .95 / a);
    const eye = [t[0] + Math.sin(this.yaw) * cp * dist, t[1] + Math.sin(this.pitch) * dist, t[2] + Math.cos(this.yaw) * cp * dist];
    const f = unit(eye.map((v, i) => v - t[i])), r = unit(cross([0, 1, 0], f)), u = cross(f, r), h = Math.tan(.26);
    return { eye, f, r, u, h, a, off: 0 };
  }
  ray(px, py) { // CSS pixels in the canvas -> world ray
    const { eye, f, r, u, h, a, off } = this.camera(), x = (px / this.c.clientWidth * 2 - 1 - off) * h * a, y = (1 - py / this.c.clientHeight * 2) * h;
    return { o: eye, d: unit([0, 1, 2].map(k => r[k] * x + u[k] * y - f[k])) };
  }
  draw() { if (!this.q) this.q = requestAnimationFrame(() => { this.q = 0; this.paint(); }); }
  paint() {
    const gl = this.gl, c = this.c, dpr = Math.min(devicePixelRatio || 1, 2), W = Math.round(c.clientWidth * dpr), H = Math.round(c.clientHeight * dpr);
    if (!W || !H) return; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const { eye, f, r, u, h, a, off } = this.camera(), dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], n = 50, F = 4000;
    const V = [r[0], u[0], f[0], 0, r[1], u[1], f[1], 0, r[2], u[2], f[2], 0, -dot(r, eye), -dot(u, eye), -dot(f, eye), 1];
    const P = [1 / (h * a), 0, 0, 0, 0, 1 / h, 0, 0, -off, 0, (F + n) / (n - F), -1, 0, 0, 2 * F * n / (n - F), 0], U = this.u;
    gl.viewport(0, 0, W, H); gl.clearColor(.906, .937, .945, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniformMatrix4fv(U.vp, false, mul(P, V)); gl.uniform3fv(U.eye, eye); gl.uniform1f(U.showHeat, this.heat ? 1 : 0);
    const go = (m, mode, color, shine, lift, tex) => { if (!m) return; gl.uniform1i(U.mode, mode); gl.uniform3fv(U.color, color); gl.uniform1f(U.shine, shine); gl.uniform1f(U.lift, lift); if (tex) gl.bindTexture(gl.TEXTURE_2D, tex); gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0); };
    go(this.shell, 0, this.color, .5, 0); go(this.rim, 0, [.16, .2, .23], .2, 0); go(this.cage, 0, [.62, .67, .7], .9, 0);
    gl.enable(gl.CULL_FACE); let l = .35; for (const it of this.items.values()) if (it.mesh && it.tex && it.on) go(it.mesh, 1, [1, 1, 1], .4, l += .06, it.tex); gl.disable(gl.CULL_FACE);
  }
}
