from datetime import datetime
from typing import Any, Dict, List, Optional, Union, Literal
from pydantic import BaseModel, Field


# Enums per schema doc (MVP minimum)
SensorType = Literal["vibration", "temperature", "wind", "humidity", "corrosion"]
QualityFlag = Literal[
    "VALID", "MISSING_FIELDS", "PARSE_ERROR", "OUT_OF_RANGE", "DUPLICATE", "STALE", "SUSPECT"
]


class SensorReadingIn(BaseModel):
    asset_id: str
    timestamp_utc: datetime
    sensor_type: SensorType
    value: Union[float, int, Dict[str, Any]]
    units: str
    metadata: Dict[str, Any]
    quality_flag: QualityFlag
    ingestion_source: str


class SensorReadingOut(SensorReadingIn):
    reading_id: str
    created_at: datetime
    sensor_id: Optional[str] = None


class SensorReadingBatchIn(BaseModel):
    readings: List[SensorReadingIn] = Field(..., min_items=1)


class AssetSensorMetadataIn(BaseModel):
    asset_id: str
    sensor_type: SensorType
    sensor_id: str
    sensor_location: Optional[str] = None
    expected_reporting_interval_seconds: Optional[int] = None
    expected_units: Optional[str] = None
    valid_min: Optional[float] = None
    valid_max: Optional[float] = None
    baseline_profile_id: Optional[str] = None
    thresholds: Optional[Dict[str, Any]] = None
    config_version: Optional[str] = None


class BaselineComputeRequest(BaseModel):
    asset_id: str
    sensor_type: SensorType
    sensor_id: str
    baseline_window_start_utc: datetime
    baseline_window_end_utc: datetime


class BaselineProfileOut(BaseModel):
    baseline_profile_id: str
    asset_id: str
    sensor_type: SensorType
    sensor_id: str
    baseline_window_start_utc: datetime
    baseline_window_end_utc: datetime
    stats: Dict[str, Any]
    created_at: datetime