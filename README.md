# QuantumLearn AI — Backend (FastAPI)

Phase 1 modular FastAPI backend for **QuantumLearn AI (SIH26140)**.

## Folder Structure

```text
backend/
├── app/
│   ├── api/
│   │   ├── router.py          # Aggregates v1 API routes
│   │   └── routes/
│   │       ├── health.py      # GET /api/v1/health
│   │       └── modules.py     # GET /api/v1/modules & /api/v1/modules/{id}
│   ├── core/
│   │   ├── config.py          # Typed Pydantic environment settings
│   │   └── logging_config.py  # Structured console logging
│   ├── schemas/
│   │   ├── health.py          # Health response schemas
│   │   └── module.py          # Module catalog schemas
│   ├── services/
│   │   ├── health_service.py  # Real runtime dependency probes
│   │   └── module_catalog.py  # Registry of the 9 proposed modules
│   └── main.py                # FastAPI app factory, CORS, error handlers
├── tests/
│   └── test_health.py         # Pytest suite for health, modules, CORS, validation
├── .env.example
├── .env
└── requirements.txt
```

## Setup & Run (Windows PowerShell)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

## Run Tests

```powershell
cd backend
.\.venv\Scripts\python -m pytest -v
```

## Google Gemini AI Tutor

The backend exposes `POST /api/v1/tutor/ask`. Configure Gemini locally in
`backend/.env` (do not commit or share the key):

```dotenv
QUANTUMLEARN_LLM_PROVIDER=google_gemini
QUANTUMLEARN_LLM_MODEL=gemini-3.5-flash
QUANTUMLEARN_LLM_API_KEY=your-new-key
```

Restart the backend after changing `.env`, then send JSON such as
`{"question":"Explain nuclear fission."}` to the endpoint. The API key remains
on the backend and is sent to Google in an HTTP header, never to the frontend.
The key is not returned in API responses or written to application logs.
