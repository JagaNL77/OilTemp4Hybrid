'use strict';
/**
 * units.js - degrees C or F: as the car's own displays, or as chosen in the settings.
 *
 * The app reckons in C everywhere; only what is shown is converted. The unit in use is kept in the hidden setting
 * unitNow, which the settings' own temperatures are shown by (app.json "unitBy"), and is remembered until the car
 * has said its unit again.
 */
const IFACE = 'de.bmw.infotainment.vehicle.Vehicle';

/** unitOfMeasurementTemperature, name or number -> 'c' | 'f', or null when it says neither. */
function unitOf(raw) {
    const s = String(raw).toUpperCase();
    return s === '1' || s === 'C' || /CELSIUS/.test(s) ? 'c' : s === '2' || s === 'F' || /FAHRENHEIT/.test(s) ? 'f' : null;
}

class Units {
    constructor({ signals, settings, log }) {
        this.settings = settings; this.car = null;
        Promise.resolve(signals.watch(IFACE, '1', { statusNewCurrentUnitsStatusExt: (v) => {
            const raw = v && v.unitOfMeasurementTemperature, u = unitOf(raw);
            if (!u || u === this.car) return;
            this.car = u;
            log.info('the car shows temperatures in ' + JSON.stringify(raw) + ' -> ' + u);
            this.apply();
        } }, log)).catch((e) => log.warn('units: ' + e));
        this.apply();
    }

    /** After a change of the setting or of the car's unit. */
    apply() {
        const chosen = this.settings.get('unit'), u = chosen === 'c' || chosen === 'f' ? chosen : this.car;
        if (u && u !== this.settings.get('unitNow')) this.settings.set('unitNow', u);
    }

    get f() { return this.settings.get('unitNow') === 'f'; }
    get name() { return this.f ? '°F' : '°C'; }
    /** degrees C as the whole number to show */
    show(c) { return Math.round(this.f ? c * 1.8 + 32 : c); }
}

module.exports = { Units, unitOf };
