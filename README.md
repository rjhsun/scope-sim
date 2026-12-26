# ScopeSim

An oscilloscope simulator for learning to acquire, display and measure an unknown signal. Open it at https://rjhsun.github.io/scope-sim/.

The simulation is complete. The four boards, the probes and their grounding faults, the generator, the edge and pulse width triggers, all menus, measurements, cursors, math, FFT, peak detect, averaging, Auto Scale, Default Setup, the ten challenges and Help work.

## Develop

Use Node 24.22 and pnpm.

```sh
pnpm install
pnpm dev
```

| Command | Does |
|---|---|
| `pnpm dev` | Serves the page while editing |
| `pnpm build` | Checks types and builds the site into `dist` |
| `pnpm test` | Runs the unit tests |
| `pnpm test:browser` | Builds the page and tests it in Chromium and WebKit |

Install the test browsers once with `pnpm exec playwright install --only-shell chromium webkit`.

Every push to `main` publishes the site once the unit tests pass. Run `pnpm test:browser` first after a change to the page.

## Files

| Path | Holds |
|---|---|
| `src/signals` | Waveforms made of sines and straight lines, time and noise |
| `src/circuit` | Circuit solver, steady state response, probe and front end |
| `src/bench` | Boards, test points, function generator and what each probe picks up |
| `src/scope` | Settings, trigger, records, measurements, math, FFT, Auto Scale and the worker that runs them |
| `src/challenges` | Hidden values, checks and hints |
| `src/panel` | Knobs, keys, menus, undo, screen drawing, board drawings and movable probes |
| `src/main.ts` | The page |
| `tests` | Unit tests, with browser tests in `tests/browser` |
| `mockup` | The approved design with canned signals |
| `PLAN.md` | Decisions and scope |
