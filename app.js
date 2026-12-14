/* Page controls and drawing. All electrical/framing calculations are in engine.js. */
(() => {
  'use strict';
  const E = window.GreyCatEngine;
  const $ = id => document.getElementById(id);
  const exposed = Array.from({ length: 16 }, (_, i) => i + 2);
  const pins = [1, ...exposed, 19, 20, 21, 29];
  const buttonPins = { a: 19, b: 20, mode: 21 };
  const descriptions = { 1: 'GP1 controls the left eye.', 29: 'GP29 controls the right eye.', 19: 'GP19 connects to button A. The button pulls this input to GND.', 20: 'GP20 connects to button B. The button pulls this input to GND.', 21: 'GP21 connects to MODE. The button pulls this input to GND.', 4: 'GP4 is UART1 TX in the workshop firmware. Here you can also explore it as ordinary GPIO.', 5: 'GP5 is UART1 RX in the workshop firmware. Here you can also explore it as ordinary GPIO.' };
  const defaults = n => ({ mode: n === 1 || n === 29 ? 'output' : 'input', output: 0, pull: n >= 19 && n <= 21 ? 'up' : 'none', external: null, blink: false, period: 1000, epoch: 0 });
  let config = Object.fromEntries(pins.map(n => [n, defaults(n)]));
  let bluePin = 29;
  let selected = 1, tab = 'gpio', time = 0, lastClock = performance.now(), paused = false;
  const held = { a: false, b: false, mode: false };
  let test = 0, signal = E.waveform(E.PROFILES[0]), received = null, showSamples = false, showFraming = false;
  let imported = null, importedChannel = 0, scopeStart = 0, scopeEnd = 4e6, autoFit = true;
  let cursors = [], history = [], historyPair = [1, 29], lastDraw = 0;
  let completed = {};
  try { completed = JSON.parse(localStorage.getItem('greycat-activity-v1') || '{}'); if (!completed || typeof completed !== 'object' || Array.isArray(completed)) completed = {}; } catch { completed = {}; }
  const safe = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function resolved(n) {
    const c = config[n];
    const blinkLevel = c.blink ? Math.floor((time - c.epoch) / (c.period / 2)) % 2 : c.output;
    const pressed = Object.keys(buttonPins).some(k => buttonPins[k] === n && held[k]);
    return E.resolvePin({ ...c, output: blinkLevel }, pressed);
  }
  function mark(key) {
    if (completed[key]) return;
    if (!completed[key]) { completed[key] = true; try { localStorage.setItem('greycat-activity-v1', JSON.stringify(completed)); } catch {} }
    updateProgress();
  }
  function updateProgress() {
    const render = entries => entries.map(([key, label]) => `<li class="${completed[key] ? 'done' : ''}"><span class="check-icon">${completed[key] ? '✓' : '○'}</span>${label}</li>`).join('');
    $('gpio-checks').innerHTML = render([['eye', 'Drove an eye HIGH'], ['button', 'Read a pressed button as LOW'], ['input', 'Overrode a pull-down with an external HIGH']]);
    $('uart-checks').innerHTML = render([['uart0', 'Recovered test 1'], ['uart1', 'Recovered test 2'], ['uart2', 'Recovered test 3']]);
    $('progress-label').textContent = Object.keys(completed).filter(k => ['eye', 'button', 'input', 'uart0', 'uart1', 'uart2'].includes(k) && completed[k]).length + ' / 6 activities tried';
  }
  function resetHistory() {
    historyPair = [selected, bluePin];
    history = historyPair.map(n => ({ name: 'GP' + n, edges: [{ time: time * 1000, value: resolved(n).value }] }));
    cursors = []; autoFit = true;
  }
  function sampleHistory() {
    if (tab !== 'gpio') return;
    history.forEach((c, i) => {
      const v = resolved(historyPair[i]).value;
      if (c.edges[c.edges.length - 1].value !== v) c.edges.push({ time: time * 1000, value: v });
      const cutoff = time * 1000 - 30e6;
      while (c.edges.length > 2 && c.edges[1].time < cutoff) c.edges.shift();
    });
  }
  function selectPin(n) { selected = n; resetHistory(); renderControls(); updatePin(); drawScope(); }
  for (const n of pins) {
    const option = document.createElement('option'); option.value = n;
    option.textContent = 'GP' + n + (n === 1 ? ' / left eye' : n === 29 ? ' / right eye' : n === 19 ? ' / button A' : n === 20 ? ' / button B' : n === 21 ? ' / MODE' : ' / connector');
    $('selected-pin').append(option);
    $('orange-pin').append(option.cloneNode(true)); $('blue-pin').append(option.cloneNode(true));
  }
  exposed.forEach(n => {
    const b = document.createElement('button'); b.textContent = 'GP' + n; b.id = 'pin-' + n;
    b.setAttribute('aria-label', 'Select GPIO ' + n); b.addEventListener('click', () => { setTab('gpio'); selectPin(n); }); $('pinboard').append(b);
  });
  $('orange-pin').addEventListener('change',e=>selectPin(Number(e.target.value)));
  $('blue-pin').addEventListener('change',e=>{bluePin=Number(e.target.value);resetHistory();drawScope();});
  function renderControls() {
    const c = config[selected];
    $('orange-pin').value = selected; $('blue-pin').value = bluePin;
    $('selected-pin').value = selected; $('pin-title').textContent = 'GP' + selected;
    $('pin-description').textContent = descriptions[selected] || ('GP' + selected + ' is available on the badge’s GPIO connectors. Try using it as an input or output.');
    $('pull').value = c.pull; $('external').value = c.external === null ? 'none' : c.external;
    $('blink-period').value = c.period;
    document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(c.mode === b.dataset.mode)));
    document.querySelectorAll('[data-output]').forEach(b => { b.setAttribute('aria-pressed', String(c.output === Number(b.dataset.output))); b.disabled = c.mode !== 'output'; });
    $('blink-toggle').setAttribute('aria-pressed', String(c.blink)); $('blink-toggle').textContent = c.blink ? 'Stop blinking' : 'Blink'; $('blink-toggle').disabled = c.mode !== 'output';
  }
  function updatePin() {
    const c = config[selected], r = resolved(selected);
    $('pin-value').textContent = r.value === null ? '?' : r.value;
    $('pin-state').textContent = r.status === 'conflict' ? 'Conflicting outputs' : r.status === 'floating' ? 'Floating / unknown' : r.value ? 'HIGH · about 3.3 V' : 'LOW · about 0 V';
    $('pin-source').textContent = r.source;
    $('pin-readout').classList.toggle('warning', r.value === null);
    $('pin-explanation').textContent = r.status === 'conflict' ? 'The MCU and an external connection are trying to drive opposite levels. In hardware, that can cause excessive current. Remove one driver.' : r.status === 'floating' ? 'No device is driving this input and it has no pull resistor. A real reading can change with noise. Try a pull-up or pull-down.' : c.mode === 'output' ? 'The MCU drives this pin. Changing HIGH / LOW changes the voltage on the wire.' : r.status === 'pulled' ? 'The weak pull resistor gives the input a default reading. A connected output or pressed button can override it.' : 'The input reads the voltage supplied by the connected device. It does not decide the voltage itself.';
    let code = `gpio_init(${selected});\ngpio_set_dir(${selected}, GPIO_${c.mode === 'output' ? 'OUT' : 'IN'});`;
    code += c.pull === 'up' ? `\ngpio_pull_up(${selected});` : c.pull === 'down' ? `\ngpio_pull_down(${selected});` : `\ngpio_disable_pulls(${selected});`;
    code += c.mode === 'output' ? `\ngpio_put(${selected}, ${resolved(selected).value === 1 ? 1 : 0});  // Drive the pin` : `\nbool high = gpio_get(${selected});  // Read the pin`;
    if (c.external !== null) code += '\n// External wire: ' + (c.external ? '3.3 V' : 'GND');
    $('gpio-code').textContent = code;
    [1, 29].forEach((n, i) => {
      const v = resolved(n), el = $(i === 0 ? 'eye-left' : 'eye-right');
      el.classList.toggle('lit', v.value === 1 && v.status === 'driven'); el.classList.toggle('selected', selected === n);
      if (v.value === 1 && c.mode === 'output' && selected === n && tab === 'gpio') mark('eye');
    });
    exposed.forEach(n => { const b = $('pin-' + n), v = resolved(n); b.classList.toggle('selected', selected === n); b.classList.toggle('high', v.value === 1); b.classList.toggle('unknown', v.value === null); b.setAttribute('aria-pressed', String(selected === n)); });
    $('button-readings').textContent = Object.entries(buttonPins).map(([name, n]) => name.toUpperCase() + ' = ' + (resolved(n).value ?? '?')).join('   ');
    if (selected === 19 && held.a && r.value === 0 && c.mode === 'input') mark('button');
    if (selected === 9 && c.mode === 'input' && c.pull === 'down' && c.external === 1 && r.value === 1) mark('input');
  }
  function changePin(fn) { fn(config[selected]); renderControls(); sampleHistory(); updatePin(); drawScope(); }
  $('selected-pin').addEventListener('change', e => selectPin(Number(e.target.value)));
  document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => changePin(c => { c.mode = b.dataset.mode; if (c.mode === 'input') c.blink = false; })));
  document.querySelectorAll('[data-output]').forEach(b => b.addEventListener('click', () => changePin(c => { c.output = Number(b.dataset.output); c.blink = false; })));
  $('pull').addEventListener('change', e => changePin(c => { c.pull = e.target.value; }));
  $('external').addEventListener('change', e => changePin(c => { c.external = e.target.value === 'none' ? null : Number(e.target.value); }));
  $('blink-period').addEventListener('change', e => changePin(c => { c.period = Number(e.target.value); c.epoch = time; }));
  $('blink-toggle').addEventListener('click', () => changePin(c => { c.blink = !c.blink; c.epoch = time; }));
  $('reset-pin').addEventListener('click', () => changePin(c => Object.assign(c, defaults(selected))));
  function press(name, down) {
    if (held[name] === down) return;
    held[name] = down; $('button-' + name).classList.toggle('held', down); $('button-' + name).setAttribute('aria-pressed', String(down));
    if (down && tab === 'uart' && !imported) { if (name === 'a') receive(); if (name === 'b') selectTest((test + 1) % 3); }
    sampleHistory(); updatePin(); drawScope();
  }
  for (const name of Object.keys(buttonPins)) {
    const b = $('button-' + name);
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); press(name, true); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(event => b.addEventListener(event, () => press(name, false)));
    b.addEventListener('keydown', e => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); press(name, true); } });
    b.addEventListener('keyup', e => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); press(name, false); } });
    b.addEventListener('blur', () => press(name, false));
  }
  document.addEventListener('keydown', e => {
    if (/input|select|textarea|button/i.test(e.target.tagName) || e.ctrlKey || e.altKey || e.metaKey) return;
    const name = ({ a: 'a', b: 'b', m: 'mode' })[e.key.toLowerCase()]; if (name) { e.preventDefault(); press(name, true); }
  });
  document.addEventListener('keyup', e => { const name = ({ a: 'a', b: 'b', m: 'mode' })[e.key.toLowerCase()]; if (name) press(name, false); });
  window.addEventListener('blur', () => Object.keys(held).forEach(k => press(k, false)));
  ['eye-left', 'eye-right'].forEach((id, i) => {
    const act = () => { setTab('gpio'); selectPin(i === 0 ? 1 : 29); };
    $(id).addEventListener('click', act); $(id).addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
  });
  function setTab(value) {
    tab = value; cursors = []; autoFit = true;
    if (['badges', 'flash', 'dump', 'gpio', 'uart'].includes(value) && location.hash !== '#' + value) window.history.replaceState(null, '', '#' + value);
    $('workspace').hidden = tab === 'badges' || tab === 'flash' || tab === 'dump';
    $('workspace').classList.toggle('shortcut', tab === 'uart');
    ['badges', 'flash', 'dump', 'gpio', 'uart', 'wokwi'].forEach(k => { const on = k === tab; $('tab-' + k).setAttribute('aria-selected', String(on)); $('tab-' + k).tabIndex = on ? 0 : -1; $('panel-' + k).hidden = !on; });
    $('lesson-gpio').hidden = tab !== 'gpio'; $('lesson-uart').hidden = tab !== 'uart';
    $('scope-panel').hidden = tab === 'wokwi'; $('import-channel-wrap').hidden = !imported || tab !== 'uart';
    $('pause-scope').hidden = tab !== 'gpio'; $('gpio-traces').hidden = tab !== 'gpio';
    if (tab === 'gpio') resetHistory(); else if (tab === 'uart') fitScope();
    updatePin(); drawScope();
  }
  ['badges', 'flash', 'dump', 'gpio', 'uart'].forEach((k, i, keys) => {
    $('tab-' + k).addEventListener('click', () => setTab(k));
    $('tab-' + k).addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const n = (i + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length; setTab(keys[n]); $('tab-' + keys[n]).focus(); } });
  });
  function receiverConfig() { return { baud: Number($('rx-baud').value), data: Number($('rx-data').value), parity: $('rx-parity').value, stop: Number($('rx-stop').value) }; }
  function activeSignal() { return imported ? { edges: imported.channels[importedChannel].edges, duration: imported.duration, cells: [] } : signal; }
  function selectTest(n) {
    test = n; imported = null; signal = E.waveform(E.PROFILES[n]); received = null; cursors = []; autoFit = false;
    $('answer').open = n === 0; $('answer-text').textContent = `${E.PROFILES[n].baud} baud, ${E.PROFILES[n].data}${E.PROFILES[n].parity}${E.PROFILES[n].stop}. Message: ${E.PROFILES[n].message.replace(/\r\n/, ' (CR/LF)')}.`;
    $('terminal-output').textContent = 'Press Receive message.'; $('rx-errors').textContent = 'No capture decoded yet.'; $('rx-note').textContent = '';
    $('import-channel-wrap').hidden = true; $('test-buttons').querySelectorAll('button').forEach(b => b.classList.toggle('active', Number(b.dataset.test) === n));
    scopeStart = 0; scopeEnd = Math.min(signal.duration, signal.period * 18); drawScope();
  }
  $('test-buttons').querySelectorAll('button').forEach(b => b.addEventListener('click', () => selectTest(Number(b.dataset.test))));
  function receive() {
    const c = receiverConfig(); received = E.decode(activeSignal(), c);
    $('rx-summary').textContent = `${c.baud} / ${c.data}${c.parity}${c.stop}`;
    let output = '';
    for (const value of received.bytes) output += value === 10 ? '\n' : value === 13 ? '' : value >= 32 && value <= 126 ? String.fromCharCode(value) : '\\x' + value.toString(16).padStart(2, '0').toUpperCase();
    $('terminal-output').textContent = output || '(No valid bytes received.)';
    $('rx-errors').textContent = `${received.bytes.length} accepted byte(s) · ${received.parity} parity error(s) · ${received.framing} framing error(s). Error frames are dropped.`;
    $('rx-note').textContent = imported ? 'Decoding the selected imported digital channel. This receiver uses a simple sampling/recovery model.' : c.stop === 1 && E.PROFILES[test].stop === 2 && received.text.includes(E.PROFILES[test].message) ? 'Readable! Notice that one stop bit can still receive a two-stop-bit transmitter. The extra HIGH interval can look like idle time.' : received.text.includes(E.PROFILES[test].message) ? 'The bytes make sense. Use the waveform too: a readable message alone does not uniquely prove every framing setting.' : 'Try measuring the bit time, then checking the data bits and parity. Wrong settings can produce missing bytes, unexpected characters, or nothing.';
    if (!imported && received.text.includes(E.PROFILES[test].message) && !received.parity && !received.framing) mark('uart' + test);
    drawScope();
  }
  $('receive').addEventListener('click', receive);
  ['rx-baud', 'rx-data', 'rx-parity', 'rx-stop'].forEach(id => $(id).addEventListener('change', () => { if (received) receive(); else $('rx-summary').textContent = `${receiverConfig().baud} / ${receiverConfig().data}${receiverConfig().parity}${receiverConfig().stop}`; }));
  $('show-samples').addEventListener('click', () => { showSamples = !showSamples; $('show-samples').setAttribute('aria-pressed', String(showSamples)); if (!received) receive(); else drawScope(); });
  $('show-framing').addEventListener('click', () => { showFraming = !showFraming; $('show-framing').setAttribute('aria-pressed', String(showFraming)); drawScope(); });
  function fitScope() {
    autoFit = true; cursors = [];
    if (tab === 'gpio') { scopeStart = Math.max(0, time * 1000 - 4e6); scopeEnd = scopeStart + 4e6; }
    else {
      const s = activeSignal();
      const first = imported ? (s.edges.find((e, i) => i && s.edges[i - 1].value === 1 && e.value === 0)?.time || 0) : 0;
      scopeStart = imported ? Math.max(0, first - 300) : 0;
      scopeEnd = imported ? Math.min(s.duration, scopeStart + 2500) : s.duration;
      if (scopeEnd <= scopeStart) scopeEnd = scopeStart + 1000;
    }
  }
  function channels() { return tab === 'gpio' ? history : [{ name: imported ? imported.channels[importedChannel].name : 'GP4 / UART TX', edges: activeSignal().edges }]; }
  function drawScope() {
    if (tab === 'wokwi') return;
    if (tab === 'gpio' && autoFit) { scopeStart = Math.max(0, time * 1000 - 4e6); scopeEnd = scopeStart + 4e6; }
    const width = 820, left = 82, right = 803, span = Math.max(1, scopeEnd - scopeStart);
    const x = t => left + (t - scopeStart) / span * (right - left);
    let svg = '<rect width="820" height="230" fill="#101720"/>';
    for (let j = 0; j <= 8; j++) {
      const xx = left + j / 8 * (right - left), t = scopeStart + j / 8 * span;
      svg += `<line x1="${xx}" y1="25" x2="${xx}" y2="190" stroke="#293544" stroke-dasharray="2 5"/>`;
      if (j % 2 === 0) svg += `<text x="${xx}" y="218" fill="#acb9cb" font-size="11" text-anchor="${j === 0 ? 'start' : j === 8 ? 'end' : 'middle'}">${safe(E.formatTime(t))}</text>`;
    }
    const cs = channels();
    cs.forEach((c, row) => {
      const hi = cs.length === 1 ? 58 : 38 + row * 87, lo = hi + (cs.length === 1 ? 98 : 44), mid = (hi + lo) / 2;
      const y = v => v === null ? mid : v ? hi : lo, color = row ? '#71d5e5' : '#f2bd67';
      svg += `<text x="12" y="${hi - 9}" fill="${color}" font-size="12">${safe(c.name)}</text><text x="12" y="${hi + 10}" fill="#acb9cb" font-size="10">3.3 V</text><text x="12" y="${lo + 4}" fill="#acb9cb" font-size="10">0 V</text>`;
      svg += `<line x1="${left}" y1="${hi}" x2="${right}" y2="${hi}" stroke="#243140"/><line x1="${left}" y1="${lo}" x2="${right}" y2="${lo}" stroke="#243140"/>`;
      const end = tab === 'gpio' ? Math.min(scopeEnd, time * 1000) : scopeEnd;
      let previousTime = scopeStart, v = E.valueAt(c.edges, scopeStart);
      const edges = c.edges.filter(e => e.time > scopeStart && e.time <= end);
      for (const edge of [...edges, { time: end, value: v }]) {
        if (edge.time < previousTime) continue;
        svg += `<line x1="${x(previousTime)}" y1="${y(v)}" x2="${x(edge.time)}" y2="${y(v)}" stroke="${color}" stroke-width="2"${v === null ? ' stroke-dasharray="5 5"' : ''}/>`;
        if (v !== null && edge.value !== null) svg += `<line x1="${x(edge.time)}" y1="${y(v)}" x2="${x(edge.time)}" y2="${y(edge.value)}" stroke="${color}" stroke-width="2"/>`;
        previousTime = edge.time; v = edge.value;
      }
      if (end <= scopeStart) svg += `<text x="${left + 20}" y="${mid}" fill="#acb9cb" font-size="12">Waiting for samples…</text>`;
    });
    if (tab === 'uart' && showFraming && !imported) for (const cell of signal.cells) {
      if (cell.end < scopeStart || cell.time > scopeEnd || x(cell.end) - x(cell.time) < 25) continue;
      const xx = Math.max(left, x(cell.time)), xe = Math.min(right, x(cell.end));
      svg += `<line x1="${xx}" y1="30" x2="${xx}" y2="180" stroke="#45515f" stroke-dasharray="3 4"/><text x="${(xx + xe) / 2}" y="181" fill="#acb9cb" font-size="10" text-anchor="middle">${safe(cell.label)}</text>`;
    }
    if (tab === 'uart' && showSamples && received) for (const s of received.samples) {
      if (s.time >= scopeStart && s.time <= scopeEnd) svg += `<circle cx="${x(s.time)}" cy="${s.value === null ? 107 : s.value ? 58 : 156}" r="3.5" fill="#71d5e5"/>`;
    }
    cursors.forEach((t, i) => { const xx = x(t); if (xx >= left && xx <= right) svg += `<line x1="${xx}" y1="24" x2="${xx}" y2="193" stroke="#eef2f7" stroke-dasharray="6 4"/><text x="${xx + 4}" y="19" fill="#eef2f7" font-size="11">${i ? 'B' : 'A'}</text>`; });
    $('scope-svg').innerHTML = svg;
    $('scope-kind').textContent = '· ' + (tab === 'gpio' ? 'GPIO history' : imported ? 'imported Wokwi/VCD capture' : 'one UART transmission');
    $('scope-scale').textContent = E.formatTime(span) + ' displayed · ' + E.formatTime(span / 8) + '/division';
    const delta = cursors.length === 2 ? Math.abs(cursors[1] - cursors[0]) : null;
    $('scope-measurement').textContent = delta === null ? 'Click two points to measure Δt.' : 'Δt ' + E.formatTime(delta) + (delta > 0 ? ' · 1/Δt = ' + (1e6 / delta).toFixed(1) + ' Hz' : '');
    $('scope-instruction').textContent = tab === 'gpio' ? 'Ideal 0 / 3.3 V levels. Unknown or conflicting levels appear as a dashed middle line.' : 'Measure one bit, not a whole HIGH/LOW run. If Δt is one bit, baud ≈ 1/Δt. Blue dots are receiver samples.';
  }
  $('scope-svg').addEventListener('click', e => {
    const svg = $('scope-svg'), pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    if (pt.x < 82 || pt.x > 803) return;
    const t = scopeStart + (pt.x - 82) / 721 * (scopeEnd - scopeStart);
    if (cursors.length === 2) cursors = []; cursors.push(t); drawScope();
  });
  $('scope-svg').addEventListener('keydown', e => { if (e.key === 'Escape') { cursors = []; drawScope(); } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); if (!cursors.length) cursors = [scopeStart + (scopeEnd - scopeStart) / 3, scopeStart + (scopeEnd - scopeStart) * 2 / 3]; const i = e.shiftKey ? 0 : 1; cursors[i] += (scopeEnd - scopeStart) / 100 * (e.key === 'ArrowRight' ? 1 : -1); cursors[i] = Math.max(scopeStart, Math.min(scopeEnd, cursors[i])); drawScope(); } });
  $('clear-cursors').addEventListener('click', () => { cursors = []; drawScope(); });
  $('fit-scope').addEventListener('click', () => { fitScope(); drawScope(); });
  function zoom(factor) { autoFit = false; const mid = (scopeStart + scopeEnd) / 2, span = Math.max(1, (scopeEnd - scopeStart) * factor); scopeStart = Math.max(0, mid - span / 2); scopeEnd = scopeStart + span; drawScope(); }
  $('zoom-in').addEventListener('click', () => zoom(.5)); $('zoom-out').addEventListener('click', () => zoom(2));
  ['pan-left', 'pan-right'].forEach((id, i) => $(id).addEventListener('click', () => { autoFit = false; const span = scopeEnd - scopeStart; scopeStart = Math.max(0, scopeStart + span * .4 * (i ? 1 : -1)); scopeEnd = scopeStart + span; drawScope(); }));
  $('pause-scope').addEventListener('click', () => { paused = !paused; $('pause-scope').setAttribute('aria-pressed', String(paused)); $('pause-scope').textContent = paused ? 'Resume' : 'Pause'; });
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
  $('export-vcd').addEventListener('click', () => {
    const cs = channels(), origin = tab === 'gpio' ? Math.min(...cs.map(c => c.edges[0].time)) : 0;
    const out = cs.map(c => ({ name: c.name, edges: c.edges.map(e => ({ time: Math.max(0, e.time - origin), value: e.value })) }));
    download('greycat-capture.vcd', E.exportVCD(out, tab === 'gpio' ? time * 1000 - origin : activeSignal().duration), 'text/plain');
  });
  $('export-csv').addEventListener('click', () => {
    const rows = ['channel,time_us,logic,nominal_voltage_v'];
    channels().forEach(c => c.edges.forEach(e => rows.push(`"${c.name.replaceAll('"', '""')}",${e.time.toFixed(6)},${e.value === null ? 'X' : e.value},${e.value === null ? '' : e.value ? '3.3' : '0'}`)));
    download('greycat-capture.csv', rows.join('\n') + '\n', 'text/csv');
  });
  $('vcd-file').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('Use a capture smaller than 5 MB.');
      imported = E.parseVCD(await file.text()); importedChannel = 0;
      const likely = imported.channels.findIndex(c => /TX|GP4|D0/i.test(c.name)); if (likely >= 0) importedChannel = likely;
      $('import-channel').replaceChildren(...imported.channels.map((c, i) => { const o = document.createElement('option'); o.value = i; o.textContent = c.name; return o; }));
      $('import-channel').value = importedChannel; received = null; cursors = [];
      $('import-status').textContent = `Loaded ${file.name}: ${imported.channels.length} digital channel(s).`;
      $('answer').open = false; $('answer-text').textContent = 'This is an imported capture. Its transmitter settings are not known to this page.';
      $('terminal-output').textContent = 'Imported trace ready. Choose settings and press Receive message.';
      $('rx-errors').textContent = 'No imported bytes decoded yet.'; $('rx-note').textContent = '';
      setTab('uart'); fitScope(); drawScope();
    } catch (error) { $('import-status').textContent = error.message; }
    e.target.value = '';
  });
  $('import-channel').addEventListener('change', e => { importedChannel = Number(e.target.value); received = null; fitScope(); $('terminal-output').textContent = 'Channel changed. Press Receive message.'; drawScope(); });
  $('exit-import').addEventListener('click', () => selectTest(test));
  $('reset-activity').addEventListener('click', () => { completed = {}; try { localStorage.removeItem('greycat-activity-v1'); } catch {} config = Object.fromEntries(pins.map(n => [n, defaults(n)])); Object.keys(held).forEach(k => press(k, false)); time = 0; paused = false; $('pause-scope').textContent = 'Pause'; $('pause-scope').setAttribute('aria-pressed', 'false'); selectTest(0); setTab('gpio'); selectPin(1); updateProgress(); });
  function tick(now) {
    const elapsed = Math.min(100, now - lastClock); lastClock = now;
    if (!paused) time += elapsed;
    if (now - lastDraw > 45) { sampleHistory(); if (tab === 'gpio') { updatePin(); drawScope(); } lastDraw = now; }
    requestAnimationFrame(tick);
  }
  // Small stable surface for automated checks and debugging; no answer grading security is claimed.
  window.GreyCatLab = { resolve: n => resolved(n), getState: () => ({ selected, tab, test, completed: { ...completed }, imported: !!imported }), recordUART: n => mark('uart' + n), setTab };
  const initialTab = ['badges', 'flash', 'dump', 'gpio', 'uart'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'badges';
  window.addEventListener('hashchange', () => { const next = location.hash.slice(1); if (['badges', 'flash', 'dump', 'gpio', 'uart'].includes(next)) setTab(next); });
  resetHistory(); selectTest(0); setTab(initialTab); renderControls(); updatePin(); updateProgress(); requestAnimationFrame(tick);
})();
