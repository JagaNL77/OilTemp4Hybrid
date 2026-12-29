'use strict';
/**
 * OilTemp4Hybrid - an engine oil temperature gauge over the battery gauge on a plug-in hybrid's cluster.
 *
 * When it shows is a setting: always, while the engine runs, in Sport, in turns with the battery, or never (when.js).
 * Only reads from the car (engine.js, sport.js) and writes nothing to it. The cluster-render tool (MGU Store) draws
 * the picture. Runs without its screen too (app.json autostart). Pressing the temperature on the screen tries others.
 */
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const { withAlpha } = require('./kit/canvas');
const { makePicture } = require('./kit/record');
const { ClusterRender } = require('./cluster_render_client');
const Gauge = require('./gauge');
const { Engine } = require('./engine');
const { Sport } = require('./sport');
const { Units } = require('./units');
const { Overlay } = require('./overlay');
const { show, oilsTurn } = require('./when');
const mono = require('./mono');

const TEST_MS = 3000;                   // a test value goes back to the car's this long after the last press

async function background({ settings, signals, log, onPanic }) {
    const overlay = new Overlay(new ClusterRender('oiltemp4hybrid'), log);
    let test = null, testTimer = null, stopped = false, pageAt = -Infinity, turnFrom = null;

    const mode = () => settings.get('show');
    // the car is asked only for the cluster, or while the app's page shows
    const active = () => !stopped && (mode() !== 'never' || mono() - pageAt < 2000);
    const engine = new Engine({ signals, log, active, onChange: () => update() });
    const sport = new Sport({ signals, log, onChange: () => update() });
    const scale = () => Gauge.scaleOf((k) => settings.get(k));
    // test temperatures: in the blue, at its end, the middle, where the red begins, the hot end
    const tests = () => { const s = scale(); return [(s.cold + s.blueTo) / 2, s.blueTo, (s.midFrom + s.midTo) / 2, s.redFrom, s.hot].map(Math.round); };
    const units = new Units({ signals, settings, log });
    const temp = () => (test !== null ? tests()[test] : engine.oil().c);
    // where the pointer goes, to half a pixel; with no temperature at the bottom, or none
    const pos = () => { const c = temp(); return c !== null ? Math.round(Gauge.place(c, scale()) * 2) / 2 : settings.get('noData') ? 0 : null; };

    /** { on, why }: what the cluster should show now */
    const wanted = () => {
        if (stopped) return { on: false, why: 'Stopped' };
        if (test !== null && mode() !== 'never') return { on: true, why: '' };
        const oil = engine.oil().c !== null, noData = !!settings.get('noData');
        // the turns begin with the oil, once there is something to show
        if (mode() !== 'alternate' || !(oil || noData)) turnFrom = null;
        else if (turnFrom === null) turnFrom = mono();
        return show({ mode: mode(), oil, noData, running: engine.running(), sport: sport.on(),
            turn: turnFrom !== null && oilsTurn(mono() - turnFrom, settings.get('seconds')) });
    };
    const update = () => overlay.show(wanted().on ? { pos: pos(), dx: settings.get('dx'), dy: settings.get('dy') } : null);

    if (onPanic) onPanic((on) => { stopped = on; update(); });
    settings.onChange((key) => { if (key === 'unit') units.apply(); if (key === 'show' || key === 'seconds') turnFrom = null; update(); });
    // the turns, and values getting too old, come with no event
    const timer = setInterval(update, 250);
    if (timer.unref) timer.unref();
    overlay.cr.connect();

    return {
        overlay, engine, sport, units, temp, pos, scale, wanted,
        testing: () => test !== null,
        page() { pageAt = mono(); },
        nextTest() {
            test = test === null ? 0 : (test + 1) % 5;
            if (testTimer) clearTimeout(testTimer);
            testTimer = setTimeout(() => { test = null; testTimer = null; update(); }, TEST_MS);
            update();
        },
    };
}

mgu.run({
    background,
    async start(ctx) {
        const b = ctx.background || await background(ctx);
        const next = () => b.nextTest();
        // The value on the page is the button; the bar's own is only for a head unit without the GPU renderer
        ctx.ui.onClick('BTN_TEST', next);
        ctx.hideButton('BTN_TEST');

        // the page's pointer in steps of 12 px, so that few pictures are kept (the middle exactly in the middle)
        const pics = {}, mid = Gauge.along(Gauge.MID);
        const pic = (pos) => {
            const k = pos === null ? null : Math.max(0, mid + Math.round((pos - mid) / 12) * 12);
            if (!pics[k]) pics[k] = makePicture(Gauge.W, Gauge.H, () => premultiplied(Gauge.draw(k)));
            return pics[k];
        };
        const TABS = ['Oil temperature', 'Sources'];
        let page = 0;
        const BOX = { x: 40, y: 60, w: 480, h: 440 };

        /* Every source of the temperature and what it says, to see which one is right on this car. */
        const drawSources = (cv, t) => {
            const u = b.units;
            b.engine.survey();
            b.engine.sources().forEach((s, i) => {
                const y = 104 + i * 52;
                cv.text(s.name, 60, y, 24, s.used ? t.text : t.dim, { font: s.used ? 'bold' : 'label' });
                cv.text(s.c === null ? '--' : u.show(s.c) + ' ' + u.name, 560, y, 28, t.text, { font: 'bold', align: 'right' });
                cv.text(s.raw + (s.used ? '   (used)' : ''), 600, y, 22, t.dim);
            });
        };

        const render = () => {
            const t = ctx.theme(), cv = ctx.canvas(1600, 520).clear(t.bg);
            G.frame(cv, t, TABS, page, [b.testing() && { text: 'TEST' }]);
            b.page();
            if (page === 1) { drawSources(cv, t); return ctx.ui.image('MAIN_GFX', cv); }
            const c = b.temp(), oil = b.engine.oil(), run = b.engine.running(), w = b.wanted(), cr = b.overlay.cr, u = b.units;

            const box = G.panel(cv, t, BOX.x, BOX.y, BOX.w, BOX.h) || BOX;   // (taller where the screen has room)
            const s = Math.min((box.w - 60) / Gauge.W, (box.h - 40) / Gauge.H), pw = Gauge.W * s, ph = Gauge.H * s;
            const x = box.x + (box.w - pw) / 2, y = box.y + (box.h - ph) / 2;
            cv.roundRect(box.x + 14, box.y + 14, box.w - 28, box.h - 28, 8, '#000000');
            const pos = b.pos();
            if (pos === null) cv.alpha(0.4);
            cv.picture(pic(pos), x, y, pw, ph);
            cv.alpha(1);

            const row = (yy, name, value, note) => {
                cv.text(name, 580, yy, 24, t.dim);
                const n = cv.text(value, 900, yy, 28, t.text, { font: 'bold' });
                if (note) cv.text(note, 900 + n + 20, yy, 20, t.dim);
            };
            cv.text('Oil temperature', 580, 118, 24, t.dim);
            cv.roundRect(884, 84, 130, 48, 8, withAlpha(t.text, 0.1));
            cv.text(c === null ? '--' : u.show(c) + ' ' + u.name, 949, 118, 28, b.testing() ? t.warn : t.text, { font: 'bold', align: 'center' });
            if (cv.target && cv.own) cv.target(884, 84, 130, 48, next, 'temp', 8);
            // where it comes from, or why there is none
            cv.text(b.testing() ? 'test' : oil.c === null ? 'no data: ' + oil.why : 'from the ' + oil.from, 1034, 118, 20, t.dim);

            row(179, 'Engine', run === null ? 'Not known' : run ? 'Running' : 'Off');
            row(240, 'Driving mode', b.sport.mode || 'Not known', b.sport.engine() ? 'counts as Sport' : '');
            row(301, 'Gearbox', b.sport.program || 'Not known', b.sport.gearbox() ? 'counts as Sport' : '');
            row(362, 'Shows', ctx.settings.display('show'), ctx.settings.get('show') === 'alternate' ? 'every ' + ctx.settings.get('seconds') + ' s' : '');
            row(423, 'Cluster now', !w.on ? w.why : !cr.ready ? 'Waiting for the renderer' : c === null ? 'Oil gauge, no temperature' : 'Oil gauge',
                cr.ready ? '' : 'install Cluster renderer from the MGU Store');
            const sc = b.scale();
            row(484, 'Scale', u.show(sc.midFrom) + ' to ' + u.show(sc.midTo) + ' ' + u.name + ' in the middle',
                'blue ' + u.show(sc.cold) + ' to ' + u.show(sc.blueTo) + ', red ' + u.show(sc.redFrom) + ' to ' + u.show(sc.hot));
            return ctx.ui.image('MAIN_GFX', cv);
        };
        ctx.loop('MAIN', 10, render);
        const go = (i) => { page = (i + TABS.length) % TABS.length; return render(); };
        ctx.ui.onClick('BTN_PAGE', () => go(page + 1));
        if (ctx.onTab) ctx.onTab((i) => i !== page && go(i));
    },
});

/** makePicture wants its pixels multiplied by their alpha. */
function premultiplied(px) {
    for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) px[i + k] = Math.round(px[i + k] * px[i + 3] / 255);
    return px;
}
