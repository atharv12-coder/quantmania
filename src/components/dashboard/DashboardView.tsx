import type { BackendConnectionState } from "../../hooks/useBackendHealth";
import type { LearningModule } from "../../types/module";
import type { ActiveRoute } from "../layout/Sidebar";
import { AtomicLearningLab } from "../atomic/AtomicLearningLab";
import { ModuleOverviewGrid } from "./ModuleOverviewGrid";
import { SystemHealthCard } from "./SystemHealthCard";

interface DashboardViewProps {
  connection: BackendConnectionState;
  modules: LearningModule[];
  onSelectModule: (route: ActiveRoute) => void;
}

export function DashboardView({
  connection,
  modules,
  onSelectModule,
}: DashboardViewProps) {
  return (
    <div className="space-y-8">
      <AtomicLearningLab />

      <SystemHealthCard connection={connection} />

      <ModuleOverviewGrid modules={modules} onSelectModule={onSelectModule} />
    </div>
  );
}
