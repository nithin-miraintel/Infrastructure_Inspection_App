import math
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Any
import os
from app.services.noaa_coops import fetch_latest as coops_fetch_latest, fetch_range as coops_fetch_range
from fastapi import APIRouter, HTTPException, Depends, Query
from sqlalchemy.orm import Session
from app.services.noaa_ndbc import fetch_latest_standard_met_row, fetch_range as ndbc_fetch_range
from app.services.sensor_analytics import compute_window
from app.models.sensor_summary import SensorSummary
from app.models.sensor_finding import SensorFinding
from app.database import SessionLocal
from app.models.sensor_reading import SensorReading
from app.models.asset_sensor_metadata import AssetSensorMetadata
from app.models.baseline_profile import BaselineProfile
from app.schemas.sensors import (
    SensorReadingIn, SensorReadingOut, SensorReadingBatchIn,
    AssetSensorMetadataIn, BaselineComputeRequest, BaselineProfileOut,
)

router = APIRouter()


@router.on_event("startup")
def _start_noaa_scheduler():
    """Background thread that periodically syncs NOAA for all configured assets."""
    import threading, time

    def _worker():
        while True:
            db = SessionLocal()
            try:
                asset_ids = [row[0] for row in db.query(AssetSensorMetadata.asset_id).distinct().all()]
                for aid in asset_ids:
                    try:
                        _sync_coops(aid, db)
                    except Exception:
                        pass
                    try:
                        _sync_ndbc(aid, db)
                    except Exception:
                        pass
            finally:
                db.close()
            time.sleep(300)  # every 5 minutes

    thread = threading.Thread(target=_worker, daemon=True)
    thread.start()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _extract_sensor_id(metadata: Dict[str, Any]) -> Optional[str]:
    sid = metadata.get("sensor_id")
    return str(sid) if sid is not None else None


def _get_noaa_station(asset_id: str, ingestion: str, db: Session, default: str) -> str:
    """Look for a station id stored in asset_sensor_metadata.sensor_location.
    Falls back to the provided default if nothing is configured."""
    row = (
        db.query(AssetSensorMetadata)
        .filter(AssetSensorMetadata.asset_id == asset_id)
        .filter(AssetSensorMetadata.sensor_id.ilike(f"{ingestion}%"))
        .first()
    )
    if row and row.sensor_location:
        return row.sensor_location
    return default


def _sync_coops(
    asset_id: str,
    db: Session,
    station_id: Optional[str] = None,
    begin_yyyymmdd: Optional[str] = None,
    end_yyyymmdd: Optional[str] = None,
) -> Dict[str, Any]:
    """Shared CO-OPS ingestion logic.

    If begin_yyyymmdd/end_yyyymmdd are provided the range helper is used,
    otherwise only the latest row for each product is fetched.
    """
    ingestion_source = "noaa_coops"
    if station_id is None:
        station_id = _get_noaa_station(
            asset_id, ingestion_source, db, os.getenv("COOPS_STATION_ID", "8518750")
        )
    inserted, skipped = 0, 0

    def _parse_iso(ts: str) -> datetime:
        try:
            return datetime.fromisoformat(ts.replace("Z", "+00:00"))
        except Exception:
            return datetime.strptime(ts, "%Y-%m-%d %H:%M")

    def _try_insert(sensor_type: str, ts: datetime, value_obj: dict, units: str, metadata: dict, quality_flag: str):
        nonlocal inserted, skipped
        row = SensorReading(
            asset_id=asset_id,
            timestamp_utc=ts,
            sensor_type=sensor_type,
            value=value_obj,
            units=units,
            reading_metadata=metadata,
            quality_flag=quality_flag,
            ingestion_source=ingestion_source,
            sensor_id=metadata.get("sensor_id"),
        )
        db.add(row)
        try:
            db.commit()
            inserted += 1
        except Exception:
            db.rollback()
            skipped += 1

    # --- temperature product ---
    if begin_yyyymmdd is None:
        temp_rows = coops_fetch_latest("air_temperature", station_id)
    else:
        temp_rows = coops_fetch_range("air_temperature", station_id, begin_yyyymmdd, end_yyyymmdd)
    for r in temp_rows:
        t = r.get("t")
        v = r.get("v")
        f = r.get("f")
        if t is not None and v not in (None, ""):
            ts = _parse_iso(t)
            value_obj = {"air_temperature": float(v)}
            metadata = {
                "sensor_id": f"noaa_coops_{station_id}_air_temperature",
                "station_id": station_id,
                "product": "air_temperature",
                "raw_flags": f,
                "time_zone": os.getenv("COOPS_TIME_ZONE", "gmt"),
                "units_mode": os.getenv("COOPS_UNITS", "metric"),
            }
            _try_insert("temperature", ts, value_obj, "C", metadata, "VALID")

    # --- wind product ---
    if begin_yyyymmdd is None:
        wind_rows = coops_fetch_latest("wind", station_id)
    else:
        wind_rows = coops_fetch_range("wind", station_id, begin_yyyymmdd, end_yyyymmdd)
    for r in wind_rows:
        t = r.get("t")
        s = r.get("s")
        g = r.get("g")
        d = r.get("d")
        dr = r.get("dr")
        f = r.get("f")
        if t is not None and s not in (None, ""):
            ts = _parse_iso(t)
            value_obj = {
                "wind_speed": float(s),
                "wind_gust": float(g) if g not in (None, "") else None,
                "wind_direction_deg": float(d) if d not in (None, "") else None,
                "wind_direction_text": dr,
            }
            metadata = {
                "sensor_id": f"noaa_coops_{station_id}_wind",
                "station_id": station_id,
                "product": "wind",
                "raw_flags": f,
                "time_zone": os.getenv("COOPS_TIME_ZONE", "gmt"),
                "units_mode": os.getenv("COOPS_UNITS", "metric"),
            }
            _try_insert("wind", ts, value_obj, "m/s", metadata, "VALID")

    last_temp = temp_rows[-1] if temp_rows else None
    last_wind = wind_rows[-1] if wind_rows else None
    return {
        "station_id": station_id,
        "inserted": inserted,
        "skipped_duplicates": skipped,
        "temp_rows": len(temp_rows),
        "wind_rows": len(wind_rows),
        "last_temp_keys": list(last_temp.keys()) if isinstance(last_temp, dict) else None,
        "last_wind_keys": list(last_wind.keys()) if isinstance(last_wind, dict) else None,
        "last_wind_speed_s": (last_wind.get("s") if isinstance(last_wind, dict) else None),
        "last_wind_error": (last_wind.get("error") if isinstance(last_wind, dict) else None),
    }


def _sync_ndbc(
    asset_id: str,
    db: Session,
    station_id: Optional[str] = None,
    start_utc: Optional[datetime] = None,
    end_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Fetch wind rows from NDBC for the given station.

    If start_utc/end_utc are provided we download the historical stdmet file
    and insert all rows in the window; otherwise just use the realtime file
    and take the latest row.
    """
    ingestion_source = "noaa_ndbc"
    if station_id is None:
        row = (
            db.query(AssetSensorMetadata)
            .filter(AssetSensorMetadata.asset_id == asset_id)
            .filter(AssetSensorMetadata.sensor_id.ilike(f"{ingestion_source}%"))
            .first()
        )
        if row and row.sensor_location:
            station_id = row.sensor_location
        else:
            station_id = "44065"

    # decide fetch method
    rows: List[Dict[str, Any]] = []
    if start_utc and end_utc:
        # guard against unexpected errors during historical fetch
        try:
            print(f"[sync_ndbc] fetching range {start_utc} - {end_utc} for station {station_id}")
            rows = ndbc_fetch_range(station_id, start_utc, end_utc)
        except Exception as exc:  # pylint: disable=broad-except
            # return structured error so front-end sees detail
            return {
                "station_id": station_id,
                "inserted": 0,
                "skipped_duplicates": 0,
                "error": f"ndbc range fetch failed: {exc}",
            }
    else:
        latest, url = fetch_latest_standard_met_row(station_id)
        if latest:
            rows = [latest]
        else:
            # propagate error
            return {"station_id": station_id, "inserted": 0, "skipped_duplicates": 0, "error": "No data", "source_url": url}

    inserted = 0
    skipped = 0
    last_row = None
    print(f"[sync_ndbc] fetched {len(rows)} rows")

    def to_float(x):
        if x is None:
            return None
        x = str(x).strip()
        if x in ("MM", ""):
            return None
        return float(x)

    for row in rows:
        last_row = row
        ts = row.get("_timestamp_utc")
        wdir = to_float(row.get("WDIR"))
        wspd = to_float(row.get("WSPD"))
        gst = to_float(row.get("GST"))
        print(f"[sync_ndbc] row ts={ts} WSPD={wspd} WDIR={wdir}")
        if wspd is None:
            continue

        value_obj = {"wind_speed": wspd, "wind_gust": gst, "wind_direction_deg": wdir}
        metadata = {"sensor_id": f"noaa_ndbc_{station_id}_wind", "station_id": station_id, "source_url": url if 'url' in locals() else None, "columns_present": [k for k in ("WDIR", "WSPD", "GST", "ATMP") if k in row]}

        rec = SensorReading(
            asset_id=asset_id,
            timestamp_utc=ts,
            sensor_type="wind",
            value=value_obj,
            units="m/s",
            reading_metadata=metadata,
            quality_flag="VALID",
            ingestion_source=ingestion_source,
            sensor_id=metadata["sensor_id"],
        )
        db.add(rec)
        try:
            db.commit()
            inserted += 1
        except Exception:
            db.rollback()
            skipped += 1

    return {
        "station_id": station_id,
        "inserted": inserted,
        "skipped_duplicates": skipped,
        "timestamp_utc": last_row.get("_timestamp_utc") if last_row else None,
        "wind_speed_mps": to_float(last_row.get("WSPD")) if last_row else None,
        "source_url": url if 'url' in locals() else None,
    }

    def to_float(x):
        if x is None:
            return None
        x = str(x).strip()
        if x in ("MM", ""):
            return None
        return float(x)

    ts = row["_timestamp_utc"]
    wdir = to_float(row.get("WDIR"))
    wspd = to_float(row.get("WSPD"))
    gst = to_float(row.get("GST"))

    if wspd is None:
        return {"station_id": station_id, "inserted": 0, "skipped_duplicates": 0, "error": "Wind speed missing (WSPD=MM)", "source_url": url, "timestamp_utc": ts}

    value_obj = {"wind_speed": wspd, "wind_gust": gst, "wind_direction_deg": wdir}
    metadata = {"sensor_id": f"noaa_ndbc_{station_id}_wind", "station_id": station_id, "source_url": url, "columns_present": [k for k in ("WDIR", "WSPD", "GST", "ATMP") if k in row]}

    inserted = 0
    skipped = 0
    rec = SensorReading(
        asset_id=asset_id,
        timestamp_utc=ts,
        sensor_type="wind",
        value=value_obj,
        units="m/s",
        reading_metadata=metadata,
        quality_flag="VALID",
        ingestion_source=ingestion_source,
        sensor_id=metadata["sensor_id"],
    )
    db.add(rec)
    try:
        db.commit()
        inserted = 1
    except Exception:
        db.rollback()
        skipped = 1

    return {"station_id": station_id, "inserted": inserted, "skipped_duplicates": skipped, "timestamp_utc": ts, "wind_speed_mps": wspd, "source_url": url}

def _summary_to_dict(s: SensorSummary) -> dict:
    return {
        "summary_id": s.summary_id,
        "asset_id": s.asset_id,
        "sensor_type": s.sensor_type,
        "window_start_utc": s.window_start_utc,
        "window_end_utc": s.window_end_utc,
        "metrics": s.metrics,
        "score": s.score,
        "computed_at": s.computed_at,
        "version": s.version,
    }


def _finding_to_dict(f: SensorFinding) -> dict:
    return {
        "finding_id": f.finding_id,
        "asset_id": f.asset_id,
        "sensor_type": f.sensor_type,
        "event_type": f.event_type,
        "event_time_utc": f.event_time_utc,
        "start_time_utc": f.start_time_utc,
        "end_time_utc": f.end_time_utc,
        "severity_score": f.severity_score,
        "confidence_score": f.confidence_score,
        "evidence": f.evidence,
        "source": f.source,
        "created_at": f.created_at,
    }

def _to_reading_out(row: SensorReading) -> dict:
    """
    Ensure API returns 'metadata' key (schema name),
    even though ORM attribute is 'reading_metadata'.
    """
    return {
        "reading_id": row.reading_id,
        "asset_id": row.asset_id,
        "timestamp_utc": row.timestamp_utc,
        "sensor_type": row.sensor_type,
        "value": row.value,
        "units": row.units,
        "metadata": row.reading_metadata,
        "quality_flag": row.quality_flag,
        "ingestion_source": row.ingestion_source,
        "created_at": row.created_at,
        "sensor_id": row.sensor_id,
    }


@router.post("/readings", response_model=SensorReadingOut)
def insert_reading(payload: SensorReadingIn, db: Session = Depends(get_db)):
    sensor_id = _extract_sensor_id(payload.metadata)

    row = SensorReading(
        asset_id=payload.asset_id,
        timestamp_utc=payload.timestamp_utc,
        sensor_type=payload.sensor_type,
        value=payload.value,
        units=payload.units,

        # IMPORTANT: map schema 'metadata' -> ORM 'reading_metadata'
        reading_metadata=payload.metadata,

        quality_flag=payload.quality_flag,
        ingestion_source=payload.ingestion_source,
        sensor_id=sensor_id,
    )

    db.add(row)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=409, detail="Duplicate reading (idempotency constraint hit)")
    db.refresh(row)
    return _to_reading_out(row)


@router.post("/readings/batch")
def insert_readings_batch(payload: SensorReadingBatchIn, db: Session = Depends(get_db)):
    rows: List[SensorReading] = []
    for r in payload.readings:
        rows.append(
            SensorReading(
                asset_id=r.asset_id,
                timestamp_utc=r.timestamp_utc,
                sensor_type=r.sensor_type,
                value=r.value,
                units=r.units,

                # IMPORTANT: map schema 'metadata' -> ORM 'reading_metadata'
                reading_metadata=r.metadata,

                quality_flag=r.quality_flag,
                ingestion_source=r.ingestion_source,
                sensor_id=_extract_sensor_id(r.metadata),
            )
        )

    db.add_all(rows)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=409, detail="Batch contains duplicates (idempotency hit)")
    return {"inserted": len(rows)}


@router.get("/readings", response_model=list[SensorReadingOut])
def get_readings(
    asset_id: str = Query(...),
    start_utc: datetime = Query(...),
    end_utc: datetime = Query(...),
    sensor_type: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    q = db.query(SensorReading).filter(
        SensorReading.asset_id == asset_id,
        SensorReading.timestamp_utc >= start_utc,
        SensorReading.timestamp_utc < end_utc,
    )
    if sensor_type:
        q = q.filter(SensorReading.sensor_type == sensor_type)

    # if the requested window reaches the present, refresh NOAA data
    # make sure both sides of comparison are timezone-aware UTC
    if end_utc.tzinfo is None:
        end_utc = end_utc.replace(tzinfo=timezone.utc)
    now = datetime.now(timezone.utc)
    if end_utc >= now - timedelta(minutes=1):
        # fire-and-forget syncs; failures shouldn't block client
        try:
            _sync_coops(asset_id, db)
        except Exception:
            pass
        try:
            _sync_ndbc(asset_id, db)
        except Exception:
            pass

    rows = q.order_by(SensorReading.timestamp_utc.asc()).all()
    return [_to_reading_out(r) for r in rows]


@router.put("/asset_sensor_metadata")
def upsert_asset_sensor_metadata(payload: AssetSensorMetadataIn, db: Session = Depends(get_db)):
    row = (
        db.query(AssetSensorMetadata)
        .filter(
            AssetSensorMetadata.asset_id == payload.asset_id,
            AssetSensorMetadata.sensor_type == payload.sensor_type,
            AssetSensorMetadata.sensor_id == payload.sensor_id,
        )
        .first()
    )

    data = payload.model_dump() if hasattr(payload, "model_dump") else payload.dict()

    if row is None:
        row = AssetSensorMetadata(**data)
        db.add(row)
    else:
        for k, v in data.items():
            setattr(row, k, v)

    db.commit()
    return {"status": "ok"}


@router.post("/baseline_profiles/compute", response_model=BaselineProfileOut)
def compute_baseline(payload: BaselineComputeRequest, db: Session = Depends(get_db)):
    readings = (
        db.query(SensorReading)
        .filter(
            SensorReading.asset_id == payload.asset_id,
            SensorReading.sensor_type == payload.sensor_type,
            SensorReading.sensor_id == payload.sensor_id,
            SensorReading.timestamp_utc >= payload.baseline_window_start_utc,
            SensorReading.timestamp_utc < payload.baseline_window_end_utc,
            SensorReading.quality_flag == "VALID",
        )
        .order_by(SensorReading.timestamp_utc.asc())
        .all()
    )

    def extract_numeric(r: SensorReading) -> Optional[float]:
        v = r.value
        if isinstance(v, (int, float)):
            return float(v)
        if isinstance(v, dict):
            if payload.sensor_type == "temperature":
                x = v.get("air_temperature")
                return float(x) if x is not None else None
            if payload.sensor_type == "wind":
                x = v.get("wind_speed")
                return float(x) if x is not None else None
        return None

    xs = [extract_numeric(r) for r in readings]
    xs = [x for x in xs if x is not None]

    if len(xs) < 3:
        raise HTTPException(status_code=400, detail="Not enough data to compute baseline")

    mean = sum(xs) / len(xs)
    var = sum((x - mean) ** 2 for x in xs) / max(1, (len(xs) - 1))
    std = math.sqrt(var)

    stats = {
        "count": len(xs),
        "mean": mean,
        "std": std,
        "min": min(xs),
        "max": max(xs),
    }

    profile = BaselineProfile(
        asset_id=payload.asset_id,
        sensor_type=payload.sensor_type,
        sensor_id=payload.sensor_id,
        baseline_window_start_utc=payload.baseline_window_start_utc,
        baseline_window_end_utc=payload.baseline_window_end_utc,
        stats=stats,
    )
    db.add(profile)
    db.commit()
    db.refresh(profile)
    return profile
@router.post("/noaa_coops/sync/latest")
def sync_noaa_latest(
    asset_id: str,
    db: Session = Depends(get_db),
):
    """Convenience endpoint that delegates to the reusable CO-OPS sync helper."""
    return _sync_coops(asset_id, db)


@router.post("/noaa_coops/sync/range")
def sync_coops_range(
    asset_id: str,
    begin_yyyymmdd: str,
    end_yyyymmdd: str,
    db: Session = Depends(get_db),
):
    """Fetch all rows between the two dates (inclusive) and insert them."""
    return _sync_coops(asset_id, db, begin_yyyymmdd=begin_yyyymmdd, end_yyyymmdd=end_yyyymmdd)
@router.post("/compute/window")
def compute_window_endpoint(
    asset_id: str,
    sensor_type: str,
    start_utc: datetime,
    end_utc: datetime,
    db: Session = Depends(get_db),
):
    summary, finding = compute_window(db, asset_id, sensor_type, start_utc, end_utc, version="agg_v1")
    return {
        "summary": _summary_to_dict(summary) if summary else None,
        "finding": _finding_to_dict(finding) if finding else None,
    }


@router.get("/summaries")
def get_summaries(
    asset_id: str = Query(...),
    start_utc: datetime = Query(...),
    end_utc: datetime = Query(...),
    sensor_type: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    q = db.query(SensorSummary).filter(
        SensorSummary.asset_id == asset_id,
        SensorSummary.window_start_utc >= start_utc,
        SensorSummary.window_end_utc <= end_utc,
    )
    if sensor_type:
        q = q.filter(SensorSummary.sensor_type == sensor_type)

    rows = q.order_by(SensorSummary.window_start_utc.asc()).all()
    return [_summary_to_dict(r) for r in rows]


@router.get("/findings")
def get_findings(
    asset_id: str = Query(...),
    start_utc: datetime = Query(...),
    end_utc: datetime = Query(...),
    sensor_type: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    q = db.query(SensorFinding).filter(
        SensorFinding.asset_id == asset_id,
        SensorFinding.event_time_utc >= start_utc,
        SensorFinding.event_time_utc <= end_utc,
    )
    if sensor_type:
        q = q.filter(SensorFinding.sensor_type == sensor_type)

    rows = q.order_by(SensorFinding.event_time_utc.asc()).all()
    return [_finding_to_dict(r) for r in rows]


@router.get("/context_bundle")
def context_bundle(
    asset_id: str = Query(...),
    start_utc: datetime = Query(...),
    end_utc: datetime = Query(...),
    sensor_type: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    # Summaries
    qs = db.query(SensorSummary).filter(
        SensorSummary.asset_id == asset_id,
        SensorSummary.window_start_utc >= start_utc,
        SensorSummary.window_end_utc <= end_utc,
    )
    # Findings
    qf = db.query(SensorFinding).filter(
        SensorFinding.asset_id == asset_id,
        SensorFinding.event_time_utc >= start_utc,
        SensorFinding.event_time_utc <= end_utc,
    )

    if sensor_type:
        qs = qs.filter(SensorSummary.sensor_type == sensor_type)
        qf = qf.filter(SensorFinding.sensor_type == sensor_type)

    summaries = qs.order_by(SensorSummary.window_start_utc.asc()).all()
    findings = qf.order_by(SensorFinding.event_time_utc.asc()).all()

    # very simple confidence heuristic for now
    input_confidence_score = 0.8 if len(summaries) > 0 else 0.2

    return {
        "asset_id": asset_id,
        "window_start_utc": start_utc,
        "window_end_utc": end_utc,
        "sensor_type": sensor_type,
        "summaries": [_summary_to_dict(s) for s in summaries],
        "findings": [_finding_to_dict(f) for f in findings],
        "input_confidence_score": input_confidence_score,
    }
@router.post("/noaa_ndbc/sync/latest")
def sync_ndbc_latest_wind(
    asset_id: str,
    station_id: str = "44065",  # NY Harbor Approach / Ambrose Light
    db: Session = Depends(get_db),
):
    """Proxy to the shared NDBC sync helper."""
    return _sync_ndbc(asset_id, db, station_id)


@router.post("/noaa_ndbc/sync/range")
def sync_ndbc_range(
    asset_id: str,
    begin_yyyymmdd: str,
    end_yyyymmdd: str,
    db: Session = Depends(get_db),
):
    """Fetch wind rows for each day in the specified range."""
    print(f"[route] sync_ndbc_range called {asset_id} {begin_yyyymmdd}-{end_yyyymmdd}")
    try:
        start = datetime.strptime(begin_yyyymmdd, "%Y%m%d")
        end = datetime.strptime(end_yyyymmdd, "%Y%m%d")
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid date format")
    # convert to UTC beginning/end
    start = start.replace(tzinfo=timezone.utc)
    end = end.replace(tzinfo=timezone.utc)
    try:
        return _sync_ndbc(asset_id, db, start_utc=start, end_utc=end)
    except Exception as exc:  # catch any slip-through errors to avoid 500
        raise HTTPException(status_code=500, detail=str(exc))
