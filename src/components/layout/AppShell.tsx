import type { ReactNode } from "react";
import type { BackendConnectionState } from "../../hooks/useBackendHealth";
import { useColorTheme } from "../../hooks/useColorTheme";
import type { LearningModule } from "../../types/module";
import { Sidebar, type ActiveRoute } from "./Sidebar";
import { TopHeader } from "./TopHeader";

interface AppShellProps {
  modules: LearningModule[];
  activeRoute: ActiveRoute;
  onSelectRoute: (route: ActiveRoute) => void;
  mobileOpen: boolean;
  onOpenMobile: () => void;
  onCloseMobile: () => void;
  headerTitle: string;
  headerSubtitle: string;
  connection: BackendConnectionState;
  children: ReactNode;
}

export function AppShell({
  modules,
  activeRoute,
  onSelectRoute,
  mobileOpen,
  onOpenMobile,
  onCloseMobile,
  headerTitle,
  headerSubtitle,
  connection,
  children,
}: AppShellProps) {
  const { theme, toggleTheme } = useColorTheme();

  return (
    <div className="flex min-h-screen bg-app text-ink">
      <Sidebar
        modules={modules}
        activeRoute={activeRoute}
        onSelectRoute={onSelectRoute}
        mobileOpen={mobileOpen}
        onCloseMobile={onCloseMobile}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopHeader
          title={headerTitle}
          subtitle={headerSubtitle}
          connection={connection}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenMobileMenu={onOpenMobile}
        />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-7 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
