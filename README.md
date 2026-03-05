# Mira Intel — Infrastructure Inspection Platform

AI-powered drone inspection platform. Upload drone images of infrastructure assets (wind turbines, coastal structures), run YOLO-based defect detection, and view results on an interactive map and dashboard.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 14, React Query, Tailwind CSS |
| Backend | FastAPI, SQLAlchemy, PyTorch |
| ML | YOLOv8 (custom-trained defect detection) |
| Database | SQLite (local dev) / PostgreSQL (production) |
| Storage | Local filesystem (dev) / S3 (production) |
| Deploy | Docker Compose + EC2 + Nginx |

---

## Local Development Setup

### Prerequisites

- Python 3.11+
- Node.js 20+
- Git

### 1. Clone the repo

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

# Set up environment variables
cp .env.example .env
# Open .env and set a SECRET_KEY (any random string is fine for local dev)

# Run the backend
uvicorn app.main:app --reload --port 8000
```

Backend will be at **http://localhost:8000**
API docs at **http://localhost:8000/docs**

### 3. Frontend

Open a new terminal:

```bash
cd frontend
npm install
npm run dev
```

Frontend will be at **http://localhost:3000**

### 4. ML Models

The YOLO model weights are not committed to the repo (large binary files). You need to place them at:

```
backend/ml_models/wind_turbine/best.pt          # wind turbine defect model
backend/ml_models/coastal/coastal_best.pt       # coastal structure defect model
```

Get these files from the team. Without them the upload/analysis flow will still work but analysis will return an error for each image.

---

## Environment Variables

### `backend/.env`

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./mira_intel.db` | SQLite for local, PostgreSQL URL for prod |
| `SECRET_KEY` | *(required)* | JWT signing secret — any random string for local dev |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `10080` | Login session length (7 days) |
| `STORAGE_BASE_PATH` | `./storage` | Where uploaded images are saved |

### `frontend/.env.local` *(optional)*

| Variable | Default | Description |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | *(empty)* | Leave empty for local dev — Next.js proxies to backend automatically |

---

## Project Structure

```
├── backend/
│   ├── app/
│   │   ├── core/
│   │   │   ├── config.py       # App settings (env vars)
│   │   │   ├── deps.py         # FastAPI dependency injection (DB, auth)
│   │   │   └── security.py     # JWT auth helpers
│   │   ├── models/             # SQLAlchemy database models
│   │   │   ├── user.py
│   │   │   ├── asset.py        # Infrastructure assets (turbines, structures)
│   │   │   ├── inspection.py   # Inspection records
│   │   │   ├── image.py        # Uploaded drone images
│   │   │   └── detection.py    # YOLO detections per image
│   │   ├── routers/            # API route handlers
│   │   │   ├── auth.py         # Login / register
│   │   │   ├── assets.py       # CRUD for assets
│   │   │   ├── inspections.py  # CRUD for inspections
│   │   │   ├── images.py       # Image upload endpoint
│   │   │   ├── analysis.py     # Trigger YOLO inference
│   │   │   └── dashboard.py    # Overview stats
│   │   ├── schemas/            # Pydantic request/response models
│   │   └── services/
│   │       ├── wind_turbine_service.py   # YOLO inference for wind turbines
│   │       ├── coastal_service.py        # YOLO inference for coastal structures
│   │       └── model_router.py           # Routes to correct service by asset type
│   ├── ml_models/              # YOLO weights go here (not committed)
│   │   ├── wind_turbine/
│   │   │   └── best.pt
│   │   └── coastal/
│   │       └── coastal_best.pt
│   ├── storage/                # Uploaded images saved here locally (not committed)
│   ├── Dockerfile
│   ├── requirements.txt
│   └── .env.example
│
├── frontend/
│   ├── app/                    # Next.js App Router
│   │   ├── (dashboard)/        # Authenticated pages
│   │   │   ├── dashboard/      # Overview stats
│   │   │   ├── assets/         # Asset list + detail pages
│   │   │   ├── inspections/    # Inspection list + detail pages
│   │   │   ├── upload/         # Upload images + trigger analysis
│   │   │   ├── map/            # Interactive Leaflet map
│   │   │   ├── reports/
│   │   │   └── digital-twin/   # 3D viewer, heatmap, compare
│   │   └── login/
│   ├── components/
│   │   ├── layout/             # Sidebar, top nav
│   │   └── ui/                 # Shared UI components
│   ├── lib/
│   │   ├── api.ts              # All API calls (axios)
│   │   └── auth.ts             # Token storage helpers
│   ├── types/                  # TypeScript types
│   ├── Dockerfile
│   └── next.config.js
│
├── nginx/
│   └── nginx.conf              # Reverse proxy: /api/ → backend, / → frontend
│
├── docker-compose.yml          # Production
└── docker-compose.dev.yml      # Local dev with hot reload
```

---

## Key API Endpoints

All endpoints are under `/api/v1/`. Full interactive docs at `http://localhost:8000/docs`.

| Method | Path | Description |
|---|---|---|
| `POST` | `/auth/login` | Get JWT token |
| `GET` | `/assets` | List all assets |
| `POST` | `/assets` | Create asset |
| `GET` | `/inspections` | List inspections |
| `POST` | `/inspections` | Create inspection |
| `POST` | `/inspections/{id}/images/upload` | Upload images (multipart, up to 500MB) |
| `POST` | `/images/{id}/analyze` | Run YOLO inference on one image |
| `GET` | `/images/{id}/detections` | Get detection results |
| `GET` | `/dashboard/overview` | Stats for dashboard |

---

## Upload Flow

The upload page does the following in sequence:

1. Creates a new inspection record
2. Uploads images in **batches of 5** (to avoid large request bodies)
3. For each uploaded image, calls `/analyze` one by one
4. Shows results when all images are done

Analysis can be slow on CPU (~5–15 sec per image). This is expected — the YOLO models run on CPU on the current server.

---

## Running with Docker (optional for local dev)

```bash
# Copy and fill in env file
cp backend/.env.example backend/.env

# Build and start all services
docker compose -f docker-compose.dev.yml up --build
```

App at **http://localhost:80**

---

## Common Issues

**`Model not found` error on analysis**
→ Place `.pt` files in `backend/ml_models/` as described above.

**Port 8000 or 3000 already in use**
→ `lsof -i :8000` (Mac/Linux) or check Task Manager (Windows), kill the process.

**`ModuleNotFoundError` on backend start**
→ Make sure your virtual environment is activated (`source venv/bin/activate`).

**Frontend shows "Network Error" on all API calls**
→ Make sure the backend is running on port 8000. The frontend proxies `/api/` to `http://localhost:8000`.

**Database errors on first run**
→ The backend auto-creates tables on startup via SQLAlchemy. If you see schema errors, delete `backend/mira_intel.db` and restart.
