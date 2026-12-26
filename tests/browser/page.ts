import { expect, test as base } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** Opens the page and fails a test when the page reports an error. */
export const test = base.extend<{ errors: string[] }>({
  errors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto('/scope-sim/');
    await expect(screen(page)).toHaveText(/100.µs per division/);
    await use(errors);
    await expect(page.locator('#failure')).toBeHidden();
    expect(errors).toEqual([]);
  }, { auto: true }],
});
export { expect };

/** The text version of the screen, which refreshes once a second. */
export const screen = (page: Page): Locator => page.locator('#screen-text');
export const key = (page: Page, name: string): Locator => page.locator('.scope').getByRole('button', { name, exact: true });
export const dial = (page: Page, name: string): Locator => page.getByRole('spinbutton', { name, exact: true });
/** A tip or a ground clip. Its name ends with the point that it touches. */
export const hand = (page: Page, name: string): Locator => page.getByRole('button', { name: new RegExp(`^${name},`) });

/** Tap on a touch screen, and click elsewhere. */
export async function press(target: Locator): Promise<void> {
  const touch = await target.page().evaluate(() => navigator.maxTouchPoints > 0);
  await (touch ? target.tap() : target.click());
}

/** Connect a tip or a clip through its list of points. */
export async function connect(page: Page, name: string, point: string): Promise<void> {
  await hand(page, name).press('Enter');
  await press(page.locator('#tp-menu').getByRole('menuitem', { name: point, exact: true }));
  await expect(hand(page, name)).toHaveAttribute('aria-label', `${name}, ${point}`);
}

/** Put probe 1 on the generator signal of the filter board. */
export async function connectInput(page: Page): Promise<void> {
  await connect(page, 'Probe 1 tip', 'Input');
  await connect(page, 'Probe 1 ground clip', 'GND 1');
  await expect(screen(page)).toHaveText(/^Triggered\./);
}

/** A place on the stage in its own units, as a place in the window. */
export async function onStage(page: Page, x: number, y: number): Promise<Spot> {
  const stage = page.locator('#stage');
  const box = (await stage.boundingBox())!;
  const scale = box.width / await stage.evaluate((each: HTMLElement) => each.offsetWidth);
  return { x: box.x + x * scale, y: box.y + y * scale };
}

export interface Spot { x: number; y: number }
export async function center(target: Locator): Promise<Spot> {
  const box = await target.boundingBox();
  if (!box) throw new Error('Nothing to point at');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export async function drag(page: Page, from: Spot, to: Spot): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

/** Add a peak to peak readout for channel 1. */
export async function addPeakToPeak(page: Page): Promise<void> {
  await press(key(page, 'Measure'));
  await press(page.getByRole('button', { name: /^Measure Type,/ }));
  await press(page.locator('#pop').getByRole('menuitemradio', { name: 'Peak to peak', exact: true }));
  await press(page.getByRole('button', { name: 'Measure Readout, Add' }));
}
/** The peak to peak readout in volts. NaN stands for no reading. */
export async function peakToPeak(page: Page): Promise<number> {
  const found = /Peak to peak of channel 1 is ([\d.]+)\s(m?)V/.exec(await screen(page).textContent() ?? '');
  return found ? Number(found[1]) * (found[2] ? 1e-3 : 1) : NaN;
}
