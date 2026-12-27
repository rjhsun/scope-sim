import { resetBoard, shortOn } from '../bench/bench';
import type { Bench, Contact } from '../bench/bench';
import { BOARDS, BOARD_NAMES, TERMINALS, pointAt } from '../bench/boards';
import type { BoardName, Point } from '../bench/boards';
import { clamp } from '../number';
import { ART, BUTTON, PCB, probeArt, probeNote } from './art';
import { $, el, refresh, watch } from './dom';
import { LAYOUTS } from './layout';
import type { LayoutName } from './layout';
import { COLORS } from './screen';
import { PROBE_NAMES, buildTags, columnX } from './tags';

type Part = 'tip' | 'clip';
interface Spot { x: number; y: number }

const SVG = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(tag: K, props: Record<string, string | number> = {}, inside = ''): SVGElementTagNameMap[K] {
  const made = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(props)) made.setAttribute(name, String(value));
  made.innerHTML = inside;
  return made;
}

/** How much larger the bench shows the probes drawn below. The wide layout has more room for them. */
const SIZES: Record<LayoutName, number> = { tall: 1.5, wide: 1.65 };
/** From the point of a tip to the start of its cable, as drawn below. A clip is less than a quarter as long. */
const LENGTH = 94;
/** How close a tip or a clip must come to a point to snap to it. */
const REACH = 24;
const CLIP = '<rect class="hit" x="-8" y="-4" width="16" height="26" rx="5"/><path class="metal" d="M-.5 0L-4 8.500h3.500zM.5 0L4 8.500h-3.500z"/><path class="body" d="M-4 8h8l-1.200 12h-5.600z"/><rect class="band" x="-3.500" y="12.500" width="7" height="2.500"/>';
const TIP = '<rect class="hit" x="-9" y="-4" width="18" height="99" rx="7"/><path class="metal" d="M0 0l-1.200 3v6h2.400v-6z"/><path class="sleeve" d="M-1.800 8h3.600l2.200 21h-8z"/><path class="body" d="M-3 80h6l-1 14h-4z"/><path class="body" d="M-4 32.500h8l1 10-.7 38a1.500 1.500 0 0 1-1.500 1.500h-5.600a1.500 1.500 0 0 1-1.500-1.500l-.7-38z"/><rect class="body" x="-7" y="29" width="14" height="4" rx="1.500"/><rect class="band" x="-4.300" y="34.500" width="8.600" height="3"/><rect class="slot" x="-2" y="44.500" width="4" height="11" rx="1"/><rect class="slide" x="-1.500" y="45.500" width="3" height="4" rx=".500"/><rect class="band" x="-4.300" y="72" width="8.600" height="5"/>';

/** A terminal of the scope is a metal socket. Its symbol ends at the place given. */
const SOCKET = '<circle r="10.500"/><circle class="lip" r="7.500"/><circle class="hole" r="4.500"/>';
const SQUARE_WAVE = (x: number, y: number) => `M${x - 21} ${y + 5}h4v-10h6.500v10h6.500v-10h4`;
/** Most scopes mark this terminal with the symbol for chassis ground. */
const CHASSIS = (x: number, y: number) => `M${x - 6.5} ${y - 6.5}v6.500l-4 6.500M${x - 17} ${y + 6.5}l4-6.500h13l-4 6.500`;

export interface BenchView {
  /** Move everything to its place in a layout. */
  arrange: (layout: LayoutName) => void;
  /** Put loose tips and clips back at rest. */
  settle: () => void;
  /** Lay out another board. */
  show: (board: BoardName) => void;
}

/** Draw the board and the probes, and let hands move them. */
export function buildBench(bench: Bench, changed: () => void): BenchView {
  let layout: LayoutName = 'tall';
  const size = () => SIZES[layout];
  /** The left and right edges of the page, from the left edge of the scope. */
  const edges = () => { const { w, out } = LAYOUTS[layout]; return { left: -out, right: w - out }; };
  /** Where loose parts lie. Null leaves a tip at rest and a clip hanging beside its tip. */
  let loose: Record<Part, Spot | null>[] = [];
  const settle = () => { loose = bench.probes.map(() => ({ tip: null, clip: null })); };
  settle();

  /** Tell the scope and the page about a change on the bench. */
  const update = () => { bench.shorted ??= shortOn(bench); changed(); refresh(); };

  // -------------------------------------------------------------- Points

  /** Where a tip or a clip can go. */
  const points = (): readonly Point[] => [...BOARDS[bench.board], ...TERMINALS];
  function spotOf({ place, at: [x, y] }: Point): Spot {
    if (place === 'Scope') return { x, y };
    const { pcb, generator } = LAYOUTS[layout];
    if (place === 'Generator') return { x: generator[x]![0], y: generator[x]![1] };
    return { x: pcb[0] + x, y: pcb[1] + y };
  }

  const onScope = (id: string | null) => id !== null && pointAt(id).place === 'Scope';

  /** Light up one point, or none. */
  function light(point: Point | null): void {
    document.querySelectorAll('.point.near').forEach((each) => each.classList.remove('near'));
    if (point) document.getElementById(`tp-${point.id}`)?.classList.add('near');
  }

  // -------------------------------------------------------------- Board

  let drawn = '';
  /** The probe whose switch or screw moved last. The drawing of the circuit shows this one. */
  let used = 0;
  function drawBoard(): void {
    const { ten, trim } = bench.probes[used]!;
    const now = JSON.stringify([bench.board, bench.shorted, layout, bench.unknowns, ...(bench.board === 'Probe' ? [used, ten, trim] : [])]);
    if (now === drawn) return;
    drawn = now;
    const [x, y] = LAYOUTS[layout].pcb;
    // A hidden part must not show its usual value.
    const hidden = Boolean(bench.unknowns.screw);
    const name = PROBE_NAMES[used]!;
    const board = bench.board === 'Probe'
      ? svg('g', { class: 'diagram', role: 'img', 'aria-label': `Circuit of ${name}. ${probeNote({ ten, trim }, hidden)}` }, `<rect class="pcb" width="${PCB.w}" height="${PCB.h}" rx="3"/>${probeArt(name, { ten, trim }, hidden)}`)
      : svg('g', {}, `<rect class="pcb" width="${PCB.w}" height="${PCB.h}" rx="7"/>${bench.unknowns.capacitor ? ART[bench.board].replace('10 nF', '?') : ART[bench.board]}`);
    board.setAttribute('transform', `translate(${x} ${y})`);
    if (bench.board === 'Digital') board.append(pushButton());
    $('layer-board').replaceChildren(board, ...(bench.board === 'Filter' ? [bananaCables()] : []));
    // Probes lie over the names, like real probes over a printed board.
    $('layer-names').replaceChildren(...points().map((point) => {
      const { x: cx, y: cy } = spotOf(point);
      // A probe hangs down from a scope terminal, so the symbol stands beside it.
      if (point.place === 'Scope') return svg('path', { class: 'mark off-board', d: (point.node === 'gnd' ? CHASSIS : SQUARE_WAVE)(cx - 16, cy) });
      return svg('text', { class: point.place === bench.board ? 'name' : 'name off-board', x: cx, y: cy + 24 }, point.name);
    }));
    $('layer-points').replaceChildren(...points().map((point) => {
      const { x: cx, y: cy } = spotOf(point);
      const { id, node, place } = point;
      const guilty = bench.shorted !== null && [bench.shorted.live.point, bench.shorted.other.point].includes(id);
      const type = `point${place === 'Scope' ? ' socket' : ''}${node === 'gnd' ? ' ground' : ''}${guilty ? ' guilty' : ''}`;
      return svg('g', { class: type, id: `tp-${id}`, transform: `translate(${cx} ${cy})` }, place === 'Scope' ? SOCKET : '<circle r="10"/><circle r="4"/>');
    }));
    const fault = $('fault');
    // Beside or above the board, so both clips stay in view.
    Object.assign(fault.style, layout === 'wide' ? { left: '552px', top: '616px', width: '450px' } : { left: `${x + 62}px`, top: `${y - 42}px`, width: `${PCB.w - 62}px` });
    if (bench.shorted) {
      const say = ({ probe, point }: Contact) => `clip ${probe < 4 ? probe + 1 : 'EXT'} on ${pointAt(point).name}`;
      const text = `${say(bench.shorted.live)} and ${say(bench.shorted.other)} meet in the scope. The board shut down.`;
      fault.querySelector('p')!.textContent = text[0]!.toUpperCase() + text.slice(1);
    }
    fault.hidden = !bench.shorted;
  }

  /** The banana cables that bring the signal and the ground of the generator to the filter board. */
  function bananaCables(): SVGElement {
    const [output, ground, input, below] = ['gen-out', 'gen-gnd', 'f-in', 'f-g1'].map((id) => spotOf(pointAt(id))) as [Spot, Spot, Spot, Spot];
    const plug = ({ x, y }: Spot, angle: number) => `<rect x="8" y="-5" width="21" height="10" rx="3" transform="translate(${x} ${y}) rotate(${angle})"/>`;
    const cable = (type: string, path: string, plugs: string) => `<g class="${type}"><path class="edge" d="${path}"/><path d="${path}"/>${plugs}</g>`;
    // The red cable passes between the settings and the terminals of the generator.
    const lane = output.y - 23;
    return svg('g', {},
      cable('banana red', `M${output.x + 18} ${output.y - 18}C${output.x + 25} ${lane - 1} ${output.x + 36} ${lane} ${output.x + 52} ${lane}H${ground.x + 8}C${ground.x + 45} ${lane} ${input.x - 50} ${input.y} ${input.x - 26} ${input.y}`, plug(output, -45) + plug(input, 180))
      + cable('banana', `M${ground.x + 26} ${ground.y}C${ground.x + 45} ${ground.y + 3} ${below.x - 45} ${below.y + 3} ${below.x - 26} ${below.y}`, plug(ground, 0) + plug(below, 180)));
  }

  function pushButton(): SVGElement {
    const made = svg('g', { class: 'push', role: 'button', tabindex: 0, 'aria-label': 'Push button on the board' }, `<rect class="part" x="${BUTTON.x - 20}" y="${BUTTON.y - 20}" width="40" height="40" rx="4"/><circle class="cap" cx="${BUTTON.x}" cy="${BUTTON.y}" r="13"/>`);
    const push = () => { bench.presses++; bench.held = true; update(); };
    const release = () => { if (bench.held) { bench.held = false; update(); } };
    made.addEventListener('pointerdown', (event) => { if (event.button === 0) { made.setPointerCapture(event.pointerId); push(); } });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'keyup', 'blur']) made.addEventListener(type, release);
    made.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (!event.repeat) push();
      event.preventDefault();
    });
    return made;
  }

  $('fault').querySelector('button')!.addEventListener('click', () => {
    const off = bench.shorted?.live.probe;
    resetBoard(bench);
    update();
    // The button is gone, so go to the clip that came off.
    if (off !== undefined) hands[off]!.clip.focus({ preventScroll: true });
  });

  function chooseBoard(name: BoardName): void {
    if (name === bench.board) return;
    // Probes on the old board go back to rest. Probes on the scope and the generator stay.
    const stays = (id: string | null) => id !== null && TERMINALS.some((each) => each.id === id);
    for (const probe of bench.probes) for (const part of ['tip', 'clip'] as const) if (!stays(probe[part])) probe[part] = null;
    settle();
    Object.assign(bench, { board: name, shorted: null, held: false });
    close();
    update();
  }
  for (const name of BOARD_NAMES) {
    const tab = el('button', { type: 'button', textContent: name, onclick: () => chooseBoard(name) });
    watch(() => { tab.ariaPressed = String(bench.board === name); });
    $('tabs').append(tab);
  }

  // -------------------------------------------------------------- Probes

  // Probes lean at rest, because they are longer than the room below their inputs.
  const home = (i: number): Spot => (layout === 'wide' ? { x: columnX(i) - 62, y: 656 } : { x: columnX(i) - 98, y: 609 });
  /** Where a loose clip hangs from its tip. */
  const hang = () => (layout === 'wide' ? [54, -7] : [60, 2]) as [number, number];
  function tipSpot(i: number): Spot {
    const { tip } = bench.probes[i]!;
    return tip === null ? loose[i]!.tip ?? home(i) : spotOf(pointAt(tip));
  }
  function clipSpot(i: number): Spot {
    const { clip } = bench.probes[i]!;
    if (clip !== null) return spotOf(pointAt(clip));
    const lying = loose[i]!.clip;
    if (lying) return lying;
    const tip = tipSpot(i);
    if (onScope(bench.probes[i]!.tip)) return { x: tip.x + 26, y: tip.y + 97 };
    // Beside the board, probes lean far over. The clip then hangs below the probe to stay in view.
    const [x, y] = LAYOUTS[layout].pcb;
    const [dx, dy] = layout === 'wide' && tip.y > y && tip.x < x + PCB.w ? [69, 21] : hang();
    return { x: clamp(tip.x + dx, edges().left + 10, edges().right - 10), y: tip.y + dy };
  }

  /** Put a tip or a clip on a point, or lay it down. */
  function attach(i: number, part: Part, point: Point | null, spot: Spot | null = null): void {
    const probe = bench.probes[i]!;
    // The clip hangs from its probe, so it comes along.
    if (part === 'tip') loose[i]!.clip = null;
    loose[i]![part] = point ? null : spot;
    probe[part] = point?.id ?? null;
  }

  // A second guard for browsers that ignore touch-action in a drawing.
  $('bench').addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });

  const hands = bench.probes.map((_, i) => {
    const group = svg('g', { style: `--ring:${COLORS[i]}` });
    const cables = [svg('path', { class: 'cable' }), svg('path', { class: 'cable stripe' })];
    const edge = svg('path', { class: 'lead-edge' });
    const lead = svg('path', { class: 'lead' });
    const clip = svg('g', { class: 'grab', tabindex: 0, role: 'button', 'aria-haspopup': 'menu' }, CLIP);
    const tip = svg('g', { class: 'grab', tabindex: 0, role: 'button', 'aria-haspopup': 'menu' }, TIP);
    // The clip lies on top, because the long body of the probe often covers it.
    group.append(...cables, edge, lead, tip, clip);
    $('layer-probes').append(group);
    dragging(tip, i, 'tip');
    dragging(clip, i, 'clip');
    return { group, cables, edge, lead, clip, tip };
  });

  const turned = (x: number, y: number) => (Math.atan2(y, x) * 180) / Math.PI - 90;
  function drawProbes(): void {
    bench.probes.forEach((probe, i) => {
      const { cables, edge, lead, clip, tip } = hands[i]!;
      const plug = { x: columnX(i), y: 511 };
      const p = tipSpot(i);
      const c = clipSpot(i);
      // Keep the body within 72 degrees of vertical, above a board point and below a scope terminal.
      const fall = plug.y - p.y;
      const side = fall > -40 && fall < 0 ? -1 : Math.sign(fall) || -1;
      // A probe on a scope terminal hangs straight down, between the board or its tabs and the first input.
      const hangs = onScope(probe.tip);
      const long = LENGTH * size();
      let lean = hangs ? 0.02 : clamp(Math.atan2(plug.x - p.x, Math.abs(fall) + 30), -1.25, 1.25);
      // At rest or on a point, a long body leans over enough to stay below the plug.
      if (side < 0 && !loose[i]!.tip) lean = (Math.sign(lean) || 1) * clamp(Math.acos(clamp((-fall - 3) / long, 0, 1)), Math.abs(lean), 1.25);
      const [dx, dy] = [Math.sin(lean), side * Math.cos(lean)];
      tip.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${turned(dx, dy)}) scale(${size()})`);
      tip.querySelector('.slide')!.setAttribute('y', probe.ten ? '50.5' : '45.5');
      const tail = { x: p.x + dx * long, y: p.y + dy * long };
      const bend = Math.min(60, (hangs ? 30 : 0) + Math.hypot(tail.x - plug.x, tail.y - plug.y) * 0.45);
      const sag = hangs ? 32 : bend;
      const path = `M${plug.x} ${plug.y}C${plug.x} ${plug.y + bend} ${tail.x + dx * sag} ${tail.y + dy * sag} ${tail.x} ${tail.y}`;
      for (const cable of cables) cable.setAttribute('d', path);

      const root = { x: p.x + dx * 33 * size(), y: p.y + dy * 33 * size() };
      const length = Math.hypot(root.x - c.x, root.y - c.y);
      let [cx, cy] = [0.6, -0.8];
      // On a scope terminal, the clip hangs down too.
      if (onScope(probe.clip) && root.y > c.y) [cx, cy] = [Math.sign(root.x - c.x) * 0.45, 0.89];
      else if (length >= 12) {
        [cx, cy] = [(root.x - c.x) / length, Math.min((root.y - c.y) / length, -0.5)];
        const full = Math.hypot(cx, cy);
        [cx, cy] = [cx / full, cy / full];
      }
      clip.setAttribute('transform', `translate(${c.x} ${c.y}) rotate(${turned(cx, cy)}) scale(${size()})`);
      const end = { x: c.x + cx * 20 * size(), y: c.y + cy * 20 * size() };
      const ground = `M${root.x} ${root.y}Q${(root.x + end.x) / 2} ${(root.y + end.y) / 2 + 10 + length * 0.12} ${end.x} ${end.y}`;
      for (const line of [edge, lead]) line.setAttribute('d', ground);
      const say = (id: string | null) => (id === null ? 'not connected' : title(pointAt(id)));
      tip.setAttribute('aria-label', `${PROBE_NAMES[i]} tip, ${say(probe.tip)}`);
      clip.setAttribute('aria-label', `${PROBE_NAMES[i]} ground clip, ${say(probe.clip)}`);
    });
  }

  function dragging(handle: SVGGElement, i: number, part: Part): void {
    let grip: { dx: number; dy: number; start: Spot; moved: boolean } | null = null;
    let near: Point | null = null;
    const onStage = (event: PointerEvent): Spot => {
      const box = $('stage').getBoundingClientRect();
      const scale = box.width / edges().right;
      return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
    };
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const start = onStage(event);
      const spot = part === 'tip' ? tipSpot(i) : clipSpot(i);
      grip = { dx: spot.x - start.x, dy: spot.y - start.y, start, moved: false };
      // Raise the probe before capturing, because moving an element releases its capture.
      const layer = $('layer-probes');
      if (layer.lastChild !== handle.parentNode) layer.append(handle.parentNode!);
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', (event) => {
      if (!grip) return;
      if (!event.buttons) { drop(); return; }
      const spot = onStage(event);
      if (!grip.moved && Math.hypot(spot.x - grip.start.x, spot.y - grip.start.y) < 4) return;
      grip.moved = true;
      const { h } = LAYOUTS[layout];
      const { left, right } = edges();
      const at = { x: clamp(spot.x + grip.dx, left + 4, right - 4), y: clamp(spot.y + grip.dy, 4, h - 6) };
      const [close] = points().map((point) => {
        const { x, y } = spotOf(point);
        return { point, gap: Math.hypot(x - at.x, y - at.y) };
      }).sort((a, b) => a.gap - b.gap);
      near = close && close.gap < REACH ? close.point : null;
      light(near);
      const before = bench.probes[i]![part];
      // A tip reads each point it passes. A clip connects only when let go, so it can pass live points.
      if (part === 'tip') attach(i, part, near, at);
      else attach(i, part, null, near ? spotOf(near) : at);
      if (bench.probes[i]![part] !== before) update(); else drawProbes();
    });
    const drop = () => {
      if (!grip) return;
      const { moved } = grip;
      const target = near;
      grip = near = null;
      light(null);
      // The probe was raised for the drag. Put it back, so Tab still goes from probe 1 to EXT.
      const focused = document.activeElement === handle;
      $('layer-probes').append(...hands.map(({ group }) => group));
      if (focused) handle.focus({ preventScroll: true });
      if (!moved) { openPoints(i, part); return; }
      const spot = loose[i]![part];
      const rest = part === 'tip' ? home(i) : { x: home(i).x + hang()[0], y: home(i).y + hang()[1] };
      if (target) attach(i, part, target);
      else if (spot && Math.hypot(spot.x - rest.x, spot.y - rest.y) < 40) attach(i, part, null);
      update();
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) handle.addEventListener(type, drop);
    handle.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      openPoints(i, part);
      event.preventDefault();
    });
  }

  // -------------------------------------------------------------- List of points

  /** Names for lists. */
  function title(point: Point): string {
    return point.place === 'Scope' || point.place === 'Generator' ? `${point.place} ${point.name}` : point.name;
  }

  /** List the points for one tip or clip. The list keeps clear of the board, and the focused point lights up. */
  const list = $('tp-menu');
  const close = () => { if (!list.hidden) { list.hidden = true; light(null); } };
  function openPoints(i: number, part: Part): void {
    $('probe-panel').hidden = true;
    const back = () => { close(); hands[i]![part].focus(); };
    const add = (name: string, point: Point | null) => {
      const item = el('button', { type: 'button', role: 'menuitem', textContent: name });
      item.addEventListener('click', () => { attach(i, part, point); back(); update(); });
      item.addEventListener('focus', () => light(point));
      // One row has the focus and the light, whether keys or a pointer chose it.
      item.addEventListener('pointerenter', () => item.focus({ preventScroll: true }));
      if (point && point.id === bench.probes[i]![part]) { item.classList.add('on'); item.ariaCurrent = 'true'; }
      return item;
    };
    const grounds = points().filter(({ node }) => node === 'gnd');
    const signals = points().filter(({ node }) => node !== 'gnd');
    const items = [add('Disconnect', null), ...(part === 'tip' ? [...signals, ...grounds] : [...grounds, ...signals]).map((point) => add(title(point), point))];
    const heading = `${PROBE_NAMES[i]} ${part === 'tip' ? 'tip' : 'ground clip'}`;
    list.replaceChildren(el('h3', { role: 'presentation' }, heading), el('div', { role: 'presentation' }, ...items));
    list.style.setProperty('--ring', COLORS[i]!);
    list.ariaLabel = `Points for ${heading}`;
    list.hidden = false;
    const [left, bottom] = layout === 'wide' ? [580, 658] : [LAYOUTS.tall.pcb[0] - 8 - list.offsetWidth, 706];
    Object.assign(list.style, { left: `${left}px`, top: `${bottom - list.offsetHeight}px` });
    (items.find((item) => item.classList.contains('on')) ?? items[1])?.focus();
    list.onkeydown = (event) => {
      if (event.key === 'Escape') back();
      // The browser then moves on from the tip or clip that opened the list.
      if (event.key === 'Tab') { back(); return; }
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (!step) return;
      items[(items.findIndex((item) => item === document.activeElement) + step + items.length) % items.length]!.focus();
      event.preventDefault();
    };
    list.onpointerleave = () => light(null);
  }
  // Tab leaves the list. A click can report no new focus, so it must not count.
  list.addEventListener('focusout', ({ relatedTarget }) => { if (relatedTarget instanceof Node && !list.contains(relatedTarget)) close(); });
  document.addEventListener('pointerdown', ({ target }) => {
    if (!list.contains(target as Node)) close();
    if (!$('probe-panel').contains(target as Node)) $('probe-panel').hidden = true;
  });

  buildTags(bench, {
    changed,
    height: () => LAYOUTS[layout].h,
    closeList: close,
    use: (i) => { used = i; },
  });
  watch(() => { drawBoard(); drawProbes(); });

  return {
    arrange: (name) => {
      if (name === layout) return;
      layout = name;
      settle();
      close();
      $('probe-panel').hidden = true;
      drawBoard();
      drawProbes();
    },
    settle,
    show: (name) => { used = 0; chooseBoard(name); },
  };
}
