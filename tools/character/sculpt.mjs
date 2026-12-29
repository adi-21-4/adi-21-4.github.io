// Sculpts the head from soft shapes (signed distance fields) and writes the surfaces to head.bin + head.json.
import { writeFileSync } from 'node:fs';
const { sqrt, min, max, abs, hypot, sin, cos, atan2, asin, PI, exp, log } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * .25; };
const smax = (a, b, k) => -smin(-a, -b, k);
const rnd = (i) => { const v = sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const curve = (stops, v) => { // piecewise smooth: [[x, y], ...]
  if (v <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i += 1) if (v <= stops[i][0]) { const [a, b] = [stops[i - 1], stops[i]]; return mix(a[1], b[1], step(a[0], b[0], v)); }
  return stops.at(-1)[1];
};
const ball = (x, y, z, r) => (px, py, pz) => hypot(px - x, py - y, pz - z) - r;
const egg = (x, y, z, a, b, c) => (px, py, pz) => {
  const dx = px - x, dy = py - y, dz = pz - z;
  const k0 = hypot(dx / a, dy / b, dz / c), k1 = hypot(dx / (a * a), dy / (b * b), dz / (c * c));
  return k1 < 1e-6 ? -min(a, b, c) : k0 * (k0 - 1) / k1;
};
// Tapered capsule chain through points [x, y, z, r].
const strand = (pts, reach = .5) => {
  const segs = [];
  let lo = [9, 9, 9], hi = [-9, -9, -9];
  pts.forEach((p, i) => {
    for (let k = 0; k < 3; k += 1) { lo[k] = min(lo[k], p[k] - p[3]); hi[k] = max(hi[k], p[k] + p[3]); }
    if (i) { const a = pts[i - 1]; const d = [p[0] - a[0], p[1] - a[1], p[2] - a[2]]; segs.push([...a, ...d, p[3] - a[3], d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1e-9]); }
  });
  const c = lo.map((v, k) => (v + hi[k]) / 2); const h = hi.map((v, k) => v - c[k]);
  return (x, y, z) => {
    const far = hypot(max(abs(x - c[0]) - h[0], 0), max(abs(y - c[1]) - h[1], 0), max(abs(z - c[2]) - h[2], 0));
    if (far > reach) return far;
    let best = 9;
    for (const [ax, ay, az, ar, dx, dy, dz, dr, l2] of segs) {
      const t = clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / l2);
      const d = hypot(x - ax - dx * t, y - ay - dy * t, z - az - dz * t) - ar - dr * t;
      if (d < best) best = d;
    }
    return best;
  };
};
const spline = (ctrl, n) => { // Catmull-Rom through [x,y,z,r]
  const out = [];
  for (let i = 0; i < ctrl.length - 1; i += 1) {
    const p = [ctrl[max(0, i - 1)], ctrl[i], ctrl[i + 1], ctrl[min(ctrl.length - 1, i + 2)]];
    for (let s = 0; s < n; s += 1) { const t = s / n; out.push([0, 1, 2, 3].map((k) => .5 * (2 * p[1][k] + (p[2][k] - p[0][k]) * t + (2 * p[0][k] - 5 * p[1][k] + 4 * p[2][k] - p[3][k]) * t * t + (3 * p[1][k] - p[0][k] - 3 * p[2][k] + p[3][k]) * t ** 3))); }
  }
  out.push(ctrl.at(-1));
  return out.map((q) => [q[0], q[1], q[2], max(.008, q[3])]);
};

/* Face */
const C = [0, .35, -.12], R = [.84, .95, 1.02];
const cranium = egg(...C, ...R);
const parts = [
  [egg(0, -.36, .2, .665, .84, .74), .4], [egg(0, -1.02, .55, .25, .19, .24), .3],
  [ball(.4, -.66, .2, .25), .3], [ball(-.4, -.66, .2, .25), .3],
  [ball(.43, -.15, .58, .27), .3], [ball(-.43, -.15, .58, .27), .3],
  [strand([[.62, .24, .56, .08], [.2, .25, .86, .1]]), .22], [strand([[-.62, .24, .56, .08], [-.2, .25, .86, .1]]), .22],
];
const nose = [
  [strand([[0, .2, .9, .055], [0, -.02, 1.0, .066], [0, -.24, 1.09, .088]]), .13],
  [ball(0, -.27, 1.105, .104), .08], [ball(.105, -.312, 1.03, .072), .07], [ball(-.105, -.312, 1.03, .072), .07],
];
const ear = (s) => {
  const outer = egg(0, 0, 0, .085, .27, .17), bowl = egg(.09, .02, .03, .075, .17, .095), lobe = ball(-.01, -.22, .04, .085);
  return (x, y, z) => {
    const px = s * x - .845, py = y + .06, pz = z + .06; // tilt out and back
    const qx = px * .92 - pz * -.38, qz = px * -.38 + pz * .92, qy = py * .98 + qz * .12;
    return smax(smin(outer(qx, qy, qz), lobe(qx, qy, qz), .1), -bowl(qx, qy, qz), .05);
  };
};
const ears = [ear(1), ear(-1)];
const neck = strand([[0, -.7, -.12, .47], [0, -1.35, -.2, .43], [0, -2.1, -.28, .5]]);
const face = (x, y, z) => {
  let d = cranium(x, y, z);
  for (const [f, k] of parts) d = smin(d, f(x, y, z), k);
  for (const s of [1, -1]) d = smax(d, -egg(s * .335, .03, 1.02, .2, .145, .19)(x, y, z), .18);
  for (const [f, k] of nose) d = smin(d, f(x, y, z), k);
  return d;
};
const skin = (x, y, z) => {
  let d = face(x, y, z);
  for (const f of ears) d = smin(d, f(x, y, z), .06);
  return smin(d, neck(x, y, z), .14);
};
const front = (x, y) => { let z = 1.8; for (let i = 0; i < 80; i += 1) { const d = face(x, y, z); if (d < .0005) break; z -= d * .8; } return z; };
const on = (x, y, r, lift = 0) => [x, y, front(x, y) + lift, r];

/* Lips, brows, moustache, beard */
const lips = (() => {
  const m = (list) => list.map(([x, y, r, l]) => on(x, y, r, l));
  const mirror = (list) => [...list.map(([x, ...q]) => [-x, ...q]), ...list.slice(0, -1).reverse()];
  const upper = strand(spline(m(mirror([[.262, -.497, .006, 0], [.19, -.527, .015, -.004], [.1, -.545, .024, -.006], [.035, -.542, .027, -.006], [0, -.549, .024, -.008]])), 6));
  const lower = strand(spline(m(mirror([[.25, -.504, .006, 0], [.17, -.561, .025, -.008], [.085, -.596, .036, -.01], [0, -.604, .039, -.012]])), 6));
  return (x, y, z) => smin(upper(x, y, z), lower(x, y, z), .012);
})();
const both = (make) => { const a = make(1), b = make(-1); return (x, y, z) => min(a(x, y, z), b(x, y, z)); };
const browLine = [[.13, .272], [.24, .31], [.42, .33], [.56, .292], [.66, .215]], browWide = [[.12, .03], [.22, .055], [.42, .05], [.56, .032], [.67, .01]];
const brows = both((s) => strand(spline(browLine.map(([x, y]) => on(s * x, y, curve(browWide, x) * .72, -curve(browWide, x) * .3)), 6)));
const tacheLine = [[0, -.422], [.06, -.43], [.14, -.449], [.22, -.479], [.29, -.515], [.35, -.555]], tacheWide = [[.004, .016], [.05, .042], [.14, .042], [.23, .036], [.3, .027], [.35, .014]];
const tache = both((s) => strand(spline([[.045, .012], [.1, .018], [.18, .016], [.25, .01], [.29, .006]].map(([x, r]) => on(s * x, curve(tacheLine, x), r, -.013)), 6)));
const cheekLine = [[0, -.86], [.16, -.87], [.3, -.86], [.42, -.8], [.62, -.72], [.95, -.52], [1.15, -.22], [1.3, .2]];
const patch = strand([on(0, -.735, .02), on(0, -.86, .05, -.02)]);
const beard = (x, y, z) => {
  const side = atan2(abs(x), z + .1);
  const hatch = .009 * sin(side * 62 + 5 * sin(y * 7) + y * 6) + .006 * sin(side * 101 + y * 31);
  const mask = step(-.05, .13, curve(cheekLine, side) + .035 * sin(side * 41) + .025 * sin(side * 87 + 1) - y) * step(1.52, 1.36, side) * step(-1.42, -1.22, y);
  const d = face(x, y, z) - mix(-.05, .01 + hatch * .4, mask);
  return smin(smin(d, tache(x, y, z), .05), patch(x, y, z), .05);
};

const bristles = () => { // [x, y, z, dx, dy, dz, length] for each short hair
  const out = [];
  for (let i = 0; out.length < 4600 * 7 && i < 60000; i += 1) {
    const side = (rnd(i) * 2 - 1) * 1.36, y = mix(-1.12, .12, rnd(i + .37)), as = abs(side), top = curve(cheekLine, as);
    if (y > -.715 && as < mix(.2, .37, step(-.715, -.56, y))) continue; // clear skin under the lip
    const above = y - top, keep = above < 0 ? .35 : exp(-((above / .17) ** 2)) * (.55 + .45 * sin(as * 23 + y * 17));
    if (rnd(i + .71) > keep) continue;
    let r = 1.6; const dx = sin(side), dz = cos(side); // onto the skin
    for (let n = 0; n < 60; n += 1) { const d = min(face(r * dx, y, r * dz - .1), beard(r * dx, y, r * dz - .1)); if (d < .001) break; r -= d * .8; }
    const x = r * dx, z = r * dz - .1, e = .01, g = [face(x + e, y, z) - face(x - e, y, z), face(x, y + e, z) - face(x, y - e, z), face(x, y, z + e) - face(x, y, z - e)], l = hypot(...g);
    const n = g.map((v) => v / l), way = [(rnd(i + .13) - .5) * .9 - n[0] * 0, -1, (rnd(i + .53) - .5) * .5]; // lie down along the skin, tips slightly out
    const dot = way[0] * n[0] + way[1] * n[1] + way[2] * n[2], t = way.map((v, k) => v - n[k] * dot + n[k] * .16), m = hypot(...t);
    out.push(x, y, z, t[0] / m, t[1] / m, t[2] / m, mix(.045, .08, rnd(i + .9)));
  }
  for (let i = 0; i < 1300; i += 1) { // brows: up at the inner end, sweeping outwards
    const s = i % 2 ? 1 : -1, t = rnd(i + 9000.2), ax = mix(.115, .665, t), w = curve(browWide, ax), up = (rnd(i + 9000.6) - .5) * 2;
    const x = s * ax, y = curve(browLine, ax) + up * w, z = front(x, y), e = .01, g = [face(x + e, y, z) - face(x - e, y, z), face(x, y + e, z) - face(x, y - e, z), face(x, y, z + e) - face(x, y, z - e)], l = hypot(...g), n = g.map((v) => v / l);
    const way = [s * mix(.35, 1, step(0, .22, t)), mix(1, -.25, step(0, .45, t)) - up * .35 + (rnd(i + 9000.4) - .5) * .3, 0], dot = way[0] * n[0] + way[1] * n[1], d = way.map((v, k) => v - n[k] * dot + n[k] * .14), m = hypot(...d);
    out.push(x + n[0] * .008, y + n[1] * .008, z + n[2] * .008, d[0] / m, d[1] / m, d[2] / m, mix(.05, .085, rnd(i + 9000.8)) * mix(1, .7, t));
  }
  for (let i = 0; i < 2300; i += 1) { // moustache: from under the nose, combed down and outwards, thinning past the corners
    const s = i % 2 ? 1 : -1, ax = .008 + .342 * rnd(i + 5000.2) ** 1.15, wide = curve(tacheWide, ax), x = s * ax, y = min(curve(tacheLine, ax) + (rnd(i + 5000.6) + rnd(i + 7700.3) - .9) * 1.05 * wide, -.4 - .012 * rnd(i + 8800.1)); // never up onto the nose
    let z = front(x, y); for (let n = 0; n < 30; n += 1) { const d = tache(x, y, z); if (d > .001) break; z += .003; }
    const e = .01, g = [face(x + e, y, z) - face(x - e, y, z), face(x, y + e, z) - face(x, y - e, z), face(x, y, z + e) - face(x, y, z - e)], l = hypot(...g), n = g.map((v) => v / l);
    const way = [s * mix(.4, 1, step(0, .2, ax)) + (rnd(i + 5000.4) - .5) * .45, mix(-1, -.55, step(0, .2, ax)), 0], dot = way[0] * n[0] + way[1] * n[1];
    const t = way.map((v, k) => v - n[k] * dot + n[k] * .2), m = hypot(...t);
    out.push(x, y, z - .004, t[0] / m, t[1] / m, t[2] / m, mix(.045, .08, rnd(i + 5000.8)) * mix(1, .75, step(.2, .34, ax)));
  }
  return out;
};

/* Hair, swept up from the hairline and back, longer over the ears and at the nape */
const at = (a, f, h) => { const ca = cos(a); return [C[0] + (R[0] + h) * sin(a), C[1] + (R[1] + h) * ca * sin(f), C[2] + (R[2] + h) * ca * cos(f)]; };
const deg = PI / 180;
const hairline = [[0, 18], [8, 25], [21, 33], [40, 30], [54, 20], [66, 8], [80, -4]];
const line = (a) => curve(hairline, abs(a) / deg) * deg;
const frac = (v) => v - Math.floor(v);
const round = (t) => 1 - (.5 + .5 * cos(2 * PI * t)) ** 1.7; // a strand's rounded back, with a sharp valley either side
const combed = (s, along) => { // wide clumps, each split into finer strands
  const i = Math.floor(s), t = frac(s), f = s * 3 + .25 * sin(along * 2.1 + i), k = Math.floor(f);
  return (.066 * (.65 + .7 * rnd(i + 50)) * round(t) + .013 * (.5 + rnd(k + 900)) * round(frac(f))) + .03 * round(t) * sin(along * 2.6 + rnd(i + 7) * 6.3);
};
const swept = (x, y, z) => { // from the hairline up, over and back
  const dx = (x - C[0]) / R[0], dy = (y - C[1]) / R[1], dz = (z - C[2]) / R[2], l = max(.2, hypot(dx, dy, dz));
  const a = asin(clamp(dx / l, -1, 1)); let f = atan2(dy, dz); if (f < -PI / 2) f += 2 * PI;
  const u = a / deg, v = f / deg, side = abs(u);
  const s = u / 14.5 + .5 + .3 * sin(u * .11 + 2) + .85 * sin(v * .036 + u * .04 + .6) + .34 * sin(v * .083 + u * .06 + 1.3);
  const edge = v - line(a) / deg - (rnd(Math.floor(s) + 21) - .3) * 7 * round(frac(s));
  const lift = .05 + .2 * exp(-(((v - 78) / 38) ** 2)) * step(74, 18, side) + .13 * step(80, 150, v) + .07 * step(30, 62, side);
  const grown = step(-1, 17, edge);
  const h = mix(-.07, lift + combed(s, v * .02) * mix(.45, 1, step(0, 34, edge)) * step(88, 70, side), grown);
  const ends = step(-.5, -.25, y) * mix(1, step(-.06, .34, y), step(-.62, -.16, z));
  return (cranium(x, y, z) - mix(-.08, h, ends)) * .75;
};
const nape = (x, y, z) => { // hangs behind the ears and flicks out at the ends
  const phi = atan2(x, -(z + .1)), r = hypot(x, z + .1);
  const s = phi * 4.6 + .35 * sin(y * 3.2 + phi * 2) + .5, i = Math.floor(s), t = frac(s);
  const wide = .96 * curve([[-1.05, .86], [-.78, .74], [-.45, .86], [-.05, 1.0], [.35, 1.08], [.7, .96]], y) + .05 * abs(sin(phi));
  const out = r - wide - combed(s, y * 2.2);
  const tip = -.6 - .24 * rnd(i + 70) - .16 * round(t) + .12 * abs(sin(phi));
  return smax(smax(smax(out, wide - mix(.03, .36, step(tip, tip + .4, y)) - r, .05), tip - y, .06), smax(y - .5, z + .24 + .1 * y, .3), .3) * .75;
};
const locks = [];
const over = (a, from, to, wave, lift, r, id) => { // a loose lock lying on the swept hair
  const pts = [];
  for (let k = 0; k <= 7; k += 1) {
    const t = k / 7, f = mix(from, to, t), side = abs(a);
    const base = .05 + .2 * exp(-(((f - 78) / 38) ** 2)) * step(74, 18, side) + .13 * step(80, 150, f) + .07 * step(30, 62, side);
    pts.push([...at((a + wave * sin(t * 5.2 + id)) * deg, f * deg, base * step(-.1, .22, t) + lift * sin(PI * t) + .02), r * mix(.35, 1, step(0, .3, t)) * mix(1, .12, step(.6, 1, t))]);
  }
  locks.push(strand(spline(pts, 3), .12));
};
[[4, 34, 150, 5, .07, .07], [-11, 38, 165, -6, .06, .075], [19, 44, 170, 6, .075, .07], [-27, 44, 150, 6, .07, .075], [36, 42, 165, -6, .07, .075], [-43, 38, 175, -5, .075, .07], [54, 32, 170, 6, .07, .065], [-60, 28, 165, 6, .07, .065], [12, 80, 195, -7, .06, .08], [-20, 85, 200, 7, .06, .08], [45, 80, 195, 7, .06, .075], [-48, 85, 195, -7, .06, .075]].forEach((o, i) => over(...o, i * 1.7));
[1, -1].forEach((s) => {
  const n = s > 0 ? 0 : 20;
  [[-.36, -.6, .085], [-.56, -.78, .09]].forEach(([z, low, r], i) => {
    const j = rnd(i + n + 3) * .05;
    locks.push(strand(spline([[s * .91, .4, z + .08, r], [s * (.98 + j), .08, z - .04, r + .02], [s * (.93 + j), low + .26, z - .04, r], [s * (.94 + j), low + .08, z - .07, r * .6], [s * (1.0 + j), low, z - .12, .014]], 4), .12));
  });
});
const hair = (x, y, z) => {
  let d = smin(swept(x, y, z), nape(x, y, z), .2);
  for (const l of locks) d = smin(d, l(x, y, z), .05);
  return d;
};

/* T-shirt: a crew neck cut off as a bust */
const UP = .16;
const collar = (x, y, z) => { const pz = z + .24, py = y + 1.66 + pz * .3; return hypot(hypot(x / 1.06, pz) - .6, py * .8) - .085; };
const shirt = (x, Y, z) => {
  const y = Y - UP, ax = abs(x);
  let d = egg(0, -2.75, -.3, 1.3, 1.25, .78)(x, y, z);
  d = smin(d, strand([[.2, -1.86, -.3, .36], [1.2, -2.24, -.34, .4], [1.52, -3.3, -.3, .38]])(ax, y, z), .35);
  d = smin(d, egg(0, -1.95, -.28, .8, .42, .66)(x, y, z), .25);
  d = smax(d, -strand([[0, -1.0, -.24, .5], [0, -1.8, -.24, .5]])(x, y, z), .06);
  d = smin(d, collar(x, y, z), .03);
  return smax(d, -(y + 3.2), .12);
};
const stitches = Array.from({ length: 58 }, (_, i) => {
  const put = (a, tilt) => { const q = .6 + .088 * cos(tilt), z = q * cos(a); const x = 1.06 * q * sin(a); let y = UP - 1.66 - z * .3 + .108 * sin(tilt); for (let n = 0; n < 12; n += 1) y += max(0, -shirt(x, y, z - .24)); return [x, y, z - .24, .012]; };
  const a = i / 58 * 2 * PI; return strand([put(a, .95), put(a + .02, .5), put(a + .04, .05)]);
});
const stitch = (x, y, z) => { let d = 9; for (const f of stitches) d = min(d, f(x, y, z)); return d; };

/* Surface nets, then each vertex is pulled exactly onto the surface */
const mesh = (f, [x0, y0, z0], [x1, y1, z1], h) => {
  const nx = Math.ceil((x1 - x0) / h) + 1, ny = Math.ceil((y1 - y0) / h) + 1, nz = Math.ceil((z1 - z0) / h) + 1;
  const v = new Float32Array(nx * ny * nz), id = new Int32Array(nx * ny * nz).fill(-1), at3 = (i, j, k) => i + nx * (j + ny * k);
  // Blocks of the grid that are clearly far from the surface are filled in one go.
  const B = 5;
  for (let K = 0; K < nz; K += B) for (let J = 0; J < ny; J += B) for (let I = 0; I < nx; I += B) {
    const far = f(x0 + (I + 2) * h, y0 + (J + 2) * h, z0 + (K + 2) * h), skip = abs(far) > h * B * 1.7;
    for (let k = K; k < min(nz, K + B); k += 1) for (let j = J; j < min(ny, J + B); j += 1) for (let i = I; i < min(nx, I + B); i += 1) v[at3(i, j, k)] = skip ? far : f(x0 + i * h, y0 + j * h, z0 + k * h);
  }
  const pos = [], nor = [], tri = [];
  const grad = (x, y, z, e = h * .35) => { const g = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]; const l = hypot(...g) || 1; return [g[0] / l, g[1] / l, g[2] / l, l / (2 * e)]; };
  for (let k = 0; k < nz - 1; k += 1) for (let j = 0; j < ny - 1; j += 1) for (let i = 0; i < nx - 1; i += 1) {
    let n = 0, sx = 0, sy = 0, sz = 0;
    const c = [0, 1, 2, 3, 4, 5, 6, 7].map((q) => v[at3(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]);
    if (c.every((q) => q > 0) || c.every((q) => q <= 0)) continue;
    for (let a = 0; a < 8; a += 1) for (const b of [1, 2, 4]) if (!(a & b) && (c[a] > 0) !== (c[a | b] > 0)) {
      const t = c[a] / (c[a] - c[a | b]); n += 1;
      sx += (a & 1) + (b === 1 ? t : 0); sy += (a >> 1 & 1) + (b === 2 ? t : 0); sz += (a >> 2) + (b === 4 ? t : 0);
    }
    let x = x0 + (i + sx / n) * h, y = y0 + (j + sy / n) * h, z = z0 + (k + sz / n) * h, g;
    for (let r = 0; r < 2; r += 1) { g = grad(x, y, z); const d = clamp(f(x, y, z) / max(.4, g[3]), -h * .5, h * .5); x -= g[0] * d; y -= g[1] * d; z -= g[2] * d; }
    g = grad(x, y, z);
    id[at3(i, j, k)] = pos.length / 3; pos.push(x, y, z); nor.push(g[0], g[1], g[2]);
  }
  for (let k = 1; k < nz - 1; k += 1) for (let j = 1; j < ny - 1; j += 1) for (let i = 1; i < nx - 1; i += 1) {
    const s = v[at3(i, j, k)] > 0;
    const quad = (o, a, b, c, d) => { if (s === o > 0) return; const q = [a, b, c, d]; if (q.some((e) => e < 0)) return; if (s) tri.push(a, c, b, a, d, c); else tri.push(a, b, c, a, c, d); };
    quad(v[at3(i + 1, j, k)], id[at3(i, j - 1, k - 1)], id[at3(i, j, k - 1)], id[at3(i, j, k)], id[at3(i, j - 1, k)]);
    quad(v[at3(i, j + 1, k)], id[at3(i - 1, j, k - 1)], id[at3(i - 1, j, k)], id[at3(i, j, k)], id[at3(i, j, k - 1)]);
    quad(v[at3(i, j, k + 1)], id[at3(i - 1, j - 1, k)], id[at3(i, j - 1, k)], id[at3(i, j, k)], id[at3(i - 1, j, k)]);
  }
  return { pos, nor, tri };
};
/* The whole seated body: the T-shirt with sleeves down to the wrists, and one hand (the other is mirrored) */
const sleeve = strand(spline([[1.12, -2.02, -.34, .43], [1.7, -2.85, -.12, .37], [1.86, -3.48, .35, .33], [1.48, -3.52, 1.15, .275], [1.05, -3.5, 1.75, .225]], 6));
const across = strand([[.2, -1.7, -.3, .36], [1.2, -2.06, -.34, .42]]), hole = strand([[0, -.84, -.24, .5], [0, -1.64, -.24, .5]]);
const chest = egg(0, -2.59, -.3, 1.3, 1.25, .78), belly = egg(0, -4.0, -.25, 1.1, 1.8, .72), yoke = egg(0, -1.79, -.28, .8, .42, .66), hem = strand([[1.13, -3.5, 1.63, .235], [1.04, -3.5, 1.76, .235]]);
const body = (x, y, z) => {
  const ax = abs(x);
  let d = smin(chest(x, y, z), across(ax, y, z), .35);
  d = smin(d, yoke(x, y, z), .25);
  d = smin(d, belly(x, y, z), .3);
  const arm = smin(sleeve(ax, y, z), hem(ax, y, z), .03), bend = exp(-(((ax - 1.75) / .4) ** 2 + ((y + 3.3) / .5) ** 2 + ((z - .3) / .6) ** 2));
  d = smin(d, arm - .022 * sin(y * 13 - z * 11 + ax * 5) * bend, .14);
  d += .016 * sin(y * 7 + ax * 3) * step(-2.7, -3.3, y) * step(1.3, .5, ax);
  d = smax(d, -hole(x, y, z), .06);
  d = smin(d, collar(x, y - UP, z), .03);
  return smax(d, -(y + 4.9), .1);
};
/* Three outfits over the same torso: a T-shirt with bare arms, an open shirt worn over it, and a hoodie */
const torso = (x, y, z) => {
  const ax = abs(x);
  let d = smin(smin(smin(chest(x, y, z), across(ax, y, z), .35), yoke(x, y, z), .25), belly(x, y, z), .3);
  return d + .016 * sin(y * 7 + ax * 3) * step(-2.7, -3.3, y) * step(1.3, .5, ax);
};
const longArm = (x, y, z) => {
  const ax = abs(x), bend = exp(-(((ax - 1.75) / .4) ** 2 + ((y + 3.3) / .5) ** 2 + ((z - .3) / .6) ** 2));
  return smin(sleeve(ax, y, z), hem(ax, y, z), .03) - .022 * sin(y * 13 - z * 11 + ax * 5) * bend;
};
const ringAt = (x, y, z, r, h) => { const pz = z + .24; return hypot(hypot(x / 1.06, pz) - r, (y + 1.5 + pz * .3) * h); };
const floorCut = (d, y) => smax(d, -(y + 4.9), .1);
const shortArm = strand(spline([[1.12, -2.02, -.34, .43], [1.5, -2.55, -.22, .4], [1.78, -3.05, -.05, .37]], 6));
const tee = (x, y, z) => {
  const ax = abs(x), end = (ax - 1.7) * .46 - (y + 2.88) * .84 + (z + .1) * .28;
  let d = smin(torso(x, y, z), smax(shortArm(ax, y, z), end, .03), .14);
  d = smax(d, -hole(x, y, z), .06);
  return floorCut(smin(d, ringAt(x, y, z, .57, .8) - .062, .03), y);
};
const bare = strand(spline([[1.6, -2.7, -.15, .27], [1.84, -3.4, .35, .25], [1.48, -3.52, 1.15, .215], [1.05, -3.49, 1.78, .152]], 6));
const arms = (x, y, z) => bare(abs(x), y, z);
const wideHole = strand([[0, -.84, -.24, .64], [0, -1.64, -.24, .64]]);
const overshirt = (x, y, z) => {
  const ax = abs(x), w = .3 + .16 * step(-2.5, -1.6, y) + .1 * step(-3, -4.4, y);
  let d = smin(torso(x, y, z), longArm(x, y, z), .14) - .065;
  d = smax(d, -wideHole(x, y, z), .05);
  d = smin(d, ringAt(x, y, z, .73, .5) - .08, .035);
  return floorCut(smax(d, -max(ax - w, -z - .1), .035), y);
};
const pouch = egg(0, -1.98, -1.02, .62, .46, .27);
const hoodie = (x, y, z) => {
  let d = smin(torso(x, y, z), longArm(x, y, z), .14) - .03;
  d = smin(d, pouch(x, y, z), .16);
  d = smax(d, -hole(x, y, z), .06);
  return floorCut(smin(d, ringAt(x, y, z, .67, .72) - .125 - .07 * step(.1, -.8, z), .05), y);
};
const cords = [1, -1].map((s) => strand(spline([[.17, -1.86], [.2, -2.1], [.215, -2.4], [.2, -2.7 - s * .06]].map(([x, y]) => {
  let z = 1.6; while (hoodie(x * s, y, z) > .012 && z > -.5) z -= .004;
  return [x * s, y, z, .03];
}), 6)));
const cord = (x, y, z) => min(cords[0](x, y, z), cords[1](x, y, z));
const handParts = [
  [strand([[1.05, -3.49, 1.75, .15], [.87, -3.47, 2.12, .135]]), 0], [egg(.79, -3.47, 2.4, .235, .105, .27), .16],
  ...[-1.5, -.5, .5, 1.5].map((i) => [strand(spline([[.79 + i * .115, -3.46, 2.52, .068], [.775 + i * .125, -3.4, 2.74 - abs(i + .4) * .025, .064], [.765 + i * .128, -3.47, 2.93 - abs(i + .4) * .045, .056], [.76 + i * .128, -3.61, 2.99 - abs(i + .4) * .05, .05]], 5)), .035]),
  [strand(spline([[.63, -3.5, 2.28, .085], [.49, -3.53, 2.47, .072], [.43, -3.6, 2.66, .055]], 5)), .08],
];
const hand = (x, y, z) => { let d = 9; for (const [f, k] of handParts) d = k ? smin(d, f(x, y, z), k) : f(x, y, z); return d; };
/* A rear-engined sports car, in metres: x forward, y up, z to the side */
const flow = (pts) => { // a fair curve: no flat spots at the stops
  const m = pts.map((_, i) => { const a = pts[max(0, i - 1)], b = pts[min(pts.length - 1, i + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); });
  return (v) => {
    if (v <= pts[0][0]) return pts[0][1] + m[0] * (v - pts[0][0]);
    if (v >= pts.at(-1)[0]) return pts.at(-1)[1] + m.at(-1) * (v - pts.at(-1)[0]);
    let i = 1; while (v > pts[i][0]) i += 1;
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], h = x1 - x0, t = (v - x0) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[i - 1] + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * h * m[i];
  };
};
const carDeck = flow([[-2.28, .58], [-2.2, .76], [-2.08, .86], [-1.8, .91], [-1.2, .94], [0, .93], [.9, .89], [1.3, .825], [1.7, .745], [1.98, .655], [2.15, .55], [2.24, .4]]);
const carWide = flow([[-2.28, .5], [-2.2, .71], [-2.02, .85], [-1.65, .915], [-1.17, .935], [-.5, .872], [.3, .855], [.9, .872], [1.28, .9], [1.7, .885], [1.98, .81], [2.15, .64], [2.24, .38]]);
const carRoof = flow([[-2.2, .68], [-1.9, .85], [-1.5, 1.0], [-1, 1.155], [-.5, 1.262], [-.05, 1.3], [.25, 1.262], [.55, 1.125], [.95, .89], [1.2, .72]]);
const carCabin = flow([[-2.2, .28], [-1.7, .46], [-1.1, .61], [-.5, .72], [.2, .745], [.7, .71], [1, .61], [1.2, .48]]);
const tilt = (f, x) => 1 / hypot(1, (f(x + .02) - f(x - .02)) / .04);
const carLamp = strand([[1.7, .69, .655, .15], [1.93, .668, .655, .148]]);
const car = (x, y, z) => {
  const az = abs(z), fender = .125 * step(.5, 1.3, x) * step(2.3, 2.02, x) * exp(-(((az - .665) / .165) ** 2)), dip = .035 * step(.8, 1.4, x) * exp(-((az / .4) ** 2));
  const top = carDeck(x) + fender - dip - .05 * step(.6, .95, az);
  const side = carWide(x) - .075 * step(.6, .98, y) - .045 * step(.46, .16, y);
  let d = smax((y - top) * tilt(carDeck, x), (az - side) * tilt(carWide, x), .17);
  d = smax(d, .17 + .05 * step(1.6, 2.2, abs(x)) - y, .07);
  const cabin = smax((y - carRoof(x) + .05 * (az / .55) ** 2) * tilt(carRoof, x), (az - carCabin(x) + (y - .9) * .48) * .88, .13);
  d = smin(d, smax(cabin, .72 - y, .05), .055);
  d = smin(d, carLamp(x, y, az), .07); // the wings end in the headlamps
  for (const [ax, r] of [[1.28, .372], [-1.17, .382]]) d = smax(d, -max(hypot(x - ax, y - .335) - r, .5 - az), .05);
  return d * .85;
};
const jobs = {
  car: [car, [-2.45, .05, -1.05], [2.45, 1.45, 1.05], .032],
  tee: [tee, [-2.4, -5.05, -1.4], [2.4, -1.1, 1.2], .05],
  arms: [arms, [-2.4, -4, -.6], [2.4, -2.3, 2.15], .042],
  overshirt: [overshirt, [-2.5, -5.05, -1.5], [2.5, -.85, 2.15], .046],
  hoodie: [hoodie, [-2.4, -5.05, -1.6], [2.4, -.75, 2.15], .05],
  cord: [cord, [-.4, -2.95, .2], [.4, -1.7, .9], .016],
  body: [body, [-2.4, -5.05, -1.35], [2.4, -1.1, 2.15], .054],
  hand: [hand, [.3, -3.8, 1.5], [1.35, -3.2, 3.15], .024],
  skin: [skin, [-1.15, -2.0, -1.3], [1.15, 1.5, 1.45], .034],
  lips: [lips, [-.3, -.75, .7], [.3, -.45, 1.2], .011],
  brows: [brows, [-.75, .15, .5], [.75, .48, 1.15], .015],
  beard: [beard, [-1, -1.45, -.35], [1, .4, 1.25], .032],
  hair: [hair, [-1.45, -1.2, -1.75], [1.45, 1.95, 1.35], .031],
  shirt: [shirt, [-2.1, -3.2, -1.3], [2.1, -1.1, .8], .032],
  stitch: [stitch, [-.95, -2.1, -1.15], [.95, -1.2, .65], .014],
};
if (process.argv[2] === 'bristles') { const b = Float32Array.from(bristles()); writeFileSync(new URL('bristles.bin', import.meta.url), Buffer.from(b.buffer)); console.log('bristles', b.length / 7); process.exit(); }
const name = process.argv[2], t = Date.now(), m = mesh(...jobs[name]);
const arrays = [Float32Array.from(m.pos), Float32Array.from(m.nor), Uint32Array.from(m.tri)];
writeFileSync(new URL(`${name}.bin`, import.meta.url), Buffer.concat([Buffer.from(Uint32Array.of(m.pos.length, m.tri.length).buffer), ...arrays.map((a) => Buffer.from(a.buffer))]));
console.log(name, m.pos.length / 3, 'points', Date.now() - t, 'ms');
