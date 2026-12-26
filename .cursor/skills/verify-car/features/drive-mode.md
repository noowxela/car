# Drive mode

Drive mode puts the car on an outdoor LED grid. WASD or arrows drive, and the compass shows position and speed.

## Sub-features

- `drive-enter` `Drive` shows the outdoor scene, drive controls and compass.
- `drive-move` holding W moves the car and changes the readout.
- `drive-exit` `Inspect` restores the showroom.

## How to get to it (user POV)

- Click `Drive` in the bottom bar.
- Hold `W` or arrow up.
- Click `Inspect`.

## Driving it with verify-browser

Preconditions:

- The instance passed `doctor.sh`, and `verify-browser.mjs start` has run.

- **Enter.** `node $B click '#mode-drive'`. `#drive-controls` and `#compass` are visible, `#mode-drive` has `.active`.
- **Move.** `node $B click-at 640 300` to focus the canvas if needed, `node $B keydown KeyW`, wait 2 s, `node $B keyup KeyW`. `#drive-loc-speed` or positions change.
- **Exit.** `node $B click '#mode-inspect'`.
- **Proof.** screenshots and readout values.

## Gotchas

- Keys are listened on window; the canvas does not need focus, but clicks on the bottom bar are fine.
