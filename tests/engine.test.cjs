const assert = require('node:assert/strict');
const test = require('node:test');
const E = require('../engine.js');

test('A is framed LSB first with a low start and high stop', () => {
  assert.deepEqual(E.frame(0x41, E.PROFILES[0]).map(x => x.value), [0, 1, 0, 0, 0, 0, 0, 1, 0, 1]);
});
test('M has even parity 0; N has odd parity 1', () => {
  assert.equal(E.parityBit(0x4d, 7, 'E'), 0);
  assert.equal(E.parityBit(0x4e, 8, 'O'), 1);
});
test('matching receivers recover all three actual workshop payloads', () => {
  for (const p of E.PROFILES) {
    const r = E.decode(E.waveform(p), p);
    assert.equal(r.text, p.message);
    assert.equal(r.parity + r.framing, 0);
  }
});
test('one stop bit can receive an 8O2 transmitter', () => {
  const p = E.PROFILES[2], r = E.decode(E.waveform(p), { ...p, stop: 1 });
  assert.equal(r.text, p.message);
  assert.equal(r.parity + r.framing, 0);
});
test('incorrect parity drops invalid frames, rather than checking exact dropdown equality', () => {
  const p = E.PROFILES[1], r = E.decode(E.waveform(p), { ...p, parity: 'O' });
  assert.equal(r.text, '');
  assert.equal(r.parity, p.message.length);
});
test('receiving at a wrong baud does not recover the expected message', () => {
  const p = E.PROFILES[2], r = E.decode(E.waveform(p), { ...p, baud: 9600 });
  assert.notEqual(r.text, p.message);
});
test('GPIO inputs are floating without drivers or pulls', () => {
  assert.equal(E.resolvePin({ mode: 'input', pull: 'none', external: null }).status, 'floating');
});
test('a button overrides an internal pull-up, and an external output overrides a pull-down', () => {
  const p = { mode: 'input', pull: 'up', external: null };
  assert.equal(E.resolvePin(p).value, 1);
  assert.equal(E.resolvePin(p, true).value, 0);
  assert.equal(E.resolvePin({ ...p, pull: 'down', external: 1 }).value, 1);
});
test('opposite strong drivers are a conflict, never silently resolved to one value', () => {
  const r = E.resolvePin({ mode: 'output', output: 1, pull: 'up', external: 0 });
  assert.equal(r.status, 'conflict'); assert.equal(r.value, null);
});
test('VCD export round-trip retains GPIO unknowns and UART timing', () => {
  const p = E.PROFILES[2], wave = E.waveform(p);
  const file = E.exportVCD([{ name: 'UART_TX', edges: wave.edges }, { name: 'FLOAT', edges: [{ time: 0, value: null }, { time: 2, value: 1 }] }], wave.duration);
  const parsed = E.parseVCD(file);
  assert.equal(parsed.channels.length, 2);
  assert.equal(parsed.channels[1].edges[0].value, null);
  assert.equal(E.decode({ edges: parsed.channels[0].edges, duration: parsed.duration }, p).text, p.message);
});
test('Wokwi-style timescales and identifiers import correctly', () => {
  const r = E.parseVCD('$timescale 10 ns $end\n$var wire 1 ! GP4 $end\n$enddefinitions $end\n#0\n1!\n#100\n0!\n#200\n1!\n#300\n');
  assert.equal(r.channels[0].edges[1].time, 1);
  assert.equal(r.duration, 3);
});
test('invalid capture files fail clearly', () => {
  assert.throws(() => E.parseVCD('not a capture'), /timescale/);
  assert.throws(() => E.parseVCD('$timescale 1 ns $end\n$enddefinitions $end'), /one-bit/);
});
