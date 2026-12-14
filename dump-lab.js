// Web Serial UI for the "Dump flash" tab. Protocol logic lives in dump-engine.js.
(function () {
  'use strict';
  const $ = id => document.getElementById(id), D = window.GreyCatDump;
  if (!$('dump-start')) return;
  let running = false, ctl = null, result = null, url = null;
  const set = (id, t) => { $(id).textContent = t; };
  const supported = 'serial' in navigator;
  if (!supported) { set('dump-status', 'Web Serial is unavailable. Use Chrome or Edge on desktop, served over https or localhost.'); $('dump-start').disabled = true; }

  function portAdapter(port) {
    const enc = new TextEncoder(), dec = new TextDecoder();
    const writer = port.writable.getWriter(), reader = port.readable.getReader();
    let buf = '';
    return {
      writeLine: s => writer.write(enc.encode(s + '\n')),
      async readLine() {
        for (;;) {
          const i = buf.indexOf('\n');
          if (i >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); return l.replace(/\r$/, ''); }
          const t = new Promise((_, rej) => setTimeout(() => rej(new Error('Reader timed out. Check USB, reset and wiring.')), 15000));
          const { value, done } = await Promise.race([reader.read(), t]);
          if (done) throw new Error('Serial port closed');
          buf += dec.decode(value, { stream: true });
        }
      },
      async close() { try { await reader.cancel(); } catch (e) {} reader.releaseLock(); writer.releaseLock(); await port.close(); }
    };
  }

  $('dump-start').addEventListener('click', async () => {
    if (running) return;
    if (!$('dump-confirm').checked) { set('dump-status', 'Tick the checklist box first: wiring checked, target powered, target RESET held.'); return; }
    const mib = Math.min(16, Math.max(0.0625, Number($('dump-size').value) || 16));
    const length = Math.round(mib * 1024 * 1024);
    const clock = Number($('dump-clock').value) || 0, verify = $('dump-verify').checked;
    running = true; ctl = new AbortController(); result = null; $('dump-download').hidden = true;
    $('dump-start').disabled = true; $('dump-cancel').disabled = false; set('dump-hash', '');
    let port, io;
    try {
      port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200 });
      io = portAdapter(port);
      set('dump-status', 'Connected. Identifying flash…');
      const t0 = performance.now();
      result = await D.dumpFlash(io, {
        length, clock, verify, signal: ctl.signal,
        onProgress: (d, t) => { $('dump-progress').value = d / t; const s = (performance.now() - t0) / 1000; set('dump-status', `Reading ${(d / 1048576).toFixed(2)} / ${(t / 1048576).toFixed(2)} MiB (${(d / s / 1024).toFixed(1)} KiB/s)`); }
      });
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', result.data))].map(b => b.toString(16).padStart(2, '0')).join('');
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(new Blob([result.data], { type: 'application/octet-stream' }));
      const a = $('dump-download'); a.href = url; a.download = `greycat-flash-${result.length || length}b.bin`; a.hidden = false;
      set('dump-status', `Done: ${result.data.length} bytes, flash ${result.id}. ${verify ? 'Every chunk was read twice and matched.' : 'Single read, CRC checked only.'}`);
      set('dump-hash', `CRC32 ${result.crc32} · SHA-256 ${hash}`);
    } catch (e) {
      set('dump-status', 'Failed: ' + (e && e.message || e));
    } finally {
      if (io) { try { await io.writeLine('RELEASE'); await io.close(); } catch (e) {} }
      running = false; $('dump-start').disabled = !supported; $('dump-cancel').disabled = true;
    }
  });
  $('dump-cancel').addEventListener('click', () => { if (ctl) ctl.abort(); });
})();
