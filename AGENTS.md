# For coding agents

Static Three.js page. `index.html` loads `car_main.js` as a module; three.js comes from the unpkg CDN. `chair_main.js`, `shoe_main.js`, `carmove/move.js` and `car_orginal_ref.html` are not loaded by `index.html`.

After changing `index.html`, `car_main.js`, `carmove/` or `models/`, prove the viewer still works with [`.cursor/skills/verify-car/SKILL.md`](.cursor/skills/verify-car/SKILL.md). Before pushing, run `node scripts/check-assets.mjs`; CI runs the same command.

| Rule | Enforced by |
| --- | --- |
| Model, buffer and script paths used by `index.html` point at files that exist (file paths were fixed and reverted several times in 2023) | `scripts/check-assets.mjs` (CI `.github/workflows/ci.yml`) |
| Relative imports between page scripts resolve | `scripts/check-assets.mjs` (CI) |
| Every tracked `.js` file parses | `scripts/check-assets.mjs` (CI) |
| `node_modules/` is never committed (it was tracked until #18) | `.gitignore` and `scripts/check-assets.mjs` (CI) |
