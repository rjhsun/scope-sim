# ScopeSim plan

An oscilloscope simulator for learning to acquire, display and measure an unknown signal. One static page with a front panel, a probe bench and a set of challenges. No server code.

The guiding test for every feature is whether the same action would work, or fail, the same way in the lab.

## Decisions

| Topic | Choice |
|---|---|
| Panel | Keysight style. Scale and position knobs for every channel, softkeys under the screen. Original design with no brand names |
| Probing | Drag tips and ground clips onto test points of virtual circuit boards |
| Look | Realistic scope. Flat generator, boards, probes and cables. Use CSS and vector shapes only, so the page stays light |
| Page bar | None. The Utility key on the scope holds Help, Theme and Reset |
| Name | One printed line under the softkeys, with the bandwidth and sample rate |
| Teaching | Free sandbox plus challenges with checked answers. No guided lessons |
| Realism | Probe effects, aliasing, 100 MHz bandwidth and grounding faults |
| Extras | FFT and pulse width trigger |
| Sources | Fixed boards plus an adjustable function generator. No typed formulas |
| Devices | Desktop and tablet, 1000 px wide and up. Mouse, touch and keyboard |
| Layouts | A tall one and a wide one. The page picks the one with larger controls |
| Tools | Node 24.22, pnpm, TypeScript, Vite, Vitest and Playwright, as in LTISysCalc |

ScopeSim is a working title.

## Left out

- Logic analyzer and serial decoding
- Roll mode, XY display and fading persistence
- Save, recall, USB, printing and networking
- Triggers other than edge and pulse width
- High resolution and segmented acquisition
- Typed formulas and user drawn circuits
- Phone layout

A stopped record can still be rescaled and panned with the normal horizontal knobs, or with Zoom. Single shot work depends on that.

## The scope

### Specifications

| Item | Value |
|---|---|
| Inputs | 4 channels and EXT, all 1 MΩ with 15 pF |
| Bandwidth | 100 MHz, about 3.5 ns rise time. 20 MHz limit per channel |
| Sample rate | 1 GSa/s with one channel on, 500 MSa/s with two, 250 MSa/s with three or four |
| Memory | 10k or 100k points per channel |
| Vertical | 2 mV/div to 5 V/div at the input, 8 divisions, 8 bits |
| Horizontal | 5 ns/div to 100 ms/div, 10 divisions |
| Default setup | CH1 on, DC coupled, 500 mV/div, 100 µs/div, Auto, rising edge on CH1 at 0 V, probe ratios 10x like the probes. The page starts the same way |

The sample rate falls when the memory cannot fill the screen at full speed. The screen shows the actual rate, because that is the clue to aliasing.

### Controls

| Group | Controls |
|---|---|
| Vertical | Channel buttons 1 to 4, scale knobs, position knobs. Push scale for fine steps. Push position to center |
| Channel menu | DC or AC coupling, 20 MHz limit, invert, probe ratio 1x or 10x |
| Horizontal | Scale and position knobs, Acquire and Zoom. Push scale for fine steps. Push position to return the trigger to center |
| Setup | Auto Scale, Default Setup |
| Run | Run/Stop, Single |
| Trigger | Level knob, Menu, Force. Push level for 50 percent |
| Trigger menu | Edge or pulse width, source, slope or polarity, time limit, Auto or Normal mode, coupling, holdoff. EXT has its own 1x or 10x probe ratio |
| Measure | Up to 4 readouts, added and cleared from softkeys. Delay and phase add a Source 2 |
| Cursors | Off, or two time and two voltage cursors on a channel or the math trace, with ΔX, 1/ΔX and ΔY. Each difference is the second cursor minus the first |
| Math | One trace with add, subtract, multiply or FFT, plus scale and position. The key works and lights up like a channel key. Sources work while their channels are off |
| Acquire | Sample, peak detect or averaging over 4 to 256 sweeps, and memory depth |
| Display | Trace and grid brightness, persistence, Clear |
| Utility | Help, Theme and Reset. Help and the question before a reset show on the screen of the scope |
| Back | The last softkey of a menu. Closes a list, Help or the menu. Any softkey then opens the menu again |
| Entry | One knob that adjusts the highlighted softkey. It does nothing until a softkey is pressed. Push to accept, to step to the next cursor or to switch the FFT center to fine steps |

Print what a push does below the Horizontal knobs, Level and Entry. The Vertical knobs share two labels between channels 2 and 3. A curved arrow marks Entry and every softkey that it can turn.

Zoom shows the whole sweep in the upper part of the screen, with a box around the part that it spreads out below. It starts with the middle fifth. The Horizontal knobs then work on that part, which stays inside the sweep. The main time scale moves only with Zoom off. Cursors belong to the part. Readings do too, and come from the whole sweep when the part holds too little for them. A spectrum shows only in the upper grid. Auto Scale, Default Setup and Reset turn Zoom off.

Force works only while the scope runs. Run and Single both clear it. Line has no trigger level. EXT shows its level as a readout without a line, since its volts do not belong to a channel grid.

Auto Scale, Default Setup and Reset offer Undo for 8 seconds, by button or Ctrl+Z. Undo restores the scope settings and the picture of a stopped scope. Only the Undo of Reset also restores the bench. Withdraw the offer after the next change that Undo would discard. Reset asks first, then returns both the bench and the scope to the starting setup. A second press of the same softkey never confirms it. Auto Scale leaves the coupling alone, because choosing AC is part of measuring ripple.

Auto Scale turns on each channel that carries more than 10 mV peak to peak at the input. It keeps 0 V on the screen and shows two to five cycles. Small ripple on a high voltage, such as on the 5 V rail or the rectifier, then stays too small to trigger until the coupling is AC. When nothing can be scaled, a notice says whether the signal is too steady or too small. Open tips do not count.

The number keys 1 to 6 press the softkeys. Arrow keys move through an open list, and Escape returns to the key that opened it. Escape also leaves Help and the question before a reset.

A menu with more than five settings uses its last softkey for the next page, and has Back beside it on the last page. The screen and its grid grow into the space of the softkeys while no menu is open. Old traces that Persistence keeps grow with them.

A softkey list stays open until a choice, Escape or a press elsewhere. A cursor that is off the screen returns to the nearest edge when its softkey is pressed.

Position moves 0 V as far off the screen as on a Rigol DHO804, from 1 V at the input on small scales to 100 V on large ones. DC coupling then shows a small ripple on a large voltage. A new scale spreads the trace out from 0 V, or from the edge of the screen that 0 V lies beyond.

Trigger sources are CH1 to CH4, EXT and Line. Trigger coupling is DC, low frequency reject or high frequency reject.

Persistence keeps every trace on the screen until Clear. A new signal or trigger setting leaves the old traces in place, so a rare event or a change stays in view. A new scale, position or acquisition setting removes them, because they no longer fit the screen. Clear also empties a stopped screen, as on a real scope.

### Measurements

- **Voltage** peak to peak, maximum, minimum, amplitude, top, base, mean, DC RMS, AC RMS, overshoot
- **Time** frequency, period, positive width, negative width, duty cycle, rise time, fall time
- **Between channels** delay, phase. Name both channels in the readout. Both are positive when Source 2 comes later

Compute every reading from the acquired samples, never from the source settings. Clipped, aliased or badly scaled traces must then give the wrong answers that a real scope gives. Show dashes when the screen holds too few edges. Mark a reading with a question mark when its trace runs off the screen.

Time an edge only when its 10 and 90 percent points are both on the screen. Mark a rise or fall time with a less than sign when the sample spacing limits it. Show dashes for phase when the two signals are unrelated.

Time a noisy edge from the share of samples on each side of its middle, because the first or last crossing comes early or late. Read at most 4 times a second, so the numbers stay legible.

Keep the sample rate and length with each record. A stopped trace then shows the rate it was captured at, and blank space beyond its ends.

### Acquisition modes

- **Sample** takes one value for each sample time
- **Peak detect** keeps the lowest and highest value of each pair of sample times, in the order in which the signal passes them. It works only while the memory keeps fewer samples than the converters take. A 40 ns glitch then shows on any time scale
- **Average** keeps a running mean of up to 256 sweeps. It holds only the part on the screen, and starts over after any change of signal or settings. An alias averages away, because the sample clock is not tied to the trigger

### FFT

- Span, center, vertical scale and top level. Keep span and center in hertz, so a new time scale leaves them alone
- A span that starts at 0 Hz keeps its start. Any other span keeps its center
- Hann, flat top and rectangular windows
- Vertical scale in dBV
- Peak readout with the cursors
- Uses the samples on the screen, so a longer sweep tells closer tones apart
- The smallest span is 50 lines wide, because a smaller one shows nothing new. A new FFT starts there, and a faster time scale widens it
- The channel traces dim while the FFT is on

### Turning knobs

| Input | Turn | Push |
|---|---|---|
| Mouse | Scroll over the knob, drag up or right, or drag around it | Click |
| Touch | Drag up or right, or around it | Tap |
| Keyboard | Arrow keys | Enter |

Each knob moves in detents. Scales follow a 1, 2, 5 sequence. A drag moves by distance alone. The wheel and keys speed up when used quickly. The trigger level stops 6 divisions from the center.

## The bench

### Probes

Five identical passive probes connect to CH1 to CH4 and EXT. Each one has:

- A tip and a ground clip that drag and snap onto test points
- A 1x and 10x switch
- A compensation trimmer that starts slightly wrong

The page starts with nothing connected and every probe in its place below its input. Reset returns there too. Resting probes lean below their inputs, beside the board in the wide layout and above it in the tall one. The wide layout has more room, so its probes are 10 percent larger.

The keyboard path is a menu on each tip and clip that lists the test points and lights up the one in focus. A touch on the probe switches opens a larger copy of them. A finger on a probe never scrolls the page.

The scope panel has a 1 kHz square wave terminal and a ground terminal for compensation. They sit at the right edge of the screen, and symbols name them as on a real scope. The ground symbol is the one for chassis ground, which Keysight and Tektronix use there. A probe on them hangs straight down, clear of the first input and its screw.

A tip reads every point that it passes during a drag. A clip connects only when let go, so it can cross live points safely.

A new board sends its probes back to rest. Probes on the scope and generator terminals stay.

### Function generator

- Sine, square, triangle and pulse
- 1 Hz to 25 MHz, up to 10 V peak to peak, with offset and duty cycle
- Output, Sync and ground as test points
- A red and a black banana cable to Input and GND 1 of the filter board. They stay in place, clear of the settings, and leave with that board
- A floating output, like the isolated generators of Keysight, so a forgotten ground clip shows

Sync gives the EXT input a purpose, such as a stable trigger for a noisy signal.

### Boards

| Board | Test points | Teaches |
|---|---|---|
| Filter | Generator input, RC output, buffered output, 1 MΩ divider, ground | Gain, phase, rise time, probe loading |
| Digital | 10 MHz clock, PWM, data burst, line with rare glitches, push button, ground | Trigger choice, holdoff, Single, fast edges |
| Power | Rectified and filtered 12 V DC, switching node, 5 V rail with ripple, ground | AC coupling, Line trigger, ringing |
| Mystery | Four unlabeled points, ground | Finding an unknown signal from nothing |

An AC adapter, a bridge rectifier and a 2200 µF capacitor feed the Power board. The adapter gives 10 V AC, so no probe comes near the mains.

The Probe tab stands beside the boards. It shows the circuit of a probe and the scope input as a drawing, so it has no test points. The drawing follows the probe whose switch or screw moved last. Its screw capacitor changes with the brass screw, and one line says what the resistors and the capacitors divide by. Both divide by 10 on a compensated probe. At 1x the divider is gone. The drawing and the simulation share one formula.

The Mystery board draws new values on every visit and every Reset. Undo brings the old ones back.

| Point | Signal | What to find |
|---|---|---|
| A | Carrier whose strength follows a slow tone | A blur that needs the trigger level or Stop, and two frequencies |
| B | Large tone beside a small one | The small tone, with FFT |
| C | Pulses of a steady rate and a changing width | One edge that stands still while the other moves |
| D | Bursts of a sine with silence between them | A steady sine that turns out to be a burst |

### What goes wrong, and why

| Action | Result |
|---|---|
| Set a 10x switch with a 1x menu ratio | Voltage readings are 10 times too small |
| Leave the trimmer off | Square waves overshoot or round off. Amplitudes at high frequency are wrong |
| Use 1x on a fast signal | Bandwidth drops to about 6 MHz and the node carries more capacitance |
| Probe the 1 MΩ divider | The probe pulls the voltage down, more so at 1x |
| Leave the tip open | Small mains hum |
| Leave every ground off | The board floats and hum rides on the signal |
| Clip to a supply point while another clip holds the board | The point shorts to earth through the scope. The board shuts down and names both clips. Press Reset board to continue |
| Clip to a signal point while another clip holds the board | The point reads 0 V. The rest of the board keeps working |
| Clip to a live point as the only clip | The point becomes the reference. The board floats, so its own ground reads below 0 V |

All channel grounds join inside the scope and connect to earth. A single missing clip therefore still gives a clean trace when another clip grounds the board. A clip on another instrument does not ground a board that has its own supply.

Every ground path counts as ideal. The length of a ground lead and its effect on fast edges go beyond the basics that this site teaches, so they are not simulated.

The black cable joins the grounds of the Filter board and the generator, so a clip on either one grounds both. Neither has a ground without a clip. Digital, Power and Mystery have isolated supplies. Every board therefore shows a forgotten clip at once. Only the points of the Power board can deliver enough current to shut a board down.

## Challenges

Each challenge draws random values, so answers cannot be reused. Enter readings with SI prefixes, then press Check. Show the true value and one good setup after a correct answer or on request.

1. Compensate a probe
2. Identify an unknown waveform by shape, frequency, amplitude and offset
3. Measure ripple on a DC rail
4. Measure rise time
5. Find the cutoff frequency and phase shift of a filter
6. Stabilize a data burst and measure its bit time
7. Catch one button press and measure how long it bounces
8. Find a rare glitch and measure its width
9. Find a small tone hidden beside a large one
10. Find the true frequency of an aliased trace

A challenge hides its values in the parts of a board. Its board opens by itself, and probes on another board go back to rest. The trimmers stay as they are, because an untrimmed probe is one of the traps. Only the alias challenge also sets up the scope and a probe. Reset keeps the hidden values and starts the challenge over. The first challenge opens the Probe tab and hides the values that would replace a look at the trace. They appear with the answer.

Allow 5 percent error by default, and widen it where the display cannot resolve that much. Explain recognizable errors. An answer that is off by exactly 10 should point to the probe ratio. An answer that matches the aliased frequency should point to the sample rate. An answer that matches the reading of an untrimmed probe should point to compensation. Work that out from the trimmer on the probe in use, or on both probes for the cutoff. An answer with the wrong SI prefix should name the right one. A hint clears once the answer or the bench changes.

## Layout

```text
+------------------------------------------------------------------+
| +---------------------------+ Horizontal          Setup   Run     |
| |                           | (scale) (pos) [Acq] [Auto]  [R/S]   |
| |                           |               [Zoom][Def.]  [Sgl]   |
| |                           | Entry  Tools                        |
| |          screen           | (knob) [Meas][Curs][Math][Dis][Ut]  |
| |                           | Vertical                  Trigger   |
| |                           | (O)   (O)   (O)   (O)     (level)   |
| +---------------------------+ [1]   [2]   [3]   [4]     [Menu]    |
|  [k1] [k2] [k3] [k4] [k5] [k6](o)   (o)   (o)   (o)     [Force]   |
|  ScopeSim  specs gnd o sq o    ◎     ◎     ◎     ◎     ◎ EXT      |
+--------------------------------|-----|-----|-----|-----|---------+
| Challenge | Generator | [Filter]      probes at rest               |
|           |           | [Digital]                                 |
|           |           | [Power]                                   |
|           |           | [Mystery]                                 |
|           |           | board                                     |
+------------------------------------------------------------------+
```

This is the tall layout, which fits 1024 by 768 without scrolling. The wide layout keeps the scope as it is. The board moves under the screen with its four buttons in one row above it, the probes hang beside it, and the challenge and generator cards stack on the left. The bench then reads from the generator through the board and the probes to the inputs. It fits 1280 by 675.

Entry sits below Horizontal, beside the keys whose settings it turns. The Vertical and Trigger outlines end level with the frame of the screen, and EXT sits below the center of the trigger controls. The two Horizontal knobs stand above those of channels 1 and 2, and the keys beside them share two rows with Setup and Run.

The strip with the name is only as tall as its terminals need, and the controls are only as wide as their marks need, so the screen gets the rest. The grid fills the screen until cursors, math or measurements need the side column. Its divisions are then almost square.

The page around the scope stays plain. The instructions, generator and bench each have one thin outline, and a gray fill marks the generator and the bench. Chosen buttons are neutral. Lit keys have no glow, and the screen has no glare. The system font serves everywhere.

Keep the parts of the panel close to their size on a real scope, so nobody is surprised at the bench. The panel stands for 314 mm of width, like a Keysight DSOX1204G. The real sizes come from front photos of that scope and of a Rigol DHO804, to about 1 mm.

| Part | Real | Here |
|---|---|---|
| BNC jack, plug collar | 11 mm jack | 13 mm collar over each jack |
| Large and small knobs | 16 to 18 mm, 12 mm | 18 mm, 12 mm. Entry is 11 mm, so its label fits |
| Menu keys | 12 by 7 mm | 18 by 9 mm, so the names fit and a finger can press them |
| Run/Stop and Single | 18 by 12 mm | 19 by 10 mm |
| Channel keys | 12 by 7 mm | 13 by 8 mm |
| Screen width | 158 mm | 172 mm, and taller than a real one for a readable trace |

Three parts differ on purpose. Each input sits below its own knobs, so the inputs are 25 mm apart instead of 34 mm. The square wave and ground terminals are larger, so a probe is easy to place. Probes and boards are far below their true size, but a probe is still more than twice as long as a large knob is wide so it is easy to see and grab.

Keep the scope screen dark in both page themes. Help lists only the controls, in three parts with a softkey for each. It covers the lower part of the grid, so the readouts and part of the trace stay in view while a knob is tried. Show a short notice when the controls would shrink below 85 percent.

The top line of the screen holds the scale, coupling, probe ratio, bandwidth limit and invert setting of each channel. It also holds the time scale, sample rate and delay, and the state, source and level of the trigger. The line above the softkeys names the open menu and holds the notices, so they never cover a trace. A ground symbol below the marker of each channel shows that it stands for 0 V. The trigger state reads Triggered, Auto, Wait or Stop. Cursors are near white, so they never pass for a channel. Label every readout with its channel number, so color is never the only cue. Keep a hidden text version of the screen for screen readers.

Use the same channel color for the trace, knobs, button, probe and readouts.

## Simulation

### Signal path

```text
source → node loading → probe → coupling and bandwidth → sampler → 8 bits → memory
                                          └→ trigger comparator
```

The trigger sees the analog signal, not the samples. It therefore stays correct when the display is aliased, as in the lab.

Keep the trigger level and the samples in volts at the input. Apply the probe ratio only to labels and readings. A new ratio then rescales the level and leaves the shape of a stopped trace alone.

### Method

Describe every source as a sum of sines and piecewise linear waveforms. Treat everything between the source and the sampler as a linear circuit with a few poles. The response to each sine and each straight segment then has a closed form.

Build each circuit from a list of parts. The solver finds the poles and compares the result with a direct solution from 0.1 Hz to 1 GHz. It reports a mismatch instead of drawing a wrong trace.

This choice brings four benefits:

- Any time scale works, with no fixed time step
- Aliasing appears by itself, because samples are taken from the true waveform
- Loading, compensation, bandwidth and the ringing of the converter all share one mechanism
- Tests can compare against textbook formulas

Further rules:

- Make repeating sources periodic, including long patterns for data and rare glitches. Solve their steady state directly so slow AC coupling needs no warmup.
- Start one shot sources, such as the push button, from rest. Keep the last 20 s of presses, so a new press never changes a finished one.
- Give every instrument its own small clock error. Untriggered traces then drift, and a fast clock on a slow time scale shows a slow alias.
- Precompute one cycle of nonlinear circuits, such as the rectifier, and treat it as piecewise linear.
- Reduce time to a phase within the period before evaluating. Keep whole seconds apart from the fraction. This keeps picosecond precision after hours of running.
- Seed the noise so tests repeat.
- Jump straight to the new steady state when the generator or a probe changes. The settling transient is not simulated.

### Circuit values

| Part | Value |
|---|---|
| Generator outputs | 50 Ω |
| 10x tip | 9 MΩ with 14 pF, behind 25 Ω |
| Cable | 65 pF, with 330 Ω at 1x |
| Compensation screw | 46 pF when flat, from 6 to 139 pF |
| AC coupling | 16 nF into 1 MΩ, so 10 Hz at 1x and 1 Hz at 10x |
| Return of a floating board | 50 kΩ with 1 nF, plus 0.4 V of hum |
| 1 kHz terminal | 0 to 3 V behind 1 kΩ |
| Logic outputs | 3.3 V behind 25 Ω. Clock edges take 2 ns |
| Rare glitch | 40 ns wide, once in 199 cycles of a 1 MHz line |
| Push button | Bounces for about 1 ms, then stays low while a finger holds it, for at least 50 ms |
| Clocks | Generator 20 ppm fast. 1 kHz terminal, Digital and Mystery boards 13 to 30 ppm off. Converter 0.4 percent slow |
| Rectifier | 12.6 V peak into 2.2 mF with a 0.42 A load |
| Converter | 12 V to 5 V at 100 kHz, with about 30 MHz of ringing at its switch |

Give each channel its own full probe. Other probes on the same board count only as a load on their test points.

### Trigger search

Step through each waveform at a rate set by its own fastest feature, then refine each crossing. Limit the steps per frame. Time that the search does not cover becomes dead time, which a real scope also has. A pulse keeps its start from one frame to the next, and triggers at its end.

Apply hysteresis, holdoff and trigger coupling. Auto mode sweeps untriggered after a timeout. Normal mode keeps the last trace and shows that it is waiting.

| Item | Value |
|---|---|
| Hysteresis | 0.3 division, or 15 mV on EXT |
| LF and HF reject | One pole at 50 kHz. Line is not filtered |
| Auto timeout | 50 ms or one screen, whichever is longer |
| Busy time after each sweep | 20 µs |
| Sweeps per frame | Up to 4, and fewer with more points |
| Noise | 0.02 division plus 0.1 mV at the input |

Carry the hysteresis state from one frame to the next. An edge that falls between two frames then still counts.

Solve the trigger filters in closed form from the finished signal of the channel. Leave out sines far below the hysteresis when choosing the steps, so fast noise does not use up the search.

### Records

Store the start time and the settings of a record, then compute its samples when the screen needs them. The noise depends only on the sample number, so a stopped trace never changes. Invert is the exception and turns a stopped trace over at once.

### Drawing

Run acquisition, measurements and FFT in a web worker. Draw the screen on a 2D canvas. Use sin(x)/x interpolation when samples are sparse and minimum to maximum columns when they are dense. Overlay the sweeps captured in each frame so an unstable trigger looks unstable.

Aim for at least 30 frames per second with four channels at 100k points. Reading the signals of one channel takes 1 to 13 ms for that many points. The slowest case is a 10 MHz clock on a slow time scale, where a frame of 4 sweeps takes about 35 ms. The FFT of 100k points takes about 20 ms. The panel stays smooth, because that work runs in the worker. A stopped scope asks for nothing and draws nothing until a control moves.

## Files

| Path | Holds |
|---|---|
| `src/signals` | Sines, piecewise linear waveforms, patterns and noise |
| `src/circuit` | Poles, steady state, probe and front end models |
| `src/bench` | Boards, generator and connections |
| `src/scope` | Settings, acquisition, trigger, measurements, math, FFT and Auto Scale |
| `src/scope/worker.ts` | Worker entry |
| `src/panel` | Knobs, buttons, softkey menus and screen drawing |
| `src/challenges` | Random values, checks and hints |
| `src/main.ts` | The page |
| `tests` | Unit tests, with browser tests in `tests/browser` |

Keep `signals`, `circuit`, `scope` and `challenges` free of page code so unit tests can run them directly. Add no runtime dependencies. Reuse the color tokens and publishing workflow of LTISysCalc.

## Build order

| Step | Build | Done when |
|---|---|---|
| 1 | Clickable mockup of the panel and bench with a canned trace. Done | Layout, knob feel and probe dragging are approved |
| 2 | Project setup, signals and circuit models. Done | Results match closed formulas and a brute force integration |
| 3 | Acquisition, edge trigger, Auto, Normal and Single, screen drawing. Done | A generator sine locks, stops and rescales correctly |
| 4 | Vertical, horizontal, trigger and channel menus, Auto Scale, Default Setup. Done | Every control in the first six rows of the controls table works, except the pulse width trigger |
| 5 | Probes, grounding faults and all four boards. Done | Every row of the fault table reproduces |
| 6 | Measurements, cursors, acquisition modes and math. Done | Readings match known signals within the expected resolution |
| 7 | FFT and pulse width trigger. Done | The hidden tone and the rare glitch can both be found |
| 8 | Challenges and help. Done | All ten can be solved from the front panel alone |
| 9 | Touch, keyboard, speed and publishing. Done | Browser tests pass in Chromium and WebKit |

Step 1 comes first because the look and feel carry the most risk. It needs no build tools.

## Key tests

- A fast step reads a rise time near 3.5 ns, and near 17.5 ns with the 20 MHz limit
- A sine at 100 MHz reads about 71 percent of its true amplitude
- A sine just above the sample rate appears at the difference frequency
- A compensated 10x probe has a flat response, and trimming it either way tilts the step
- The trigger point stays at the marked position within one sample at every time scale
- A 1 MΩ divider reads low by the amount that loading predicts
- AC coupling removes the offset and droops slow square waves
- Rise and fall times stay correct as the trace pans, turn to dashes when an edge is cut off, and are never negative
- A new probe ratio scales the trigger level by the same factor and leaves a stopped trace unchanged on the screen
- A challenge answer read through an untrimmed probe gets the compensation hint
- Each challenge is solvable for 1000 random draws, using readings from the simulated scope. `pnpm test` tries 25. Set `DRAWS` to 1000 before a release
- The highest and lowest value of every test point match a dense look at its signal
- `pnpm test:browser` builds the page and works it by mouse in Chromium and by touch in WebKit. WebKit drags use the mouse, and one Chromium test drags with a real touch

Finger dragging, speed and VoiceOver passed a check by hand on a real iPad on 2026-12-26. Repeat it after changes to dragging or drawing. WebKit on Windows is close to Safari but not the same, and it paints much slower.

## Tools

| Tool | Status | Needed for | Cost and license |
|---|---|---|---|
| Node 24.22.3 | Installed | Steps 2 to 9 | Free, MIT |
| pnpm 11.25.0 | Installed | Steps 2 to 9 | Free, MIT |
| Playwright 1.66.0 | Installed with Chromium and WebKit | Browser tests in step 9 | Free, Apache 2.0 |
| Git for Windows | Suggested | Commits from the command line | Free, GPL 2 |
| ngspice | Optional | Independent check of the circuit models in step 2 | Free, mostly BSD |

The site is live at https://rjhsun.github.io/scope-sim/. Every push to `main` publishes it once the unit tests pass. Run `pnpm test:browser` before a push that changes the page.

Fallbacks without the last two:

- GitHub Desktop for commits
- Brute force integration inside the unit tests

No interface framework, chart library or knob library is worth adding. The panel is custom, and the sibling projects have none either.

## Assumptions to confirm

- Mains hum is 60 Hz.
- The Resources page gets an entry for the site, like LTISysCalc.
- Challenge progress is not saved between visits.
