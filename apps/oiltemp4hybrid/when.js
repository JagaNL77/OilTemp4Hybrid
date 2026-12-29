'use strict';
/**
 * when.js - does the oil gauge show on the cluster now?  Anything unknown leaves BMW's battery gauge,
 * but for a missing temperature with `noData` on: then the gauge shows whenever it otherwise would, its pointer at the bottom.
 *
 *   show(o) -> { on, why }     o: { mode, oil (known?), noData, running (true / false / null), sport, turn }
 */
function show(o) {
    if (o.mode === 'never') return { on: false, why: 'Off (see Settings)' };
    if (!o.oil && !o.noData) return { on: false, why: 'Battery, no oil temperature' };
    switch (o.mode) {
    case 'always': return { on: true, why: '' };
    case 'engine': return o.running ? { on: true, why: '' } : { on: false, why: o.running === null ? 'Battery, engine state not known' : 'Battery, engine off' };
    case 'sport': return o.sport ? { on: true, why: '' } : { on: false, why: 'Battery, not in Sport' };
    case 'alternate': return o.turn ? { on: true, why: '' } : { on: false, why: 'Battery, its turn' };
    default: return { on: false, why: 'Off (see Settings)' };
    }
}

/** Alternating: is it the oil's turn, `since` ms after its first turn began? */
const oilsTurn = (since, seconds) => Math.floor(Math.max(0, since) / (Math.max(1, seconds) * 1000)) % 2 === 0;

module.exports = { show, oilsTurn };
