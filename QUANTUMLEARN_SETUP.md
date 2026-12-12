# QuantumLearn AI (SIH26140) — Phase 1 Foundation Setup & Architecture Decisions

**Title:** AI-Based Interactive Quantum Algorithm Learning Platform (SIH26140)

## Workspace Layout Note

The active workspace (`c:\Project\Crypto\Frontend`) contained existing CryptoTrace files. Per user confirmation, the QuantumLearn AI foundation is organized into two isolated top-level directories alongside existing files without modifying any CryptoTrace assets:

- `backend/` — Python + FastAPI service layer
- `frontend/` — React + TypeScript + Tailwind CSS + Vite client application

## Key Architecture & Setup Decisions

1. **Isolated Python Environment (`backend/.venv`)**: Prevents dependency conflicts with global Python packages and cleanly isolates FastAPI (`0.165.0`), Uvicorn (`0.54.0`), Pydantic Settings (`2.16.3`), HTTPX (`0.29.0`), and Pytest (`9.2.0`).
2. **Prefixed Backend Environment Variables (`QUANTUMLEARN_*`)**: During setup verification, Windows host environment variables such as `DEBUG=release` conflicted with generic `DEBUG` settings parsing. Using `env_prefix="QUANTUMLEARN_"` in `app/core/config.py` guarantees deterministic environment loading across machines.
3. **Strict Frontend/Backend Separation & Secret Safety**:
   - Frontend `.env` contains only public `VITE_*` configuration (`VITE_API_BASE_URL`, `VITE_API_PROXY_TARGET`, `VITE_API_TIMEOUT_MS`).
   - Database credentials (`QUANTUMLEARN_DATABASE_URL`) and LLM API keys (`QUANTUMLEARN_LLM_API_KEY`) live exclusively in `backend/.env` and are never returned in API responses or bundled into frontend assets.
4. **Honest Health Telemetry (`GET /api/v1/health`)**: Performs real runtime inspection via `importlib.metadata` and config booleans (`FastAPI`, `Qiskit`, `Qiskit Aer`, `PostgreSQL`, `LLM AI Engine`) without returning fabricated simulation results.
5. **Nine-Module Navigation Architecture**: All nine proposed SIH26140 modules are registered in both `backend/app/services/module_catalog.py` (`GET /api/v1/modules`) and `frontend/src/data/modules.ts` with structured Phase 1 inspection views ready for Phase 2+ implementation.

## Quick Start Commands (Windows PowerShell)

### 1. Start Backend (`http://127.0.0.1:8000`)

```powershell
cd backend
.\.venv\Scripts\python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 2. Start Frontend (`http://127.0.0.1:5173`)

```powershell
cd frontend
npm run dev
```

### 3. Start the Local AI Object Scanner (`http://127.0.0.1:8051`)

Use the isolated computer-vision environment and the local YOLO/CLIP weights:

```powershell
cd quantum_hologram_lab
.\.venv\Scripts\python.exe -m uvicorn scanner_api:app --host 127.0.0.1 --port 8051
```

The scanner service binds only to localhost. Camera frames are processed locally
with OpenCV, YOLO, and CLIP; they are not sent to the Gemini API or another
external service. The frontend proxies `/scanner-api` to port 8051 by default.
Set `VITE_SCANNER_API_TARGET` in the frontend environment only if the local
scanner service uses a different address.

The scanner requires these existing files:

- `quantum_hologram_lab/models/yolov8n.pt`
- `quantum_hologram_lab/models/yolov8s-world.pt`
- `quantum_hologram_lab/weights/clip/ViT-B-32.pt`

Keep the scanner process running while using Scanning Mode.

Scanning Mode shows the detector label and bounding box before CLIP analysis
finishes, then updates the right-side report as material, appearance, shape,
and visible-condition predictions arrive. Its FPS and inference figures are
measured live on the current device. Hold a closed fist in view for about
0.9 seconds to lock the selected YOLO object; MediaPipe handedness confidence
and temporal stability are checked before the lock is applied. A visible
object-lock button is also available. Hold an open palm to release the lock.
Pinch and pointer controls affect only the separate hologram proxy and never
lock the YOLO object. The approximate single-view proxy is not a reconstruction;
physical dimensions and solid/liquid/gas state cannot be verified from an
uncalibrated RGB camera.

For multi-angle capture, lock one detected object with a closed fist or the
object-lock button, then start a 360° session. Each of the ten angle buttons
captures its own current camera frame; rotate the same object to match the
selected direction because the camera has no pose sensor. The frame is cropped
from the live YOLO box, validated for decoding, size, and blur, then saved
before the captured count changes. The active project already contains
`quantum_hologram_lab/ObjectScanner/scan_data/` with legacy scan sessions, so
that existing data root is retained rather than creating a duplicate
`scanning object` root. New sessions are stored as
`ObjectScanner/scan_data/<object_class>/scan_001/`; prior flat sessions remain
untouched. Each session's `metadata.json` records captured and missing views,
file paths, capture failures, YOLO confidence, timestamps, and reconstruction
status. Retaking an angle replaces only that angle in the current session.
The panel shows previews of successfully saved views and a compact 3D preview
after reconstruction.

Capture front, right, back, left, and top or bottom, plus at least one other
view. Reconstruction checks local image-embedding similarity and triangulates
SIFT correspondences using the selected viewing angles. When enough features
match, it saves the actual sparse colored point cloud as
`reconstructed_model.ply` and opens it in the interactive hologram viewer.
Camera pose is not calibrated, detector-box crops can retain background, and
the system does not create a watertight mesh or infer hidden surfaces. Plain,
transparent, reflective, blurry, or inconsistently lit objects may not
reconstruct. The independent viewer supports mouse/touch rotation and zoom,
pinch-drag rotation, open-palm pause, fist resume, reset, auto-rotation, and
PLY point-cloud export. This is a sparse point cloud, not a complete GLB mesh
or exact 360° reconstruction.

### 4. Run Verification Checks

```powershell
# Backend tests
cd backend
.\.venv\Scripts\python -m pytest -v

# Frontend type-check & production build
cd frontend
npm run typecheck
npm run build

# Local scanner tests
cd ..\quantum_hologram_lab
.\.venv\Scripts\python.exe -m unittest test_multiview_reconstruction.py test_scan_storage.py test_hud_events.py
```
