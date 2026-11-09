# SafeSight v2 — Operator & Developer Guide

Welcome to **SafeSight v2** — an edge-first real-time CCTV PPE & Fire/Smoke safety monitoring system featuring:
- **Local WhatsApp Dispatch** via a headless Node.js bridge linked to your own WhatsApp account via QR pairing.
- **Intelligent Cooldown & Escalation Engine** (10-minute per-worker PPE cooldown with automatic repeat escalation; 90-second hazard cycle with console acknowledgment).
- **Identity Fusion & 3-Band Geometric Association** (tracking workers across frames and matching torso color signatures with enrolled personnel).
- **Industrial Telemetry Control Room UI** (strict cool-neutral dark palette, 1px structural borders, tabular numeric counters, and optical tracker HUD reticles).
- **Fine-Tuning & Hot-Swap Pipeline** (one-command local training and a free Google Colab T4 GPU notebook with automatic sidecar `.classes.json` export).

---

## 1. Quick Start: Running the App (2 Terminals)

SafeSight runs as two coordinated local services:
1. **WhatsApp Bridge** (`Node.js + whatsapp-web.js`): listens on `http://127.0.0.1:3333`
2. **SafeSight Server & Control Room** (`Python FastAPI`): listens on `http://127.0.0.1:8000`

### Terminal 1 — WhatsApp Bridge
```bash
cd c:\safetyguard\bridge
npm install
node index.js
```
*The bridge will launch a headless browser session and render a pairing QR code in the terminal and via HTTP API.*

### Terminal 2 — SafeSight Web Server
```bash
cd c:\safetyguard
.\uvicorn.cmd server.main:app --host 127.0.0.1 --port 8000 --reload
```
*Open your browser and navigate to:* **`http://127.0.0.1:8000`**

---

## 2. Linking WhatsApp & The Single-Phone Demo Trick

### A. Pairing via Dashboard QR Code
1. Open the dashboard at `http://127.0.0.1:8000`.
2. Look at the top bar on the right: you will see the **Bridge Status Pill** labeled `Bridge: Pair QR ▾` with an amber dot.
3. Click the pill. A popover opens with a crisp QR code centered inside a **white quiet zone** (ensuring phone cameras can scan it without dark-mode contrast issues).
4. On your mobile phone, open **WhatsApp → Settings → Linked Devices → Link a Device**, and scan the QR code.
5. Within 5 seconds, the pill switches to a green dot showing: `Linked · +91 98••••12`.
6. Click **"Send Test Message"** in the popover to verify instant connectivity. You will receive:
   ```text
   ✅ [SafeSight v2] Bridge connectivity verified at 2026-11-01 12:30:00
   ```

### B. Single-Phone Dual-Send Demo Tip (Crucial for Hackathon Pitches)
In `.env` (or environment variables), set both `DEPARTMENT_NUMBER` and `WORKER_NUMBER` to your **own phone number**:
```bash
ALERT_MODE=bridge
BRIDGE_URL=http://127.0.0.1:3333
DEPARTMENT_NUMBER=919876543210
WORKER_NUMBER=919876543210
```
When an identified worker triggers a PPE violation, SafeSight dispatches **two visually distinct templates** to your WhatsApp chat simultaneously:
1. **Supervisor Department Dispatch**:
   ```text
   🚨 *[DEPT DISPATCH] PPE VIOLATION*
   ━━━━━━━━━━━━━━━━━━━━
   *Camera:* CAM-01 (Foundry Bay)
   *Worker:* Ravi Kumar (W-04)
   *Missing:* HELMET
   *Confidence:* 94.2%
   *Occurrence:* #1 (Initial detection)
   *Time:* 2026-11-01 12:35:10

   _Action required: Supervisor verification in Foundry Bay._
   ```
2. **Direct Worker Notice**:
   ```text
   ⚠️ *[WORKER NOTICE] Safety Reminder*
   ━━━━━━━━━━━━━━━━━━━━
   Hi *Ravi Kumar*, you were detected on *CAM-01* (Foundry Bay) without required PPE: *HELMET*.

   Please equip your *helmet* immediately before continuing work in this zone.
   ```
Show both messages side-by-side to judges on your phone screen!

---

## 3. Control Room User Interface Guide

### Top Bar (48px)
- **Wordmark & Version**: `SAFESIGHT v2.0`
- **Environment Badge**: Displays active mode (`MOCK` in amber tint, `BRIDGE` in green tint, `OFF` in grey tint).
- **Telemetry Readout**: Real-time tabular monospace metrics: `ORT WASM · 24 FPS · 38 ms · 68 MB`. Numbers never jitter horizontally.
- **Low-Light Enhancer**: Click to toggle between `OFF` and `ON (CLAHE+GAMMA)`. Shows measured frame luminance `(Y=52)`.
- **Bridge Status Pill**: Click to open the anchored WhatsApp pairing & test card.

### Left Stage (8 Columns)
1. **Camera Header**:
   - Camera tabs (`CAM-01 · Foundry Bay` and `CAM-02 · Packaging`).
   - Clip selector dropdown (`PPE Violation Demo`, `Hazard Demo (Fire & Smoke)`, `Low-Light Foundry Feed`, `Live Webcam`).
   - View mode (`1×1 Focus` or `2×2 Matrix`).
2. **16:9 Video Viewport & Synced Canvas**:
   - Both `<video>` and overlay `<canvas>` occupy the exact same bounding box with `object-fit: contain`. Coordinates match 1:1 without drift.
   - **Reticle HUD Drawing**: High-contrast dark keylines, optical tracker corner brackets, and semantic status chips.
   - **3-Band Diagnostic Guides**: Toggle `[Show 3-Band Guides]` to reveal head (`H:0.22`) and torso (`T:0.62`) geometric association lines.
3. **Alert & Dispatch Log Table Panel**:
   - Full-width 7-column dense table directly under the camera:
     - `TIME`, `CAM`, `WORKER / ID`, `VIOLATION / HAZARD`, `CONF`, `COOLDOWN`, `DISPATCH`.
   - Filter pills: `All`, `Violations`, `Hazards`, `Failed`.
   - Click `[View Img]` on any row to open the high-resolution evidence snapshot modal.

### Right Telemetry Rail (4 Columns)
1. **Card 1 — Active Hazards & Escalation**:
   - Displays real-time Fire/Smoke alert cycles (`Cycle #1`, `Cycle #2`).
   - Visual 90-second progress bar indicating countdown to next repeat dispatch.
   - Prominent **"Acknowledge & Silence"** button stops repeat notifications once acknowledged.
2. **Card 2 — Cooldown Engine State (Live Proof for Judges)**:
   - Displays live ticking countdown bars for active worker suppression locks (`10:00` window).
   - **"Fast-Forward (+10m DEMO SIM)"** button: Advances time by 600s so you can demonstrate the repeat escalation message (`STILL NOT WEARING after 10m`) live in under 5 seconds!
3. **Card 3 — Identity Fusion & Worker Roster**:
   - Real-time optical tracker identity readout (`Track #1 → Matched: W-04 Ravi · Orange Torso · 94% match`).
   - Enrolled workers list with uniform color chips.
   - **"+ Enrol"** button opens modal to add new personnel.

---

## 4. Live Hackathon Pitch Walkthrough (3-Minute Script)

1. **Minute 0:00 – 0:45 (The Setup & Architecture)**:
   - Show the dashboard running at 24 FPS with cool-neutral industrial dark styling.
   - Point out the WhatsApp Bridge status pill showing `Linked · +91 98••••12`.
   - Trigger a test message to prove zero-latency local dispatch directly to your phone.
2. **Minute 0:45 – 1:30 (Identity Fusion & 3-Band Association)**:
   - Select `PPE Violation Demo`.
   - Point to the tracked bounding box and toggle `[Show 3-Band Guides]` to reveal the head and torso bands.
   - Explain how torso color signature matching identified `W-04 Ravi Kumar` without slow facial recognition.
   - Check your phone: show judges the two messages received — Supervisor Dispatch and Worker Reminder.
3. **Minute 1:30 – 2:15 (Intelligent Cooldown & Fast-Forward Escalation)**:
   - Point to the Cooldown Card showing the ticking 10-minute suppression bar.
   - Explain: *"In a real factory, alerting every second causes notification fatigue. SafeSight suppresses repeat alerts for 10 minutes."*
   - Click **"Fast-Forward (+10m DEMO SIM)"**.
   - Show your phone: a second message arrives with escalation note: `STILL NOT WEARING after 10m` (Occurrence #2).
4. **Minute 2:15 – 3:00 (Critical Fire/Smoke Hazard & Console Acknowledgment)**:
   - Switch clip to `Hazard Demo (Fire & Smoke)`.
   - The top hazard card flips to red `ACTIVE ALERT` and dispatches `🔥 [CRITICAL HAZARD] FIRE DETECTED (Alert Cycle #1)`.
   - Click **"Acknowledge & Silence"** on the dashboard.
   - Explain: *"Hazard notifications repeat every 90 seconds until a human operator acknowledges the incident on the console."*

---

## 5. Fine-Tuning Models & Hot-Swapping

SafeSight supports fine-tuning on either a local laptop or Google Colab T4 GPU, with zero code changes required in the web app.

### A. Local Fine-Tuning (argparse-driven)
Run the automated training and export pipeline:
```bash
.\python.cmd training/finetune_local.py \
  --data training/data/ppe.yaml \
  --base yolov8n.pt \
  --epochs 2 \
  --imgsz 640 \
  --batch 8 \
  --device cpu \
  --out web/models/ppe_yolov8n.onnx
```
This automatically:
- Validates dataset schema (`path`, `train`, `val`, `nc`, `names`).
- Trains YOLOv8 nano and displays an ASCII validation table (`mAP50`, `mAP50-95`).
- Exports to ONNX (`opset 17`, `simplify=True`).
- Writes the sidecar `web/models/ppe.classes.json`.
- Runs an ONNX Runtime verification pass with a dummy tensor `(1, 3, 640, 640)`.

### B. Cloud Fine-Tuning on Google Colab (Free T4 GPU)
1. Open `training/finetune_colab.ipynb` in [Google Colab](https://colab.research.google.com).
2. Go to **Runtime → Change runtime type → T4 GPU**.
3. Run all cells:
   - Installs `ultralytics`, `onnxruntime`, `onnxslim`.
   - Mounts Google Drive and copies datasets.
   - Validates annotations.
   - Trains with CUDA acceleration (`device=0`).
   - Renders loss curves and confusion matrix inline.
   - Exports the ONNX model and sidecar `.classes.json` and automatically triggers browser downloads.
4. Drop the downloaded files into `web/models/` and refresh the browser.

### C. The Model Swap Rule
`web/js/detect.js` dynamically fetches `web/models/ppe.classes.json` and `web/models/fire.classes.json` at startup. **Class names are never hardcoded in JavaScript.** Dropping in a retrained model and refreshing the page works immediately.

---

## 6. Automated Acceptance Test Suite

Run the full acceptance test suite at any time:
```bash
.\python.cmd tests/test_safesight.py
```

### Test Coverage:
- `[TEST 1/8]` System Status API (`ONLINE`, `ALERT_MODE`)
- `[TEST 2/8]` Bridge Status Proxy (QR data URL verification)
- `[TEST 3/8]` Initial PPE Violation Trigger (`T=0` -> Dispatched Occurrence #1)
- `[TEST 4/8]` Cooldown Suppression (`T=+1s` -> Suppressed with remaining seconds)
- `[TEST 5/8]` Fast-Forward +10m Escalation (`T=+10m` -> Dispatched Occurrence #2 with `"STILL NOT WEARING after 10m"`)
- `[TEST 6/8]` Fire/Smoke Hazard Initial Alert (`Cycle #1`)
- `[TEST 7/8]` Hazard 90-Second Repeat Cycle (`Cycle #2`)
- `[TEST 8/8]` Hazard Acknowledgment & Silence (Repeats suppressed after operator ACK)

All 8 tests pass cleanly.

