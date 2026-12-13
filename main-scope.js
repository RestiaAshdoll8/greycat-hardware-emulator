/* Main-tab oscilloscope: movable probes, edge-triggered captures and cursors.
 * Every UART transition comes from the running badge's transmission event. */
window.createBadgeScope = function createBadgeScope(options) {
  'use strict';
  options = options || {};
  const prefix = options.prefix || '';
  const $ = id => document.getElementById(prefix + id);
  const bench = options.bench || window.BadgeBench;
  const simulation = options.simulation || window.BadgeSimulation;
  const E = window.GreyCatEngine, S = window.GreyCatScopeEngine;
  const colours = ['#ffc16b', '#75d2e3'], names = ['orange', 'blue'];
  const probes = { orange: null, blue: null, ground: null };
  const divisions = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 50000, 100000, 200000];
  let armed = null, mode = 'run', history = [[], []], capture = null;
  let span = 2000, start = 0, now = 0, cursors = [], lastDraw = 0, lastFrame = null;
  let knownUntil = 0;
  const NS = 'http://www.w3.org/2000/svg';
  const context = () => simulation.scopeContext();
  const label = p => p ? (options.label ? options.label(p) : `Badge ${p.board + 1} · ${p.pin}`) : 'Disconnected';
  const readPin = options.readPin || S.readPin;
  const trace = options.trace || S.trace;
  const read = (channel, time) => readPin(context(), probes[channel], probes.ground, time);
  function svg(tag, attrs, parent, text) {
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    parent.append(node); return node;
  }

  for (const name of ['orange', 'blue', 'ground']) {
    const select = $('probe-' + name);
    const choices = [{ value: '', text: 'Disconnected' }];
    for (let board = 0; board < 2; board++) {
      const pins = options.pinOptions ? options.pinOptions(board, name === 'ground') : name === 'ground' ? ['GND'] : [...Array.from({ length: 16 }, (_, i) => 'GP' + (i + 2)), 'GND', '3V3', 'GP1', 'GP29', 'GP19', 'GP20', 'GP21'];
      for (const pin of pins) choices.push({ value: `${board}:${pin}`, text: options.label ? options.label({board,pin}) : `Badge ${board + 1} · ${pin}` });
    }
    select.replaceChildren(...choices.map(o => { const n = document.createElement('option'); n.value = o.value; n.textContent = o.text; return n; }));
    select.onchange = () => {
      const [board, pin] = select.value.split(':');
      attach(name, pin ? { board: Number(board), pin } : null);
    };
    $('probe-' + name + '-arm').onclick = () => {
      armed = armed === name ? null : name;
      bench.cancelPin();
      updateProbeControls();
      if (armed) $('badge-bench').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
  }
  $('bench-timebase').replaceChildren(...divisions.map(us => {
    const option = document.createElement('option'); option.value = us; option.textContent = E.formatTime(us); return option;
  }));
  $('bench-timebase').value = 200;

  function updateProbeControls() {
    for (const name of ['orange', 'blue', 'ground']) {
      $('probe-' + name).value = probes[name] ? `${probes[name].board}:${probes[name].pin}` : '';
      $('probe-' + name + '-arm').setAttribute('aria-pressed', String(armed === name));
    }
    $('bench-probe-help').textContent = armed
      ? `${armed === 'ground' ? 'GND clip' : armed === 'orange' ? 'Orange probe' : 'Blue probe'} selected. Click ${armed === 'ground' ? 'a GND pin' : 'a badge pin'}. Escape cancels.`
      : 'Click a probe, then a badge pin. Connect the GND clip to GND.';
    drawLeads();
  }
  function attach(name, probe) {
    probes[name] = probe; armed = null; clearCapture(); updateProbeControls(); draw();
  }
  function clearCapture() {
    history = names.map(name => [{ time: now, value: read(name, now).value }]);
    capture = null; lastFrame = null; cursors = []; start = now - span * .1;
    knownUntil = now;
  }
  function trigger(time) {
    if (mode === 'stopped' || capture && !capture.data && time < capture.until) return;
    if (capture?.single) return;
    capture = { trigger: time, until: time + span * .9, data: null, single: mode === 'single' };
    start = time - span * .1; cursors = [];
  }
  function canTrigger(index) { return $('bench-trigger').value === 'either' || $('bench-trigger').value === names[index]; }
  function append(index, time, value) {
    const edges = history[index], previous = edges[edges.length - 1];
    if (previous && time < previous.time) return; // future UART edges already recorded
    if (!previous || previous.value !== value) edges.push({ time, value });
  }
  function sample(time) {
    now = time;
    if (mode !== 'stopped') {
      names.forEach((name, index) => {
        const previous = history[index].at(-1), value = read(name, time).value;
        if (previous && time < previous.time) return;
        append(index, time, value);
        if (previous?.value === 1 && value === 0 && canTrigger(index)) trigger(time);
      });
      if (capture && !capture.data && now >= capture.until) {
        capture.data = history.map(edges => edges.map(e => ({ ...e })));
        capture.end = Math.max(now, knownUntil);
        if (capture.single) mode = 'stopped';
      }
      history.forEach(edges => { while (edges.length > 2 && (edges[1].time < now - 2e6 || edges.length > 12000)) edges.shift(); });
      if (!capture) start = now - span * .1;
    }
    if (performance.now() - lastDraw > 80) { draw(); lastDraw = performance.now(); }
  }
  function transmission(from, signal, at) {
    if (mode === 'stopped') return;
    knownUntil = Math.max(knownUntil, at + signal.duration);
    // Include each bit transition, regardless of the USB console settings.
    const times = [at - .001, at, ...signal.edges.map(edge => at + edge.time), at + signal.duration];
    for (const board of context().boards) if (board.tx) {
      for (const edge of board.tx.signal.edges) {
        const time = board.tx.at + edge.time;
        if (time >= at && time <= at + signal.duration) times.push(time);
      }
    }
    recordEdges(times, at, signal.duration);
  }
  function recordEdges(times, at, duration) {
    if (mode === 'stopped') return;
    knownUntil = Math.max(knownUntil, at + duration);
    const changes = names.map(name => trace(context(), probes[name], probes.ground, times));
    let firstFall = Infinity;
    changes.forEach((edges, index) => {
      let previous = history[index].at(-1)?.value;
      for (const edge of edges) {
        if (previous === 1 && edge.value === 0 && canTrigger(index)) firstFall = Math.min(firstFall, edge.time);
        append(index, edge.time, edge.value); previous = edge.value;
      }
    });
    if (Number.isFinite(firstFall)) {
      // One trigger per burst keeps the first start bit at a stable position.
      lastFrame = { at, duration, trigger: firstFall };
      trigger(firstFall);
    }
    draw();
  }
  function changed() {
    if (mode !== 'stopped') clearCapture();
    updateProbeControls(); draw();
  }

  // Probe leads are separate from participant wires and never connect nets.
  const leadLayer = document.createElementNS(NS, 'svg');
  leadLayer.id = prefix + 'probe-layer'; leadLayer.setAttribute('aria-hidden', 'true'); $('badge-bench').append(leadLayer);
  function drawLeads() {
    const box = $('badge-bench').getBoundingClientRect(); leadLayer.replaceChildren();
    if (!box.width) return;
    leadLayer.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    ['orange', 'blue', 'ground'].forEach((name, index) => {
      const probe = probes[name]; if (!probe) return;
      const contact = probe.id ? document.getElementById(probe.id) : $('badge-bench').querySelector(`${options.contactSelector || '.contact'}[data-board="${probe.board}"][data-pin="${probe.pin}"]`);
      if (!contact) return;
      const p = contact.getBoundingClientRect();
      // A zoomed badge may clip the contact outside its viewport.
      if (p.y < box.y || p.y > box.bottom || p.x < box.x || p.x > box.right) return;
      const x = p.x + p.width / 2 - box.x, y = p.y + p.height / 2 - box.y;
      const colour = index < 2 ? colours[index] : '#a8b3bf', sourceX = box.width * [.12, .88, .5][index];
      svg('path', { d: `M${sourceX} ${box.height} Q${sourceX} ${Math.max(y + 30, box.height - 20)},${x} ${y}`, stroke: colour, fill: 'none', 'stroke-width': 2, 'stroke-dasharray': '5 4' }, leadLayer);
      svg('circle', { cx: x, cy: y, r: 7 + index * 2, fill: 'none', stroke: colour, 'stroke-width': 2 }, leadLayer);
    });
  }
  new ResizeObserver(drawLeads).observe($('badge-bench'));
  bench.boards.forEach(b => new MutationObserver(drawLeads).observe(b.svg, { attributes: true, attributeFilter: ['viewBox'] }));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { armed = null; updateProbeControls(); } });
  document.querySelectorAll('[role="tab"]').forEach(button => button.addEventListener('click', () => requestAnimationFrame(drawLeads)));

  function data() {
    if (!capture?.data) return history;
    // Do not invent a constant voltage outside the recorded interval when zooming out.
    return capture.data.map(edges => [...edges, { time: capture.end + .001, value: null }]);
  }
  function draw() {
    const graph = $('bench-scope-svg'); graph.replaceChildren();
    const left = 65, right = 980, width = right - left, top = 34, bottom = 236;
    const x = time => left + (time - start) / span * width;
    const y = (index, value) => (index ? 200 : 105) - (value === null ? .5 : value) * 48;
    svg('rect', { x: 0, y: 0, width: 1000, height: 280, fill: '#090f16', rx: 6 }, graph);
    const defs = svg('defs', {}, graph), clip = svg('clipPath', { id: prefix + 'bench-scope-clip' }, defs);
    svg('rect', { x: left, y: top, width, height: bottom - top }, clip);
    for (let i = 0; i <= 10; i++) {
      const px = left + width * i / 10;
      svg('line', { x1: px, x2: px, y1: top, y2: bottom, stroke: '#283441', 'stroke-dasharray': '2 4' }, graph);
      svg('text', { x: px, y: 260, fill: '#aab9c9', 'text-anchor': 'middle', 'font-size': 11 }, graph, E.formatTime(start + span * i / 10 - (capture?.trigger ?? start)));
    }
    names.forEach((name, index) => {
      const result = read(name, now);
      $('probe-' + name + '-state').textContent = result.reason;
      svg('text', { x: left + 4, y: index ? 139 : 44, fill: colours[index], 'font-size': 12 }, graph, `${index + 1} · ${label(probes[name])}`);
      for (const value of [0, 1]) {
        const py = y(index, value);
        svg('line', { x1: left, x2: right, y1: py, y2: py, stroke: '#24313d' }, graph);
        svg('text', { x: left - 9, y: py + 4, fill: '#aab9c9', 'text-anchor': 'end', 'font-size': 11 }, graph, value ? '3.3 V' : '0 V');
      }
      const edges = data()[index], points = [{ time: start, value: edges.length && start >= edges[0].time ? E.valueAt(edges, start) : null }, ...edges.filter(e => e.time > start && e.time < start + span)];
      points.push({ time: start + span, value: points.at(-1).value });
      const group = svg('g', { 'clip-path': `url(#${prefix}bench-scope-clip)` }, graph);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], unknown = a.value === null;
        svg('path', { d: `M${x(a.time)} ${y(index, a.value)}H${x(b.time)}` + (a.value !== b.value ? `V${y(index, b.value)}` : ''), fill: 'none', stroke: colours[index], 'stroke-width': 2, ...(unknown ? { 'stroke-dasharray': '5 4', opacity: .65 } : {}) }, group);
      }
    });
    if (capture) svg('line', { x1: x(capture.trigger), x2: x(capture.trigger), y1: top, y2: bottom, stroke: '#718394', 'stroke-dasharray': '4 5' }, graph);
    cursors.forEach((time, index) => {
      const px = x(time); if (px < left || px > right) return;
      svg('line', { x1: px, x2: px, y1: top, y2: bottom, stroke: '#e8ecf2', 'stroke-dasharray': '3 3' }, graph);
      svg('text', { x: px + 4, y: 24, fill: '#e8ecf2', 'font-size': 12 }, graph, index ? 'B' : 'A');
    });
    $('probe-ground-state').textContent = probes.ground ? 'Scope reference' : 'Not connected';
    $('bench-scope-run').setAttribute('aria-pressed', String(mode === 'run'));
    $('bench-scope-single').setAttribute('aria-pressed', String(mode === 'single'));
    $('bench-scope-stop').setAttribute('aria-pressed', String(mode === 'stopped'));
    $('bench-scope-state').textContent = mode === 'stopped' ? 'Stopped' : !probes.ground ? 'Connect GND' : !probes.orange && !probes.blue ? 'Connect a probe' : capture?.single ? 'Single · capturing' : capture ? 'Captured · waiting for next trigger' : mode === 'single' ? 'Single · armed for a falling edge' : 'Running · waiting for a falling edge';
    if (cursors.length === 2) {
      const delta = Math.abs(cursors[1] - cursors[0]);
      $('bench-scope-measure').textContent = `Δt = ${E.formatTime(delta)}${delta ? ' · 1/Δt = ' + (1e6 / delta).toFixed(1) + ' Hz' : ''}`;
    } else $('bench-scope-measure').textContent = cursors.length ? 'Click a second point.' : 'Click two points on the waveform to measure Δt.';
  }
  $('bench-scope-svg').onclick = event => {
    const rect = event.currentTarget.getBoundingClientRect(), x = (event.clientX - rect.left) * 1000 / rect.width;
    if (x < 65 || x > 980) return;
    if (cursors.length === 2) cursors = [];
    cursors.push(start + (x - 65) / 915 * span); draw();
  };
  $('bench-scope-svg').onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || !cursors.length) return;
    event.preventDefault(); cursors[cursors.length - 1] += span / 100 * (event.key === 'ArrowLeft' ? -1 : 1); draw();
  };
  $('bench-cursors-clear').onclick = () => { cursors = []; draw(); };
  $('bench-timebase').onchange = () => {
    span = Number($('bench-timebase').value) * 10;
    start = (capture?.trigger ?? now) - span * .1;
    if (capture && !capture.data) capture.until = capture.trigger + span * .9;
    draw();
  };
  $('bench-trigger').onchange = () => { clearCapture(); draw(); };
  $('bench-scope-run').onclick = () => { mode = 'run'; clearCapture(); draw(); };
  $('bench-scope-single').onclick = () => { mode = 'single'; clearCapture(); draw(); };
  $('bench-scope-stop').onclick = () => {
    mode = 'stopped';
    if (capture && !capture.data) capture.data = history.map(edges => edges.map(e => ({ ...e })));
    if (capture && !Number.isFinite(capture.end)) capture.end = Math.max(now, knownUntil);
    draw();
  };
  $('bench-scope-fit').onclick = () => {
    if (!lastFrame) return;
    const division = divisions.find(us => us * 9 >= lastFrame.duration) || divisions.at(-1);
    $('bench-timebase').value = division; span = division * 10; start = lastFrame.trigger - span * .1; draw();
  };
  $('bench-scope-earlier').onclick = () => { start -= span * .4; draw(); };
  $('bench-scope-later').onclick = () => { start += span * .4; draw(); };
  $('bench-scope-vcd').onclick = () => {
    const channels = names.map((name, index) => {
      const edges = data()[index];
      return { name: `${name}_${probes[name] ? `badge${probes[name].board + 1}_${probes[name].pin}` : 'disconnected'}`,
        edges: [{ time: 0, value: edges.length && start >= edges[0].time ? E.valueAt(edges, start) : null }, ...edges.filter(e => e.time > start && e.time <= start + span).map(e => ({ time: e.time - start, value: e.value }))] };
    });
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([E.exportVCD(channels, span)], { type: 'text/plain' }));
    a.href = url; a.download = options.filename || 'greycat-main-scope.vcd'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const api = {
    sample, transmission, recordEdges, changed,
    takePin(contact) {
      if (!armed) return false;
      if (armed === 'ground' && contact.pin !== 'GND') { $('bench-probe-help').textContent = 'The GND clip goes to a GND pin.'; return true; }
      if (contact.pin === 'NC') { $('bench-probe-help').textContent = 'NC is not connected. Pick another pin.'; return true; }
      attach(armed, { board: contact.board, pin: contact.pin, id: contact.id }); return true;
    },
    getState: () => ({ probes: structuredClone(probes), mode, span, start, cursors: [...cursors], capture: capture ? { trigger: capture.trigger, channels: data().map(edges => edges.map(e => ({ ...e }))) } : null })
  };
  now = simulation.time * 1000;
  clearCapture(); updateProbeControls(); draw();
  return api;
};
window.BadgeScope = window.createBadgeScope();
