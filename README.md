# ScopeSim

An oscilloscope simulator for learning to acquire, display and measure an unknown signal.

The simulation is under construction. The four boards, the probes and their grounding faults, the generator, the edge and pulse width triggers, all menus, measurements, cursors, math, FFT, peak detect, averaging, Auto Scale and Default Setup work. Dimmed keys arrive in later steps of `PLAN.md`. Open `mockup/index.html` to try the full design.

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

## Files

| Path | Holds |
|---|---|
| `src/signals` | Waveforms made of sines and straight lines, time and noise |
| `src/circuit` | Circuit solver, steady state response, probe and front end |
| `src/bench` | Boards, test points, function generator and what each probe picks up |
| `src/scope` | Settings, trigger, records, measurements, math, FFT, Auto Scale and the worker that runs them |
| `src/panel` | Knobs, keys, menus, undo, screen drawing, board drawings and movable probes |
| `src/main.ts` | The page |
| `tests` | Unit tests |
| `mockup` | The approved design with canned signals |
| `PLAN.md` | Decisions and scope |
