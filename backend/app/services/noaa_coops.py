import os
import requests
from typing import Any, Dict, List, Optional

COOPS_BASE_URL = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"


def _env(name: str, default: str) -> str:
    v = os.getenv(name)
    return v if v else default


def fetch_latest(product: str, station: str) -> List[Dict[str, Any]]:
    """
    CO-OPS supports date=latest for met products. Returns list of dict rows in "data".
    """
    params = {
        "product": product,
        "station": station,
        "date": "latest",
        "time_zone": _env("COOPS_TIME_ZONE", "gmt"),
        "units": _env("COOPS_UNITS", "metric"),
        "format": "json",
        "application": _env("COOPS_APPLICATION", "mira_intel_mvp"),
    }
    r = requests.get(COOPS_BASE_URL, params=params, timeout=20)
    r.raise_for_status()
    data = r.json()
    return data.get("data", [])


def fetch_range(product: str, station: str, begin_yyyymmdd: str, end_yyyymmdd: str) -> List[Dict[str, Any]]:
    params = {
        "product": product,
        "station": station,
        "begin_date": begin_yyyymmdd,
        "end_date": end_yyyymmdd,
        "time_zone": _env("COOPS_TIME_ZONE", "gmt"),
        "units": _env("COOPS_UNITS", "metric"),
        "format": "json",
        "application": _env("COOPS_APPLICATION", "mira_intel_mvp"),
    }
    r = requests.get(COOPS_BASE_URL, params=params, timeout=30)
    r.raise_for_status()
    data = r.json()
    return data.get("data", [])