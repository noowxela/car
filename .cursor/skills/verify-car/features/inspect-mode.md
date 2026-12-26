# Inspect mode

Inspect mode shows the car in a showroom with paint presets, a rotate toggle and a screenshot button.

## Sub-features

- `load` the model loads and the loading overlay goes away.
- `paint` choosing a paint preset changes the body colour.
- `rotate` `Rotate car` turns the turntable.
- `screenshot` saves a PNG.

## How to get to it (user POV)

- Open the page and wait for loading.
- Choose a `Paint preset`.
- Tick `Rotate car`.
- Click `Screenshot`.

## Driving it with verify-browser

Preconditions:

- The instance passed `doctor.sh`, and `verify-browser.mjs start` has run.

- **Load.** `node $B goto "$URL/"`, wait until `document.querySelector('.progress-bar-container')` is hidden or gone (up to 30 s).
- **Paint.** read options with `node $B eval '[...document.querySelector("#paint-preset").options].map(o=>o.value)'`, then `node $B select '#paint-preset' '<value>'`.
- **Rotate.** `node $B check '#camera-rotate' on`.
- **Proof.** screenshots and `node $B log`.

## Gotchas

- three.js and the Draco decoder load from CDNs; offline runs fail to load the model.
- Screenshot triggers a download; check the download only if the browser profile download dir is inspected.
