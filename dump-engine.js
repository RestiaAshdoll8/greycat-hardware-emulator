// Pure GreyCat reader protocol over an abstract line port: { writeLine(str), readLine() -> Promise<string> }.
(function (root) {
  'use strict';
  const FLASH_SIZE = 16 * 1024 * 1024, CHUNK = 64 * 1024;
  const TABLE = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  function crc32(bytes) { let c = 0xFFFFFFFF; for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  const hex8 = n => n.toString(16).toUpperCase().padStart(8, '0');
  const strip = s => { s = String(s); while (s.startsWith('> ')) s = s.slice(2); return s.trim(); };
  async function line(port) { return strip(await port.readLine()); }
  async function request(port, cmd) {
    await port.writeLine(cmd); let r = await line(port);
    if (r === cmd) r = await line(port);
    return r;
  }
  async function enterReader(port) {
    await port.writeLine('\x1d'); await port.writeLine('reader');
    for (let i = 0; ; i++) {
      if (i >= 64) throw new Error('No reader command acknowledgement');
      const r = await line(port);
      if (r === 'OK READER' || r === 'ERR unknown; HELP') break;
      if (r.startsWith('ERR') || r.startsWith('Unknown command')) throw new Error('Cannot enter reader tools: ' + r);
    }
    const id = await request(port, 'STATUS');
    if (!/^READER 1\.[01] /.test(id)) throw new Error('This is not the expected reader: ' + id);
    return id;
  }
  async function acquire(port, offset, length) {
    const first = await request(port, `READ ${offset} ${length}`);
    if (first !== `BEGIN ${hex8(offset)} ${length}`) throw new Error('Read rejected: ' + first);
    const out = new Uint8Array(length); let n = 0;
    while (n < length) {
      const row = await line(port), m = /^@([0-9A-F]{8}) ([0-9A-F]{2,64})$/.exec(row);
      if (!m || parseInt(m[1], 16) !== offset + n || m[2].length % 2) throw new Error(`Missing, reordered or invalid data at byte ${n}: ${row}`);
      const len = m[2].length / 2;
      if (n + len > length) throw new Error('Reader sent more bytes than requested');
      for (let i = 0; i < len; i++) out[n + i] = parseInt(m[2].substr(i * 2, 2), 16);
      n += len;
    }
    const last = await line(port), want = 'END ' + hex8(crc32(out));
    if (last !== want) throw new Error(`CRC mismatch or incomplete acquisition: ${last}, expected ${want}`);
    return out;
  }
  // Reads every chunk twice (unless o.verify === false) and requires both CRC-valid copies to match.
  // o.clock (Hz, 5000-100000) is sent as CLOCK before ARM. Returns {data, identity, id, crc32}.
  async function dumpFlash(port, o = {}) {
    const length = o.length ?? FLASH_SIZE, offset = o.offset ?? 0, progress = o.onProgress || (() => {});
    if (!(offset >= 0 && length > 0 && offset + length <= FLASH_SIZE)) throw new Error('Range must fit within the 16 MiB flash');
    const identity = await enterReader(port);
    try {
      if (o.clock) { const c = await request(port, `CLOCK ${o.clock}`); if (!c.startsWith('OK CLOCK ')) throw new Error('Reader rejected the clock setting: ' + c); }
      if (await request(port, 'ARM') !== 'OK ARMED') throw new Error('Reader did not arm. Hold the target in reset and check wiring.');
      const id = await request(port, 'ID');
      if (id !== 'ID EF4018') throw new Error(`Expected W25Q128JV EF4018, got ${id}. Check wiring, power and reset.`);
      const data = new Uint8Array(length);
      for (let done = 0; done < length;) {
        if (o.signal && o.signal.aborted) throw new Error('Cancelled');
        const n = Math.min(CHUNK, length - done), a = await acquire(port, offset + done, n), b = o.verify === false ? a : await acquire(port, offset + done, n);
        if (b !== a) for (let i = 0; i < n; i++) if (a[i] !== b[i]) throw new Error(`Two reads disagree at 0x${(offset + done + i).toString(16)}; not trusting this data`);
        data.set(a, done); done += n; progress(done, length);
      }
      return { data, identity, id: id.slice(3), crc32: hex8(crc32(data)) };
    } finally { try { await request(port, 'RELEASE'); } catch (e) { /* port may be gone */ } }
  }
  // Enters reader mode, optionally sets the clock, arms, reads the JEDEC ID and releases the pins.
  async function checkId(port, o = {}) {
    const identity = await enterReader(port);
    try {
      if (o.clock) { const c = await request(port, `CLOCK ${o.clock}`); if (!c.startsWith('OK CLOCK ')) throw new Error('Reader rejected the clock setting: ' + c); }
      const armed = await request(port, 'ARM');
      if (armed !== 'OK ARMED') throw new Error('Reader did not arm: ' + armed + '. Hold the target in reset and check wiring.');
      const id = (await request(port, 'ID')).replace(/^ID /, '');
      return { identity, id, ok: id === 'EF4018' };
    } finally { try { await request(port, 'RELEASE'); } catch (e) { /* port may be gone */ } }
  }
  const api = { crc32, request, enterReader, acquire, dumpFlash, checkId, FLASH_SIZE, CHUNK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GreyCatDump = api;
})(typeof self !== 'undefined' ? self : this);
