'use strict';
/**
 * engine.js - the engine oil's temperature, and whether the engine runs.
 *
 *   1. the car's own signals (CDS statusEngineTemperature, statusEngineSpeed2). A plug-in hybrid may send no oil
 *      temperature, and a stopped engine can leave a last value of its run-down (160 rpm) as the signal
 *   2. the engine unit (DME, 0x12), asked with read requests: BMW's identifiers, then the OBD-II values. The
 *      identifiers and scalings are those of idrive7-apps' Live Data and M Vitals
 *
 * A field that a car has but never fills can stand at 0 degrees C (raw 48 in the signal). So the signal counts only
 * once it has moved, and 0 C from any source only once that source has shown something else.
 *
 * Only reading: the kit's ReadOnlyDiag refuses anything else before it is sent. Nothing is asked unless active(), nor
 * with the ignition off (car state below 7), so the car can sleep.
 */
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const { DidReader } = require('./kit/dids');
const { watchCondition } = require('./kit/condition');
const mono = require('./mono');

const IFACE = 'de.bmw.infotainment.vehicle.CDS';
const DME = 0x12, T = 1500;
const OIL = [
    { did: '4402', bytes: 2, factor: 0.75, offset: -48, min: -40, max: 190, timeoutMs: T },      // after the filter
    { did: '5822', bytes: 1, factor: 1, offset: -60, min: -40, max: 190, timeoutMs: T },
    { did: '4425', bytes: 2, signed: true, factor: 0.1, min: -40, max: 190, timeoutMs: T },                   // in the sump
    { did: '4408', bytes: 2, signed: true, factor: 0.1, offset: -273.14, min: -40, max: 190, timeoutMs: T },  // before the filter
    { obd: '5C', bytes: 1, factor: 1, offset: -40, min: -39, max: 190, timeoutMs: T },
    { did: 'F45C', bytes: 1, factor: 1, offset: -40, min: -39, max: 190, timeoutMs: T },
];
const RPM = [
    { did: '4807', bytes: 2, signed: true, factor: 0.5, min: 0, max: 9000, timeoutMs: T },
    { obd: '0C', bytes: 2, factor: 0.25, min: 0, max: 9000, timeoutMs: T },
];
const RUNNING_RPM = 400;                // no engine runs below this
const LINGER_MS = 3000;                 // still "running" this long after it stopped: no flicker
const SIGNAL_RPM_MS = 5000, READ_RPM_MS = 12000;    // how long an engine speed counts
const SIGNAL_OIL_MS = 60000, READ_OIL_MS = 60000;   // how long a temperature counts: then "no data", never an old one
const SURVEY_MS = 2000;                 // the page with every source asked for them this long ago at most
const TICK_MS = 1000, READ_MS = 5000, RETRY_MS = 60000, MISSES = 5;

const num = (v) => typeof v === 'number' && isFinite(v);

class Engine {
    /** active(): are the values needed now? onChange(): one may have changed. link, now: for tests. */
    constructor({ signals, log, active, onChange, link, now }) {
        this.log = log; this.active = active; this.onChange = onChange; this.now = now || mono;
        this.link = link || new ReadOnlyDiag(signals, log);
        this.rd = new DidReader(this.link, { ecu: DME });
        const src = () => ({ v: null, at: -Infinity });
        this.oilSig = src(); this.oilRead = src(); this.rpmSig = src(); this.rpmRead = src();
        this.raw = { oil: null, coolant: null };        // the signal's own numbers, for the page
        this.oilFirst = null; this.oilMoved = false;    // has the oil signal shown two different temperatures?
        this.alive = {};                // a source that has shown something other than 0 C
        this.used = null; this.surveyAt = -Infinity;
        this.sawRunning = false;        // the engine speed signal has shown a running engine: it can be trusted
        this.ranAt = -Infinity;
        this.jobs = { oil: { at: -Infinity, misses: 0 }, rpm: { at: -Infinity, misses: 0 } };
        this.state = undefined; this.busy = false; this.why = 'waiting'; this.said = '';

        Promise.resolve(signals.watch(IFACE, '1', {
            statusEngineSpeed2: (v) => this._rpm(v && v.actualValueRPMEngineCrankshaft),
            statusEngineTemperature: (v) => {
                if (!v) return;
                this.raw = { oil: v.temperatureEngineOilDrive, coolant: v.temperatureEngineDrive };
                this._oil(v.temperatureEngineOilDrive);
            },
        }, log)).catch((e) => log.warn('engine signals: ' + e));
        Promise.resolve(watchCondition(signals, log, (n) => { this.state = n; })).catch(() => {});
        Promise.resolve(this.link.init()).catch((e) => log.warn('engine unit: ' + e));
        this.timer = setInterval(() => this.tick(), TICK_MS);
        if (this.timer.unref) this.timer.unref();
    }

    _rpm(raw) {
        if (!num(raw) || raw < 0 || raw >= 65535) return;
        this.rpmSig = { v: raw * 0.25, at: this.now() };
        if (this.rpmSig.v >= RUNNING_RPM) this.sawRunning = true;
        this._run(this.rpmSig.v);
    }
    _oil(raw) {
        // 255 = no value, and raw 0..7 (-48..-41 C) is a field that is not filled
        if (!num(raw) || raw < 8 || raw >= 255) return;
        if (raw === 48 && !this.oilMoved) return;       // 0 C: most likely not filled
        if (this.oilFirst === null) this.oilFirst = raw;
        if (raw !== this.oilFirst) this.oilMoved = true;
        if (!this.oilMoved) return;
        this.oilSig = { v: raw - 48, at: this.now() };
        this.onChange();
    }
    _run(rpm) { if (rpm >= RUNNING_RPM) this.ranAt = this.now(); this.onChange(); }
    _fresh(s, ms) { return s.v !== null && this.now() - s.at < ms ? s.v : null; }

    /** { c (whole degrees C, or null), from, why } */
    oil() {
        const s = this._fresh(this.oilSig, SIGNAL_OIL_MS), r = this._fresh(this.oilRead, READ_OIL_MS);
        if (s !== null) return { c: Math.round(s), from: 'signal', why: '' };
        if (r !== null) return { c: Math.round(r), from: 'engine unit', why: '' };
        return { c: null, from: '', why: this.why };
    }

    /** Does the engine run? true, false, or null while that is not known. */
    running() {
        const s = this._fresh(this.rpmSig, SIGNAL_RPM_MS), r = this._fresh(this.rpmRead, READ_RPM_MS);
        if (s >= RUNNING_RPM || (!this.sawRunning && r >= RUNNING_RPM)) return true;
        if (this.now() - this.ranAt < LINGER_MS) return true;
        return this.rpmSig.v !== null || r !== null ? false : null;
    }

    _say() {
        const o = this.oil(), kind = o.from || o.why;
        if (kind !== this.said) { this.said = kind; this.log.info(o.c !== null ? 'oil temperature from the ' + o.from + ': ' + o.c + ' C' : 'no oil temperature: ' + o.why); }
    }

    _whyNot(c) { const r = this.rd.raws[this.rd.key(c)] || {}; return r.ok ? 'stands at 0' : r.why || '?'; }

    _due(name) { const j = this.jobs[name]; return this.now() - j.at >= (j.misses >= MISSES ? RETRY_MS : READ_MS); }

    async _read(name, list) {
        const j = this.jobs[name]; j.at = this.now();
        this.link.wake(DME);
        const v = await this.rd.value(name, list);
        j.misses = v === null ? j.misses + 1 : 0;
        return v;
    }

    /** The oil's temperature from the first source that has one, the one that worked last before the others. */
    async _readOil(all) {
        const j = this.jobs.oil; j.at = this.now();
        this.link.wake(DME);
        const order = OIL.slice().sort((a, b) => (b === this.used) - (a === this.used));
        let found = null;
        for (const c of order) {
            const v = await this.rd.read(c), key = this.rd.key(c);
            if (v !== null && Math.round(v) !== 0) this.alive[key] = true;
            // (0 C: see the top of this file)
            if (v !== null && found === null && (Math.round(v) !== 0 || this.alive[key])) { found = v; this.used = c; }
            if (found !== null && !all) break;
        }
        j.misses = found === null ? j.misses + 1 : 0;
        return found;
    }

    /** Called while the page with every source shows: all of them are then read. */
    survey() { this.surveyAt = this.now(); }
    /** Every source as it is: [{ name, c (or null), raw, used }] */
    sources() {
        const o = this.oil(), sig = (raw) => ({ c: num(raw) && raw >= 8 && raw < 255 ? raw - 48 : null, raw: num(raw) ? 'raw ' + raw : 'nothing sent' });
        const s = sig(this.raw.oil), out = [
            Object.assign({ name: 'Signal, oil', used: o.from === 'signal' }, s, s.c !== null && !this.oilMoved ? { raw: s.raw + ', not moved yet' } : {}),
            Object.assign({ name: 'Signal, coolant', used: false }, sig(this.raw.coolant)),
        ];
        OIL.forEach((c) => {
            const r = this.rd.raws[this.rd.key(c)];
            out.push({ name: 'Engine unit, ' + DidReader.label(c), c: r && r.ok ? r.value : null, used: o.from === 'engine unit' && c === this.used,
                raw: !r ? 'not asked yet' : [r.why, r.bytes].filter(Boolean).join('   ') || 'asking' });
        });
        return out;
    }

    async tick() {
        if (this.busy || !this.active()) return;
        if (this.state !== undefined && this.state < 7) { this.why = 'ignition off'; this._say(); return; }
        const all = this.now() - this.surveyAt < SURVEY_MS;
        const needOil = all ? this.now() - this.jobs.oil.at >= READ_MS : this._fresh(this.oilSig, SIGNAL_OIL_MS) === null && this._due('oil');
        // the speed is asked only until the signal has shown that it works
        const needRpm = !this.sawRunning && this._due('rpm');
        if (!needOil && !needRpm) return;
        if (!this.link.ready || !this.link.available) { this.why = 'no diagnostic link'; this._say(); return; }
        this.busy = true;
        try {
            if (needOil) {
                const v = await this._readOil(all);
                if (v !== null) this.oilRead = { v, at: this.now() };
                else this.why = OIL.map((c) => DidReader.label(c) + ' ' + this._whyNot(c)).join(', ');
            }
            if (needRpm) {
                const v = await this._read('rpm', RPM);
                if (v !== null) { this.rpmRead = { v, at: this.now() }; if (v >= RUNNING_RPM) this.ranAt = this.now(); }
            }
        } catch (e) { this.why = String(e && e.message || e); } finally { this.busy = false; }
        this._say();
        this.onChange();
    }
}

module.exports = { Engine, OIL, RPM };
