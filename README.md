# QuantumLearn AI

QuantumLearn AI is an interactive quantum education and 3D visualization platform built for SIH26140. It combines React, TypeScript, Three.js, MediaPipe, FastAPI, computer vision, and local AI tools to create an immersive learning experience.

## Features

- Complete 118-element periodic table
- Interactive atomic and molecular 3D scenes
- Universal element and custom object combinations
- Live camera and MediaPipe hand-tracking holograms
- Pinch, grab, drag, rotate and fist-gesture interaction
- 3D object hierarchy, properties, linking and deletion
- H₂, O₂ and H₂O molecular presets
- GLB/GLTF model loading and scene fitting
- Image upload and textured single-image 3D reconstruction
- Local object detection, depth estimation and sparse reconstruction
- Undo, redo, save and load
- Gemini-backed AI quantum tutor
- Responsive React and Tailwind interface

## Technology

- React 19
- TypeScript
- Vite
- Tailwind CSS
- Three.js
- MediaPipe Tasks Vision
- TensorFlow.js
- FastAPI
- Uvicorn
- OpenCV
- MiDaS / local depth estimation
- YOLO and CLIP-based object analysis

## Setup

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

The frontend runs at `http://127.0.0.1:5173`.

### Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### Hologram and Scanner Service

```powershell
cd quantum_hologram_lab
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn scanner_api:app --host 127.0.0.1 --port 8051
```

## Environment

Create local environment files from the provided `.env.example` files. Never commit real API keys or credentials.

Optional image-to-3D provider configuration:

```dotenv
IMAGE3D_PROVIDER=http
IMAGE3D_API_URL=https://your-provider.example/generate
IMAGE3D_API_KEY=your-provider-key
```

When no external provider is configured, the scanner generates a local textured depth-shell GLB. Hidden surfaces are estimated and should not be presented as physically measured.
