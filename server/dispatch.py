import os
import httpx
from datetime import datetime
from typing import Optional, Dict, Any, Literal
from .models import DispatchResult

ALERT_MODE = os.getenv("ALERT_MODE", "mock").lower()
BRIDGE_URL = os.getenv("BRIDGE_URL", "http://127.0.0.1:3333").rstrip("/")
DEPARTMENT_NUMBER = os.getenv("DEPARTMENT_NUMBER", "919876543210")
WORKER_NUMBER = os.getenv("WORKER_NUMBER", "919876543210")
DEPARTMENT_GROUP = os.getenv("DEPARTMENT_GROUP", "")

LOG_FILE = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "alerts.log")

CONFIG_OVERRIDES = {}

def get_alert_mode() -> str:
    return CONFIG_OVERRIDES.get("ALERT_MODE", os.getenv("ALERT_MODE", "mock")).lower()

def set_alert_mode(mode: str):
    CONFIG_OVERRIDES["ALERT_MODE"] = mode.lower()

def get_bridge_url() -> str:
    return CONFIG_OVERRIDES.get("BRIDGE_URL", os.getenv("BRIDGE_URL", "http://127.0.0.1:3333")).rstrip("/")

def set_bridge_url(url: str):
    CONFIG_OVERRIDES["BRIDGE_URL"] = url.rstrip("/")

async def send_whatsapp(to: str, text: str, image_b64: Optional[str] = None) -> DispatchResult:
    mode = get_alert_mode()

    if mode == "off":
        return DispatchResult(status="SKIPPED", provider_id=None, error="ALERT_MODE is off")

    if mode == "mock":
        os.makedirs(os.path.dirname(LOG_FILE), exist_ok=True)
        timestamp = datetime.now().isoformat()
        log_line = f"[{timestamp}] [MOCK DISPATCH to {to}]\n{text}\n{'[WITH IMAGE]' if image_b64 else '[NO IMAGE]'}\n{'-'*40}\n"
        try:
            with open(LOG_FILE, "a", encoding="utf-8") as f:
                f.write(log_line)
        except Exception as e:
            print(f"[DISPATCH] Error writing to mock log: {e}")
        return DispatchResult(status="SENT", provider_id=f"mock_{int(datetime.now().timestamp()*1000)}", error=None)

    if mode == "bridge":
        payload = {
            "to": to,
            "text": text
        }
        if image_b64:
            payload["imageBase64"] = image_b64

        bridge_url = get_bridge_url()
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.post(f"{bridge_url}/send", json=payload)
                data = resp.json()
                if resp.status_code == 200 and data.get("ok"):
                    return DispatchResult(status="SENT", provider_id=data.get("id"), error=None)
                else:
                    err_msg = data.get("error", f"HTTP {resp.status_code}")
                    return DispatchResult(status="FAILED", provider_id=None, error=f"Bridge error: {err_msg}")
        except httpx.ConnectError:
            return DispatchResult(status="FAILED", provider_id=None, error="WhatsApp bridge unreachable (Connection refused)")
        except httpx.TimeoutException:
            return DispatchResult(status="FAILED", provider_id=None, error="WhatsApp bridge request timed out (>5s)")
        except Exception as e:
            return DispatchResult(status="FAILED", provider_id=None, error=f"Bridge dispatch error: {str(e)}")

    return DispatchResult(status="SKIPPED", provider_id=None, error=f"Unknown alert mode: {mode}")

async def send_department(alert: Dict[str, Any], image_b64: Optional[str] = None) -> DispatchResult:
    dept_number = os.getenv("DEPARTMENT_NUMBER", DEPARTMENT_NUMBER)
    timestamp_local = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    if alert.get("alert_type") == "PPE_VIOLATION":
        camera_id = alert.get("camera_id", "CAM-01")
        zone_name = alert.get("zone_name", "Foundry Bay")
        worker_name = alert.get("worker_name", "Unidentified")
        worker_id = alert.get("worker_id", "UNKNOWN")
        missing_items = alert.get("missing_items", [])
        missing_items_upper = ", ".join([str(i).upper() for i in missing_items]) if missing_items else "NONE"
        confidence_pct = round(alert.get("confidence", 0.9) * 100, 1)
        occurrence_count = alert.get("occurrence_count", 1)
        escalation_note = "STILL NOT WEARING after 10m" if occurrence_count > 1 else "Initial detection"

        text = (
            f"🚨 *[DEPT DISPATCH] PPE VIOLATION*\n"
            f"━━━━━━━━━━━━━━━━━━━━\n"
            f"*Camera:* {camera_id} ({zone_name})\n"
            f"*Worker:* {worker_name} ({worker_id})\n"
            f"*Missing:* {missing_items_upper}\n"
            f"*Confidence:* {confidence_pct}%\n"
            f"*Occurrence:* #{occurrence_count} ({escalation_note})\n"
            f"*Time:* {timestamp_local}\n\n"
            f"_Action required: Supervisor verification in {zone_name}._"
        )
        return await send_whatsapp(dept_number, text, image_b64)

    elif alert.get("alert_type") == "HAZARD":
        camera_id = alert.get("camera_id", "CAM-01")
        zone_name = alert.get("zone_name", "Foundry Bay")
        hazard_type_upper = str(alert.get("hazard_type", "FIRE")).upper()
        confidence_pct = round(alert.get("confidence", 0.95) * 100, 1)
        cycle_number = alert.get("occurrence_count", 1)

        text = (
            f"🔥 *[CRITICAL HAZARD] {hazard_type_upper} DETECTED*\n"
            f"━━━━━━━━━━━━━━━━━━━━\n"
            f"*Camera:* {camera_id} ({zone_name})\n"
            f"*Hazard:* {hazard_type_upper} (conf {confidence_pct}%)\n"
            f"*Alert Cycle:* #{cycle_number} (90s repeat until ACK)\n"
            f"*Time:* {timestamp_local}\n\n"
            f"_Acknowledge on SafeSight Console to silence repeat dispatches._"
        )
        return await send_whatsapp(dept_number, text, image_b64)

    return DispatchResult(status="SKIPPED", provider_id=None, error="Unknown alert type")

async def send_worker(alert: Dict[str, Any], image_b64: Optional[str] = None) -> DispatchResult:
    worker_number = alert.get("worker_phone") or os.getenv("WORKER_NUMBER", WORKER_NUMBER)
    camera_id = alert.get("camera_id", "CAM-01")
    zone_name = alert.get("zone_name", "Foundry Bay")
    worker_name = alert.get("worker_name", "Worker")
    missing_items = alert.get("missing_items", [])
    missing_items_upper = ", ".join([str(i).upper() for i in missing_items]) if missing_items else "PPE"
    missing_items_lower = ", ".join([str(i).lower() for i in missing_items]) if missing_items else "PPE equipment"

    text = (
        f"⚠️ *[WORKER NOTICE] Safety Reminder*\n"
        f"━━━━━━━━━━━━━━━━━━━━\n"
        f"Hi *{worker_name}*, you were detected on *{camera_id}* ({zone_name}) without required PPE: *{missing_items_upper}*.\n\n"
        f"Please equip your *{missing_items_lower}* immediately before continuing work in this zone."
    )
    return await send_whatsapp(worker_number, text, image_b64)
