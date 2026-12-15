// "Dump flash" tab for real hardware. One persistent Web Serial connection feeds a raw console
// (command passthrough) and the dump engine. Protocol logic lives in dump-engine.js.
(function () {
  'use strict';
  const $ = id => document.getElementById(id), D = window.GreyCatDump;
  if (!$('dump-connect')) return;
  const enc = new TextEncoder(), dec = new TextDecoder();
  const supported = 'serial' in navigator;
  let port = null, writer = null, reader = null, pumping = null, closing = false;
  let buf = '', waiters = [], consoleTail = '', busy = false, ctl = null, dump = null, view = 0, url = null;
  const history = []; let historyAt = 0;
  const hex = (n, w = 8) => n.toString(16).toUpperCase().padStart(w, '0');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const num = s => { const n = Number(String(s).trim()); return Number.isFinite(n) ? n : NaN; };

  function show(text) { const el = $('dump-console'); el.textContent = (el.textContent + text).slice(-14000); el.scrollTop = el.scrollHeight; }
  function note(text) { show(`\n[${text}]\n`); }
  function result(text) { $('dump-result').textContent = text; }
  // While an engine operation runs, hide the bulk data rows so the console stays readable.
  function consoleFeed(text) {
    if (!busy) { show(text); return; }
    consoleTail += text; const lines = consoleTail.split('\n'); consoleTail = lines.pop();
    for (const l of lines) if (!/^@[0-9A-F]{8} /.test(l.replace(/\r$/, ''))) show(l + '\n');
  }

  function updateUI() {
    const on = !!port, ready = on && !busy, held = $('dump-reset').checked;
    $('dump-connect').textContent = on ? 'Disconnect' : 'Connect reader';
    $('dump-connect').classList.toggle('primary', !on);
    $('dump-connect').disabled = !supported || busy;
    $('dump-id').disabled = !(ready && held);
    $('dump-read').disabled = !(ready && held);
    $('dump-compare').disabled = !(ready && held && dump);
    $('dump-save').disabled = !(dump && !busy);
    $('dump-cancel').disabled = !busy;
    $('dump-command').disabled = !ready; $('dump-send').disabled = !ready;
    document.querySelectorAll('#dump-quick button[data-send], #dump-ctrl').forEach(b => { b.disabled = !ready; });
    $('dump-custom-wrap').hidden = $('dump-size').value !== 'custom';
  }

  // ---- connection ----
  function wake() { for (const w of waiters.slice()) if (w.check()) { waiters.splice(waiters.indexOf(w), 1); break; } }
  function readLine(timeout = 15000) {
    return new Promise((resolve, reject) => {
      const take = () => { const i = buf.indexOf('\n'); if (i < 0) return false; const l = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); resolve(l); return true; };
      if (take()) return;
      const w = { reject, timer: setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); reject(new Error('The reader did not answer within 15 s. Check the console above, USB, and that the right port was chosen.')); }, timeout) };
      w.check = () => { if (!take()) return false; clearTimeout(w.timer); return true; };
      waiters.push(w);
    });
  }
  async function send(text) { if (!writer) throw new Error('Not connected'); await writer.write(enc.encode(text)); }
  const io = { writeLine: s => send(s + '\n'), readLine: () => readLine() };

  async function pump() {
    try {
      for (;;) { const { value, done } = await reader.read(); if (done) break; const t = dec.decode(value, { stream: true }); consoleFeed(t); buf += t; wake(); }
    } catch (e) { if (!closing) note('Serial error: ' + (e.message || e)); }
    if (!closing) { note('Port closed or unplugged'); cleanup(); }
  }
  function cleanup() {
    for (const w of waiters.splice(0)) { clearTimeout(w.timer); w.reject(new Error('Serial port closed')); }
    port = writer = reader = null; buf = ''; consoleTail = ''; busy = false; updateUI();
    $('dump-port-info').textContent = 'not connected';
  }
  async function connect() {
    try {
      const p = await navigator.serial.requestPort();
      await p.open({ baudRate: 115200 });
      try { await p.setSignals({ dataTerminalReady: true, requestToSend: true }); } catch (e) { note('Could not set DTR: ' + e.message); }
      port = p; closing = false; writer = p.writable.getWriter(); reader = p.readable.getReader(); buf = '';
      const info = p.getInfo ? p.getInfo() : {};
      $('dump-port-info').textContent = info.usbVendorId ? `USB ${hex(info.usbVendorId, 4)}:${hex(info.usbProductId, 4)} · 115200` : 'connected · 115200';
      note('Connected. DTR asserted.'); result('Connected. Type a command, or choose Check chip ID.');
      pumping = pump(); updateUI();
    } catch (e) { if (e.name !== 'NotFoundError') { note('Connect failed: ' + (e.message || e)); result('Connect failed: ' + (e.message || e)); } }
  }
  async function disconnect() {
    if (!port) return; closing = true;
    if (ctl) ctl.abort();
    try { await reader.cancel(); } catch (e) {} try { await pumping; } catch (e) {}
    try { reader.releaseLock(); writer.releaseLock(); await port.close(); } catch (e) {}
    note('Disconnected'); result('Disconnected.'); cleanup();
  }
  $('dump-connect').addEventListener('click', () => (port ? disconnect() : connect()));
  if (supported) navigator.serial.addEventListener('disconnect', () => { if (port && !closing) { note('USB device unplugged'); closing = true; cleanup(); } });
  else { result('Web Serial is unavailable. Use Chrome or Edge on desktop, over https or localhost.'); }

  // ---- command passthrough ----
  async function sendCommand(text, raw) {
    if (!port || busy) return;
    buf = '';
    try { await send(raw ? text : text + '\n'); } catch (e) { note('Send failed: ' + e.message); }
  }
  $('dump-command-form').addEventListener('submit', e => {
    e.preventDefault(); const v = $('dump-command').value;
    if (v) { history.push(v); historyAt = history.length; }
    sendCommand(v); $('dump-command').value = '';
  });
  $('dump-command').addEventListener('keydown', e => {
    if (e.key === 'ArrowUp' && history.length) { e.preventDefault(); historyAt = Math.max(0, historyAt - 1); e.target.value = history[historyAt]; }
    else if (e.key === 'ArrowDown') { e.preventDefault(); historyAt = Math.min(history.length, historyAt + 1); e.target.value = history[historyAt] || ''; }
  });
  document.querySelectorAll('#dump-quick button[data-send]').forEach(b => b.addEventListener('click', () => sendCommand(b.dataset.send)));
  $('dump-ctrl').addEventListener('click', () => sendCommand('\x1d', true));
  $('dump-clear').addEventListener('click', () => { $('dump-console').textContent = ''; });

  // ---- reader operations ----
  const options = () => {
    const sel = $('dump-size').value, offset = num($('dump-offset').value);
    const length = sel === 'custom' ? num($('dump-custom').value) : Number(sel);
    if (!(offset >= 0) || !(length > 0) || offset + length > D.FLASH_SIZE) throw new Error('Offset and size must be numbers within the 16 MiB chip.');
    return { offset, length, clock: Number($('dump-clock').value), verify: $('dump-verify').checked };
  };
  async function run(label, fn) {
    if (busy || !port) return; busy = true; ctl = new AbortController(); buf = ''; consoleTail = '';
    $('dump-progress').value = 0; updateUI(); note(label);
    try { return await fn(ctl.signal); }
    catch (e) { result('Failed: ' + (e.message || e)); note('Failed: ' + (e.message || e)); }
    finally { busy = false; ctl = null; await sleep(50); updateUI(); }
  }
  $('dump-id').addEventListener('click', () => run('Checking chip ID…', async () => {
    result('Entering reader mode and reading the flash ID…');
    const r = await D.checkId(io, { clock: options().clock });
    result(r.ok ? `Chip ID EF4018 (Winbond W25Q128, 16 MiB). Wiring looks right.` : `Chip ID ${r.id}, expected EF4018. ${r.id === 'FFFFFF' || r.id === '000000' ? 'Nothing is answering: check power, ground, CS and MISO.' : 'Check the wiring.'}`);
  }));
  async function read(label, o, signal) {
    const t0 = performance.now(); result('Entering reader mode…');
    return D.dumpFlash(io, Object.assign({}, o, { signal, onProgress: (d, t) => {
      $('dump-progress').value = d / t; const s = (performance.now() - t0) / 1000;
      result(`Reading ${label}: ${(d / 1024).toFixed(0)} / ${(t / 1024).toFixed(0)} KiB (${Math.round(d / t * 100)}%) · ${(d / s / 1024).toFixed(1)} KiB/s · ${Math.max(0, Math.round((t - d) / (d / s)))} s left`);
    } }));
  }
  async function digest(data) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join(''); }
  $('dump-read').addEventListener('click', () => run('Reading flash…', async signal => {
    const o = options(), r = await read('flash', o, signal);
    dump = { data: r.data, offset: o.offset, id: r.id, crc: r.crc32, sha: await digest(r.data), verified: o.verify, clock: o.clock };
    view = 0; renderHex(); $('dump-progress').value = 1;
    result(`Done: ${r.data.length} bytes from 0x${hex(o.offset, 6)}, chip ${r.id}. ${o.verify ? 'Every chunk was read twice and matched.' : 'Single read, CRC checked only.'}`);
  }));
  $('dump-compare').addEventListener('click', () => run('Reading again to compare…', async signal => {
    const o = { offset: dump.offset, length: dump.data.length, clock: Number($('dump-clock').value), verify: $('dump-verify').checked };
    const r = await read('again', o, signal); let diff = 0, first = -1;
    for (let i = 0; i < r.data.length; i++) if (r.data[i] !== dump.data[i]) { diff++; if (first < 0) first = i; }
    result(diff ? `The two reads DIFFER in ${diff} bytes (first at 0x${hex(dump.offset + first, 6)}). Do not trust this dump; check wiring and try a slower speed.` : `The two reads are identical (${r.data.length} bytes, CRC ${r.crc32}).`);
    $('dump-progress').value = 1;
  }));
  $('dump-cancel').addEventListener('click', () => { if (ctl) ctl.abort(); });
  $('dump-save').addEventListener('click', () => {
    if (!dump) return; if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(new Blob([dump.data], { type: 'application/octet-stream' }));
    const a = document.createElement('a'); a.href = url; a.download = `flash-0x${hex(dump.offset, 6)}-${dump.data.length}b.bin`; document.body.append(a); a.click(); a.remove();
    result(`Saved ${a.download}`);
  });
  ['dump-reset', 'dump-size'].forEach(id => $(id).addEventListener('change', updateUI));

  // ---- hex viewer ----
  function renderHex() {
    const pre = $('dump-hex');
    if (!dump) { pre.textContent = 'Read the flash to inspect its bytes.'; $('dump-hash').textContent = ''; $('dump-view-summary').textContent = '· no read yet'; return; }
    view = Math.max(0, Math.min(view, Math.max(0, dump.data.length - 1))) & ~15;
    const rows = [];
    for (let i = view; i < Math.min(dump.data.length, view + 256); i += 16) {
      const row = dump.data.slice(i, i + 16);
      rows.push(`${hex(dump.offset + i)}  ${[...row].map(b => hex(b, 2)).join(' ').padEnd(47)}  ${[...row].map(b => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('')}`);
    }
    pre.textContent = rows.join('\n');
    $('dump-view-summary').textContent = `· ${dump.data.length} bytes at 0x${hex(dump.offset, 6)}`;
    $('dump-hash').textContent = `CRC32 ${dump.crc} · SHA-256 ${dump.sha}`;
  }
  const goto = () => { const a = num($('dump-view-offset').value); if (dump && a >= dump.offset) { view = a - dump.offset; renderHex(); } };
  $('dump-view-go').addEventListener('click', goto);
  $('dump-view-prev').addEventListener('click', () => { view -= 256; renderHex(); });
  $('dump-view-next').addEventListener('click', () => { if (dump && view + 256 < dump.data.length) { view += 256; renderHex(); } });
  $('dump-find').addEventListener('click', () => {
    if (!dump) return; const text = $('dump-search').value; if (!text) return;
    const needle = new TextEncoder().encode(text); let from = view + 1, at = -1;
    for (let pass = 0; pass < 2 && at < 0; pass++, from = 0)
      for (let i = from; i <= dump.data.length - needle.length; i++) { let j = 0; while (j < needle.length && dump.data[i + j] === needle[j]) j++; if (j === needle.length) { at = i; break; } }
    $('dump-search-status').textContent = at < 0 ? 'Not found.' : `Found at 0x${hex(dump.offset + at, 6)}`;
    if (at >= 0) { view = at & ~15; renderHex(); }
  });
  renderHex(); updateUI();
})();
