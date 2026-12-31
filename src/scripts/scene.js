/* A tiny 3D scene: solid boxes, one light, orthographic camera.
   frame(T, emit) works anywhere, so the same code draws the live canvas
   and the still picture used without motion or without JavaScript. */
export const Scene = (() => {
  const RAD = Math.PI / 180, clamp = v => Math.min(1, Math.max(0, v)), lerp = (a, b, t) => a + (b - a) * t;
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const io = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const out = t => 1 - Math.pow(1 - t, 3);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const keys = (t, k) => { let i = 1; while (i < k.length - 1 && t > k[i][0]) i++; const [a, x] = k[i - 1], [b, y] = k[i], u = seg(t, a, b); return lerp(x, y, u * u * (3 - 2 * u)); };
  const MAT = { // shade side, lit side
    birch: [[178, 122, 56], [255, 234, 194]], pale: [[176, 166, 146], [252, 249, 242]],
    carton: [[122, 82, 46], [214, 164, 110]], screw: [[196, 58, 29], [255, 138, 112]] };
  const L = [.26, .52, .81];
  const tone = (m, n) => { const u = clamp(.08 + 1.02 * Math.max(0, dot(n, L))), [a, b] = MAT[m]; return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], u))).join()})`; };
  const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const turn = (axis, deg) => { if (!deg) return AX; const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD); return axis === 'x' ? [[1, 0, 0], [0, c, s], [0, -s, c]] : [[c, 0, -s], [0, 1, 0], [s, 0, c]]; };
  const slab = (x, y, z, w, d, h, mat) => ({ c: [x + w / 2, y + d / 2, z + h / 2], h: [w / 2, d / 2, h / 2], m: AX, mat });

  // Boards and drawers: finished position, how they lie in the carton, where they float, when they move
  const B = (x, y, z, w, d, h, mat, o) => ({ ...slab(x, y, z, w, d, h, mat), ...o });
  const parts = [
    B(0, 0, 96, 120, 50, 4, 'birch', { sz: 38.5, off: [0, 0, 46], go: .05, join: [.71, .78] }),
    B(116, 0, 0, 4, 48, 96, 'birch', { sz: 33.5, ax: 'y', deg: 90, off: [58, 0, 0], go: .1, join: [.45, .55] }),
    B(0, 0, 0, 4, 48, 96, 'birch', { sz: 28.5, ax: 'y', deg: -90, off: [-58, 0, 0], go: .13, join: [.43, .53] }),
    B(4, 3, 6, 112, 45, 4, 'birch', { sz: 23.5, off: [0, 0, -26], go: .16, join: [.4, .5] }),
    B(4, 1, 6, 112, 2, 90, 'pale', { sz: 19, ax: 'x', deg: 90, off: [0, -66, 0], go: .18, join: [.64, .71] }),
    B(4, 6, 68, 112, 42, 27, 'birch', { sz: 14, flat: 1, off: [0, 46, 0], go: .2, join: [.88, .94], mouth: 1 }),
    B(4, 6, 39, 112, 42, 27, 'birch', { sz: 9.5, flat: 1, off: [0, 76, 0], go: .22, join: [.83, .89], mouth: 1 }),
    B(4, 6, 10, 112, 42, 27, 'birch', { sz: 5, flat: 1, off: [0, 106, 0], go: .24, join: [.78, .84], mouth: 1 })];

  const solids = T => {
    const list = [], lift = 58 * (1 - io(seg(T, .35, .45))) + 2.5 * (1 - io(seg(T, .93, .98)));
    for (const p of parts) {
      const u = seg(T, p.go, p.go + .13), up = out(u), side = io(seg(u, .2, 1)), j = 1 - io(seg(T, ...p.join));
      const c = [lerp(60, p.c[0] + p.off[0] * j, side), lerp(25, p.c[1] + p.off[1] * j, side), lerp(p.sz, p.c[2] + p.off[2] * j + lift, up)];
      const k = p.flat ? lerp(.13, 1, side) : 1;
      list.push({ c, h: [p.h[0], p.h[1], p.h[2] * k], m: turn(p.ax, (p.deg || 0) * (1 - side)), mat: p.mat, mouth: p.mouth });
    }
    // the carton opens, empties, flattens into a mat, then is cleared away
    const s = 1 - io(seg(T, .92, .985));
    if (s > .36) {
      const H = lerp(42, 2, io(seg(T, .35, .44))), a = 122 * io(seg(T, 0, .1)) + 58 * io(seg(T, .28, .38)), w = 65 * s, d = 48 * s, X = 60, Y = 25;
      list.push(slab(X - w, Y - d, 0, 2 * w, 2 * d, 2, 'carton'));
      if (H > 2.4) list.push(slab(X - w, Y - d, 2, 2, 2 * d, H - 2, 'carton'), slab(X + w - 2, Y - d, 2, 2, 2 * d, H - 2, 'carton'), slab(X - w + 2, Y - d, 2, 2 * w - 4, 2, H - 2, 'carton'), slab(X - w + 2, Y + d - 2, 2, 2 * w - 4, 2, H - 2, 'carton'));
      const f = 23.8 * s;
      for (const [y0, g] of [[Y - d, a], [Y + d, 180 - a]]) { const m = turn('x', g); list.push({ c: [X, y0 + m[1][1] * f, H + 1 + m[1][2] * f], h: [w, f, .8], m, mat: 'carton' }); }
    }
    // screws turn into the side panel
    [[8, 0], [40, .012], [8, .024], [40, .036]].forEach(([y, w], i) => {
      const near = out(seg(T, .52 + w, .565 + w)), drive = seg(T, .565 + w, .605 + w); if (near <= 0 || drive >= 1) return;
      const len = 15 * (1 - drive), x = 120 + 46 * (1 - near), z = (i < 2 ? 8 : 88) + lift, m = turn('x', 560 * drive);
      list.push({ c: [x + len / 2, y, z], h: [len / 2, 1.2, 1.2], m, mat: 'screw' }, { c: [x + len + 1.2, y, z], h: [1.2, 3.4, 3.4], m, mat: 'screw' });
    });
    return list;
  };

  const camera = T => ({ yaw: lerp(64, 33, seg(T, 0, 1)) * RAD, pitch: lerp(33, 26, T) * RAD,
    span: keys(T, [[0, 215], [.1, 256], [.2, 330], [.32, 322], [.45, 290], [.64, 262], [.8, 250], [1, 184]]),
    at: [60, keys(T, [[.1, 25], [.36, 40], [.76, 46], [.95, 25]]), keys(T, [[0, 26], [.1, 52], [.2, 84], [.32, 92], [.45, 50], [1, 48]])] });

  const clip = (poly, hull) => { // keep the part of poly inside a convex hull
    const sgn = Math.sign(hull.reduce((s, p, i) => { const q = hull[(i + 1) % hull.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0));
    hull.forEach((a, i) => { const b = hull[(i + 1) % hull.length], side = p => sgn * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])), r = [];
      poly.forEach((p, k) => { const q = poly[(k + 1) % poly.length], s = side(p), t = side(q); if (s >= 0) r.push(p); if (s * t < 0) { const u = s / (s - t); r.push([lerp(p[0], q[0], u), lerp(p[1], q[1], u)]); } }); poly = r; });
    return poly;
  };

  const frame = (T, emit) => {
    const cam = camera(T), ct = Math.cos(cam.yaw), st = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const view = [st * cp, ct * cp, sp];
    const flat = p => { const x = p[0] - cam.at[0], y = p[1] - cam.at[1], z = p[2] - cam.at[2]; return [x * ct - y * st, (x * st + y * ct) * sp - z * cp]; };
    const at = (s, a, b, c) => flat([0, 1, 2].map(i => s.c[i] + s.m[0][i] * s.h[0] * a + s.m[1][i] * s.h[1] * b + s.m[2][i] * s.h[2] * c));
    // soft footprint on the floor
    const g = io(seg(T, .02, .1)), e = 5; emit([[-e, -e], [120 + e, -e], [120 + e, 50 + e], [-e, 50 + e]].map(([x, y]) => flat([x, y, 0])), 'rgba(4,24,18,.28)', false);
    const all = solids(T);
    for (const s of all) { const p = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(k => at(s, ...k)), xs = p.map(q => q[0]), ys = p.map(q => q[1]); s.b = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; s.before = []; }
    // for every overlapping pair, find a plane between them and draw the far one first
    const reach = (s, n) => Math.abs(dot(s.m[0], n)) * s.h[0] + Math.abs(dot(s.m[1], n)) * s.h[1] + Math.abs(dot(s.m[2], n)) * s.h[2];
    for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length; k++) {
      const a = all[i], b = all[k]; if (a.b[1] < b.b[0] || b.b[1] < a.b[0] || a.b[3] < b.b[2] || b.b[3] < a.b[2]) continue;
      const d = [b.c[0] - a.c[0], b.c[1] - a.c[1], b.c[2] - a.c[2]]; let best = -.05, front = dot(d, view) > 0;
      for (const n of a.m === AX && b.m === AX ? AX : [...a.m, ...b.m]) { const v = dot(n, view), gap = Math.abs(dot(d, n)) - reach(a, n) - reach(b, n); if (Math.abs(v) > .02 && gap > best) { best = gap; front = dot(d, n) * v > 0; } }
      front ? b.before.push(a) : a.before.push(b);
    }
    const seen = new Set(), face = (s, n, q, fill) => { if (dot(n, view) > .001) emit(q.map(k => at(s, ...k)), fill || tone(s.mat, n), true); };
    const paint = s => {
      if (seen.has(s)) return; seen.add(s); s.before.forEach(paint);
      const [x, y, z] = s.m, neg = n => n.map(v => -v);
      face(s, y, [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]]); face(s, neg(y), [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]);
      face(s, x, [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]); face(s, neg(x), [[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1]]);
      face(s, z, [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]); face(s, neg(z), [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]]);
      if (s.mouth) {
        const [l, r, k, f] = [-.94, .94, -.86, .8], hull = [[l, k, 1], [r, k, 1], [r, f, 1], [l, f, 1]].map(p => at(s, ...p));
        emit(hull, 'rgb(178,134,76)', false);
        emit(clip([[l, k, 1], [r, k, 1], [r, k, -.8], [l, k, -.8]].map(p => at(s, ...p)), hull), 'rgb(214,176,118)', true);
        emit(clip([[l, k, 1], [l, f, 1], [l, f, -.8], [l, k, -.8]].map(p => at(s, ...p)), hull), 'rgb(158,114,60)', true);
        emit(hull, null, true);
        emit([[-.26, 1, .5], [.26, 1, .5], [.26, 1, .24], [-.26, 1, .24]].map(p => at(s, ...p)), 'rgb(20,63,53)', false);
      }
    };
    all.forEach(paint);
  };
  return { frame, span: T => camera(T).span };
})();
