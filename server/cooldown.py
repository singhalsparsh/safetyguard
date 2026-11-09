import time
from typing import Dict, Any, Tuple, Optional, List
from datetime import datetime

class CooldownEngine:
    def __init__(self):
        # Worker cooldowns: worker_id -> {
        #   "last_alert_time": float,
        #   "occurrence_count": int,
        #   "worker_name": str,
        #   "zone_name": str,
        #   "camera_id": str,
        #   "missing_items": list
        # }
        self.worker_cooldowns: Dict[str, Dict[str, Any]] = {}
        self.PPE_COOLDOWN_SECONDS = 600 # 10 minutes

        # Hazard cooldowns: camera_id -> {
        #   "hazard_type": str,
        #   "first_alert_time": float,
        #   "last_alert_time": float,
        #   "cycle_number": int,
        #   "acknowledged": bool,
        #   "zone_name": str,
        #   "confidence": float
        # }
        self.hazard_states: Dict[str, Dict[str, Any]] = {}
        self.HAZARD_CYCLE_SECONDS = 90 # 90 seconds repeat cycle

        # Time offset for demo simulation / fast-forward
        self.simulated_time_offset: float = 0.0

    def current_time(self) -> float:
        return time.time() + self.simulated_time_offset

    def fast_forward(self, seconds: float = 600.0):
        """Simulate time forward to test escalation without waiting real wall clock time."""
        self.simulated_time_offset += seconds
        return self.simulated_time_offset

    def reset_simulated_time(self):
        self.simulated_time_offset = 0.0

    def reset_all(self):
        self.worker_cooldowns.clear()
        self.hazard_states.clear()
        self.simulated_time_offset = 0.0

    def check_ppe_violation(
        self,
        worker_id: str,
        worker_name: str,
        camera_id: str,
        zone_name: str,
        missing_items: List[str]
    ) -> Tuple[bool, int, str, float]:
        """
        Returns:
            should_dispatch: bool
            occurrence_count: int
            cooldown_status: str ("NEW_ALERT", "ESCALATION", "SUPPRESSED")
            remaining_seconds: float
        """
        now = self.current_time()
        key = worker_id if worker_id else f"unidentified_{camera_id}"
        record = self.worker_cooldowns.get(key)

        if not record:
            # First time violation
            self.worker_cooldowns[key] = {
                "last_alert_time": now,
                "occurrence_count": 1,
                "worker_name": worker_name,
                "zone_name": zone_name,
                "camera_id": camera_id,
                "missing_items": missing_items
            }
            return True, 1, "NEW_ALERT", 0.0

        elapsed = now - record["last_alert_time"]
        if elapsed >= self.PPE_COOLDOWN_SECONDS:
            # Cooldown expired! Escalation!
            record["occurrence_count"] += 1
            record["last_alert_time"] = now
            record["missing_items"] = missing_items
            return True, record["occurrence_count"], "ESCALATION", 0.0
        else:
            # Still in cooldown window: Suppressed!
            remaining = self.PPE_COOLDOWN_SECONDS - elapsed
            return False, record["occurrence_count"], f"SUPPRESSED_{int(remaining)}S_LEFT", remaining

    def check_hazard(
        self,
        camera_id: str,
        hazard_type: str,
        zone_name: str,
        confidence: float
    ) -> Tuple[bool, int, str, float]:
        """
        Returns:
            should_dispatch: bool
            cycle_number: int
            cooldown_status: str ("NEW_HAZARD", "CYCLE_REPEAT", "ACKNOWLEDGED", "SUPPRESSED")
            remaining_seconds: float
        """
        now = self.current_time()
        record = self.hazard_states.get(camera_id)

        if not record:
            # First detection
            self.hazard_states[camera_id] = {
                "hazard_type": hazard_type,
                "first_alert_time": now,
                "last_alert_time": now,
                "cycle_number": 1,
                "acknowledged": False,
                "zone_name": zone_name,
                "confidence": confidence
            }
            return True, 1, "NEW_HAZARD", 0.0

        if record.get("acknowledged"):
            return False, record["cycle_number"], "ACKNOWLEDGED_SILENCED", 0.0

        elapsed = now - record["last_alert_time"]
        if elapsed >= self.HAZARD_CYCLE_SECONDS:
            # Cycle elapsed! Send repeat cycle!
            record["cycle_number"] += 1
            record["last_alert_time"] = now
            record["hazard_type"] = hazard_type
            record["confidence"] = confidence
            return True, record["cycle_number"], "CYCLE_REPEAT", 0.0
        else:
            remaining = self.HAZARD_CYCLE_SECONDS - elapsed
            return False, record["cycle_number"], f"SUPPRESSED_{int(remaining)}S_LEFT", remaining

    def acknowledge_hazard(self, camera_id: str) -> bool:
        if camera_id in self.hazard_states:
            self.hazard_states[camera_id]["acknowledged"] = True
            return True
        return False

    def reset_hazard(self, camera_id: str) -> bool:
        if camera_id in self.hazard_states:
            del self.hazard_states[camera_id]
            return True
        return False

    def get_state(self) -> Dict[str, Any]:
        now = self.current_time()
        worker_list = []
        for wid, rec in self.worker_cooldowns.items():
            elapsed = now - rec["last_alert_time"]
            remaining = max(0.0, self.PPE_COOLDOWN_SECONDS - elapsed)
            worker_list.append({
                "worker_id": wid,
                "worker_name": rec.get("worker_name", wid),
                "camera_id": rec.get("camera_id"),
                "occurrence_count": rec.get("occurrence_count", 1),
                "remaining_seconds": round(remaining, 1),
                "total_seconds": self.PPE_COOLDOWN_SECONDS,
                "is_active": remaining > 0
            })

        hazard_list = []
        for cid, rec in self.hazard_states.items():
            elapsed = now - rec["last_alert_time"]
            remaining = max(0.0, self.HAZARD_CYCLE_SECONDS - elapsed)
            hazard_list.append({
                "camera_id": cid,
                "zone_name": rec.get("zone_name", "Foundry Bay"),
                "hazard_type": rec.get("hazard_type", "FIRE"),
                "cycle_number": rec.get("cycle_number", 1),
                "acknowledged": rec.get("acknowledged", False),
                "remaining_seconds": round(remaining, 1),
                "total_seconds": self.HAZARD_CYCLE_SECONDS,
                "confidence": rec.get("confidence", 0.9)
            })

        return {
            "workers": worker_list,
            "hazards": hazard_list,
            "simulated_offset_seconds": self.simulated_time_offset
        }

engine = CooldownEngine()
