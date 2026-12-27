import type { Page } from '@playwright/test';
import { addPeakToPeak, center, connect, connectInput, dial, drag, expect, hand, key, peakToPeak, press, screen, test } from './page';

const TIME = 'Time per division';
/** The end of a tip, wherever it rests. */
const end = (page: Page, name: string) => center(hand(page, name).locator('.metal'));

test('starts with nothing connected', async ({ page }) => {
  for (const name of ['Probe 1', 'Probe 2', 'Probe 3', 'Probe 4', 'EXT probe']) {
    for (const part of ['tip', 'ground clip']) await expect(hand(page, `${name} ${part}`)).toHaveAttribute('aria-label', `${name} ${part}, not connected`);
  }
  await expect(screen(page)).toHaveText(/^Not triggered\./);
  await connectInput(page);
  await expect(screen(page)).toHaveText(/^Triggered\. 100.µs per division\. Channel 1 at 500.mV per division, DC coupling, 10x probe\./);
});

test('fits the window, and every challenge fits its card', async ({ page }) => {
  const { width, height } = page.viewportSize()!;
  for (const part of ['#stage', '#challenge', '#generator', '#mat']) {
    const box = (await page.locator(part).boundingBox())!;
    expect(box.x, part).toBeGreaterThanOrEqual(0);
    expect(box.y, part).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, part).toBeLessThanOrEqual(width);
    expect(box.y + box.height, part).toBeLessThanOrEqual(height);
  }
  expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([width, height]);

  const card = page.locator('#challenge');
  const hidden = () => card.evaluate((each) => each.scrollHeight - each.clientHeight);
  expect(await hidden(), 'Start here').toBe(0);
  for (let i = 0; i < 10; i++) {
    await page.locator('#challenge-pick').selectOption(String(i));
    expect(await hidden(), `challenge ${i + 1}`).toBe(0);
    await press(card.getByRole('button', { name: 'Show answer' }));
    await expect(card.getByText('One good setup.')).toBeVisible();
    expect(await hidden(), `answer ${i + 1}`).toBe(0);
  }
});

test('controls stay apart, and every name fits its key', async ({ page }) => {
  const problems = await page.evaluate(() => {
    const name = (each: Element) => each.getAttribute('aria-label') || each.textContent?.trim() || each.parentElement!.textContent!.trim();
    const parts = [...document.querySelectorAll('.scope .key, .scope .knob, .hint:not(.shared), .bnc svg, .bnc span, .plate, .socket, #layer-names .off-board')].map((each) => ({ name: `${each.classList[0] ?? each.tagName} ${name(each)}`, box: each.getBoundingClientRect() }));
    const found: string[] = [];
    parts.forEach((a, i) => {
      for (const b of parts.slice(i + 1)) {
        if (a.box.left < b.box.right && b.box.left < a.box.right && a.box.top < b.box.bottom && b.box.top < a.box.bottom) found.push(`${a.name} meets ${b.name}`);
      }
    });
    for (const each of document.querySelectorAll('.scope .key')) {
      const range = document.createRange();
      range.selectNodeContents(each);
      const [text, box] = [range.getBoundingClientRect(), each.getBoundingClientRect()];
      if (text.width && (text.left < box.left + 1 || text.right > box.right - 1 || text.top < box.top || text.bottom > box.bottom)) found.push(`${name(each)} leaves its key`);
    }
    return found;
  });
  expect(problems).toEqual([]);
});

test('board names stay readable, and resting probes stay clear', async ({ page }) => {
  for (const board of ['Filter', 'Digital', 'Power', 'Mystery', 'Probe']) {
    await press(page.locator('#tabs').getByRole('button', { name: board }));
    const problems = await page.evaluate(() => {
      const all = (selector: string) => [...document.querySelectorAll(selector)].map((each) => ({ name: each.textContent!.trim() || each.closest('[aria-label]')?.getAttribute('aria-label') || each.getAttribute('class'), box: each.getBoundingClientRect() }));
      const found: string[] = [];
      const meet = (a: ReturnType<typeof all>[number], b: ReturnType<typeof all>[number]) => {
        // The box around a name is a little taller than its letters.
        const [across, down] = [Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left), Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top)];
        if (across > 1 && down > 4) found.push(`${a.name} meets ${b.name}`);
      };
      const names = all('#layer-names text, #layer-board .value');
      names.forEach((a, i) => [...names.slice(i + 1), ...all('#layer-board .symbol, #layer-board .part')].forEach((b) => meet(a, b)));
      const edge = document.querySelector('.pcb')!.getBoundingClientRect().right;
      for (const { name, box } of all('#layer-names .name:not(.off-board), #layer-board .value, #layer-board .note')) if (box.right > edge - 3) found.push(`${name} leaves the board`);
      for (const part of all('.grab .metal, .grab .band')) for (const other of all('.pcb, #tabs button')) meet(part, other);
      return found;
    });
    expect(problems, board).toEqual([]);
  }
});

test('a probe on the scope terminals hangs clear of the panel', async ({ page }) => {
  await connect(page, 'Probe 1 tip', 'Scope square wave');
  const clear = () => page.evaluate(() => {
    const box = (each: Element) => each.getBoundingClientRect();
    const others = [...document.querySelectorAll('.pcb, #tabs button, .tag, .bnc svg, .scope .key, .mark')].map((each) => ({ name: each.getAttribute('class') || each.textContent, at: box(each) }));
    const probe = document.querySelector('#layer-probes > g')!;
    const found: string[] = [];
    for (const part of probe.querySelectorAll('.metal, .sleeve, .body, .band')) for (const { name, at } of others) {
      const { left, right, top, bottom } = box(part);
      if (left < at.right && at.left < right && top < at.bottom && at.top < bottom) found.push(`${part.classList} meets ${name}`);
    }
    const cable = probe.querySelector<SVGPathElement>('.cable')!;
    const screw = box(document.querySelector('.tag .knob')!);
    for (let i = 0; i <= 50; i++) {
      const { x, y } = cable.getPointAtLength((i / 50) * cable.getTotalLength()).matrixTransform(cable.getScreenCTM()!);
      if (x > screw.left && x < screw.right && y > screw.top && y < screw.bottom) found.push('cable crosses the screw');
    }
    return found;
  });
  expect(await clear()).toEqual([]);
  await connect(page, 'Probe 1 ground clip', 'Scope GND');
  expect(await clear()).toEqual([]);
});

test('the generator cable stays off the settings', async ({ page }) => {
  await press(page.getByRole('button', { name: 'pulse', exact: true }));
  expect(await page.evaluate(() => {
    const cable = document.querySelector<SVGPathElement>('.banana.red path')!;
    const rows = [...document.querySelectorAll('.setting:not([hidden]) > *')].map((each) => ({ name: each.textContent, at: each.getBoundingClientRect() }));
    return Array.from({ length: 101 }, (_, i) => cable.getPointAtLength((i / 100) * cable.getTotalLength()).matrixTransform(cable.getScreenCTM()!))
      .flatMap(({ x, y }) => rows.filter(({ at }) => x > at.left && x < at.right && y > at.top - 3 && y < at.bottom + 3).map(({ name }) => name));
  })).toEqual([]);
});

test('a probe covers the names below it', async ({ page }) => {
  expect(await page.evaluate(() => [...document.querySelectorAll('#bench > g')].map(({ id }) => id))).toEqual(['layer-board', 'layer-points', 'layer-names', 'layer-probes']);
});

test('knobs turn by drag and arrow keys, and push by press and Enter', async ({ page }) => {
  const knob = dial(page, TIME);
  const from = await center(knob);
  await drag(page, from, { x: from.x, y: from.y - 20 });
  await expect(knob).toHaveAttribute('aria-valuetext', /^50\.0.µs/);
  await knob.press('ArrowDown');
  await expect(knob).toHaveAttribute('aria-valuetext', /^100.µs/);
  await press(knob);
  await expect(page.locator('#toast')).toHaveText('Fine time scale');
  await knob.press('Enter');
  await expect(page.locator('#toast')).toHaveText('Coarse time scale');
});

test('the wheel turns a knob and does not scroll the page', async ({ page, isMobile }) => {
  test.skip(isMobile, 'A tablet has no wheel');
  await page.evaluate(() => addEventListener('wheel', (event) => { document.body.dataset.kept = String(event.defaultPrevented); }));
  await dial(page, TIME).hover();
  await page.mouse.wheel(0, -100);
  await expect(dial(page, TIME)).toHaveAttribute('aria-valuetext', /^50\.0.µs/);
  await expect(page.locator('body')).toHaveAttribute('data-kept', 'true');
});

test('a dragged tip reads its new point', async ({ page }) => {
  await drag(page, await end(page, 'Probe 1 tip'), await center(page.locator('#tp-f-in')));
  await expect(hand(page, 'Probe 1 tip')).toHaveAttribute('aria-label', 'Probe 1 tip, Input');
  // Without a ground, hum would add to the reading.
  await connect(page, 'Probe 1 ground clip', 'GND 1');
  await addPeakToPeak(page);
  // The untrimmed probe shifts the reading by a few percent.
  await expect.poll(() => peakToPeak(page)).toBeGreaterThan(1.7);
  expect(await peakToPeak(page)).toBeLessThan(2.4);

  await drag(page, await center(page.locator('#tp-f-in')), await center(page.locator('#tp-f-buf')));
  await expect(hand(page, 'Probe 1 tip')).toHaveAttribute('aria-label', 'Probe 1 tip, Buffer out');
  await press(key(page, 'Auto Scale'));
  await expect.poll(() => peakToPeak(page)).toBeGreaterThan(3.4);
  expect(await peakToPeak(page)).toBeLessThan(4.8);
});

test('the generator cables come with the filter board, and its terminals take a probe', async ({ page }) => {
  const cables = page.locator('.banana');
  await expect(cables).toHaveCount(2);
  await drag(page, await end(page, 'Probe 1 tip'), await center(page.locator('#tp-gen-out')));
  await expect(hand(page, 'Probe 1 tip')).toHaveAttribute('aria-label', 'Probe 1 tip, Generator Output');
  await drag(page, await end(page, 'Probe 1 ground clip'), await center(page.locator('#tp-gen-gnd')));
  await expect(hand(page, 'Probe 1 ground clip')).toHaveAttribute('aria-label', 'Probe 1 ground clip, Generator GND');
  await press(page.locator('#tabs').getByRole('button', { name: 'Digital' }));
  await expect(cables).toHaveCount(0);
});

test('a press on a tip lists the points', async ({ page }) => {
  // The body of the probe lies between its tip and its cable.
  const { x, y } = await center(hand(page, 'Probe 2 tip').locator('.slot'));
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
  const list = page.locator('#tp-menu');
  await expect(list).toContainText('Probe 2 tip');
  await press(list.getByRole('menuitem', { name: 'RC out', exact: true }));
  await expect(list).toBeHidden();
  await expect(hand(page, 'Probe 2 tip')).toHaveAttribute('aria-label', 'Probe 2 tip, RC out');
});

test('a tap on the probe switches opens a larger copy', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'A mouse works the small switches directly');
  await page.getByRole('button', { name: 'Probe 1 switch, 10x' }).tap();
  const copy = page.getByRole('dialog', { name: 'Probe 1' });
  await expect(copy).toBeVisible();
  // The first tap must not also work the small switch.
  await expect(copy.getByRole('button', { name: '10x' })).toHaveAttribute('aria-pressed', 'true');
  await copy.getByRole('button', { name: '1x', exact: true }).tap();
  await expect(page.getByRole('button', { name: 'Probe 1 switch, 1x' })).toBeVisible();
  await page.locator('#screen').tap();
  await expect(copy).toBeHidden();
});

test('the run keys and setups work', async ({ page }) => {
  await connectInput(page);
  const run = key(page, 'Run / Stop');
  await press(run);
  await expect(screen(page)).toHaveText(/^Stopped\./);
  await press(run);
  await expect(screen(page)).toHaveText(/^Triggered\./);
  await press(key(page, 'Single'));
  await expect(screen(page)).toHaveText(/^Stopped\./);
  await press(key(page, 'Default Setup'));
  await expect(screen(page)).toHaveText(/Channel 1 at 500.mV per division, DC coupling, 10x probe/);
  await press(key(page, 'Auto Scale'));
  await expect(screen(page)).toHaveText(/^Triggered\. 500.µs per division\. Channel 1 at 500.mV per division/);
});

test('Zoom spreads out a part, and the Horizontal knobs work on it', async ({ page }) => {
  await connectInput(page);
  const [time, position, zoom] = [dial(page, TIME), dial(page, 'Horizontal position'), key(page, 'Zoom')];
  await press(zoom);
  await expect(zoom).toHaveAttribute('aria-pressed', 'true');
  await expect(screen(page)).toHaveText(/100.µs per division.*Zoom at 20\.0.µs per division/);
  await time.press('ArrowUp');
  await expect(time).toHaveAttribute('aria-valuetext', /^10\.0.µs/);
  await position.press('ArrowLeft');
  await expect(position).toHaveAttribute('aria-valuetext', /^500.ns/);
  await position.press('Enter');
  await expect(position).toHaveAttribute('aria-valuetext', /^0.s/);
  // The part grows no wider than the screen.
  for (let i = 0; i < 6; i++) await time.press('ArrowDown');
  await expect(time).toHaveAttribute('aria-valuetext', /^100.µs/);
  await time.press('ArrowUp');
  await press(zoom);
  await expect(time).toHaveAttribute('aria-valuetext', /^100.µs/);
  await expect(screen(page)).not.toHaveText(/Zoom/);
  await press(zoom);
  await press(key(page, 'Auto Scale'));
  await expect(zoom).toHaveAttribute('aria-pressed', 'false');
});

test('the grid makes room for readouts only when there are some', async ({ page }) => {
  /** Whether a line runs down the whole grid at a place across the screen. */
  const line = (x: number) => page.evaluate((x) => {
    const small = Object.assign(document.createElement('canvas'), { width: 549, height: 337 });
    const pen = small.getContext('2d')!;
    pen.drawImage(document.querySelector<HTMLCanvasElement>('#screen')!, 0, 0, 549, 337);
    const { data } = pen.getImageData(x - 1, 40, 3, 270);
    let count = 0;
    for (let y = 0; y < 270; y++) if ([0, 1, 2].some((i) => data[(y * 3 + i) * 4 + 2]! > 40)) count++;
    return count > 250;
  }, x);
  const [wide, narrow] = [535, 425];
  await expect.poll(() => line(wide)).toBe(true);
  expect(await line(narrow)).toBe(false);
  await addPeakToPeak(page);
  await expect.poll(() => line(narrow)).toBe(true);
  expect(await line(wide)).toBe(false);
  await press(key(page, 'Measure Readouts, Clear all'));
  await expect.poll(() => line(wide)).toBe(true);
  await press(key(page, 'Cursors'));
  await press(key(page, 'Cursors Source, Off'));
  await press(page.locator('#pop').getByRole('menuitemradio', { name: 'CH1' }));
  await expect.poll(() => line(narrow)).toBe(true);
});

/** Height of the screen, and where the lines across its grid lie. */
const lines = (page: Page) => page.evaluate(() => {
  const canvas = document.querySelector<HTMLCanvasElement>('#screen')!;
  const height = canvas.offsetHeight;
  const small = Object.assign(document.createElement('canvas'), { width: 549, height });
  const pen = small.getContext('2d')!;
  pen.drawImage(canvas, 0, 0, 549, height);
  const { data } = pen.getImageData(30, 0, 200, height);
  const found: number[] = [];
  for (let y = 0; y < height; y++) {
    let count = 0;
    for (let x = 0; x < 200; x++) if (data[(y * 200 + x) * 4 + 2]! > 30) count++;
    if (count > 190 && found.at(-1) !== y - 1) found.push(y);
  }
  return { height, top: found[0]!, bottom: found.at(-1)! };
});

test('Back closes a menu, which enlarges the grid, and any softkey opens it again', async ({ page }) => {
  const [labels, coupling] = [page.locator('#soft-labels'), key(page, 'Channel 1 Coupling, DC')];
  const back = page.locator('#soft-keys').getByRole('button', { name: / Back$/ });
  // The heading of the menu is a line too, just below the grid.
  await expect.poll(async () => (await lines(page)).height).toBe(337);
  await press(back);
  await expect(labels).toBeHidden();
  await expect.poll(async () => (await lines(page)).height).toBe(375);
  const { top, bottom } = await lines(page);
  expect(bottom - top).toBeGreaterThan(325);
  // Entry rests while no menu is open, and a notice stays below the grid.
  for (const each of ['ArrowUp', 'Enter']) await dial(page, 'Entry').press(each);
  await dial(page, TIME).press('Enter');
  const [notice, glass] = [(await page.locator('#toast').boundingBox())!, (await page.locator('#screen').boundingBox())!];
  const size = glass.height / 375;
  expect(notice.y).toBeGreaterThan(glass.y + bottom * size);
  expect(notice.y + notice.height).toBeLessThan(glass.y + glass.height + size);
  await press(key(page, 'Softkey 3, open the menu'));
  // The press only opens the menu.
  await expect(key(page, 'Channel 1 Invert, Off')).toBeVisible();
  await expect(coupling).toBeVisible();
  await expect.poll(async () => (await lines(page)).height).toBe(337);

  // A list closes first.
  await press(key(page, 'Acquire'));
  await press(key(page, 'Acquire Mode, Sample'));
  await expect(page.locator('#pop')).toBeVisible();
  await press(back);
  await expect(page.locator('#pop')).toBeHidden();
  await expect(labels).toBeVisible();

  await press(key(page, 'Menu'));
  await press(key(page, 'Trigger Slope, Rising'));
  await expect(page.locator('#pop')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pop')).toBeHidden();
  // A longer menu has Back on its last page.
  await expect(back).toHaveCount(0);
  await press(key(page, 'Trigger More, 1 of 2'));
  await press(back);
  await expect(labels).toBeHidden();
  await page.keyboard.press('1');
  await expect(key(page, 'Trigger Slope, Rising')).toBeVisible();
  await press(key(page, 'Display'));
  await expect(labels).toBeVisible();
});

test('Math works like a channel key and stays lit while its trace is on', async ({ page }) => {
  const math = key(page, 'Math');
  await expect(math).toHaveAttribute('aria-pressed', 'false');
  await press(math);
  await expect(math).toHaveClass(/lit/);
  await expect(key(page, 'Math Function, A + B')).toBeVisible();
  await press(key(page, 'Channel 1'));
  await expect(math).toHaveClass(/lit/);

  // The first press comes back to the menu, and the next one turns the trace off. Its position stays.
  await press(math);
  await expect(math).toHaveAttribute('aria-pressed', 'true');
  await press(key(page, 'Math Position, 0.0 div'));
  await dial(page, 'Entry').press('ArrowUp');
  const position = page.locator('#soft-keys').getByRole('button', { name: /^Math Position/ });
  await expect(position).not.toHaveAccessibleName('Math Position, 0.0 div');
  const moved = (await position.getAttribute('aria-label'))!;
  await press(math);
  await expect(math).toHaveAttribute('aria-pressed', 'false');
  await press(math);
  await expect(position).toHaveAccessibleName(moved);
  await press(key(page, 'Math Function, A + B'));
  await press(page.locator('#pop').getByRole('menuitemradio', { name: 'FFT' }));
  await expect(key(page, 'Math Window, Hann').or(key(page, 'Math More, 1 of 2'))).toBeVisible();
  await press(math);
  await expect(math).toHaveAttribute('aria-pressed', 'false');
  // It turns on again with the same function, and a setup key forgets it.
  await press(math);
  await expect(key(page, 'Math Function, FFT')).toBeVisible();
  await expect(math).toHaveAttribute('aria-pressed', 'true');
  await press(key(page, 'Default Setup'));
  await expect(math).toHaveAttribute('aria-pressed', 'false');
  await press(math);
  await expect(key(page, 'Math Function, A + B')).toBeVisible();
});

test('Entry waits until a softkey is pressed', async ({ page }) => {
  const entry = dial(page, 'Entry');
  const labels = () => page.locator('#soft-keys button').evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')));
  for (const menu of ['Channel 1', 'Menu', 'Measure', 'Cursors', 'Math', 'Acquire', 'Display', 'Utility']) {
    await press(key(page, menu));
    const before = await labels();
    for (const turn of ['ArrowUp', 'ArrowDown', 'ArrowDown']) await entry.press(turn);
    expect(await labels(), menu).toEqual(before);
    await expect(page.locator('#soft-labels .active')).toHaveCount(0);
    await expect(page.locator('#pop')).toBeHidden();
  }
  await press(key(page, 'Display'));
  await press(key(page, 'Display Trace, 80%'));
  await entry.press('ArrowDown');
  await expect(key(page, 'Display Trace, 80%')).toBeHidden();

  // A turn past the end of a list sets nothing again, so the position of the math trace stays.
  await press(key(page, 'Math'));
  await press(key(page, 'Math Position, 0.0 div'));
  await entry.press('ArrowUp');
  const position = page.locator('#soft-keys').getByRole('button', { name: /^Math Position/ });
  await expect(position).not.toHaveAccessibleName('Math Position, 0.0 div');
  const moved = (await position.getAttribute('aria-label'))!;
  await press(key(page, 'Math Function, A + B'));
  await page.keyboard.press('Escape');
  await entry.press('ArrowDown');
  await expect(position).toHaveAccessibleName(moved);
});

test('a stopped scope rests until a control moves', async ({ page }) => {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: object) {
      document.documentElement.dataset.asked = String(Number(document.documentElement.dataset.asked ?? 0) + 1);
      send.call(this, message, {});
    };
  });
  await page.reload();
  const asked = () => page.evaluate(() => Number(document.documentElement.dataset.asked));
  await connectInput(page);
  await press(key(page, 'Run / Stop'));
  await expect(screen(page)).toHaveText(/^Stopped\./);
  const before = await asked();
  await page.waitForTimeout(500);
  expect(await asked()).toBeLessThan(before + 2);
  await dial(page, TIME).press('ArrowDown');
  await expect(screen(page)).toHaveText(/^Stopped\. 200.µs/);
  await press(key(page, 'Run / Stop'));
  await expect(screen(page)).toHaveText(/^Triggered\./);
});

test('Averages shows only while averaging', async ({ page }) => {
  await press(key(page, 'Acquire'));
  await expect(key(page, 'Acquire Averages, 16')).toHaveCount(0);
  await press(key(page, 'Acquire Mode, Sample'));
  await press(page.locator('#pop').getByRole('menuitemradio', { name: 'Average' }));
  await expect(key(page, 'Acquire Averages, 16')).toBeVisible();
});

test('a softkey switches the trigger mode', async ({ page }) => {
  await press(key(page, 'Menu'));
  await press(key(page, 'Trigger Mode, Auto'));
  await expect(screen(page)).toHaveText(/Normal trigger mode/);
  await press(key(page, 'Trigger Mode, Normal'));
  await expect(screen(page)).toHaveText(/Auto trigger mode/);
});

test('Persistence keeps old traces until Clear or a new scale', async ({ page }) => {
  /** Share of the grid that the yellow trace covers. */
  const lit = () => page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#screen')!;
    const small = Object.assign(document.createElement('canvas'), { width: 549, height: 337 });
    const pen = small.getContext('2d')!;
    pen.drawImage(canvas, 0, 0, 549, 337);
    const { data } = pen.getImageData(24, 40, 500, 270);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! > 70 && data[i]! - data[i + 2]! > 40) count++;
    return count / (data.length / 4);
  });
  await connectInput(page);
  // The first pictures can still show loose sweeps.
  const looks: number[] = [];
  while (looks.length < 5) { await page.waitForTimeout(250); looks.push(await lit()); }
  const one = Math.min(...looks);
  expect(one).toBeGreaterThan(0.005);
  await press(key(page, 'Display'));
  await press(key(page, 'Display Persistence, Off'));
  await expect(screen(page)).toHaveText(/Old traces stay on the screen/);

  // A new signal leaves the old one in place. A new scale does not.
  const amplitude = dial(page, 'Generator amplitude');
  await amplitude.press('ArrowDown');
  await expect.poll(lit).toBeGreaterThan(1.6 * one);
  await press(key(page, 'Run / Stop'));
  await expect(screen(page)).toHaveText(/^Stopped\./);
  expect(await lit()).toBeGreaterThan(1.6 * one);
  // The grid grows without a menu, and the old traces grow with it.
  await press(key(page, 'Display Back'));
  await expect.poll(async () => (await lines(page)).height).toBe(375);
  expect(await lit()).toBeGreaterThan(1.6 * one);
  await press(key(page, 'Softkey 1, open the menu'));
  await expect.poll(async () => (await lines(page)).height).toBe(337);
  expect(await lit()).toBeGreaterThan(1.6 * one);
  await press(key(page, 'Display Clear'));
  await expect.poll(lit).toBeLessThan(0.1 * one);

  await press(key(page, 'Run / Stop'));
  await expect.poll(lit).toBeGreaterThan(0.5 * one);
  await amplitude.press('ArrowUp');
  await expect.poll(lit).toBeGreaterThan(1.6 * one);
  await dial(page, 'Channel 1 position').press('ArrowUp');
  await expect.poll(lit).toBeLessThan(1.4 * one);
});

test('the number and arrow keys work the softkeys', async ({ page }) => {
  await page.keyboard.press('1');
  await expect(page.getByRole('button', { name: 'Channel 1 Coupling, AC' })).toBeVisible();

  const menu = key(page, 'Menu');
  await menu.press('Enter');
  await page.keyboard.press('3');
  const list = page.locator('#pop');
  await expect(list.getByRole('menuitemradio', { name: 'Rising' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Trigger Slope, Falling' })).toBeVisible();
  await expect(menu).toBeFocused();

  await page.keyboard.press('3');
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(menu).toBeFocused();
});

test('Undo works by button and by Ctrl+Z', async ({ page }) => {
  const ratio = (value: string) => page.getByRole('button', { name: `Channel 1 Probe, ${value}`, exact: true });
  for (const undo of [() => press(page.locator('#undo button')), () => page.keyboard.press('Control+z')]) {
    await press(ratio('10x'));
    await press(key(page, 'Default Setup'));
    await expect(ratio('10x')).toBeVisible();
    await undo();
    await expect(ratio('1x')).toBeVisible();
    await press(ratio('1x'));
    await expect(page.locator('#undo')).toBeHidden();
  }
});

test('a short names both clips until the board is reset', async ({ page }) => {
  await press(page.locator('#tabs').getByRole('button', { name: 'Power' }));
  await connect(page, 'Probe 1 ground clip', 'GND 1');
  await connect(page, 'Probe 2 ground clip', '5 V rail');
  const fault = page.locator('#fault');
  await expect(fault).toContainText('Clip 2 on 5 V rail and clip 1 on GND 1 meet in the scope.');
  await expect(page.locator('.point.guilty')).toHaveCount(2);
  await press(fault.getByRole('button', { name: 'Reset board' }));
  await expect(fault).toBeHidden();
  await expect(page.locator('.point.guilty')).toHaveCount(0);
  await expect(hand(page, 'Probe 2 ground clip')).toHaveAttribute('aria-label', 'Probe 2 ground clip, not connected');
});

test('challenge 1 can be solved by following its hints', async ({ page }) => {
  const card = page.locator('#challenge');
  const verdict = page.locator('#verdict');
  const check = card.getByRole('button', { name: 'Check' });
  await page.locator('#challenge-pick').selectOption('0');
  await press(check);
  await expect(verdict).toHaveText('Connect the tip of probe 1 to the square wave terminal first.');
  await connect(page, 'Probe 1 tip', 'Scope square wave');
  await press(check);
  await expect(verdict).toHaveText('Connect the ground clip of probe 1 too.');
  await connect(page, 'Probe 1 ground clip', 'Scope GND');
  const screw = dial(page, 'Probe 1 compensation screw');
  // The drawing must not give the answer away.
  const circuit = page.getByRole('img', { name: /^Circuit of Probe 1\./ });
  await expect(circuit).toContainText('fast edges by ?.');
  await expect(circuit).not.toContainText(/fast edges by \d/);
  await expect(async () => {
    await check.press('Enter');
    const hint = await verdict.textContent();
    if (hint?.includes('overshoot')) await screw.press('ArrowDown');
    if (hint?.includes('round')) await screw.press('ArrowUp');
    expect(hint).toBe('Correct.');
  }).toPass({ intervals: [20], timeout: 20_000 });
  await expect(page.locator('#challenge-pick option').nth(1)).toHaveText('1. Compensate a probe ✓');
  await expect(circuit).toContainText(/fast edges by (9\.[7-9]|10\.[0-3])\./);
});

test('the Probe tab follows the probe in use', async ({ page }) => {
  await connect(page, 'Probe 1 tip', 'Scope square wave');
  await press(page.locator('#tabs').getByRole('button', { name: 'Probe' }));
  await expect(hand(page, 'Probe 1 tip')).toHaveAttribute('aria-label', 'Probe 1 tip, Scope square wave');
  const circuit = page.locator('.diagram');
  await expect(circuit).toContainText('Probe 1. Resistors divide slow parts by 10.0. Capacitors divide fast edges by 8.2.');
  await dial(page, 'Probe 2 compensation screw').press('ArrowUp');
  await expect(circuit).toContainText(/Probe 2\..* fast edges by 12\.0\./);
  await page.getByRole('button', { name: 'Probe 1 switch, 10x' }).press('Enter');
  await expect(circuit).toContainText('Probe 1. At 1x nothing divides');
  await expect(circuit).not.toContainText('Screw');
});

test('a wrong answer gets a hint that clears with the next change', async ({ page }) => {
  await page.locator('#challenge-pick').selectOption('1');
  const card = page.locator('#challenge');
  const inputs = card.locator('input');
  await card.locator('form select').selectOption('Sine');
  for (const input of await inputs.all()) await input.fill('1');
  await press(card.getByRole('button', { name: 'Check' }));
  // A sine that happens to be near 1 kHz makes the answer a wrong prefix.
  await expect(page.locator('#verdict')).toHaveText(/^Check the (shape|(prefix of )?frequency)\./);
  await expect(card.locator('[aria-invalid="true"]')).toHaveCount(1);
  await card.locator('[aria-invalid="true"]').evaluate((each) => each.dispatchEvent(new Event('input', { bubbles: true })));
  await expect(page.locator('#verdict')).toHaveText('');
});

test('Help shows on the screen while a knob turns', async ({ page }) => {
  const help = page.getByRole('region', { name: 'Help' });
  await press(key(page, 'Utility'));
  await press(key(page, 'Utility Help, Controls'));
  const glass = (await page.locator('#screen').boundingBox())!;
  for (const name of ['Knobs', 'Keys', 'Probes']) {
    await press(key(page, `Help ${name}`));
    await expect(key(page, `Help ${name}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(help.getByRole('list')).toHaveCount(1);
    await expect(help.getByRole('list', { name })).toBeVisible();
    // Each item takes one line and stays on the screen.
    const box = (await help.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(glass.x + glass.width + 1);
    expect(box.y).toBeGreaterThan(glass.y);
    expect(await help.locator('li:visible').evaluateAll((items) => Math.max(...items.map((each) => (each as HTMLElement).offsetHeight)))).toBeLessThan(30);
  }
  await dial(page, TIME).press('ArrowUp');
  await expect(dial(page, TIME)).toHaveAttribute('aria-valuetext', /^50\.0.µs/);
  await expect(help).toBeVisible();
  await dial(page, 'Entry').press('ArrowDown');
  await expect(help.getByRole('list', { name: 'Keys' })).toBeVisible();

  await press(key(page, 'Help Back'));
  await expect(help).toBeHidden();
  await press(key(page, 'Utility Help, Controls'));
  await press(key(page, 'Measure'));
  await expect(help).toBeHidden();
});

test('Reset asks first, and Undo takes it back', async ({ page }) => {
  const question = page.getByText('Reset the scope, probes, generator and board?');
  const tip = (point: string) => expect(hand(page, 'Probe 1 tip')).toHaveAttribute('aria-label', `Probe 1 tip, ${point}`);
  await connect(page, 'Probe 1 tip', 'RC out');
  await press(key(page, 'Utility'));
  const ask = key(page, 'Utility Reset, Everything');
  for (const leave of [() => press(key(page, 'Reset Cancel')), () => page.keyboard.press('Escape'), () => press(key(page, 'Utility'))]) {
    await press(ask);
    await expect(question).toBeVisible();
    await leave();
    await expect(question).toBeHidden();
    await tip('RC out');
  }
  // A second press of the same softkey must not confirm.
  await page.keyboard.press('3');
  await page.keyboard.press('3');
  await expect(question).toBeVisible();
  await tip('RC out');

  // The labels on the screen work like the softkeys.
  await press(page.locator('#soft-labels button').first());
  await expect(question).toBeHidden();
  await tip('not connected');
  await press(page.locator('#undo button'));
  await tip('RC out');
  await expect(question).toBeHidden();
});

test('Reset brings new mystery signals, and Undo brings back the old ones', async ({ page }) => {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: { change?: { bench: { mystery: unknown } } }) {
      if (message.change) document.documentElement.dataset.mystery = JSON.stringify(message.change.bench.mystery);
      send.call(this, message, {});
    };
  });
  await page.reload();
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-mystery', /radio/);
  const before = (await root.getAttribute('data-mystery'))!;
  await press(key(page, 'Utility'));
  await press(key(page, 'Utility Reset, Everything'));
  await press(page.locator('#soft-labels button').first());
  await expect(root).not.toHaveAttribute('data-mystery', before);
  await press(page.locator('#undo button'));
  await expect(root).toHaveAttribute('data-mystery', before);
});

test('Theme switches light and dark and stays after a reload', async ({ page }) => {
  const paint = () => page.evaluate(() => getComputedStyle(document.querySelector('#generator')!).backgroundColor);
  const before = await paint();
  await press(key(page, 'Utility'));
  await press(key(page, 'Utility Theme, Light'));
  await expect(key(page, 'Utility Theme, Dark')).toBeVisible();
  const after = await paint();
  expect(after).not.toBe(before);
  await page.reload();
  expect(await paint()).toBe(after);
});

test('the screen keeps moving with four channels on', async ({ page, browserName }) => {
  await connectInput(page);
  await connect(page, 'Probe 2 tip', 'RC out');
  await connect(page, 'Probe 3 tip', 'Buffer out');
  await connect(page, 'Probe 4 tip', 'Divider');
  for (const i of [2, 3, 4]) await press(key(page, `Channel ${i}`));
  await expect(screen(page)).toHaveText(/Channel 4 at/);
  // Noise makes every new picture differ. This looks for a stall, not for an exact speed.
  const pictures = await page.evaluate(() => new Promise<number>((done) => {
    const small = Object.assign(document.createElement('canvas'), { width: 120, height: 80 });
    const pen = small.getContext('2d', { willReadFrequently: true })!;
    const [end, seen] = [performance.now() + 3000, new Set<string>()];
    const look = (now: number) => {
      pen.drawImage(document.querySelector<HTMLCanvasElement>('#screen')!, 0, 0, 120, 80);
      seen.add(pen.getImageData(0, 0, 120, 80).data.join());
      if (now < end) requestAnimationFrame(look); else done(seen.size);
    };
    requestAnimationFrame(look);
  }));
  // WebKit paints in software on Windows, at about 5 pictures a second.
  expect(pictures).toBeGreaterThan(browserName === 'webkit' ? 5 : 15);
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true });

  test('a knob and a tip follow a drag', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium can send real touch drags');
    const session = await page.context().newCDPSession(page);
    const slide = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
      for (let i = 1; i <= 12; i++) {
        const at = { x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 };
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at] });
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const knob = dial(page, TIME);
    const from = await center(knob);
    await slide(from, { x: from.x, y: from.y - 20 });
    await expect(knob).toHaveAttribute('aria-valuetext', /^50\.0.µs/);
    await slide(await end(page, 'Probe 1 tip'), await center(page.locator('#tp-f-buf')));
    await expect(hand(page, 'Probe 1 tip')).toHaveAttribute('aria-label', 'Probe 1 tip, Buffer out');
  });
});
