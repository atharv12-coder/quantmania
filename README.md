# QuantumLearn AI — Frontend (React + TypeScript + Tailwind CSS)

Phase 1 modular frontend for **QuantumLearn AI (SIH26140)**.

## Folder Structure

```text
frontend/
├── src/
│   ├── components/
│   │   ├── dashboard/
│   │   │   ├── DashboardView.tsx
│   │   │   ├── ModuleOverviewGrid.tsx
│   │   │   └── SystemHealthCard.tsx
│   │   ├── layout/
│   │   │   ├── AppShell.tsx
│   │   │   ├── Sidebar.tsx
│   │   │   └── TopHeader.tsx
│   │   └── modules/
│   │       └── ModulePlaceholderView.tsx
│   ├── config/
│   │   └── env.ts            # Public Vite env variables (no secrets)
│   ├── data/
│   │   └── modules.ts        # Default 9-module navigation catalog
│   ├── hooks/
│   │   └── useBackendHealth.ts
│   ├── services/
│   │   ├── apiClient.ts      # Typed fetch client with timeout & error handling
│   │   └── healthService.ts
│   ├── types/
│   │   ├── health.ts
│   │   └── module.ts
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── .env.example
├── .env
├── package.json
└── vite.config.ts
```

## Setup & Run

```powershell
cd frontend
npm install
npm run dev
```

Frontend runs at `http://127.0.0.1:5173` and connects to the FastAPI backend configured in `VITE_API_BASE_URL` (default: `http://127.0.0.1:8000/api/v1`).
