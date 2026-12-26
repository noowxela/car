---
name: verify-car
description: "Drives the carGo Three.js car viewer (car) in headless Chrome: model loading, Inspect/Drive modes, paint presets, turntable rotation and screenshots. Use after changing index.html, car_main.js, carmove/ or models/ to prove the viewer still loads and responds."
---

# Verify car

Primary surface: a static Three.js page at the repo root (`index.html` loads `car_main.js` as a module; three.js comes from the unpkg CDN). Inspect mode is a showroom; Drive mode is an outdoor driving scene.

Serve the repo root on the verification port. The browser needs network access to unpkg and the gstatic Draco decoder.

Read [features/README.md](features/README.md) before driving. One convenient control is not proof of the other entry points listed there.

## Launch

From the repo root, on a fresh run directory:

```bash
export VERIFY_RUN=/tmp/verify-car VERIFY_EVIDENCE=/tmp/verify-car-evidence
rm -rf "$VERIFY_RUN"
.cursor/skills/verify-car/launch.sh 4829        # optional port argument; default 4829
```

No build step. `launch.sh` runs `python3 -m http.server` on the repo root. `chair_main.js`, `shoe_main.js` and `car_orginal_ref.html` are unused leftovers and not linked from `index.html`.

`launch.sh` refuses a port that is already taken, records the server pid in `$VERIFY_RUN/server.pid`, the URL in `$VERIFY_RUN/url`, and waits until the URL answers. Ready means HTTP 200 from `/`; Doctor then checks it is this app.

## Doctor

```bash
.cursor/skills/verify-car/doctor.sh
```

Read-only. Exits 0 only when the recorded server pid is alive, `$VERIFY_RUN/url` returns HTTP 200 with a page containing `carGo`, and the process listening on that port is the recorded pid or one of its children. Run it first whenever the page looks wrong. If it fails, do not drive whatever else is on that port; relaunch on a free port.

## Drive

Harness: [`verify-browser.mjs`](verify-browser.mjs), a zero-dependency headless-Chrome CDP driver (Node 22+). It finds `google-chrome`/`chromium` on PATH, the macOS Chrome path, or `$CHROME`. It renders WebGL through SwiftShader, so 3D scenes draw without a GPU.

```bash
B=.cursor/skills/verify-car/verify-browser.mjs
URL=$(cat "$VERIFY_RUN/url")
node $B start                 # one headless Chrome for this run, isolated profile
node $B goto "$URL/"          # clears the recorded console/network log, then loads
node $B aria                  # outline of visible controls: role, name, pressed/selected state, id
node $B click '#some-id'      # real mouse click; also: click-text 'Label', click-at X Y
node $B shot after.png        # screenshot into $VERIFY_EVIDENCE
node $B log                   # console errors, page errors, HTTP >= 400, failed requests since goto
node $B stop
```

Other commands: `eval 'JS'`, `save NAME.json 'JS'`, `fill SEL VALUE`, `select SEL VALUE`, `check SEL on|off`, `press KEY`, `keydown CODE`/`keyup CODE`, `drag X1 Y1 X2 Y2`, `wheel X Y DY`, `upload SEL FILE`, `text [SEL]`, `viewport W H`. `node $B help` prints the list.

Stable handles in this app:

| Handle | What it is |
| --- | --- |
| `.progress-bar-container`, `#progress-bar` | loading overlay, removed/hidden when the model is ready |
| `#mode-inspect` / `#mode-drive` | `Inspect` / `Drive` buttons (`.active`) |
| `#inspect-controls` / `#drive-controls` | mode panels (`hidden` when inactive) |
| `#paint-preset` | paint preset select |
| `#camera-rotate` | `Rotate car` checkbox |
| `#screenshot-btn` / `#screenshot-btn-drive` | screenshot buttons |
| `#compass` | drive compass and location readout (`hidden` in Inspect) |
| `#drive-loc-speed` | speed in km/h |

## Evidence

Write proof under `$VERIFY_EVIDENCE/<feature-id>/` (set `VERIFY_EVIDENCE` to that subfolder before `shot`/`save`, or move the files there).

A proof drives the real user path (clicks, typing, keys), not internal state setters. For each driven sub-feature keep:

- the action and the resulting state: a screenshot after the action is required, and the page identity (carGo) must be visible or recorded in `state.json`
- `node $B aria` or a `save state.json '...'` snapshot of the relevant DOM state (pressed/selected attributes, text, hash)
- `node $B log > $VERIFY_EVIDENCE/<feature-id>/console.log` so silent load failures are visible


Do not report a skipped entry point as verified through a different one.

## Cleanup

```bash
.cursor/skills/verify-car/cleanup.sh
ls "$VERIFY_EVIDENCE"
```

Stops this run's Chrome and the server pid recorded at launch (only if it still owns the port), removes the Chrome profile, and never deletes `$VERIFY_EVIDENCE`. Afterwards check the evidence files still exist and the port is free (`ss -ltn | grep :4829` prints nothing).

## Helpers

All helpers live beside this file and are executable:

| Helper | Invocation |
| --- | --- |
| `launch.sh` | `.cursor/skills/verify-car/launch.sh [PORT]` |
| `doctor.sh` | `.cursor/skills/verify-car/doctor.sh` |
| `verify-browser.mjs` | `node .cursor/skills/verify-car/verify-browser.mjs <command> ...` |
| `cleanup.sh` | `.cursor/skills/verify-car/cleanup.sh` |

They share `VERIFY_RUN` and `VERIFY_EVIDENCE`.
