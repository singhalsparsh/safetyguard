import os
import uuid
import json
import httpx
from datetime import datetime
from typing import Optional, Dict, Any, List
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

# Load environment
load_dotenv()

from .models import ObservationRequest, DispatchResult, Worker
from .db import init_db, insert_alert, get_alerts, get_alert_image, get_workers, upsert_worker
from .cooldown import engine
from .dispatch import send_whatsapp, send_department, send_worker, get_alert_mode, set_alert_mode, get_bridge_url, set_bridge_url

app = FastAPI(title="SafeSight v2 Control Room API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize database
init_db()

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB_DIR = os.path.join(BASE_DIR, "web")
DATA_DIR = os.path.join(BASE_DIR, "data")
CONFIG_DIR = os.path.join(BASE_DIR, "config")

# Mount web directory
if os.path.exists(WEB_DIR):
    app.mount("/static", StaticFiles(directory=WEB_DIR), name="static")

# Mount data samples directory if exists
samples_dir = os.path.join(DATA_DIR, "samples")
os.makedirs(samples_dir, exist_ok=True)
app.mount("/data/samples", StaticFiles(directory=samples_dir), name="samples")

@app.get("/health")
async def health_check():
    return {"status": "ok", "system": "SafeSight v2"}

@app.get("/", response_class=HTMLResponse)
async def serve_index():
    index_path = os.path.join(WEB_DIR, "index.html")
    if os.path.exists(index_path):
        with open(index_path, "r", encoding="utf-8") as f:
            return HTMLResponse(content=f.read())
    return HTMLResponse("<h2>SafeSight v2 Web UI loading...</h2>")

@app.get("/api/status")
async def get_system_status():
    return {
        "system": "SafeSight v2",
        "status": "ONLINE",
        "alert_mode": get_alert_mode(),
        "bridge_url": os.getenv("BRIDGE_URL", "http://127.0.0.1:3333"),
        "timestamp": datetime.now().isoformat()
    }

@app.get("/api/bridge/status")
async def get_bridge_status():
    bridge_url = get_bridge_url()
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get(f"{bridge_url}/status")
            if resp.status_code == 200:
                data = resp.json()
                data["offline"] = False
                return data
    except Exception as e:
        return {
            "ready": False,
            "qr": None,
            "me": None,
            "offline": True,
            "error": str(e)
        }

@app.post("/api/bridge/test")
async def send_bridge_test():
    dept_number = os.getenv("DEPARTMENT_NUMBER", "919876543210")
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    msg = f"✅ [SafeSight v2] Bridge connectivity verified at {now_str}"
    res = await send_whatsapp(dept_number, msg, None)
    return {
        "ok": res.status == "SENT",
        "result": res.model_dump(),
        "target": dept_number,
        "mode": get_alert_mode()
    }

@app.post("/api/observe")
async def post_observation(obs: ObservationRequest):
    now_iso = datetime.now().isoformat()
    alert_id = f"ALT-{uuid.uuid4().hex[:8].upper()}"

    should_dispatch = False
    occurrence_count = 1
    cooldown_status = "OBSERVED"
    remaining_seconds = 0.0

    if obs.type == "PPE_VIOLATION":
        should_dispatch, occurrence_count, cooldown_status, remaining_seconds = engine.check_ppe_violation(
            worker_id=obs.worker_id or "unidentified",
            worker_name=obs.worker_name or "Unidentified",
            camera_id=obs.camera_id,
            zone_name=obs.zone_name,
            missing_items=obs.missing_items
        )
    elif obs.type == "HAZARD":
        should_dispatch, occurrence_count, cooldown_status, remaining_seconds = engine.check_hazard(
            camera_id=obs.camera_id,
            hazard_type=obs.hazard_type or "FIRE",
            zone_name=obs.zone_name,
            confidence=obs.confidence
        )

    dispatch_res = DispatchResult(status="SKIPPED", provider_id=None, error=None)

    if should_dispatch:
        alert_payload = {
            "id": alert_id,
            "timestamp": now_iso,
            "camera_id": obs.camera_id,
            "zone_name": obs.zone_name,
            "alert_type": obs.type,
            "worker_id": obs.worker_id,
            "worker_name": obs.worker_name,
            "missing_items": obs.missing_items,
            "hazard_type": obs.hazard_type,
            "confidence": obs.confidence,
            "occurrence_count": occurrence_count
        }

        # Dispatch department alert
        dept_res = await send_department(alert_payload, obs.image_b64)
        dispatch_res = dept_res

        # If identified worker has a phone number and it's a PPE violation, dispatch direct worker notice too!
        if obs.type == "PPE_VIOLATION" and obs.worker_id and obs.worker_id != "unidentified":
            # Lookup worker phone
            workers = get_workers()
            worker_info = next((w for w in workers if w["worker_id"] == obs.worker_id), None)
            if worker_info:
                alert_payload["worker_phone"] = worker_info.get("phone")
                # Fire worker reminder
                await send_worker(alert_payload, obs.image_b64)
    else:
        dispatch_res = DispatchResult(status="SKIPPED", provider_id=None, error=f"Suppressed by cooldown ({int(remaining_seconds)}s remaining)")

    # Record alert in SQLite
    alert_record = {
        "id": alert_id,
        "timestamp": now_iso,
        "camera_id": obs.camera_id,
        "zone_name": obs.zone_name,
        "alert_type": obs.type,
        "worker_id": obs.worker_id,
        "worker_name": obs.worker_name,
        "missing_items": obs.missing_items,
        "hazard_type": obs.hazard_type,
        "confidence": obs.confidence,
        "occurrence_count": occurrence_count,
        "cooldown_status": cooldown_status,
        "dispatch_status": dispatch_res.status,
        "provider_id": dispatch_res.provider_id,
        "dispatch_error": dispatch_res.error,
        "image_b64": obs.image_b64 if should_dispatch else None
    }
    insert_alert(alert_record)

    return {
        "alert_id": alert_id,
        "dispatched": should_dispatch,
        "occurrence_count": occurrence_count,
        "cooldown_status": cooldown_status,
        "remaining_seconds": remaining_seconds,
        "dispatch": dispatch_res.model_dump(),
        "cooldown_state": engine.get_state()
    }

@app.get("/api/alerts")
async def list_alerts(limit: int = 50, filter: str = "ALL"):
    alerts = get_alerts(limit=limit, filter_type=filter)
    return {"alerts": alerts, "count": len(alerts)}

@app.get("/api/alerts/{alert_id}/image")
async def get_alert_img(alert_id: str):
    b64 = get_alert_image(alert_id)
    if not b64:
        raise HTTPException(status_code=404, detail="Image not found")
    return {"image_b64": b64}

@app.get("/api/cooldown/state")
async def get_cooldown_state():
    return engine.get_state()

@app.post("/api/cooldown/fast-forward")
async def fast_forward_cooldowns(seconds: float = Query(600.0)):
    offset = engine.fast_forward(seconds)
    return {"ok": True, "simulated_offset_seconds": offset, "state": engine.get_state()}

@app.post("/api/cooldown/reset")
async def reset_cooldown_time():
    engine.reset_simulated_time()
    return {"ok": True, "state": engine.get_state()}

@app.post("/api/cooldown/clear")
async def clear_all_cooldowns():
    engine.reset_all()
    return {"ok": True, "state": engine.get_state()}

@app.post("/api/hazard/ack")
async def acknowledge_hazard(payload: Dict[str, str]):
    cam_id = payload.get("camera_id", "CAM-01")
    acked = engine.acknowledge_hazard(cam_id)
    return {"ok": acked, "camera_id": cam_id, "state": engine.get_state()}

@app.post("/api/hazard/reset")
async def reset_hazard(payload: Dict[str, str]):
    cam_id = payload.get("camera_id", "CAM-01")
    reset_ok = engine.reset_hazard(cam_id)
    return {"ok": reset_ok, "camera_id": cam_id, "state": engine.get_state()}

@app.get("/api/workers")
async def list_workers():
    workers = get_workers()
    return {"workers": workers}

@app.post("/api/workers")
async def create_or_update_worker(worker: Worker):
    upsert_worker(worker.model_dump())
    return {"ok": True, "worker": worker.model_dump()}

@app.get("/api/cameras")
async def list_cameras():
    cam_path = os.path.join(CONFIG_DIR, "cameras.json")
    if os.path.exists(cam_path):
        with open(cam_path, "r", encoding="utf-8") as f:
            return json.load(f)
    return []

@app.get("/api/config")
async def get_client_config():
    return {
        "alert_mode": get_alert_mode(),
        "bridge_url": get_bridge_url(),
        "department_number": os.getenv("DEPARTMENT_NUMBER", "919876543210"),
        "worker_number": os.getenv("WORKER_NUMBER", "919876543210"),
        "department_group": os.getenv("DEPARTMENT_GROUP", "")
    }

@app.post("/api/config")
async def update_client_config(payload: Dict[str, Any]):
    if "alert_mode" in payload:
        set_alert_mode(payload["alert_mode"])
    if "bridge_url" in payload:
        set_bridge_url(payload["bridge_url"])
    return {
        "ok": True,
        "alert_mode": get_alert_mode(),
        "bridge_url": get_bridge_url()
    }
