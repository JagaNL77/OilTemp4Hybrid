'use strict';
/**
 * sport.js - is the engine or the gearbox in Sport?
 *
 *   engine    the driving mode (FES statusFESVehicleDynamicSwitchHMI): every Sport mode, Sport Plus, Sport Individual
 *             and XtraBoost
 *   gearbox   the programme the cluster shows by the gear (MDrive dataDisplayGearbox): S; and M when it came from S
 *             (a paddle pulled with the selector in S), not from D
 */
const FES = 'de.bmw.infotainment.drivingexcitement.FES', MDRIVE = 'de.bmw.infotainment.misc.MDrive';

// actualValueModeDrivingExperience as a number (names say it themselves)
const MODES = { 1: 'Sport', 2: 'Sport Plus', 3: 'Sport Individual', 4: 'Comfort', 5: 'Comfort Plus', 6: 'Comfort Individual', 7: 'Eco Pro',
    8: 'Eco Pro Plus', 9: 'Eco Pro Individual', 10: 'Adaptive', 15: 'Sport', 16: 'Sport Individual', 17: 'Hybrid', 18: 'Hybrid Eco Pro',
    19: 'Hybrid Comfort', 20: 'Electric', 21: 'Electric Individual', 23: 'Sport Plus', 28: 'XtraBoost' };
const NAMES = { SPORT_DYNAMIC: 1, SPORT_EXPERT: 2, SPORT_INDIVIDUAL: 3, COMFORT: 4, COMFORT_PLUS: 5, COMFORT_INDIVIDUAL: 6, ECO_PRO_EFFICIENT: 7,
    ECO_PRO_PLUS: 8, ECO_PRO_INDIVIDUAL: 9, ADAPTIVE: 10, PHEV_SPORT_STANDARD: 15, PHEV_SPORT_INDIVIDUAL: 16, PHEV_HYBRID_STANDARD: 17,
    PHEV_HYBRID_ECO: 18, PHEV_HYBRID_COMFORT: 19, PHEV_ELECTRIC_STANDARD: 20, PHEV_ELECTRIC_INDIVIDUAL: 21, PHEV_SPORT_PLUS: 23, BOOST: 28 };

/** A driving mode, name or number -> its name, or null when it isn't one (starting, switching off). */
function modeOf(raw) {
    if (raw === undefined || raw === null || raw === '') return null;
    const s = String(raw).toUpperCase(), n = /^\d+$/.test(s) ? Number(s) : NAMES[s];
    if (n !== undefined) return MODES[n] || null;
    // a name of another software level: by its words
    return /SPORT/.test(s) ? 'Sport' : /BOOST/.test(s) ? 'XtraBoost' : /ELECTRIC/.test(s) ? 'Electric' : /HYBRID/.test(s) ? 'Hybrid'
        : /ADAPTIV/.test(s) ? 'Adaptive' : /COMFORT/.test(s) ? 'Comfort' : /ECO/.test(s) ? 'Eco Pro' : null;
}
const isSport = (mode) => /^Sport|^XtraBoost/.test(mode || '');

/** displayProgramGearbox, name or number -> 'S' | 'M' | 'D', or null when it says nothing. */
function programOf(raw) {
    const s = String(raw).toUpperCase();
    return s === '1' || /^S_/.test(s) ? 'S' : s === '2' || /^M_/.test(s) ? 'M' : s === '0' || /^D/.test(s) ? 'D' : null;
}

class Sport {
    constructor({ signals, log, onChange }) {
        this.log = log; this.onChange = onChange;
        this.mode = null; this.program = null; this.gearSport = false; this.seen = {};
        const watch = (iface, h) => Promise.resolve(signals.watch(iface, '1', h, log)).catch((e) => log.warn(iface + ': ' + e));
        watch(FES, { statusFESVehicleDynamicSwitchHMI: (v) => this._mode(v && v.actualValueModeDrivingExperience) });
        watch(MDRIVE, { dataDisplayGearbox: (v) => this._program(v && v.displayProgramGearbox) });
    }

    // each raw value once in the log, to check them on a car
    _note(what, raw, is) {
        const k = what + raw;
        if (this.seen[k] || Object.keys(this.seen).length > 40) return;
        this.seen[k] = true;
        this.log.info(what + ' ' + JSON.stringify(raw) + ' -> ' + (is || 'none'));
    }

    _mode(raw) {
        const m = modeOf(raw);
        this._note('driving mode', raw, m);
        if (!m) return;                 // not a mode: the last one stays
        this.mode = m; this.onChange();
    }

    _program(raw) {
        const p = programOf(raw);
        this._note('gearbox programme', raw, p);
        if (p === 'S') this.gearSport = true;
        else if (p !== 'M') this.gearSport = false;
        this.program = p; this.onChange();
    }

    engine() { return isSport(this.mode); }
    gearbox() { return this.gearSport; }
    on() { return this.engine() || this.gearbox(); }
}

module.exports = { Sport, modeOf, isSport, programOf };
