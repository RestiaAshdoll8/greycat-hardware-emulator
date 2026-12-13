/* Ideal pin voltages for the main bench. UART edges keep microsecond timing;
 * they are not sampled at the browser's animation-frame rate. */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.GreyCatEngine;
  const key = (board, pin) => board + ':' + pin;

  function net(wires, board, pin) {
    const seen = new Set([key(board, pin)]), pending = [...seen];
    while (pending.length) {
      const point = pending.pop();
      for (const wire of wires) {
        const a = key(wire.a.board, wire.a.pin), b = key(wire.b.board, wire.b.pin);
        const next = a === point ? b : b === point ? a : null;
        if (next && !seen.has(next)) { seen.add(next); pending.push(next); }
      }
    }
    return seen;
  }

  function readPin(context, probe, ground, time) {
    if (!probe) return { value: null, reason: 'Probe disconnected' };
    if (!ground) return { value: null, reason: 'Connect scope GND' };
    const signalNet = net(context.wires, probe.board, probe.pin);
    const referenceNet = net(context.wires, ground.board, 'GND');
    const drivers = [];
    let unreferenced = false;
    for (const point of signalNet) {
      const split = point.indexOf(':'), board = Number(point.slice(0, split)), pin = point.slice(split + 1);
      const badge = context.boards[board];
      if (!badge) continue;
      let value = null;
      if (pin === 'GND') value = 0;
      else if (badge.powered) {
        if (pin === '3V3') value = 1;
        else if (pin === 'GP4') {
          const tx = badge.tx;
          value = tx && time >= tx.at && time <= tx.at + tx.signal.duration
            // Absolute timestamps lose a few floating-point bits on subtraction.
            // A 1 ps tolerance keeps an edge on its intended side of the boundary.
            ? E.valueAt(tx.signal.edges, time - tx.at + .000001) : 1;
        } else if (pin === 'GP1') value = badge.eyes[0] > .5 ? 1 : 0;
        else if (pin === 'GP29') value = badge.eyes[1] > .5 ? 1 : 0;
        else if (['GP19', 'GP20', 'GP21'].includes(pin)) {
          const bit = { GP19: 1, GP20: 2, GP21: 4 }[pin];
          value = badge.raw & bit ? 0 : 1;
        }
        // Other exposed pins, including an unwired UART RX, are high impedance.
      }
      if (value !== null) {
        if (!referenceNet.has(key(board, 'GND'))) unreferenced = true;
        else drivers.push(value);
      }
    }
    // A shorted supply also makes the digital-voltage model indeterminate.
    if ([...referenceNet].some(p => p.endsWith(':3V3'))) return { value: null, reason: 'GND / 3.3V short' };
    if (unreferenced) return { value: null, reason: 'No common ground' };
    if (drivers.includes(0) && drivers.includes(1)) return { value: null, reason: 'Conflicting drivers' };
    if (!drivers.length) return { value: null, reason: 'Floating / undriven' };
    return { value: drivers[0], reason: drivers[0] ? 'HIGH · 3.3 V' : 'LOW · 0 V' };
  }

  function trace(context, probe, ground, times) {
    const edges = [];
    for (const time of [...new Set(times)].sort((a, b) => a - b)) {
      const value = readPin(context, probe, ground, time).value;
      if (!edges.length || edges[edges.length - 1].value !== value) edges.push({ time, value });
    }
    return edges;
  }

  const api = { net, readPin, trace };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GreyCatScopeEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
