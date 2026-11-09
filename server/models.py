from __future__ import annotations
from typing import Literal, Optional, List
from pydantic import BaseModel, Field

class DispatchResult(BaseModel):
    status: Literal["SENT", "FAILED", "SKIPPED"]
    provider_id: Optional[str] = None
    error: Optional[str] = None

class Worker(BaseModel):
    worker_id: str
    name: str
    phone: str
    zone: str = "Foundry Bay"
    role: str = "Technician"
    expected_torso_color: str = "orange"
    color_rgb: List[int] = [235, 115, 30]
    notes: Optional[str] = None

class ObservationRequest(BaseModel):
    camera_id: str
    zone_name: str = "Foundry Bay"
    type: Literal["PPE_VIOLATION", "HAZARD"]
    worker_id: Optional[str] = None
    worker_name: Optional[str] = None
    missing_items: List[str] = Field(default_factory=list)
    hazard_type: Optional[str] = None # "FIRE" or "SMOKE"
    confidence: float = 0.90
    image_b64: Optional[str] = None

class AlertRecord(BaseModel):
    id: str
    timestamp: str
    camera_id: str
    zone_name: str
    alert_type: str # "PPE_VIOLATION" or "HAZARD"
    worker_id: Optional[str] = None
    worker_name: Optional[str] = None
    missing_items: List[str] = Field(default_factory=list)
    hazard_type: Optional[str] = None
    confidence: float
    occurrence_count: int = 1
    cooldown_status: str
    dispatch_status: Literal["SENT", "FAILED", "SKIPPED"]
    provider_id: Optional[str] = None
    dispatch_error: Optional[str] = None
    has_image: bool = False
    image_id: Optional[str] = None

