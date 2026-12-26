# ScopeSim

An oscilloscope simulator for learning to acquire, display and measure an unknown signal.

The simulation is under construction. The generator, the edge trigger, the channel and trigger menus, Auto Scale and Default Setup work. Dimmed keys arrive in later steps of `PLAN.md`. Open `mockup/index.html` to try the full design.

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
| `src/bench` | Function generator and its fixed connections |
| `src/scope` | Settings, trigger, records, Auto Scale and the worker that runs them |
| `src/panel` | Knobs, keys, menus, undo and screen drawing |
| `src/main.ts` | The page |
| `tests` | Unit tests |
| `mockup` | The approved design with canned signals |
| `PLAN.md` | Decisions and scope |
