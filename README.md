# ScopeSim

An oscilloscope simulator for learning to acquire, display and measure an unknown signal.

The simulation is under construction. Open `mockup/index.html` to try the design.

## Develop

Use Node 24.22 and pnpm.

```sh
pnpm install
pnpm test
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
| `src/bench` | Function generator |
| `mockup` | The approved design with canned signals |
| `PLAN.md` | Decisions and scope |
