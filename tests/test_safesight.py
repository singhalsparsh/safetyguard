"""
Automated Acceptance Tests for SafeSight v2
Tests Cooldown Engine, Alert Suppression, Escalation (+10m), Hazard 90s Cycle, and Acknowledge.
"""
import sys
import httpx
import json
import time

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

BASE_URL = "http://127.0.0.1:8000"

def run_tests():
    print("=========================================================")
    print("           SAFESIGHT v2 ACCEPTANCE TEST SUITE            ")
    print("=========================================================")
    client = httpx.Client(base_url=BASE_URL, timeout=10.0)

    # Reset any previous test cooldowns
    client.post("/api/cooldown/clear")

    # 1. System status
    r = client.get("/api/status")
    assert r.status_code == 200, f"Status failed: {r.text}"
    print("[TEST 1/8] System Status API: PASS (ONLINE, Mode:", r.json()["alert_mode"], ")")

    # 2. Bridge Status
    r = client.get("/api/bridge/status")
    assert r.status_code == 200
    bridge_data = r.json()
    print("[TEST 2/8] Bridge Status Proxy: PASS (QR present:", bool(bridge_data.get("qr")), ")")

    # 3. PPE Violation #1 at T=0
    r = client.post("/api/observe", json={
        "camera_id": "CAM-01",
        "zone_name": "Foundry Bay",
        "type": "PPE_VIOLATION",
        "worker_id": "W-04",
        "worker_name": "Ravi Kumar",
        "missing_items": ["helmet"],
        "confidence": 0.94
    })
    assert r.status_code == 200
    d1 = r.json()
    assert d1["dispatched"] == True
    assert d1["occurrence_count"] == 1
    assert d1["cooldown_status"] == "NEW_ALERT"
    print("[TEST 3/8] PPE Violation Initial Trigger (T=0): PASS -> Dispatched (Occurrence #1)")

    # 4. PPE Violation #2 at T=+1s (should be suppressed by 10m cooldown)
    r = client.post("/api/observe", json={
        "camera_id": "CAM-01",
        "zone_name": "Foundry Bay",
        "type": "PPE_VIOLATION",
        "worker_id": "W-04",
        "worker_name": "Ravi Kumar",
        "missing_items": ["helmet"],
        "confidence": 0.95
    })
    assert r.status_code == 200
    d2 = r.json()
    assert d2["dispatched"] == False
    assert "SUPPRESSED" in d2["cooldown_status"]
    print(f"[TEST 4/8] PPE Cooldown Suppression (T=+1s): PASS -> Suppressed ({int(d2['remaining_seconds'])}s remaining)")

    # 5. Fast-Forward Cooldown (+10m = 600s) and trigger Escalation
    r = client.post("/api/cooldown/fast-forward?seconds=605")
    assert r.status_code == 200
    r = client.post("/api/observe", json={
        "camera_id": "CAM-01",
        "zone_name": "Foundry Bay",
        "type": "PPE_VIOLATION",
        "worker_id": "W-04",
        "worker_name": "Ravi Kumar",
        "missing_items": ["helmet"],
        "confidence": 0.96
    })
    assert r.status_code == 200
    d3 = r.json()
    assert d3["dispatched"] == True
    assert d3["occurrence_count"] == 2
    assert d3["cooldown_status"] == "ESCALATION"
    print("[TEST 5/8] PPE Escalation after +10m Fast-Forward: PASS -> Dispatched Occurrence #2 ('STILL NOT WEARING after 10m')")

    # 6. Hazard Cycle #1 at T=0
    # First reset simulated offset
    client.post("/api/cooldown/reset")
    client.post("/api/hazard/reset", json={"camera_id": "CAM-01"})
    r = client.post("/api/observe", json={
        "camera_id": "CAM-01",
        "zone_name": "Foundry Bay",
        "type": "HAZARD",
        "hazard_type": "FIRE",
        "confidence": 0.95
    })
    assert r.status_code == 200
    h1 = r.json()
    assert h1["dispatched"] == True
    assert h1["occurrence_count"] == 1
    print("[TEST 6/8] Hazard Alert Cycle #1: PASS -> Dispatched (Cycle #1)")

    # 7. Hazard Repeat Cycle after 95s
    client.post("/api/cooldown/fast-forward?seconds=95")
    r = client.post("/api/observe", json={
        "camera_id": "CAM-01",
        "zone_name": "Foundry Bay",
        "type": "HAZARD",
        "hazard_type": "FIRE",
        "confidence": 0.97
    })
    assert r.status_code == 200
    h2 = r.json()
    assert h2["dispatched"] == True
    assert h2["occurrence_count"] == 2
    print("[TEST 7/8] Hazard 90s Repeat Cycle #2: PASS -> Dispatched (Cycle #2)")

    # 8. Hazard Acknowledge & Silence
    r = client.post("/api/hazard/ack", json={"camera_id": "CAM-01"})
    assert r.status_code == 200
    # Try sending again after 100s, should be silenced!
    client.post("/api/cooldown/fast-forward?seconds=100")
    r = client.post("/api/observe", json={
        "camera_id": "CAM-01",
        "zone_name": "Foundry Bay",
        "type": "HAZARD",
        "hazard_type": "FIRE",
        "confidence": 0.98
    })
    assert r.status_code == 200
    h3 = r.json()
    assert h3["dispatched"] == False
    assert "ACKNOWLEDGED" in h3["cooldown_status"]
    print("[TEST 8/8] Hazard Acknowledge & Silence: PASS -> Repeats Suppressed!")

    print("\n=========================================================")
    print("         ✅ ALL 8 ACCEPTANCE TESTS PASSED CLEANLY        ")
    print("=========================================================\n")

if __name__ == "__main__":
    run_tests()
