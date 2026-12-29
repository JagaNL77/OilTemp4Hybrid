'use strict';
/**
 * gauge.js - the oil temperature gauge as RGBA pixels, in cluster pixels (1920 x 720).
 *
 * In the manner of the temperature gauge at this place in BMW's petrol and diesel cars. Drawn here from lines: no
 * picture of BMW's is used. How it is built:
 *
 *   the scale     a curve between two corners. The straight ends beyond them lie the way the pointer does at the coldest
 *                 and the hottest. Marks: where the blue ends, the middle, where the red begins
 *   the pointer   a bar from the scale to the left, turning a little on its way up (ANGLE)
 *   the grey      what the pointer has passed, with a white edge along the scale, cut by a dark line at each mark
 *                 (lying as the pointer does there); above the pointer only a faint band along the scale
 *
 * It has no figures; a scale (scaleOf) says which temperature is where. The pointer rests in the middle for a whole
 * range of temperatures, so that it doesn't wander up and down while the oil is simply warm.
 */
// The area drawn, and the black backing that hides the battery gauge: measured from a photo of a plug-in hybrid's
// cluster. The slanted side runs 4 px off the power dial's rim; the range starts at y 664.
const X = 1684, Y = 414, W = 236, H = 246;
const BACKING = [[1822, 418], [1918, 418], [1918, 658], [1692, 658], [1692, 622], [1708, 600], [1725, 580], [1739, 560],
    [1753, 540], [1766, 520], [1779, 500], [1791, 480], [1801, 460], [1813, 434]];

// the scale from its cold corner to its hot one, and the far points of its straight ends
const LINE = [[1761, 648], [1790, 648.5], [1818, 641], [1838, 628], [1856, 608], [1868, 590], [1878, 572], [1893, 538], [1903, 511],
    [1909, 488], [1902, 467], [1893, 451], [1882, 436]];
const COLD_END = [1703, 621.5], HOT_END = [1827, 430];
// points of LINE: where the blue ends, the middle, where the red begins, the hot corner
const BLUE_TO = 2, MID = 6, RED_FROM = 9, HOT = 12;
// how far the pointer is turned from level at each of them (radians), from the cold corner on
const ANGLE = [[0, 0.385], [BLUE_TO, 0.335], [MID, 0.245], [RED_FROM, 0.16], [HOT, 0.11]];
const DEFAULTS = { cold: 20, blueTo: 70, midFrom: 90, midTo: 110, redFrom: 130, hot: 150 };
const GAP_C = 5;                        // the least between two of them (the middle may be a single temperature)

const WIDE = 5.8, EDGE = 12;              // the scale's width, and how far inside it the pointer's tip and the white edge are
const LONG = 90, THICK = 7.4;           // the pointer
const WHITE = [232, 237, 238], RED = [226, 40, 40], BLUE = [66, 148, 240], GREY = [172, 177, 182], ORANGE = [255, 98, 30], BLACK = [0, 0, 0];

const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const minus = (a, b) => [a[0] - b[0], a[1] - b[1]], len = (v) => Math.sqrt(v[0] * v[0] + v[1] * v[1]);
const go = (p, d, l) => [p[0] + d[0] * l, p[1] + d[1] * l];

/* ---------- the smooth line ---------- */
const SUB = 10;
function smooth(p) {
    const out = [];
    for (let i = 0; i < p.length - 1; i++) {
        const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
        for (let k = 0; k < SUB; k++) {
            const t = k / SUB, t2 = t * t, t3 = t2 * t;
            out.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3)));
        }
    }
    out.push(p[p.length - 1]);
    return out;
}
const PATH = smooth(LINE);
const LEN = [0];
for (let i = 1; i < PATH.length; i++) LEN.push(LEN[i - 1] + len(minus(PATH[i], PATH[i - 1])));
/** px along the scale of a point of LINE */
const along = (point) => LEN[point * SUB];
const END = along(HOT);

/** The place at `s` px along the scale: { p, n (unit, to the inside) } */
function at(s) {
    let i = 1;
    while (i < PATH.length - 1 && LEN[i] < s) i++;
    const a = PATH[i - 1], b = PATH[i], l = LEN[i] - LEN[i - 1], t = clamp((s - LEN[i - 1]) / l), d = minus(b, a);
    return { p: go(a, d, t), n: [d[1] / l, -d[0] / l] };
}
/** The part of the scale from s0 to s1, moved `to` px to the inside. */
function part(s0, s1, to) {
    const out = [], n = Math.max(1, Math.ceil((s1 - s0) / 3));
    for (let i = 0; i <= n; i++) { const q = at(s0 + (s1 - s0) * i / n); out.push(go(q.p, q.n, to || 0)); }
    return out;
}
/** The pointer at `s`: { tip, dir (unit, from the tip to the left) } */
function pointer(s) {
    let i = 1;
    while (i < ANGLE.length - 1 && along(ANGLE[i][0]) < s) i++;
    const a = ANGLE[i - 1], b = ANGLE[i], w = a[1] + (b[1] - a[1]) * clamp((s - along(a[0])) / (along(b[0]) - along(a[0])));
    const q = at(s);
    return { tip: go(q.p, q.n, EDGE), dir: [-Math.cos(w), -Math.sin(w)] };
}

/**
 * The scale from six temperatures (get(key), as in DEFAULTS), always rising: one set below the one before it counts as
 * a little above that one.
 */
function scaleOf(get) {
    const s = {};
    let last = -Infinity;
    Object.keys(DEFAULTS).forEach((k) => {
        const v = get(k), c = typeof v === 'number' && isFinite(v) ? v : DEFAULTS[k];
        last = s[k] = Math.max(c, last + (k === 'midTo' ? 0 : GAP_C));
    });
    return s;
}

/** px along the scale for a temperature, evenly between the scale's points; past the ends it stays there. */
function place(c, s) {
    const to = [[s.cold, 0], [s.blueTo, BLUE_TO], [s.midFrom, MID], [s.midTo, MID], [s.redFrom, RED_FROM], [s.hot, HOT]];
    if (!(c > to[0][0])) return 0;
    for (let i = 1; i < to.length; i++) {
        const a = to[i - 1], b = to[i];
        if (c === b[0]) return along(b[1]);              // exactly on it, not a rounding error past it
        if (c < b[0]) return along(a[1]) + (along(b[1]) - along(a[1])) * (c - a[0]) / (b[0] - a[0]);
    }
    return END;
}

/* ---------- drawing: straight-alpha RGBA, edges smoothed by their distance ---------- */
function over(px, i, col, a) {
    if (a <= 0) return;
    const under = px[i + 3] / 255, out = a + under * (1 - a);
    for (let k = 0; k < 3; k++) px[i + k] = Math.round((col[k] * a + px[i + k] * under * (1 - a)) / out);
    px[i + 3] = Math.round(out * 255);
}

/** px from the edge of a polygon: more than 0 inside. */
function inside(poly, x, y) {
    let d = Infinity, into = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[j], b = poly[i], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1;
        const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l), gx = x - a[0] - dx * t, gy = y - a[1] - dy * t;
        d = Math.min(d, gx * gx + gy * gy);
        if ((a[1] > y) !== (b[1] > y) && x < dx * (y - a[1]) / dy + a[0]) into = !into;
    }
    d = Math.sqrt(d);
    return into ? d : -d;
}
/** Every pixel of a polygon: fn(index, how much of it is covered, x, y) */
function cover(poly, fn) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    const x0 = Math.max(0, Math.floor(Math.min.apply(null, xs) - X) - 1), x1 = Math.min(W - 1, Math.ceil(Math.max.apply(null, xs) - X) + 1);
    const y0 = Math.max(0, Math.floor(Math.min.apply(null, ys) - Y) - 1), y1 = Math.min(H - 1, Math.ceil(Math.max.apply(null, ys) - Y) + 1);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const c = clamp(inside(poly, x + X + 0.5, y + Y + 0.5) + 0.5);
        if (c > 0) fn(y * W + x, c, x + X + 0.5, y + Y + 0.5);
    }
}
/** alpha(x, y): 0..1, optional */
function fill(px, poly, col, alpha) { cover(poly, (i, c, x, y) => over(px, i * 4, col, alpha ? c * alpha(x, y) : c)); }

/** A line as a polygon: sharp corners, straight ends. w: its width, or w(t), t 0..1 from its start to its end. */
function band(pts, w) {
    const n = pts.length - 1, a = [], b = [];
    for (let i = 0; i <= n; i++) {
        const d0 = i > 0 ? minus(pts[i], pts[i - 1]) : minus(pts[1], pts[0]), d1 = i < n ? minus(pts[i + 1], pts[i]) : d0;
        const l0 = len(d0), l1 = len(d1), m = [d0[1] / l0 + d1[1] / l1, -d0[0] / l0 - d1[0] / l1], ml = len(m);
        // the corner's point lies on both edges
        const half = (typeof w === 'function' ? w(i / n) : w) / 2 * Math.min(2, 2 / ml);
        a.push(go(pts[i], m, half / ml)); b.unshift(go(pts[i], m, -half / ml));
    }
    return a.concat(b);
}
/** 0 at `from`, 1 at `len` px from it: an end that fades in */
const fadeFrom = (from, l) => (x, y) => clamp(len([x - from[0], y - from[1]]) / l);

/** A car with a thermometer in it. */
function symbol(px, x, y) {
    const l = (pts, w) => fill(px, band(pts.map((p) => [x + p[0], y + p[1]]), w || 2.3), WHITE);
    const dot = (cx, cy, a) => cover([[x + cx - 7, y + cy - 7], [x + cx + 7, y + cy - 7], [x + cx + 7, y + cy + 7], [x + cx - 7, y + cy + 7]],
        (i, c, qx, qy) => over(px, i * 4, WHITE, clamp(a(len([qx - x - cx, qy - y - cy])))));
    const ring = (cx, cy, r) => { dot(cx, cy, (d) => 1.65 - Math.abs(d - r)); };
    l([[5, 21.5], [1.5, 20.5], [1.5, 15.5], [6, 12], [14, 10], [20, 6.2]]);                   // the nose, the bonnet, the windscreen
    l([[27, 4.6], [34, 5.4], [40, 9.6], [47.5, 11], [48.5, 19.5], [44, 21.5]]);              // the roof and the tail
    l([[14.5, 21.5], [19.5, 21.5]]); l([[27, 21.5], [34, 21.5]]);                            // the sill
    ring(9.8, 20.8, 3.7); ring(39, 20.8, 3.7);
    l([[23.3, 0.5], [23.3, 24]], 3);                                                         // the thermometer
    dot(23.3, 24.4, (d) => 3.3 - d);
    l([[25, 8.8], [30, 8.8]], 1.6); l([[25, 12.6], [30, 12.6]], 1.6); l([[25, 16.4], [30, 16.4]], 1.6);
}

/* ---------- what never changes, worked out once ---------- */
let still = null;
function once() {
    if (still) return still;
    const base = Buffer.alloc(W * H * 4), blue = along(BLUE_TO), mid = along(MID), red = along(RED_FROM);
    fill(base, BACKING, BLACK);
    // the scale: its ends grow from nothing
    fill(base, band([COLD_END].concat(part(0, blue - 1)), (t) => (t === 0 ? 1 : WIDE)), BLUE, fadeFrom(COLD_END, 30));
    fill(base, band(part(blue + 2, mid - 3.6), WIDE), WHITE);
    fill(base, band(part(mid + 3.6, red - 0.5), WIDE), WHITE);
    fill(base, band(part(red + 0.5, END).concat([HOT_END]), (t) => (t === 1 ? 1 : WIDE)), RED, fadeFrom(HOT_END, 26));
    // the marks
    const mark = (s, from, to, w, col) => { const q = at(s), d = pointer(s).dir; fill(base, band([go(q.p, d, from), go(q.p, d, to)], w), col); };
    const joint = at(blue - 2.6); fill(base, band([joint.p, go(joint.p, joint.n, 6.5)], 3.2), BLUE);
    mark(mid - 5.4, 0, 14, 3.6, WHITE); mark(mid + 5.4, 0, 14, 3.6, WHITE);
    mark(red - 2, 5, 17, 4, WHITE);
    symbol(base, 1858, 604);

    // for each pixel: the grey behind the pointer, the faint band above it, and the white edge
    const grey = new Float32Array(W * H), faint = new Float32Array(W * H), edge = new Float32Array(W * H);
    const cold = pointer(0), corner = cold.tip, far = go(corner, cold.dir, 54), cuts = [blue, mid, red].map(pointer);
    // above (more than 0) or below a pointer's line
    const side = (p, x, y) => (x - p.tip[0]) * -p.dir[1] + (y - p.tip[1]) * p.dir[0];
    const STEPS = 128, lines = []; for (let k = 0; k <= STEPS; k++) lines.push(pointer(END * k / STEPS));
    cover(BACKING, (i, c, x, y) => {
        // which pointer's line runs through this pixel, and how far from its tip it is
        let a = 0, b = STEPS;
        while (b - a > 1) { const m = (a + b) >> 1; if (side(lines[m], x, y) > 0) a = m; else b = m; }
        const reach = (q) => (x - q.tip[0]) * q.dir[0] + (y - q.tip[1]) * q.dir[1];
        const sa = side(lines[a], x, y), sb = side(lines[b], x, y), t = clamp(sa / (sa - sb || 1)), lo = END * (a + t) / STEPS;
        const depth = reach(lines[a]) * (1 - t) + reach(lines[b]) * t;
        const on = clamp(depth + 0.5) * clamp(side(cold, x, y) + 0.5);
        if (on <= 0) return;
        const rim = clamp((inside(BACKING, x, y) - 3) / 22), cut = cuts.reduce((v, q) => v * clamp(Math.abs(side(q, x, y)) - 0.2), 1);
        grey[i] = on * cut * rim * 0.66 * Math.pow(clamp(1 - depth / 112), 0.8);
        if (lo < END - 0.5) faint[i] = on * rim * 0.26 * Math.pow(clamp(1 - depth / 44), 1.3) * clamp((END - lo) / 40);
    });
    const fade = fadeFrom(far, 34);
    cover(band([far].concat(part(0, END, EDGE)), (t) => (t === 0 ? 1.4 : 4.4)), (i, c, x, y) => { edge[i] = c * fade(x, y); });
    still = { base, grey, faint, edge, side };
    return still;
}

/** The gauge, its pointer `pos` px along the scale (place(); null: none): W x H RGBA (straight alpha), its top left at X, Y. */
function draw(pos) {
    const S = once(), px = Buffer.from(S.base);
    if (typeof pos !== 'number') return px;
    const p = pointer(Math.max(0, Math.min(END, pos)));
    // (the pixel work is prepared in once(): the head unit's processor is slow, and this runs each time the pointer moves)
    for (let i = 0, y = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
        if (!S.grey[i] && !S.edge[i] && !S.faint[i]) continue;
        const above = clamp(S.side(p, x + X + 0.5, y + Y + 0.5) + 0.5);
        if (above > 0) over(px, i * 4, GREY, S.faint[i] * above);
        if (above < 1) { over(px, i * 4, GREY, S.grey[i] * (1 - above)); over(px, i * 4, WHITE, S.edge[i] * (1 - above)); }
    }
    // the bar: as long as there is room to the dial's rim, its far end fading
    let l = LONG;
    while (l > 20 && inside(BACKING, p.tip[0] + p.dir[0] * l, p.tip[1] + p.dir[1] * l) < 8) l -= 2;
    const a = go(p.tip, p.dir, -1), b = go(p.tip, p.dir, l), bar = (w) => band([a, b], w), fade = fadeFrom(b, 14);
    fill(px, bar(THICK + 3.4), BLACK, (x, y) => 0.75 * fade(x, y));
    fill(px, bar(THICK), ORANGE, fade);
    return px;
}

module.exports = { X, Y, W, H, BACKING, DEFAULTS, BLUE_TO, MID, RED_FROM, HOT, scaleOf, draw, place, along, inside };
