/* GreyCat teaching model. Pure logic shared by the page and its tests.
 * This does not execute RP2350 instructions or model analogue circuitry. */
(function (root) {
  'use strict';
  const PROFILES = [
    { baud: 9600, data: 8, parity: 'N', stop: 1, message: 'A' },
    { baud: 38400, data: 7, parity: 'E', stop: 1, message: 'MEOW\r\n' },
    { baud: 115200, data: 8, parity: 'O', stop: 2, message: 'Now_I_Know_My_UART\r\n' }
  ];
  function parityBit(value, bits, type) {
    let ones = 0;
    for (let i = 0; i < bits; i++) ones += (value >> i) & 1;
    return type === 'E' ? ones % 2 : 1 - ones % 2;
  }
  function frame(value, config) {
    const cells = [{ label: 'start', value: 0 }];
    for (let i = 0; i < config.data; i++) cells.push({ label: 'd' + i, value: (value >> i) & 1 });
    if (config.parity !== 'N') cells.push({ label: 'parity', value: parityBit(value, config.data, config.parity) });
    for (let i = 0; i < config.stop; i++) cells.push({ label: 'stop ' + (i + 1), value: 1 });
    return cells;
  }
  function waveform(config) {
    const period = 1e6 / config.baud;
    const edges = [{ time: 0, value: 1 }], cells = [];
    let time = 2 * period, previous = 1;
    for (const character of config.message) {
      for (const cell of frame(character.charCodeAt(0), config)) {
        if (previous !== cell.value) edges.push({ time, value: cell.value });
        cells.push({ ...cell, time, end: time + period });
        previous = cell.value;
        time += period;
      }
    }
    if (previous !== 1) edges.push({ time, value: 1 });
    return { edges, cells, period, duration: time + period * 2 };
  }
  function valueAt(edges, time) {
    let lo = 0, hi = edges.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (edges[mid].time <= time) lo = mid; else hi = mid - 1;
    }
    return edges.length ? edges[lo].value : null;
  }
  /* Sample from falling start edges, exactly like the manual lesson.
   * Error recovery is deliberately simple; hardware receivers can resync differently. */
  function decode(signal, config) {
    const bit = 1e6 / config.baud;
    const bitsPerFrame = 1 + config.data + (config.parity !== 'N' ? 1 : 0) + config.stop;
    const bytes = [], records = [], samples = [];
    let cursor = 0, framing = 0, parity = 0;
    for (let i = 1; i < signal.edges.length; i++) {
      const edge = signal.edges[i];
      if (signal.edges[i - 1].value !== 1 || edge.value !== 0 || edge.time + 1e-7 < cursor) continue;
      const start = edge.time;
      if (start + (bitsPerFrame - 0.5) * bit > signal.duration) break;
      const read = n => {
        const time = start + (n + 0.5) * bit;
        const value = valueAt(signal.edges, time);
        samples.push({ time, value });
        return value;
      };
      if (read(0) !== 0) continue;
      let value = 0, badFrame = false, badParity = false;
      for (let n = 0; n < config.data; n++) {
        const v = read(n + 1);
        if (v === null) badFrame = true;
        else value |= v << n;
      }
      let stopStart = 1 + config.data;
      if (config.parity !== 'N') {
        badParity = read(stopStart) !== parityBit(value, config.data, config.parity);
        stopStart++;
      }
      for (let n = 0; n < config.stop; n++) if (read(stopStart + n) !== 1) badFrame = true;
      if (badFrame) framing++;
      if (badParity) parity++;
      if (!badFrame && !badParity) bytes.push(value);
      records.push({ start, value, framing: badFrame, parity: badParity });
      cursor = start + bitsPerFrame * bit - bit * 0.05;
    }
    return { bytes, text: String.fromCharCode(...bytes), framing, parity, records, samples };
  }
  function resolvePin(config, buttonDown = false) {
    const drivers = [];
    if (config.mode === 'output') drivers.push(config.output);
    if (config.external !== null) drivers.push(config.external);
    if (buttonDown) drivers.push(0);
    if (drivers.includes(0) && drivers.includes(1)) return { value: null, status: 'conflict', source: 'Two outputs disagree' };
    if (drivers.length) return { value: drivers[0], status: 'driven', source: buttonDown ? 'Button to GND' : config.external !== null ? 'External connection' : 'MCU output' };
    if (config.pull === 'up') return { value: 1, status: 'pulled', source: 'Internal pull-up' };
    if (config.pull === 'down') return { value: 0, status: 'pulled', source: 'Internal pull-down' };
    return { value: null, status: 'floating', source: 'No driver or pull resistor' };
  }
  function formatTime(us) {
    if (Math.abs(us) >= 1000000) return (us / 1e6).toFixed(2) + ' s';
    if (Math.abs(us) >= 1000) return (us / 1000).toFixed(2) + ' ms';
    return us.toFixed(us < 10 ? 2 : 1) + ' µs';
  }
  function exportVCD(channels, duration) {
    const ids = channels.map((_, i) => String.fromCharCode(33 + i));
    const lines = ['$version GreyCat virtual lab $end', '$timescale 1ns $end', '$scope module greycat $end'];
    channels.forEach((c, i) => lines.push(`$var wire 1 ${ids[i]} ${c.name.replace(/[^a-zA-Z0-9_]/g, '_')} $end`));
    lines.push('$upscope $end', '$enddefinitions $end');
    const changes = [];
    channels.forEach((c, i) => c.edges.forEach(e => changes.push({ time: Math.round(e.time * 1000), id: ids[i], value: e.value === null ? 'x' : e.value })));
    changes.sort((a, b) => a.time - b.time);
    let last = -1;
    changes.forEach(c => { if (c.time !== last) { lines.push('#' + c.time); last = c.time; } lines.push(c.value + c.id); });
    lines.push('#' + Math.round(duration * 1000));
    return lines.join('\n') + '\n';
  }
  function parseVCD(text) {
    if (text.length > 5 * 1024 * 1024) throw new Error('Use a capture smaller than 5 MB.');
    const scale = text.match(/\$timescale\s+(\d+)\s*(s|ms|us|ns|ps|fs)\s+\$end/);
    if (!scale) throw new Error('No supported VCD timescale found.');
    const factor = Number(scale[1]) * ({ s: 1e6, ms: 1e3, us: 1, ns: 1e-3, ps: 1e-6, fs: 1e-9 })[scale[2]];
    const channels = [];
    for (const m of text.matchAll(/\$var\s+\S+\s+1\s+(\S+)\s+(\S+)[^$]*\$end/g)) channels.push({ id: m[1], name: m[2], edges: [] });
    if (!channels.length) throw new Error('This file has no one-bit digital channels.');
    const byId = new Map(channels.map(c => [c.id, c]));
    let time = 0, changes = 0;
    const data = text.split('$enddefinitions')[1];
    if (!data) throw new Error('Incomplete VCD header.');
    for (const token of data.matchAll(/#(\d+)|([01xXzZ])(\S+)/g)) {
      if (token[1] !== undefined) time = Number(token[1]) * factor;
      else {
        const c = byId.get(token[3]);
        if (c) { c.edges.push({ time, value: token[2] === '0' ? 0 : token[2] === '1' ? 1 : null }); changes++; }
      }
      if (changes > 250000) throw new Error('Capture is too large. Record a shorter interval.');
    }
    const valid = channels.filter(c => c.edges.length);
    if (!valid.length) throw new Error('No signal changes found.');
    valid.forEach(c => { if (c.edges[0].time > 0) c.edges.unshift({ time: 0, value: null }); });
    return { channels: valid, duration: Math.max(time, 1) };
  }
  const api = { PROFILES, parityBit, frame, waveform, valueAt, decode, resolvePin, formatTime, exportVCD, parseVCD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.GreyCatEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
