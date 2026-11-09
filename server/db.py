import sqlite3
import json
import os
from typing import List, Optional, Dict, Any
from datetime import datetime

DB_PATH = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "safesight.db")

def get_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = get_db()
    cursor = conn.cursor()

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS alerts (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        camera_id TEXT NOT NULL,
        zone_name TEXT NOT NULL,
        alert_type TEXT NOT NULL,
        worker_id TEXT,
        worker_name TEXT,
        missing_items TEXT,
        hazard_type TEXT,
        confidence REAL NOT NULL,
        occurrence_count INTEGER DEFAULT 1,
        cooldown_status TEXT NOT NULL,
        dispatch_status TEXT NOT NULL,
        provider_id TEXT,
        dispatch_error TEXT,
        has_image INTEGER DEFAULT 0,
        image_b64 TEXT
    )
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS workers (
        worker_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        zone TEXT NOT NULL,
        role TEXT,
        expected_torso_color TEXT,
        color_rgb TEXT,
        notes TEXT
    )
    """)

    conn.commit()

    # Seed workers from config/workers.json if table is empty
    cursor.execute("SELECT COUNT(*) FROM workers")
    if cursor.fetchone()[0] == 0:
        workers_cfg = os.path.join(os.path.dirname(os.path.dirname(__file__)), "config", "workers.json")
        if os.path.exists(workers_cfg):
            try:
                with open(workers_cfg, "r") as f:
                    data = json.load(f)
                    for w in data:
                        cursor.execute("""
                        INSERT INTO workers (worker_id, name, phone, zone, role, expected_torso_color, color_rgb, notes)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        """, (
                            w.get("worker_id"),
                            w.get("name"),
                            w.get("phone"),
                            w.get("zone", "Foundry Bay"),
                            w.get("role", "Worker"),
                            w.get("expected_torso_color", "orange"),
                            json.dumps(w.get("color_rgb", [235, 115, 30])),
                            w.get("notes", "")
                        ))
                conn.commit()
            except Exception as e:
                print(f"[DB] Error seeding workers: {e}")

    conn.close()

def insert_alert(alert: Dict[str, Any]):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
    INSERT INTO alerts (
        id, timestamp, camera_id, zone_name, alert_type, worker_id, worker_name,
        missing_items, hazard_type, confidence, occurrence_count, cooldown_status,
        dispatch_status, provider_id, dispatch_error, has_image, image_b64
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        alert["id"],
        alert["timestamp"],
        alert["camera_id"],
        alert["zone_name"],
        alert["alert_type"],
        alert.get("worker_id"),
        alert.get("worker_name"),
        json.dumps(alert.get("missing_items", [])),
        alert.get("hazard_type"),
        alert["confidence"],
        alert.get("occurrence_count", 1),
        alert["cooldown_status"],
        alert["dispatch_status"],
        alert.get("provider_id"),
        alert.get("dispatch_error"),
        1 if alert.get("image_b64") else 0,
        alert.get("image_b64")
    ))
    conn.commit()
    conn.close()

def get_alerts(limit: int = 50, filter_type: Optional[str] = None):
    conn = get_db()
    cursor = conn.cursor()
    query = "SELECT * FROM alerts"
    params = []
    if filter_type and filter_type != "ALL":
        if filter_type == "VIOLATIONS":
            query += " WHERE alert_type = 'PPE_VIOLATION'"
        elif filter_type == "HAZARDS":
            query += " WHERE alert_type = 'HAZARD'"
        elif filter_type == "FAILED":
            query += " WHERE dispatch_status = 'FAILED'"
    query += " ORDER BY timestamp DESC LIMIT ?"
    params.append(limit)

    cursor.execute(query, params)
    rows = cursor.fetchall()
    results = []
    for r in rows:
        d = dict(r)
        d["missing_items"] = json.loads(d["missing_items"]) if d["missing_items"] else []
        # omit raw image_b64 in listing for performance unless requested
        d["has_image"] = bool(d["has_image"])
        del d["image_b64"]
        results.append(d)
    conn.close()
    return results

def get_alert_image(alert_id: str) -> Optional[str]:
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT image_b64 FROM alerts WHERE id = ?", (alert_id,))
    row = cursor.fetchone()
    conn.close()
    if row and row["image_b64"]:
        return row["image_b64"]
    return None

def get_workers() -> List[Dict[str, Any]]:
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM workers ORDER BY worker_id")
    rows = cursor.fetchall()
    results = []
    for r in rows:
        d = dict(r)
        d["color_rgb"] = json.loads(d["color_rgb"]) if d["color_rgb"] else [235, 115, 30]
        results.append(d)
    conn.close()
    return results

def upsert_worker(worker: Dict[str, Any]):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
    INSERT INTO workers (worker_id, name, phone, zone, role, expected_torso_color, color_rgb, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(worker_id) DO UPDATE SET
        name=excluded.name,
        phone=excluded.phone,
        zone=excluded.zone,
        role=excluded.role,
        expected_torso_color=excluded.expected_torso_color,
        color_rgb=excluded.color_rgb,
        notes=excluded.notes
    """, (
        worker["worker_id"],
        worker["name"],
        worker["phone"],
        worker.get("zone", "Foundry Bay"),
        worker.get("role", "Worker"),
        worker.get("expected_torso_color", "orange"),
        json.dumps(worker.get("color_rgb", [235, 115, 30])),
        worker.get("notes", "")
    ))
    conn.commit()
    conn.close()

