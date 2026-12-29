'use strict';
/**
 * gauge.js - the oil temperature gauge as RGBA pixels, in cluster pixels (1920 x 720).
 *
 * In the manner of the temperature gauge at this place in BMW's petrol and diesel cars: a curved scale, blue at the
 * cold end and red at the hot one, with a red pointer. Drawn here from lines, no picture of BMW's is used. The scale
 * has no figures; a scale (scaleOf) says which temperature is where. The pointer rests in the middle for a whole range
 * of temperatures, so that it doesn't wander up and down while the oil is simply warm.
 */
// The area drawn, and the black backing that hides the battery gauge: measured from a photo of a plug-in hybrid's
// cluster. The slanted side runs 4 px off the power dial's rim; the range starts at y 664.
const X = 1684, Y = 414, W = 236, H = 246;
const BACKING = [[1822, 418], [1918, 418], [1918, 658], [1692, 658], [1692, 622], [1708, 600], [1725, 580], [1739, 560],
    [1753, 540], [1766, 520], [1779, 500], [1791, 480], [1801, 460], [1813, 434]];

// the scale's line from the cold to the hot end
const LINE = [[1722, 621], [1742, 637], [1764, 648], [1790, 649], [1816, 643], [1838, 628], [1858, 604], [1876, 576], [1890, 548], [1901, 516],
    [1908, 484], [1904, 458], [1894, 440], [1880, 431], [1858, 430]];
const FOCUS = [1762, 540];              // where the pointer comes from
// points of LINE: where the blue ends, the middle, where the red begins, the hot end
const BLUE_TO = 4, MID = 7, RED_FROM = 10, HOT = 14;
const DEFAULTS = { cold: 20, blueTo: 70, midFrom: 90, midTo: 110, redFrom: 130, hot: 150 };
const GAP_C = 5;                        // the least between two of them (the middle may be a single temperature)
const WHITE = [214, 218, 224], RED = [255, 38, 22], BLUE = [30, 120, 255], GREY = [150, 156, 166];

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
for (let i = 1; i < PATH.length; i++) LEN.push(LEN[i - 1] + Math.hypot(PATH[i][0] - PATH[i - 1][0], PATH[i][1] - PATH[i - 1][1]));
const along = (point) => LEN[point * SUB];

/** The place at `s` px along the line: { p, n (unit, to the inside) } */
function at(s) {
    let i = 1;
    while (i < PATH.length - 1 && LEN[i] < s) i++;
    const a = PATH[i - 1], b = PATH[i], l = LEN[i] - LEN[i - 1], t = Math.max(0, Math.min(1, (s - LEN[i - 1]) / l));
    const dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l;
    return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], n: [dy, -dx] };
}
/** The part of the line from s0 to s1, moved `inside` px to the inside: points for stroke(). */
function part(s0, s1, inside) {
    const out = [], n = Math.max(1, Math.ceil((s1 - s0) / 4));
    for (let i = 0; i <= n; i++) { const q = at(s0 + (s1 - s0) * i / n); out.push([q.p[0] + q.n[0] * (inside || 0), q.p[1] + q.n[1] * (inside || 0)]); }
    return out;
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

/** px along the line for a temperature, evenly between the scale's points; past the ends it stays there. */
function place(c, s) {
    const at = [[s.cold, 0], [s.blueTo, BLUE_TO], [s.midFrom, MID], [s.midTo, MID], [s.redFrom, RED_FROM], [s.hot, HOT]];
    if (!(c > at[0][0])) return 0;
    for (let i = 1; i < at.length; i++) {
        const a = at[i - 1], b = at[i];
        if (c <= b[0]) return along(a[1]) + (along(b[1]) - along(a[1])) * (c - a[0]) / (b[0] - a[0] || 1);
    }
    return along(HOT);
}

/* ---------- drawing: straight-alpha RGBA, edges smoothed by their distance ---------- */
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function over(px, i, col, a) {
    if (a <= 0) return;
    const under = px[i + 3] / 255, out = a + under * (1 - a);
    for (let k = 0; k < 3; k++) px[i + k] = Math.round((col[k] * a + px[i + k] * under * (1 - a)) / out);
    px[i + 3] = Math.round(out * 255);
}

/** A line through pts; w: its width; alpha(t): 0..1 from its start to its end. */
function stroke(px, pts, w, col, alpha) {
    const mask = new Float32Array(W * H), last = pts.length - 1;
    for (let i = 0; i < last; i++) {
        const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, r = w / 2 + 1;
        const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r - X)), x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0]) + r - X));
        const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r - Y)), y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1]) + r - Y));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const qx = x + X + 0.5 - a[0], qy = y + Y + 0.5 - a[1], t = clamp((qx * dx + qy * dy) / l2);
            const gx = qx - dx * t, gy = qy - dy * t, d = Math.sqrt(gx * gx + gy * gy), v = clamp(w / 2 + 0.5 - d) * (alpha ? alpha((i + t) / last) : 1);
            if (v > mask[y * W + x]) mask[y * W + x] = v;
        }
    }
    for (let i = 0; i < W * H; i++) if (mask[i]) over(px, i * 4, col, mask[i]);
}

/** px from the edge of a polygon: more than 0 inside. */
function inside(poly, x, y) {
    let d = Infinity, into = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[j], b = poly[i], dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy));
        d = Math.min(d, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t));
        if ((a[1] > y) !== (b[1] > y) && x < dx * (y - a[1]) / dy + a[0]) into = !into;
    }
    return into ? d : -d;
}
function fill(px, poly, col) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) over(px, (y * W + x) * 4, col, clamp(inside(poly, x + X + 0.5, y + Y + 0.5) + 0.5));
}

/** An oil can with a drop, and the thermometer over it. */
function symbol(px, x, y) {
    const l = (pts, w) => stroke(px, pts.map((p) => [x + p[0], y + p[1]]), w || 2, WHITE);
    l([[9, 14], [27, 14], [34, 18], [44, 11], [46, 13], [33, 28], [9, 28], [9, 14]]);     // the can and its spout
    l([[9, 17], [3, 14], [1, 18], [9, 23]]);                                               // the handle
    l([[18, 14], [18, 1]], 2.4);                                                           // the thermometer
    l([[18, 2], [23, 2]], 1.6); l([[18, 6], [23, 6]], 1.6); l([[18, 10], [23, 10]], 1.6);
    l([[46, 20], [46, 22]], 3.4);                                                          // the drop
}

/* What never changes, drawn once. */
let still = null;
function scale() {
    if (still) return still;
    const px = Buffer.alloc(W * H * 4), end = LEN[LEN.length - 1], gap = 4;
    fill(px, BACKING, [0, 0, 0]);
    stroke(px, part(0, along(BLUE_TO)), 4, BLUE, (t) => clamp(t * 3));
    stroke(px, part(along(BLUE_TO) + gap, along(MID) - gap), 3.2, WHITE);
    stroke(px, part(along(MID) + gap, along(RED_FROM)), 3.2, WHITE);
    stroke(px, part(along(RED_FROM) + 1, end), 3.2, RED, (t) => clamp((1 - t) * 3));
    [along(MID) - gap, along(MID) + gap, along(RED_FROM)].forEach((s) => { const q = at(s); stroke(px, [q.p, [q.p[0] + q.n[0] * 9, q.p[1] + q.n[1] * 9]], 2.2, WHITE); });
    symbol(px, 1866, 610);
    still = px;
    return px;
}

/* How far each pixel may take the trail: 0 at the backing's edge, 1 from 16 px inside it. */
let rimRoom = null;
function room() {
    if (rimRoom) return rimRoom;
    rimRoom = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rimRoom[y * W + x] = clamp(inside(BACKING, x + X + 0.5, y + Y + 0.5) / 16);
    return rimRoom;
}

/** The gauge, its pointer `pos` px along the line (place(); null: none): W x H RGBA (straight alpha), its top left at X, Y. */
function draw(pos) {
    const px = Buffer.from(scale());
    if (typeof pos !== 'number') return px;
    const s = Math.max(pos, 1), tip = at(s), IN = 9;
    // the grey trail from the cold end up to the pointer: strongest at the line, gone 70 px inside it
    const dir = [FOCUS[0] - tip.p[0], FOCUS[1] - tip.p[1]], dl = Math.hypot(dir[0], dir[1]);
    dir[0] /= dl; dir[1] /= dl;
    if (s > 8) {
        const edge = part(0, s, IN);
        const DEEP = 70;
        // (squared distances and plain arrays: the head unit's processor is slow, and this runs each time the pointer moves)
        const n = edge.length - 1, ax = new Float64Array(n), ay = new Float64Array(n), ex = new Float64Array(n), ey = new Float64Array(n), el = new Float64Array(n);
        for (let i = 0; i < n; i++) { ax[i] = edge[i][0]; ay[i] = edge[i][1]; ex[i] = edge[i + 1][0] - ax[i]; ey[i] = edge[i + 1][1] - ay[i]; el[i] = ex[i] * ex[i] + ey[i] * ey[i]; }
        const rim = room();
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const free = rim[y * W + x];
            if (free <= 0) continue;
            const qx = x + X + 0.5, qy = y + Y + 0.5;
            // only the cold side of the pointer, and nothing right at the dial's rim
            const cold = clamp(0.5 + (qx - tip.p[0]) * dir[1] - (qy - tip.p[1]) * dir[0]);
            if (cold <= 0) continue;
            let best = DEEP * DEEP, side = 1;
            for (let i = 0; i < n; i++) {
                const px0 = qx - ax[i], py0 = qy - ay[i];
                let t = (px0 * ex[i] + py0 * ey[i]) / el[i];
                t = t < 0 ? 0 : t > 1 ? 1 : t;
                const gx = px0 - ex[i] * t, gy = py0 - ey[i] * t, d = gx * gx + gy * gy;
                if (d < best) { best = d; side = ex[i] * py0 - ey[i] * px0; }
            }
            if (side > 0) continue;
            over(px, (y * W + x) * 4, GREY, 0.42 * Math.pow(1 - Math.sqrt(best) / DEEP, 1.4) * cold * free);
        }
        stroke(px, edge, 2.6, WHITE, (t) => clamp(t * 4));
    }
    // the pointer: bright at the line, fading out inside
    const from = 3, to = Math.min(82, dl - 4), pts = [];
    for (let i = 0; i <= 12; i++) { const d = from + (to - from) * i / 12; pts.push([tip.p[0] + dir[0] * d, tip.p[1] + dir[1] * d]); }
    stroke(px, pts, 9, RED, (t) => 0.22 * (1 - t));
    stroke(px, pts, 5, RED, (t) => clamp((1 - t) * 1.6));
    return px;
}

module.exports = { X, Y, W, H, BACKING, DEFAULTS, MID, scaleOf, draw, place, along, inside };
