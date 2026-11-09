"""
Test Bridge Down Resilience (Acceptance Test #12)
Verifies that when ALERT_MODE=bridge and the bridge is unreachable,
the alert is recorded to SQLite with status=FAILED and an error message,
without any server hang or crash.
"""
import sys
import os
import httpx

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

BASE_URL = "http://127.0.0.1:8000"

def test_bridge_resilience():
    client = httpx.Client(base_url=BASE_URL, timeout=10.0)

    # 1. Configure server to use bridge mode pointing to unreachable port 9999
    client.post("/api/config", json={
        "alert_mode": "bridge",
        "bridge_url": "http://127.0.0.1:9999"
    })

    # Reset cooldowns
    client.post("/api/cooldown/clear")

    print("[TEST] Triggering observation with ALERT_MODE=bridge and unreachable bridge port 9999...")
    r = client.post("/api/observe", json={
        "camera_id": "CAM-01",
        "zone_name": "Foundry Bay",
        "type": "PPE_VIOLATION",
        "worker_id": "W-TEST-RESILIENCE",
        "worker_name": "Resilience Worker",
        "missing_items": ["helmet", "vest"],
        "confidence": 0.95
    })

    assert r.status_code == 200, f"Failed: {r.text}"
    data = r.json()
    print("[TEST] Response received:", data["dispatch"])

    # Must be recorded as FAILED without crashing
    assert data["dispatch"]["status"] == "FAILED"
    assert "unreachable" in data["dispatch"]["error"].lower() or "connection" in data["dispatch"]["error"].lower()

    # Verify SQLite recorded the failure
    alerts_resp = client.get("/api/alerts?limit=5&filter=FAILED")
    assert alerts_resp.status_code == 200
    alerts = alerts_resp.json()["alerts"]
    assert len(alerts) > 0
    latest = alerts[0]
    assert latest["dispatch_status"] == "FAILED"
    print(f"[TEST] ✅ Acceptance Test #12 PASS: Alert saved with status=FAILED, error='{latest['dispatch_error']}'")

if __name__ == "__main__":
    test_bridge_resilience()
