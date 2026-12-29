'use strict';
/**
 * overlay.js - the gauge as a layer over the cluster's battery gauge. Hidden, BMW's own gauge is seen.
 */
const Gauge = require('./gauge');

const PANEL_W = 1920;
const MARGIN = 44;                      // room to move the picture left and up inside the layer
// The layer ends just over the electric range at the bottom: moving down cuts the picture off, never covers that text.
const RECT = { x: Gauge.X - MARGIN, y: Gauge.Y - MARGIN, w: PANEL_W - (Gauge.X - MARGIN), h: Gauge.H + MARGIN };

/** The layer's pixels: the gauge moved by dx, dy, cut off at the layer's edges. */
function compose(pos, dx, dy) {
    const src = Gauge.draw(pos), out = Buffer.alloc(RECT.w * RECT.h * 4);
    const ox = MARGIN + dx, oy = MARGIN + dy, sx = Math.max(0, -ox), n = Math.min(Gauge.W - sx, RECT.w - Math.max(0, ox));
    for (let y = 0; y < Gauge.H; y++) {
        const ty = y + oy;
        if (ty < 0 || ty >= RECT.h || n <= 0) continue;
        const from = (y * Gauge.W + sx) * 4;
        src.copy(out, (ty * RECT.w + Math.max(0, ox)) * 4, from, from + n * 4);
    }
    return out;
}

class Overlay {
    /** cr: a ClusterRender (not connected yet). */
    constructor(cr, log) {
        this.cr = cr; this.log = log;
        this.ref = 0; this.key = ''; this.visible = false; this.state = 'connecting';
        cr.on('ready', () => { this.state = 'connected'; log.info('connected to cluster-render, targets ' + cr.targets); });
        cr.on('disconnected', () => { this.state = 'connecting'; log.warn('cluster-render went away, reconnecting'); });
        cr.on('layer', (ref, state, reason) => {
            if (ref !== this.ref) return;
            this.state = state;
            if (reason) log.info('layer ' + state + ' (' + reason + ')');
        });
        cr.on('refused', (op, ref, reason) => { this.state = 'refused'; log.warn('refused ' + op + ': ' + reason); });
    }

    /** want: { pos (Gauge.place), dx, dy }, or null for nothing (BMW's gauge). Sends only what changed. */
    show(want) {
        if (!want) {
            if (this.visible) { this.cr.set(this.ref, { visible: false }); this.visible = false; }
            return;
        }
        // z 1: over the picture of an app that replaces the battery gauge itself (NKON Battery: 0)
        if (!this.ref) {
            this.ref = this.cr.image(Object.assign({ target: 'panel', klass: 'overlay', z: 1, visible: false }, RECT));
            if (!this.ref) { this.state = 'refused'; return; }
        }
        const key = [want.pos, want.dx, want.dy].join();
        // the new picture first, then shown: an old temperature never flashes up
        if (key !== this.key && this.cr.pixels(this.ref, null, compose(want.pos, want.dx, want.dy))) this.key = key;
        if (!this.visible) { this.cr.set(this.ref, { visible: true }); this.visible = true; }
    }
}

module.exports = { RECT, compose, Overlay };
