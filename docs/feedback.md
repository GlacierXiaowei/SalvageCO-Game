# Game Feedback

Record confirmed Engine, SDK, template, build, asset, runtime, or browser issues
encountered while developing this game. This file and the root `README.md` are
shipped unchanged in the Web ZIP. Keep credentials and private URLs out of it.

### 2026-11-10 — Pointer-move look delta spikes on Windows

- Scope: Engine input / browser, @forgeax/engine 0.4.19.
- Reproduction: In the headed game, lock the pointer and continuously move a physical mouse horizontally and vertically.
- Expected: Small continuous relative motion and stable camera axes.
- Actual: InputSnapshot.mouse.movementDelta intermittently reports x=2205/y=132,
  x=1435/y=192 and x=2154/y=300 among ordinary single-digit or tens-of-pixels samples.
  At 0.0025 rad/pixel this abruptly turns the view or reaches the pitch limit.
- Evidence: Temporary live Update observer during the project owner's reproduction;
  browser-backend.ts accumulates PointerEvent movementX/Y in onPointerMove.
- Status: Open. The MouseEvent/port workaround did not resolve the owner's physical-mouse
  reproduction and has been disconnected. Gameplay again consumes the Engine InputSnapshot
  directly, following forgeax-engine-app's pointer-lock contract.
- The automated look-check passed, but does not reproduce physical-device input and is not
  evidence of a fix. The owner reports that the touchpad works while the physical mouse jumps.
- No installed Engine files changed. Exact browser/OS origin is not yet established.
- Update 2026-11-10 20:30 — Status: workaround. `assets/ui/raw-mouse-lock.ts` wraps the
  canvas `requestPointerLock` so the Engine's own request carries
  `{ unadjustedMovement: true }`, falling back to the default request on
  `NotSupportedError`. Lock timing, release and `InputSnapshot` consumption stay with the
  Engine backend. The project owner then reported smooth look with the physical mouse.
- Not established: no before/after capture of physical-mouse `movementX/Y` was taken, so
  OS pointer adjustment as the origin of the spikes is inferred from the fix working, not
  measured. Engine request: expose `unadjustedMovement` (input README lists it as OOS-1).
- `scripts/look-check.mjs` now asserts the lock went through the wrapper. 4 runs: 1 timed
  out waiting for the expected pose (yaw -0.2775, pitch 0.4075, no console/page errors),
  then 3 passed. The failure was not reproduced or explained; the headed play window may
  have received physical mouse movement during the owner's simultaneous playtest.

### 2026-11-11 — ScriptablePack build is capped at 15 s with no documented override

- Scope: build | asset
- Reproduction: one Pack `build()` that voxelizes and greedy-meshes the whole wreck (30 chunks, about 4 × 10^8 cells; 7 s on an idle machine, 21 s under load), then `pnpm exec forgeax dev start --headless true --json`.
- Expected: the Pack builds, or the limit and how to raise it are documented.
- Actual: `pack-parameter-invalid`, reason `timeout`, `ScriptablePack build exceeded 15000ms`. No mention of the limit was found in the asset, CLI, SDK or pack-review skills.
- Evidence: `.forgeax/dev.log` on 2026-11-11 around 14:30.
- Status: workaround. The wreck is split into six Packs (`assets/wreck-*.pack.ts`), each 1.2–3.5 s.

### 2026-11-27 — UI companion SVGs packed as `.svg.bin` are served with `application/octet-stream`

- Scope: Engine UI importer / asset loader / preview, `@forgeax/engine 0.4.19`.
- Reproduction: Declare `ui/icons/*.svg` companions in `salvage.ui.html.meta.json` `importSettings.resources`, build with `forgeax project build`, open in Chromium via `forgeax project preview`, and render `<img src>` using `mounted.resourceUrl('ui/icons/...')`.
- Expected: `mounted.resourceUrl` resolves to a decodable `image/svg+xml` URL (or static server serves `.svg.bin` with `image/svg+xml` MIME type).
- Actual: `createUiImporter()` sets `delivery: 'stream'` for all companions; `createUiLoader()` stores stream URLs pointing to `dist/assets/.../*.svg.bin`, which the preview HTTP server serves with `Content-Type: application/octet-stream`. Chromium sniffs PNG magic bytes for `.png.bin` but refuses to decode `<img>` SVG images when served as `application/octet-stream` (`naturalWidth === 0`).
- Evidence: `UI-T1` browser verification on `http://localhost:4178/?ui-preview=1` (0/63 SVG icons decoded before workaround; 63/63 decoded after workaround).
- Status: workaround. `assets/ui/ui.pack.ts` (`hydrateSvgResources`) fetches `image/svg+xml` stream URLs into `{ mediaType, bytes }` on `UiAsset` before `mountUi()`, so `createUiResourceResolver` projects them as `data:image/svg+xml;base64,...`.

```markdown
### YYYY-MM-DD — Short issue title

- Scope: Engine | SDK | template | build | asset | runtime | browser
- Reproduction: exact command or smallest user-visible sequence
- Expected: what should happen
- Actual: what happened
- Evidence: log, screenshot, URL, or commit path
- Status: open | workaround | fixed | blocked
```
