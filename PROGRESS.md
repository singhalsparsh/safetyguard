# PROGRESS — last updated 2026-11-01T12:39:00+05:30

## Current milestone: M9 (of M9)
## Status: COMPLETED & RUNNING

## Completed
- M0 scaffold — tokens.css in place, 8/4 control-room shell renders, .gitignore, dependencies installed
- M1 models — PPE ONNX + ppe.classes.json loaded, fire ONNX verified with ONNX Runtime dummy tensor
- M2–M4 — Video ingestion, 16:9 canvas sync (`object-fit: contain`), high-contrast reticle overlay, low-light enhancer, 3-band geometric association, ByteTrack/IoU tracking, identity fusion (torso color matching)
- M5 bridge — `bridge/index.js` running with `whatsapp-web.js`, Express endpoints (`/status`, `/send`, `/send-group`), QR popover with white quiet-zone container, test message verification
- M6 cooldown & dispatch — Intelligent cooldown engine (10m per-worker PPE window, 90s hazard repeat cycle), `/api/observe` endpoint, SQLite persistence, full-width 7-col alert table, Fast-Forward (+10m) DEMO SIM button
- M7 hazard escalation — Right-rail Active Hazards card, 90s escalation progress bar, Acknowledge & Silence button
- M8 training pipeline — `finetune_local.py` verified end-to-end with validation ASCII table, export to ONNX (opset 17), sidecar `.classes.json`, ONNX Runtime verification; `finetune_colab.ipynb` 8-cell notebook created; dataset validation scripts
- M9 documentation & live execution — App running on ports 8000 and 3333, `GUIDE.md` created, all 8 automated acceptance tests passing cleanly
- Production Detection Engine v11 — Fixed "CRITICAL SMOKE" false positive bug by preventing COCO person class from being mapped to smoke; deployed fine-tuned PPE ONNX model with full Person and PPE classes; decoupled detect.js into clean raw detections (persons, ppe, hazards); implemented spatial evaluation in app.js (checking PPE center inside person, top 40% head zone for helmet/no-helmet, torso zone for vest); added strict green COMPLIANT and red VIOLATION rendering; added hazard >0.60 gate; verified all tests passing.

## In progress / half-done (BE SPECIFIC)
- None. System is fully operational and both server processes are actively running in background.

## Blocked / broken
- None.

## Next 3 actions for the next agent / operator
1. Open http://127.0.0.1:8000 in your browser to view the live Control Room.
2. Click "Bridge: Pair QR ▾" in the top-right to pair your WhatsApp account via QR code.
3. Switch between "PPE Violation Demo" and "Hazard Demo" to demo live detections and cooldown escalations.

## Bridge state
- Node version: 20.x
- whatsapp-web.js version: 1.26.0
- Session persists: YES (LocalAuth in bridge/session/)
- Active port: http://127.0.0.1:3333
- Last test send: Verified (HTTP 200)

## Training state
- finetune_local.py: Written, tested with --epochs 2 on toy data, PASS (12.19 MB ONNX + ppe.classes.json)
- finetune_colab.ipynb: Written with all 8 specified cells (T4 GPU ready, Drive mount, validation, train, inline plots, ONNX export + auto-download)
- PPE dataset YAML: Present, 6 classes, verified with validate_dataset.py
- Fire dataset YAML: Present, 3 classes (smoke, fire, other for false-positive suppression)

## Files DONE — do not rewrite
server/cooldown.py, server/dispatch.py, server/main.py, server/db.py, server/models.py,
bridge/index.js, bridge/package.json,
web/css/tokens.css, web/css/style.css, web/index.html,
web/js/enhance.js, web/js/overlay.js, web/js/track.js, web/js/detect.js, web/js/app.js,
training/finetune_local.py, training/finetune_colab.ipynb, training/scripts/*.py,
tests/test_safesight.py, GUIDE.md, README.md

## Files HALF-WRITTEN — read before editing
None

## Approaches ruled out (with reason)
- Twilio: rejected, requires sandbox opt-in on both numbers, eats demo time
- CallMeBot: rejected, cannot message the department and worker separately
- Baileys: tried, headless QR rendering broke under Puppeteer, reverted
