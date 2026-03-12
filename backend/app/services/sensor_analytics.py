import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.models.sensor_reading import SensorReading
from app.models.sensor_summary import SensorSummary
from app.models.sensor_finding import SensorFinding
from app.models.asset_sensor_metadata import AssetSensorMetadata
from app.models.baseline_profile import BaselineProfile


def _to_utc(dt: datetime) -> datetime:
    # Ensure timezone-aware UTC for consistent comparisons
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _extract_numeric(sensor_type: str, value: Any) -> Optional[float]:
    if isinstance(value, (int, float)):
        return float(value)

    if isinstance(value, dict):
        if sensor_type == "temperature":
            x = value.get("air_temperature")
            return float(x) if x is not None else None
        if sensor_type == "wind":
            x = value.get("wind_speed")
            return float(x) if x is not None else None

    return None


def _extract_wind_gust(value: Any) -> Optional[float]:
    if isinstance(value, dict):
        g = value.get("wind_gust")
        return float(g) if g is not None else None
    return None


def compute_metrics(sensor_type: str, start: datetime, end: datetime, readings: List[SensorReading]) -> Dict[str, Any]:
    xs = [_extract_numeric(sensor_type, r.value) for r in readings]
    xs = [x for x in xs if x is not None]

    if not xs:
        return {"count": 0}

    start_u = _to_utc(start)
    end_u = _to_utc(end)
    dur_sec = max(1.0, (end_u - start_u).total_seconds())
    roc_per_hour = (xs[-1] - xs[0]) / (dur_sec / 3600.0)

    metrics: Dict[str, Any] = {
        "count": len(xs),
        "mean": sum(xs) / len(xs),
        "min": min(xs),
        "max": max(xs),
        "last": xs[-1],
        "rate_of_change_per_hour": roc_per_hour,
    }

    # daily buckets for min/max by date
    daily: Dict[str, Dict[str, float]] = {}
    for r in readings:
        # timestamp_utc is already a datetime; ensure UTC
        ts = _to_utc(r.timestamp_utc)
        date_key = ts.date().isoformat()
        val = _extract_numeric(sensor_type, r.value)
        if val is None:
            continue
        if date_key not in daily:
            daily[date_key] = {"min": val, "max": val}
        else:
            daily[date_key]["min"] = min(daily[date_key]["min"], val)
            daily[date_key]["max"] = max(daily[date_key]["max"], val)
    if daily:
        metrics["daily"] = daily

    if sensor_type == "wind":
        gusts = [_extract_wind_gust(r.value) for r in readings]
        gusts = [g for g in gusts if g is not None]
        if gusts:
            metrics["gust_peak"] = max(gusts)

    return metrics


def _get_thresholds(db: Session, asset_id: str, sensor_type: str) -> Dict[str, Any]:
    """
    thresholds JSON expected keys:
      normal_min, normal_max, critical_min, critical_max
    stored in asset_sensor_metadata.thresholds
    """
    meta = (
        db.query(AssetSensorMetadata)
        .filter(
            AssetSensorMetadata.asset_id == asset_id,
            AssetSensorMetadata.sensor_type == sensor_type,
        )
        .first()
    )
    if not meta or not meta.thresholds:
        return {}
    return meta.thresholds or {}


def severity_0_100(value: float, thresholds: Dict[str, Any]) -> int:
    """
    Simple severity mapping (schema-friendly):
      - normal => 10
      - outside normal => 60
      - outside critical => 90
    """
    nmin = thresholds.get("normal_min")
    nmax = thresholds.get("normal_max")
    cmin = thresholds.get("critical_min")
    cmax = thresholds.get("critical_max")

    # Critical checks first
    if cmax is not None and value > cmax:
        return 90
    if cmin is not None and value < cmin:
        return 90

    # Normal checks
    if nmax is not None and value > nmax:
        return 60
    if nmin is not None and value < nmin:
        return 60

    return 10


def _load_baseline_stats(db: Session, asset_id: str, sensor_type: str) -> Optional[Dict[str, Any]]:
    """
    If asset_sensor_metadata.baseline_profile_id is set, attach baseline stats in findings evidence.
    """
    meta = (
        db.query(AssetSensorMetadata)
        .filter(
            AssetSensorMetadata.asset_id == asset_id,
            AssetSensorMetadata.sensor_type == sensor_type,
        )
        .first()
    )
    if not meta or not meta.baseline_profile_id:
        return None

    bp = (
        db.query(BaselineProfile)
        .filter(BaselineProfile.baseline_profile_id == meta.baseline_profile_id)
        .first()
    )
    return bp.stats if bp else None


def upsert_summary(db: Session, asset_id: str, sensor_type: str, start: datetime, end: datetime, metrics: Dict[str, Any], version: str) -> SensorSummary:
    """
    Avoid duplicate summaries for the same window by checking existing row.
    """
    start_u = _to_utc(start)
    end_u = _to_utc(end)

    existing = (
        db.query(SensorSummary)
        .filter(
            SensorSummary.asset_id == asset_id,
            SensorSummary.sensor_type == sensor_type,
            SensorSummary.window_start_utc == start_u,
            SensorSummary.window_end_utc == end_u,
            SensorSummary.version == version,
        )
        .first()
    )
    if existing:
        existing.metrics = metrics
        db.commit()
        db.refresh(existing)
        return existing

    row = SensorSummary(
        asset_id=asset_id,
        sensor_type=sensor_type,
        window_start_utc=start_u,
        window_end_utc=end_u,
        metrics=metrics,
        score=None,
        version=version,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def upsert_finding(db: Session, asset_id: str, sensor_type: str, event_time: datetime, event_type: str, severity: int, evidence: Dict[str, Any], source: str) -> SensorFinding:
    """
    Avoid duplicate findings for same event_time+type.
    """
    event_u = _to_utc(event_time)

    existing = (
        db.query(SensorFinding)
        .filter(
            SensorFinding.asset_id == asset_id,
            SensorFinding.sensor_type == sensor_type,
            SensorFinding.event_type == event_type,
            SensorFinding.event_time_utc == event_u,
        )
        .first()
    )
    if existing:
        existing.severity_score = severity
        existing.evidence = evidence
        db.commit()
        db.refresh(existing)
        return existing

    row = SensorFinding(
        asset_id=asset_id,
        sensor_type=sensor_type,
        event_type=event_type,
        event_time_utc=event_u,
        severity_score=int(severity),
        confidence_score=None,
        evidence=evidence,
        source=source,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def compute_window(db: Session, asset_id: str, sensor_type: str, start: datetime, end: datetime, version: str = "agg_v1") -> Tuple[Optional[SensorSummary], Optional[SensorFinding]]:
    start_u = _to_utc(start)
    end_u = _to_utc(end)

    readings = (
        db.query(SensorReading)
        .filter(
            SensorReading.asset_id == asset_id,
            SensorReading.sensor_type == sensor_type,
            SensorReading.timestamp_utc >= start_u,
            SensorReading.timestamp_utc < end_u,
            SensorReading.quality_flag == "VALID",
        )
        .order_by(SensorReading.timestamp_utc.asc())
        .all()
    )

    metrics = compute_metrics(sensor_type, start_u, end_u, readings)
    if metrics.get("count", 0) == 0:
        return None, None

    summary = upsert_summary(db, asset_id, sensor_type, start_u, end_u, metrics, version)

    # Findings: only if thresholds exist AND last value is outside normal
    thresholds = _get_thresholds(db, asset_id, sensor_type)
    baseline_stats = _load_baseline_stats(db, asset_id, sensor_type)

    last_val = metrics.get("last")
    if last_val is None:
        return summary, None

    sev = severity_0_100(float(last_val), thresholds)

    nmin = thresholds.get("normal_min")
    nmax = thresholds.get("normal_max")
    out_of_normal = (
        (nmax is not None and float(last_val) > float(nmax)) or
        (nmin is not None and float(last_val) < float(nmin))
    )

    finding = None
    if thresholds and out_of_normal:
        evidence = {
            "window_start_utc": start_u.isoformat(),
            "window_end_utc": end_u.isoformat(),
            "last_value": last_val,
            "thresholds": thresholds,
            "baseline": baseline_stats,
            "metrics": metrics,
        }
        finding = upsert_finding(
            db=db,
            asset_id=asset_id,
            sensor_type=sensor_type,
            event_time=end_u,
            event_type=f"{sensor_type}_threshold_exceeded",
            severity=sev,
            evidence=evidence,
            source="rule_v1",
        )

    return summary, finding