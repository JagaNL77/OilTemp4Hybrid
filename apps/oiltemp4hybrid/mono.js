'use strict';
/** Milliseconds that only go forward: the head unit sets its clock after the start, which would upset ages and turns. */
module.exports = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
