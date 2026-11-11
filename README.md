# SafeSight v2 — Industrial Edge CCTV Safety & Hazard Control Room

> Edge-first real-time CCTV PPE & Fire/Smoke safety monitoring system with identity fusion, intelligent alert cooldowns, and local WhatsApp dispatch.

---

## Quickstart: Running in 2 Terminals

### Terminal 1 — WhatsApp Bridge (Node.js)
```bash
cd bridge && npm install && node index.js
```
*Click the "Bridge: Pair QR" pill in the top-right of the dashboard and scan with WhatsApp (Settings → Linked Devices).*

### Terminal 2 — SafeSight Server (Python FastAPI)
```bash
.\uvicorn.cmd server.main:app --host 127.0.0.1 --port 8000 --reload
```
*Open your browser at [http://127.0.0.1:8000](http://127.0.0.1:8000).*

> **Demo Tip (Single-Phone Dual-Send):** Set both `DEPARTMENT_NUMBER` and `WORKER_NUMBER`
> in `.env` to your own phone number. When a violation triggers, you will receive both
> the `🚨 [DEPT DISPATCH]` alert and the `⚠️ [WORKER NOTICE]` reminder in the same chat
> so judges can compare both templates side by side.

---

## Fine-tuning the models

### On Colab (recommended, free T4 GPU)
1. Open `training/finetune_colab.ipynb` in Google Colab.
2. **Runtime → Change runtime type → T4 GPU**.
3. Run all cells. Both `.onnx` and `.classes.json` download automatically at the end.
4. Drop them into `web/models/` and refresh the dashboard.

### Locally (CPU, slow but works everywhere)
```bash
python training/finetune_local.py \
  --data training/data/ppe.yaml \
  --epochs 50 --imgsz 640 --batch 8 --device cpu \
  --out web/models/ppe_yolov8n.onnx
```

### Datasets
- PPE: `training/data/ppe.yaml` — 6 classes, YOLO format
- Fire: `training/data/fire.yaml` — 3 classes (`smoke`, `fire`, `other` for hard negatives like orange machinery/welding sparks)
- To add your own camera frames:
  `python training/scripts/prepare_dataset.py --src ./my_frames --dst training/data/custom`

---

## UI design tokens & layout rules
All colours, spacing, and type sizes live in `web/css/tokens.css`.
Do not hardcode hex values anywhere else. The single primary accent is `--accent` (`#4F8CFF`);
semantic status colours are `--status-ok`, `--status-warn`, and `--status-danger`.

---

## Running Automated Tests
```bash
.\python.cmd tests/test_safesight.py
```

See [GUIDE.md](file:///c:/safetyguard/GUIDE.md) for the complete operator manual, live demo pitch script, and architecture walkthrough.

---

## Deploying the dashboard on Netlify

The **web/** folder is a plain static site (HTML/CSS/JS) with **no build step**,
so Netlify can host it as-is. The browser-side demo inference (ONNX Runtime Web
on the PPE/Fire models) runs entirely in the browser, so the demo clips, live
webcam, and the yellow/green overlays all work on the hosted site.

### What is deployed
- `web/` → served from the site root (`netlify.toml` → `publish = "web"`).
- `web/_redirects` rewrites the app's absolute paths to the static files:
  - `/static/*` → web assets (css/js/models)
  - `/data/samples/*` → demo clips (`web/samples/`)
- `web/samples/` contains the demo MP4s copied from `data/samples/`.

### What is NOT deployed
The Python FastAPI backend (`server/`) and the Node.js WhatsApp bridge
(`bridge/`) need local hardware/camera access and run locally. On the hosted
site those `/api/*` calls fail gracefully — the bridge shows offline, and alert
history / dispatch features require running the backend. Detection demo works on
the browser side. To run the full system locally, see the Quickstart above.

> Backend Python dependencies live in `server/requirements.txt` (installed with
> `pip install -r server/requirements.txt`). They are intentionally kept out of
> the repository root so Netlify's auto-detection does not try to install the
> backend during the static site build.

### Option A — Deploy via Git (recommended)
1. Push this repository to GitHub (`origin` is already set).
2. On [netlify.com](https://app.netlify.com) → **Add new site → Import from
   Git** → pick the repo.
3. Netlify auto-detects `netlify.toml` (publish dir `web`). No build command is
   needed. Deploy.

### Option B — Deploy via drag-and-drop / CLI
- Drag-and-drop the **`web/`** folder onto
  https://app.netlify.com/drop (the `_redirects`/`_headers` files ride along).
- Or with the CLI:
  ```bash
  npx netlify-cli deploy --dir web --prod
  ```
  (Run from the repo root so `netlify.toml` is picked up.)

