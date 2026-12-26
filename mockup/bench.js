// Probes, boards, function generator and challenge card.
'use strict';

const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, props = {}, ...children) {
  const made = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(props)) made.setAttribute(name, value);
  made.append(...children);
  return made;
}

// ---------------------------------------------------------------- Boards

let board = 'Filter';
let shorted = null;
const points = () => [...BOARDS[board].points, ...FIXED];
/** Where a tip or a clip can go. The small pads are for ground springs only. */
const targets = () => points().filter((p) => !p.pad);

function drawBoard() {
  $('layer-board').innerHTML = `<g transform="translate(${PCB.x} ${PCB.y})">${boardFrame()}${BOARDS[board].art}</g>`;
  if (board === 'Digital') {
    const press = svg('g', { class: 'push', role: 'button', tabindex: 0, 'aria-label': 'Push button' }, svg('rect', { class: 'part', x: at(504, 0)[0], y: at(0, 38)[1], width: 40, height: 40, rx: 4 }), svg('circle', { class: 'cap', cx: at(524, 0)[0], cy: at(0, 58)[1], r: 13 }));
    const push = () => { pressedAt = now(); };
    press.addEventListener('pointerdown', push);
    press.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { push(); event.preventDefault(); } });
    const label = svg('text', { class: 'silk', x: at(524, 0)[0], y: at(0, 92)[1] });
    label.textContent = 'Press';
    $('layer-board').append(press, label);
  }
  $('layer-points').replaceChildren(...points().map((p) => {
    const made = svg('g', { class: `point${p.ground ? ' ground' : ''}${p.off ? ' off-board' : ''}`, id: `tp-${p.id}` });
    made.innerHTML = p.pad ? `<circle cx="${p.x}" cy="${p.y}" r="5"/><circle cx="${p.x}" cy="${p.y}" r="1.800"/>` : `<circle cx="${p.x}" cy="${p.y}" r="10"/><circle cx="${p.x}" cy="${p.y}" r="4"/><text x="${p.x}" y="${p.y + 24}">${p.name}</text>`;
    return made;
  }));
  $('fault').hidden = !shorted;
  if (shorted) $('fault').querySelector('p').textContent = `A ground clip touched ${shorted.name}. The scope ties every ground clip to earth, so the clip shorted this point. The board shut down.`;
}

// ---------------------------------------------------------------- Probes

const columnX = (i) => 598 + 88 * i;
const home = (i, part) => (part === 'tip' ? { x: columnX(i) - 16, y: 594 } : { x: columnX(i) + 16, y: 584 });
const park = (i, part) => ({ ...home(i, part), tp: null });
const makeProbes = () => [0, 1, 2, 3, 4].map((i) => ({ tip: park(i, 'tip'), clip: park(i, 'clip'), ten: true, trim: [0.22, -0.18, 0.12, -0.25, 0.1][i], spring: false }));
let probes = makeProbes();
const probeNames = ['Probe 1', 'Probe 2', 'Probe 3', 'Probe 4', 'EXT probe'];

/** What the scope needs to know about the probe on one input. */
function probeAt(i) {
  const probe = probes[i];
  const tip = points().find((p) => p.id === probe.tip.tp);
  const board = tip && !tip.off;
  // One ground clip anywhere, or the generator cable on the filter board, ties the board to earth.
  const grounded = !board || BOARDS.Filter.points.includes(tip) || probes.some((p) => BOARDS_GROUND(p.clip.tp));
  return { ten: probe.ten, trim: probe.trim, grounded, node: tip ? (shorted && board ? 'gnd' : tip.node) : null };
}
const BOARDS_GROUND = (id) => BOARDS[board].points.some((p) => p.id === id && p.ground);

/** A loose ground clip hangs beside its tip. */
function hangClip(i) {
  const { tip, clip } = probes[i];
  if (probes[i].spring) {
    // A spring only reaches the pad beside its own test point.
    const pad = BOARDS[board].points.find((p) => p.pad && p.by === tip.tp);
    probes[i].clip = pad ? { x: pad.x, y: pad.y, tp: pad.id } : { x: tip.x, y: tip.y, tp: null };
  } else if (!clip.tp) {
    // Beside the board, probes lean far over. The clip then hangs below the probe to stay in view.
    const [dx, dy] = layout === 'wide' && tip.y > PCB.y && tip.x < PCB.x + PCB.w ? [42, 14] : [32, -10];
    probes[i].clip = { x: clamp(tip.x + dx, 10, LAYOUTS[layout].w - 10), y: tip.y + dy, tp: null };
  }
}
function setSpring(i, spring) {
  const probe = probes[i];
  probe.spring = spring;
  probe.clip.tp = null;
  hangClip(i);
  drawProbes(); refresh();
}
/** Put every probe back on its point after the points move. */
function placeProbes() {
  probes.forEach((probe, i) => {
    for (const part of ['tip', 'clip']) {
      const p = points().find((q) => q.id === probe[part].tp);
      probe[part] = p ? { x: p.x, y: p.y, tp: p.id } : park(i, part);
    }
    hangClip(i);
  });
}

function attach(i, part, p) {
  probes[i][part] = p ? { x: p.x, y: p.y, tp: p.id } : park(i, part);
  if (part === 'tip' || !p) hangClip(i);
  if (part === 'clip' && p && !p.ground) {
    if (p.off) { toast('That output cannot take a ground clip'); probes[i].clip.tp = null; hangClip(i); } else shorted = p;
  }
  drawBoard();
}

/** From the point of a tip to the start of its cable. A clip is less than a quarter as long. */
const LENGTH = 94;
const parts = [];
function buildProbes() {
  probes.forEach((_, i) => {
    const group = svg('g', { style: `--ring:${COLORS[i]}` });
    const cables = [svg('path', { class: 'cable' }), svg('path', { class: 'cable stripe' })];
    const edge = svg('path', { class: 'lead-edge' });
    const lead = svg('path', { class: 'lead' });
    const clip = svg('g', { class: 'grab', tabindex: 0, role: 'button', 'aria-label': `${probeNames[i]} ground clip` });
    clip.innerHTML = '<rect class="hit" x="-10" y="-6" width="20" height="32" rx="6"/><path class="metal" d="M-.5 0L-4 8.500h3.500zM.5 0L4 8.500h-3.500z"/><path class="body" d="M-4 8h8l-1.200 12h-5.600z"/><rect class="band" x="-3.500" y="12.500" width="7" height="2.500"/>';
    const tip = svg('g', { class: 'grab', tabindex: 0, role: 'button', 'aria-label': `${probeNames[i]} tip` });
    tip.innerHTML = '<rect class="hit" x="-11" y="-5" width="22" height="100" rx="8"/><path class="metal" d="M0 0l-1.200 3v6h2.400v-6z"/><path class="sleeve" d="M-1.800 8h3.600l2.200 21h-8z"/><path class="body" d="M-3 80h6l-1 14h-4z"/><path class="body" d="M-4 32.500h8l1 10-.7 38a1.500 1.500 0 0 1-1.500 1.500h-5.600a1.500 1.500 0 0 1-1.500-1.500l-.7-38z"/><rect class="body" x="-7" y="29" width="14" height="4" rx="1.500"/><rect class="band" x="-4.300" y="34.500" width="8.600" height="3"/><rect class="slot" x="-2" y="44.500" width="4" height="11" rx="1"/><rect class="slide" x="-1.500" y="45.500" width="3" height="4" rx=".500"/><rect class="band" x="-4.300" y="72" width="8.600" height="5"/>';
    group.append(...cables, edge, lead, clip, tip);
    $('layer-probes').append(group);
    parts.push({ group, cables, edge, lead, clip, tip });
    dragging(tip, i, 'tip');
    dragging(clip, i, 'clip');
  });
}

function drawProbes() {
  checkUndo();
  probes.forEach((probe, i) => {
    const { cables, edge, lead, clip, tip } = parts[i];
    const plug = { x: columnX(i), y: 497 };
    const p = probe.tip; const c = probe.clip;
    let dx = plug.x - p.x; let dy = plug.y - p.y;
    // Keep the body within 65 degrees of vertical, above a board point and below a scope terminal.
    const side = dy > -40 && dy < 0 ? -1 : Math.sign(dy) || -1;
    const lean = clamp(Math.atan2(dx, Math.abs(dy) + 30), -1.13, 1.13);
    dx = Math.sin(lean); dy = side * Math.cos(lean);
    const turn = (x, y) => (Math.atan2(y, x) * 180) / Math.PI - 90;
    tip.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${turn(dx, dy)})`);
    tip.querySelector('.slide').setAttribute('y', probe.ten ? 50.5 : 45.5);
    const tail = { x: p.x + dx * LENGTH, y: p.y + dy * LENGTH };
    const far = Math.hypot(tail.x - plug.x, tail.y - plug.y);
    const bend = Math.min(60, far * 0.45);
    const path = `M${plug.x} ${plug.y}C${plug.x} ${plug.y + bend} ${tail.x + dx * bend} ${tail.y + dy * bend} ${tail.x} ${tail.y}`;
    cables.forEach((cable) => cable.setAttribute('d', path));

    const root = { x: p.x + dx * 33, y: p.y + dy * 33 };
    let cx = root.x - c.x; let cy = root.y - c.y;
    const length = Math.hypot(cx, cy);
    if (length < 12) { cx = 0.6; cy = -0.8; } else { cx /= length; cy = Math.min(cy / length, -0.5) ; const n = Math.hypot(cx, cy); cx /= n; cy /= n; }
    clip.setAttribute('transform', `translate(${c.x} ${c.y}) rotate(${turn(cx, cy)})`);
    const end = { x: c.x + cx * 20, y: c.y + cy * 20 };
    const sag = 10 + length * 0.12;
    let path2 = `M${root.x} ${root.y}Q${(root.x + end.x) / 2} ${(root.y + end.y) / 2 + sag} ${end.x} ${end.y}`;
    if (probe.spring) {
      // A stiff wire beside the tip. Its point rests on the pad, or hangs free.
      const foot = c.tp ? c : { x: p.x + dx * 6 + dy * 13, y: p.y + dy * 6 - dx * 13 };
      const elbow = { x: foot.x + dx * 20, y: foot.y + dy * 20 };
      path2 = `M${root.x} ${root.y}L${elbow.x} ${elbow.y}L${foot.x} ${foot.y}`;
    }
    clip.style.display = probe.spring ? 'none' : '';
    lead.setAttribute('class', probe.spring ? 'lead spring' : 'lead');
    for (const line of [edge, lead]) line.setAttribute('d', path2);
    const say = (part) => points().find((q) => q.id === probe[part].tp)?.name ?? 'not connected';
    tip.setAttribute('aria-label', `${probeNames[i]} tip, ${say('tip')}`);
    clip.setAttribute('aria-label', `${probeNames[i]} ground clip, ${say('clip')}`);
  });
}

function dragging(handle, i, part) {
  let grip = null; let near = null;
  const stagePoint = (event) => { const box = $('stage').getBoundingClientRect(); return { x: (event.clientX - box.left) / stageScale, y: (event.clientY - box.top) / stageScale }; };
  const mark = (p) => {
    if (near) $(`tp-${near.id}`)?.classList.remove('near');
    near = p;
    if (near) $(`tp-${near.id}`)?.classList.add('near');
  };
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const start = stagePoint(event); const spot = probes[i][part];
    grip = { dx: spot.x - start.x, dy: spot.y - start.y, start, moved: false };
    // Raise the probe before capturing, because moving an element releases its capture.
    const layer = $('layer-probes');
    if (layer.lastChild !== handle.parentNode) layer.append(handle.parentNode);
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', (event) => {
    if (!grip) return;
    if (!event.buttons) return drop();
    const spot = stagePoint(event);
    if (!grip.moved && Math.hypot(spot.x - grip.start.x, spot.y - grip.start.y) < 4) return;
    grip.moved = true;
    const x = clamp(spot.x + grip.dx, 4, LAYOUTS[layout].w - 4); const y = clamp(spot.y + grip.dy, 4, LAYOUTS[layout].h - 6);
    const close = targets().map((p) => ({ p, gap: Math.hypot(p.x - x, p.y - y) })).sort((a, b) => a.gap - b.gap)[0];
    mark(close.gap < 24 ? close.p : null);
    probes[i][part] = near ? { x: near.x, y: near.y, tp: part === 'tip' ? near.id : null } : { x, y, tp: null };
    if (part === 'tip') hangClip(i);
    drawProbes();
  });
  const drop = () => {
    if (!grip) return;
    const { moved } = grip;
    const target = near;
    grip = null;
    mark(null);
    // The probe was raised for the drag. Put it back, so Tab still goes from probe 1 to EXT.
    const focused = document.activeElement === handle;
    $('layer-probes').append(...parts.map((each) => each.group));
    if (focused) handle.focus({ preventScroll: true });
    if (!moved) return openPoints(i, part);
    const spot = probes[i][part]; const rest = home(i, part);
    if (target) attach(i, part, target);
    else if (Math.hypot(spot.x - rest.x, spot.y - rest.y) < 40) attach(i, part, null);
    drawProbes();
  };
  handle.addEventListener('pointerup', drop);
  handle.addEventListener('pointercancel', drop);
  handle.addEventListener('lostpointercapture', drop);
  handle.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { openPoints(i, part); event.preventDefault(); } });
}

/** List the points for one tip or clip. The list keeps clear of the board, and the focused point lights up. */
function openPoints(i, part) {
  const list = $('tp-menu');
  $('probe-panel').hidden = true;
  const show = (p) => { document.querySelectorAll('.point.near').forEach((e) => e.classList.remove('near')); if (p) $(`tp-${p.id}`).classList.add('near'); };
  const close = () => { list.hidden = true; show(null); parts[i][part].focus(); };
  const add = (name, p) => {
    const item = el('button', { type: 'button', role: 'menuitem', textContent: name, onclick: () => { attach(i, part, p); drawProbes(); close(); }, onfocus: () => show(p), onpointerenter: () => show(p) });
    if (p && p.id === probes[i][part].tp) { item.classList.add('on'); item.ariaCurrent = 'true'; }
    return item;
  };
  const grounds = targets().filter((p) => p.ground);
  const signals = targets().filter((p) => !p.ground);
  const title = (p) => {
    if (p.place) return `${p.place} ${p.name}`;
    const twins = BOARDS[board].points.filter((q) => !q.pad && q.name === p.name);
    return `${p.name}${twins.length > 1 ? ` ${twins.indexOf(p) + 1}` : ''}`;
  };
  list.replaceChildren(add('Disconnect', null), ...(part === 'tip' ? [...signals, ...grounds] : [...grounds, ...signals]).map((p) => add(title(p), p)));
  list.ariaLabel = `Points for ${probeNames[i]} ${part === 'tip' ? 'tip' : 'ground clip'}`;
  list.hidden = false;
  if (layout === 'wide') { list.style.left = '580px'; list.style.top = `${644 - list.offsetHeight}px`; } else { list.style.left = `${PCB.x - 8 - list.offsetWidth}px`; list.style.top = `${692 - list.offsetHeight}px`; }
  (list.querySelector('.on') ?? list.children[1]).focus();
  list.onkeydown = (event) => {
    if (event.key === 'Escape') close();
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) { const all = [...list.children]; all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus(); event.preventDefault(); }
  };
  list.onpointerleave = () => show(null);
}
document.addEventListener('pointerdown', (event) => {
  const list = $('tp-menu');
  if (!list.hidden && !list.contains(event.target)) { list.hidden = true; document.querySelectorAll('.point.near').forEach((e) => e.classList.remove('near')); }
  if (!$('probe-panel').contains(event.target)) $('probe-panel').hidden = true;
});

const trimKnob = (which, size, name) => knob({
  name, size, screw: true, travel: 3, quick: true, text: () => 'Adjust while watching a square wave',
  turn: (n) => { const probe = probes[which()]; probe.trim = clamp(Math.round((probe.trim + n * 0.01) * 100) / 100, -0.4, 0.4); },
});

/** The switches on a probe are small, so a touch opens a larger copy of them. */
let panelProbe = 0;
function buildProbePanel() {
  const panel = $('probe-panel');
  const title = el('h3');
  const pair = (name, get, set, options) => {
    const buttons = options.map(([label, value]) => {
      const button = el('button', { type: 'button', textContent: label, onclick: () => { set(value); refresh(); } });
      watchers.push(() => { button.ariaPressed = String(get() === value); });
      return button;
    });
    return el('div', { className: 'pair', role: 'group', ariaLabel: name }, name, ...buttons);
  };
  panel.append(title,
    pair('Switch', () => probes[panelProbe].ten, (v) => { probes[panelProbe].ten = v; drawProbes(); }, [['1x', false], ['10x', true]]),
    pair('Ground', () => probes[panelProbe].spring, (v) => setSpring(panelProbe, v), [['Lead', false], ['Spring', true]]),
    el('div', { className: 'pair' }, 'Compensation', trimKnob(() => panelProbe, 44, 'Compensation screw')));
  watchers.push(() => { title.textContent = panel.ariaLabel = probeNames[panelProbe]; });
}
function openProbePanel(i) {
  const panel = $('probe-panel');
  panelProbe = i;
  refresh();
  $('tp-menu').hidden = true;
  panel.hidden = false;
  panel.style.left = `${clamp(columnX(i) - panel.offsetWidth / 2, 6, 1002 - panel.offsetWidth)}px`;
  panel.style.top = `${Math.min(502, LAYOUTS[layout].h - 4 - panel.offsetHeight)}px`;
}

function buildTags() {
  const LEAD = '<svg viewBox="0 0 18 14"><path d="M2 3c5 0 3 8 8 8s3-6 6-6"/></svg>';
  const SPRING = '<svg viewBox="0 0 18 14"><path d="M1 7h3l1.500-4 2.500 8 2.500-8 2.500 8 1.500-4h3"/></svg>';
  probes.forEach((_, i) => {
    const ratio = el('button', { type: 'button', onclick: () => { probes[i].ten = !probes[i].ten; drawProbes(); refresh(); } });
    const lead = el('button', { type: 'button', onclick: () => setSpring(i, !probes[i].spring) });
    watchers.push(() => {
      ratio.textContent = probes[i].ten ? '10x' : '1x';
      ratio.title = ratio.ariaLabel = `${probeNames[i]} switch, ${ratio.textContent}`;
      lead.innerHTML = probes[i].spring ? SPRING : LEAD;
      lead.title = lead.ariaLabel = `${probeNames[i]} ground, ${probes[i].spring ? 'short spring' : 'long lead'}`;
    });
    const tag = el('div', { className: 'tag', style: `left:${columnX(i) - 42 - 435}px;--ring:${COLORS[i]}` }, ratio, trimKnob(() => i, 18, `${probeNames[i]} compensation screw`), lead);
    let touched = false;
    tag.addEventListener('pointerdown', (event) => { touched = event.pointerType === 'touch'; if (touched) event.stopPropagation(); }, true);
    tag.addEventListener('click', (event) => { if (touched) { event.stopPropagation(); openProbePanel(i); touched = false; } }, true);
    $('tags').append(tag);
  });
  for (const name of Object.keys(BOARDS)) {
    const tab = el('button', { type: 'button', textContent: name, onclick: () => chooseBoard(name) });
    watchers.push(() => { tab.ariaPressed = String(board === name); });
    $('tabs').append(tab);
  }
}
function chooseBoard(name) {
  if (name === board) return;
  // Probes on the old board go back to rest. Probes on the scope and generator stay.
  probes.forEach((probe, i) => ['tip', 'clip'].forEach((part) => { if (!FIXED.some((p) => p.id === probe[part].tp)) probe[part] = park(i, part); }));
  probes.forEach((_, i) => hangClip(i));
  board = name; shorted = null;
  drawBoard(); drawProbes(); refresh();
}

// ---------------------------------------------------------------- Generator

const fine = { freq: false, ampl: false };
function buildGenerator() {
  const shapes = { sine: 'M2 8c4-9 8-9 11 0s7 9 11 0', square: 'M2 12V3h10v9h11V3', triangle: 'M2 8l5-6 10 11 6-6', pulse: 'M2 12h5V3h4v9h12' };
  for (const [shape, d] of Object.entries(shapes)) {
    const button = el('button', { type: 'button', ariaLabel: shape, title: shape, onclick: () => { gen.shape = shape; refresh(); } });
    button.innerHTML = `<svg viewBox="0 0 26 15"><path d="${d}"/></svg>`;
    watchers.push(() => { button.ariaPressed = String(gen.shape === shape); });
    $('gen-waves').append(button);
  }
  const scaled = (name, low, high) => (n) => {
    const near = fine[name] ? Number((gen[name] * 1.01 ** n).toPrecision(3)) : step125(gen[name], n);
    gen[name] = clamp(near, low, high);
  };
  const knobs = {
    freq: knob({ name: 'Generator frequency', size: 28, turn: scaled('freq', 1, 25e6), push: () => { fine.freq = !fine.freq; }, text: () => si(gen.freq, 'Hz') }),
    ampl: knob({ name: 'Generator amplitude', size: 28, turn: scaled('ampl', 0.02, 10), push: () => { fine.ampl = !fine.ampl; }, text: () => si(gen.ampl, 'V') }),
    offset: knob({ name: 'Generator offset', size: 28, travel: 6, quick: true, turn: (n) => { gen.offset = clamp(Math.round((gen.offset + n * 0.05) * 100) / 100, -5, 5); }, push: () => { gen.offset = 0; }, text: () => si(gen.offset, 'V') }),
    duty: knob({ name: 'Generator pulse duty cycle', size: 28, travel: 6, quick: true, turn: (n) => { gen.duty = clamp(Math.round((gen.duty + n * 0.01) * 100) / 100, 0.05, 0.95); }, push: () => { gen.duty = 0.2; }, text: () => `${Math.round(gen.duty * 100)} %` }),
  };
  const settings = {
    freq: ['Frequency', () => si(gen.freq, 'Hz')], ampl: ['Amplitude', () => `${si(gen.ampl, 'V')}pp`],
    offset: ['Offset', () => si(gen.offset, 'V')], duty: ['Duty', () => `${Math.round(gen.duty * 100)} %`],
  };
  for (const [name, [label, text]] of Object.entries(settings)) {
    const value = el('output');
    const row = el('div', { className: 'setting' }, knobs[name], label, value);
    // Only a pulse has a duty cycle to set.
    watchers.push(() => { value.textContent = text(); if (name === 'duty') row.hidden = gen.shape !== 'pulse'; });
    $('gen-settings').append(row);
  }
  watchers.push(() => { knobs.freq.fine(fine.freq); knobs.ampl.fine(fine.ampl); });
}

// ---------------------------------------------------------------- Challenge

const CHALLENGES = ['Compensate a probe', 'Identify a waveform', 'Measure ripple', 'Measure rise time', 'Find a cutoff', 'Stabilize a burst', 'Catch a button press', 'Find a rare glitch', 'Find a hidden tone', 'Spot an alias'];
function buildChallenge() {
  $('challenge-pick').append(el('option', { value: 'start', textContent: 'Start here' }));
  CHALLENGES.forEach((name, i) => $('challenge-pick').append(el('option', { value: i, textContent: `${i + 1}. ${name}` })));
  const show = () => {
    const body = $('challenge-body');
    if ($('challenge-pick').value === 'start') { body.innerHTML = `<ol>${$('start-steps').innerHTML}</ol><p>Then choose a challenge from the list above.</p>`; return; }
    if ($('challenge-pick').value !== '1') { body.innerHTML = '<p>This mockup only includes challenge 2.</p>'; return; }
    body.innerHTML = `<form><p>Connect to point A on the Mystery board. Describe the signal.</p>
      <label class="field">Shape <select name="shape"><option value="">Choose</option><option>Sine</option><option>Square</option><option>Triangle</option><option>Pulse</option></select></label>
      <label class="field">Frequency <input name="freq" autocomplete="off" placeholder="1.5k"></label>
      <label class="field">Peak to peak <input name="ampl" autocomplete="off" placeholder="500m"></label>
      <label class="field">Offset <input name="offset" autocomplete="off" placeholder="0"></label>
      <div class="actions"><button type="submit" class="main">Check</button><button type="button" class="show">Show answer</button></div><p id="verdict" role="status"></p></form>`;
    const get = (name) => body.querySelector(`[name=${name}]`).value;
    const say = (text, good) => { $('verdict').textContent = text; $('verdict').className = good ? 'good' : 'off'; };
    body.querySelector('.show').onclick = () => say('Triangle, 3.20 kHz, 1.40 V peak to peak, 600 mV offset.', true);
    body.querySelector('form').onsubmit = (event) => {
      event.preventDefault();
      const near = (value, goal, room = 0.05) => Math.abs(value - goal) <= Math.abs(goal) * room;
      const freq = parseSi(get('freq')); const ampl = parseSi(get('ampl')); const offset = parseSi(get('offset'));
      if (near(ampl, 0.14) || near(ampl, 14)) say('The voltage is off by 10. Compare the probe switch with the Probe softkey.');
      else if (get('shape') !== 'Triangle') say('Check the shape.');
      else if (!near(freq, 3200)) say('Check the frequency.');
      else if (!near(ampl, 1.4)) say('Check the peak to peak voltage.');
      else if (!near(offset, 0.6, 0.12)) say('Check the offset. Use DC coupling and read the mean.');
      else say('Correct.', true);
    };
  };
  $('challenge-pick').addEventListener('change', show);
  $('challenge-pick').value = 'start';
  show();
}

// ---------------------------------------------------------------- Page

let layout = null;
/** Use the layout that gives larger controls. Prefer the tall one when they are close. */
function fit() {
  const { clientWidth, clientHeight } = document.documentElement;
  const scale = ({ w, h }, width, height) => Math.min((width - 12) / w, (height - 12) / h, 2);
  const tall = scale(LAYOUTS.tall, clientWidth, clientHeight); const wide = scale(LAYOUTS.wide, clientWidth, clientHeight);
  const best = wide > tall * 1.06 ? 'wide' : 'tall';
  document.body.classList.toggle('small', Math.max(tall, wide) < 0.85);
  if (best !== layout) setLayout(best);
  const box = $('fit').getBoundingClientRect();
  const { w, h } = LAYOUTS[layout];
  stageScale = scale(LAYOUTS[layout], box.width, box.height);
  $('stage').style.transform = `translate(${(box.width - w * stageScale) / 2}px, ${(box.height - h * stageScale) / 2}px) scale(${stageScale})`;
}
function setLayout(name) {
  layout = name;
  const { w, h } = LAYOUTS[name];
  placePoints(LAYOUTS[name]);
  $('stage').className = name;
  for (const box of [$('stage'), $('bench')]) Object.assign(box.style, { width: `${w}px`, height: `${h}px` });
  $('bench').setAttribute('viewBox', `0 0 ${w} ${h}`);
  Object.assign($('fault').style, { left: `${PCB.x}px`, top: `${PCB.y}px` });
  $('tp-menu').hidden = $('probe-panel').hidden = true;
  placeProbes(); drawBoard(); drawProbes();
}

/** Bench settings that Undo brings back. */
const benchState = () => ({ probes: structuredClone(probes), board, shorted, gen: { ...gen }, fine: { ...fine } });
function restoreBench(saved) {
  ({ probes, board, shorted } = saved);
  Object.assign(gen, saved.gen); Object.assign(fine, saved.fine);
  placeProbes(); drawBoard(); drawProbes();
}
function resetBench() {
  shorted = null; board = 'Filter';
  Object.assign(gen, { shape: 'sine', freq: 1000, ampl: 2, offset: 0, duty: 0.2 });
  Object.assign(fine, { freq: false, ampl: false });
  startBench();
}

// The page follows the system theme until the key picks the other one.
const systemTheme = () => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
function setTheme(theme) { document.documentElement.dataset.theme = theme; }
function switchTheme() {
  const now = document.documentElement.dataset.theme;
  const next = (now === 'system' ? systemTheme() : now) === 'dark' ? 'light' : 'dark';
  setTheme(next === systemTheme() ? 'system' : next);
  try { localStorage.setItem('scope-sim-theme', document.documentElement.dataset.theme); } catch { /* Storage can be off. */ }
}
let startTheme = 'system';
try { startTheme = localStorage.getItem('scope-sim-theme') ?? 'system'; } catch { /* Storage can be off. */ }

/** The starting setup shows a steady sine, so the first look at the screen makes sense. */
function startBench() {
  S = defaults();
  Object.assign(S.ch[0], { ratio: 10, scale: 0.05 });
  selected = 0; capture = null;
  openMenu('ch0');
  probes = makeProbes();
  attach(0, 'tip', BOARDS[board].points.find((p) => !p.ground));
  attach(0, 'clip', BOARDS[board].points.find((p) => p.ground && !p.pad));
  drawProbes();
}

buildPanel();
buildTags();
buildGenerator();
buildChallenge();
buildProbePanel();
buildProbes();
fit();
startBench();
$('fault').querySelector('button').onclick = () => {
  probes.forEach((probe, i) => { const p = points().find((q) => q.id === probe.clip.tp); if (p && !p.ground) { probe.clip.tp = null; hangClip(i); } });
  shorted = null; drawBoard(); drawProbes();
};
setTheme(startTheme);
new ResizeObserver(fit).observe($('fit'));
refresh();
requestAnimationFrame(frame);
