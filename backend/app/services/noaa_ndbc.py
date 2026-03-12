import requests
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple, List

NDBC_REALTIME_URL = "https://www.ndbc.noaa.gov/data/realtime2/{station}.txt"


def _to_float(x: Any) -> Optional[float]:
    if x is None:
        return None
    s = str(x).strip()
    if s in ("", "MM"):
        return None
    try:
        return float(s)
    except Exception:
        return None


def _parse_timestamp(row: Dict[str, str]) -> Optional[datetime]:
    """
    NDBC standard met format includes timestamp columns:
      YY MM DD hh mm
    Often YY is already 4-digit year, but sometimes it can be 2-digit.
    """
    try:
        year = int(row["YY"])
        if year < 100:
            year += 2000
        ts = datetime(
            year,
            int(row["MM"]),
            int(row["DD"]),
            int(row["hh"]),
            int(row["mm"]),
            tzinfo=timezone.utc,
        )
        return ts
    except Exception:
        return None


def fetch_latest_standard_met_row(station_id: str) -> Tuple[Optional[Dict[str, Any]], str]:
    """
    Downloads NDBC realtime2 standard met file and returns:
      (latest_row_dict, source_url)

    IMPORTANT FIX:
      - Parse ALL data lines
      - Pick the row with the maximum timestamp (true latest)
      - Ignore malformed/footer lines

    Expected columns include:
      #YY MM DD hh mm WDIR WSPD GST ... ATMP ...
    where WSPD/GST are m/s.
    """
    url = NDBC_REALTIME_URL.format(station=station_id)
    r = requests.get(url, timeout=20)
    r.raise_for_status()

    lines = r.text.strip().splitlines()
    header_cols: Optional[List[str]] = None
    data_rows: List[Dict[str, str]] = []

    for line in lines:
        line = line.strip()
        if not line:
            continue

        # Header line with column names
        if line.startswith("#"):
            if line.startswith("#YY"):
                header_cols = line.lstrip("#").split()
            continue

        # Must have a header before we can parse data
        if not header_cols:
            continue

        parts = line.split()
        # Skip malformed lines that don't match column count
        if len(parts) < len(header_cols):
            continue

        row = dict(zip(header_cols, parts[: len(header_cols)]))
        ts = _parse_timestamp(row)
        if ts is None:
            continue

        row["_timestamp_utc"] = ts
        data_rows.append(row)

    if not data_rows:
        return None, url

    # TRUE latest row by timestamp (robust even if file order changes)
    latest_row = max(data_rows, key=lambda rr: rr["_timestamp_utc"])
    return latest_row, url


def fetch_range(station_id: str, start_utc: datetime, end_utc: datetime) -> List[Dict[str, Any]]:
    """Download the historical stdmet file and return rows inside [start_utc,end_utc]."""
    # this file is often missing; keep for backwards compatibility but try realtime fallback
    url = f"https://www.ndbc.noaa.gov/data/stdmet/{station_id}.txt"
    try:
        r = requests.get(url, timeout=30)
        r.raise_for_status()
        print(f"[ndbc] using stdmet file for station {station_id}")
    except Exception:
        # fallback to realtime2 file when stdmet not available
        print(f"[ndbc] stdmet missing for {station_id}, using realtime2 fallback")
        return fetch_range_realtime(station_id, start_utc, end_utc)

    lines = r.text.strip().splitlines()
    header_cols: Optional[List[str]] = None
    result: List[Dict[str, Any]] = []

    for line in lines:
        line = line.strip()
        if not line:
            continue
        if line.startswith("#"):
            if line.startswith("#YY"):
                header_cols = line.lstrip("#").split()
            continue
        if not header_cols:
            continue

        parts = line.split()
        if len(parts) < len(header_cols):
            continue
        row = dict(zip(header_cols, parts[: len(header_cols)]))
        ts = _parse_timestamp(row)
        if ts is None:
            continue
        if start_utc <= ts <= end_utc:
            row["_timestamp_utc"] = ts
            result.append(row)
    return result


def fetch_range_realtime(station_id: str, start_utc: datetime, end_utc: datetime) -> List[Dict[str, Any]]:
    """Use the realtime2 standard met file to return all rows in [start,end].

    This is the fallback when the dedicated stdmet file is absent but the
    realtime2 feed contains a rolling history (typically last several days).
    """
    url = NDBC_REALTIME_URL.format(station=station_id)
    r = requests.get(url, timeout=20)
    r.raise_for_status()

    lines = r.text.strip().splitlines()
    header_cols: Optional[List[str]] = None
    results: List[Dict[str, Any]] = []

    for line in lines:
        line = line.strip()
        if not line:
            continue
        if line.startswith("#"):
            if line.startswith("#YY"):
                header_cols = line.lstrip("#").split()
            continue
        if not header_cols:
            continue

        parts = line.split()
        if len(parts) < len(header_cols):
            continue
        row = dict(zip(header_cols, parts[: len(header_cols)]))
        ts = _parse_timestamp(row)
        if ts is None:
            continue
        if start_utc <= ts <= end_utc:
            row["_timestamp_utc"] = ts
            results.append(row)
    print(f"[ndbc] realtime fallback returned {len(results)} rows for {station_id}")
    return results
