# Mira Intel — Infrastructure Inspection Platform

AI-powered infrastructure inspection platform for wind/coastal assets.
Upload inspection images, run model-based defect analysis, and monitor operational sensor context (temperature, wind, sea/tidal).

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 14, React Query, Tailwind CSS |
| Backend | FastAPI, SQLAlchemy, PyTorch |
| ML | YOLOv8 (custom-trained defect detection) |
| Sensor Sources | NOAA CO-OPS, NOAA NDBC, Open-Meteo Marine |
| Database | SQLite (local dev) / PostgreSQL (production) |
| Storage | Local filesystem (dev) / S3 (production) |
| Deploy | Docker Compose + EC2 + Nginx |

---

## What's New In This Iteration

### Sensor and Weather Pipeline
- Added backend sensor domain models:
	- `sensor_reading`, `sensor_summary`, `sensor_finding`, `sensor_prediction`, `baseline_profile`, `asset_sensor_metadata`
- Added sensor analytics service and window computation:
	- baseline/profile + summary/finding generation via `sensor_analytics.py`
- Added NOAA ingestion services:
	- `noaa_coops.py` (temperature + wind)
	- `noaa_ndbc.py` (wind/latest + range fallback logic)
- Added sensor router with read/write/query/sync endpoints:
	- sensor readings, metadata upsert, compute window, summaries, findings, context bundle
	- NOAA CO-OPS sync latest/range
	- NOAA NDBC sync latest/range

### Frontend Sensor Experience
- Added dashboard sensor page (`/sensors`) with:
	- query controls (asset, sensor type, unit, start/end)
	- findings and summaries panels
	- severity legend and confidence guidance
- Added sensor hooks and typed APIs:
	- `frontend/lib/hooks/useSensors.ts`
	- new sensor types in `frontend/types/sensors.ts`
- Weather route now points to sensor flow:
	- `frontend/app/(dashboard)/weather/page.tsx` re-uses `sensors/page`

### Open-Meteo Integration (Sea/Tidal)
- Added Open-Meteo Marine usage in sensor UI for:
	- `sea_level`
	- `tidal`
- Existing NOAA temperature/wind behavior remains in place.

---

## Local Development Setup

### Prerequisites
- Python 3.11+
- Node.js 20+
- Git

### 1. Clone

```bash
git clone https://github.com/nithin-miraintel/Infrastructure_Inspection_App.git
cd Infrastructure_Inspection_App
```

### 2. Backend

```bash
cd backend

# Create and activate virtual environment
python -m venv venv
source venv/bin/activate        # Mac/Linux
venv\Scripts\activate           # Windows

# Install dependencies
pip install -r requirements.txt

# Create .env manually (if not present)
# Required minimum:
# SECRET_KEY=<any-random-string>

# Run API
uvicorn app.main:app --reload --port 8000
```

Backend: `http://localhost:8000`  
API docs: `http://localhost:8000/docs`

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend: `http://localhost:3000`

### 4. Model Weights

Place model files locally (not committed):

```
backend/ml_models/wind_turbine/best.pt
backend/ml_models/coastal/coastal_best.pt
```

Without these files, upload flow works but analysis endpoints return model errors.

---

## Environment Variables

### `backend/.env`

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./mira_intel.db` | SQLite local / PostgreSQL in prod |
| `SECRET_KEY` | `change-me-in-production` | JWT signing key |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `1440` | Token lifetime |
| `STORAGE_BASE_PATH` | `./storage` | Uploaded file root |
| `COOPS_STATION_ID` | `8518750` | Default NOAA CO-OPS station |
| `COOPS_TIME_ZONE` | `gmt` | CO-OPS query timezone |
| `COOPS_UNITS` | `metric` | CO-OPS units |
| `COOPS_APPLICATION` | `mira_intel_mvp` | CO-OPS app id |

### `frontend/.env.local` (optional)

| Variable | Default | Description |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | *(empty)* | Keep empty for local proxy mode |

---

## Key API Endpoints

Base: `/api/v1`

### Core Platform
- `POST /auth/login`
- `GET /assets`
- `POST /assets`
- `GET /inspections`
- `POST /inspections`
- `POST /inspections/{id}/images/upload`
- `POST /images/{id}/analyze`
- `GET /images/{id}/detections`
- `GET /dashboard/overview`

### Sensor/Weather
- `POST /sensors/readings`
- `POST /sensors/readings/batch`
- `GET /sensors/readings`
- `PUT /sensors/asset_sensor_metadata`
- `POST /sensors/baseline_profiles/compute`
- `POST /sensors/noaa_coops/sync/latest`
- `POST /sensors/noaa_coops/sync/range`
- `POST /sensors/noaa_ndbc/sync/latest`
- `POST /sensors/noaa_ndbc/sync/range`
- `POST /sensors/compute/window`
- `GET /sensors/summaries`
- `GET /sensors/findings`
- `GET /sensors/context_bundle`

---

## Important Routes

Frontend app router paths:
- `/dashboard`
- `/assets`
- `/assets/[id]`
- `/inspections`
- `/upload`
- `/map`
- `/digital-twin/*`
- `/sensors`
- `/weather` (currently shares sensors flow)

---

## Common Issues

**Model not found during analysis**  
Place `.pt` files in `backend/ml_models/`.

**Port 3000/8000 in use**  
Kill existing processes, then restart frontend/backend.

**Frontend network errors**  
Ensure backend is running on `:8000` and frontend on `:3000`.

**First-run DB issues**  
Delete `backend/mira_intel.db` and restart API to recreate schema.
