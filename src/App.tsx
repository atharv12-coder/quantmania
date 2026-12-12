import { useRef, useState } from "react";
import { DashboardView } from "./components/dashboard/DashboardView";
import { AppShell } from "./components/layout/AppShell";
import {
  FissionLogicModule,
  type FissionPinchGestureUpdate,
} from "./components/hand-tracking/FissionLogicModule";
import { HandTrackingHud } from "./components/hand-tracking/HandTrackingHud";
import type { ActiveRoute } from "./components/layout/Sidebar";
import { ModulePlaceholderView } from "./components/modules/ModulePlaceholderView";
import { useBackendHealth } from "./hooks/useBackendHealth";

function HandTrackingFissionExperience() {
  const fissionGestureRef = useRef<FissionPinchGestureUpdate | null>(null);

  return (
    <>
      <FissionLogicModule pinchGestureRef={fissionGestureRef} />
      <HandTrackingHud
        onFissionGestureUpdate={(update) => {
          fissionGestureRef.current = update;
        }}
      />
    </>
  );
}

export function App() {
  const [activeRoute, setActiveRoute] = useState<ActiveRoute>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const connection = useBackendHealth();

  const activeModule =
    activeRoute === "dashboard"
      ? undefined
      : connection.modules.find((mod) => mod.id === activeRoute);

  const headerTitle = activeModule ? activeModule.title : "Platform Dashboard";
  const headerSubtitle = activeModule
    ? `Module ${String(activeModule.order).padStart(2, "0")} • ${activeModule.category} • ${activeModule.target_phase}`
    : "QuantumLearn AI • Phase 1 Architecture & Health Telemetry";

  return (
    <AppShell
      modules={connection.modules}
      activeRoute={activeRoute}
      onSelectRoute={setActiveRoute}
      mobileOpen={mobileMenuOpen}
      onOpenMobile={() => setMobileMenuOpen(true)}
      onCloseMobile={() => setMobileMenuOpen(false)}
      headerTitle={headerTitle}
      headerSubtitle={headerSubtitle}
      connection={connection}
    >
      <>
        {activeModule ? (
          <ModulePlaceholderView
            module={activeModule}
            onBackToDashboard={() => setActiveRoute("dashboard")}
          />
        ) : (
          <DashboardView
            connection={connection}
            modules={connection.modules}
            onSelectModule={setActiveRoute}
          />
        )}
        {activeRoute !== "ai-quantum-tutor" && <HandTrackingFissionExperience />}
      </>
    </AppShell>
  );
}

export default App;
