import { CheckCircle2, Menu, Moon, RefreshCw, Sun, WifiOff } from "lucide-react";
import type { BackendConnectionState } from "../../hooks/useBackendHealth";
import type { ColorTheme } from "../../hooks/useColorTheme";

interface TopHeaderProps {
  title: string;
  subtitle: string;
  connection: BackendConnectionState;
  theme: ColorTheme;
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
}

export function TopHeader({
  title,
  subtitle,
  connection,
  theme,
  onToggleTheme,
  onOpenMobileMenu,
}: TopHeaderProps) {
  const isChecking = connection.status === "checking";
  const isConnected = connection.status === "connected";

  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-4 border-b border-outline bg-app/90 px-4 py-4 backdrop-blur-md sm:px-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-lg border border-outline bg-surface p-2 text-muted transition hover:bg-surface-raised lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-base font-semibold text-ink sm:text-lg">{title}</h1>
          <p className="mt-0.5 text-xs text-muted">{subtitle}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <div
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium ring-1 ${
            isConnected
              ? "bg-accent/10 text-accent-text ring-accent/30"
              : isChecking
                ? "bg-accent-secondary/10 text-secondary-text ring-accent-secondary/30"
                : "bg-danger/10 text-danger ring-danger/30"
          }`}
        >
          {isConnected ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : isChecking ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <WifiOff className="h-3.5 w-3.5" />
          )}
          <span>
            {isConnected
              ? `Service online${connection.latencyMs !== null ? ` (${connection.latencyMs} ms)` : ""}`
              : isChecking
                ? "Checking connection..."
                : "Service offline"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void connection.refresh()}
          disabled={isChecking}
          className="inline-flex items-center gap-1.5 rounded-lg border border-outline bg-surface px-3 py-2 text-xs font-semibold text-ink transition hover:border-accent/50 hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? "animate-spin" : ""}`} />
          <span>Retry connection</span>
        </button>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          aria-pressed={theme === "light"}
          className="inline-flex items-center gap-2 rounded-lg border border-outline bg-surface px-3 py-2 text-xs font-semibold text-ink transition hover:border-accent/50 hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2 focus-visible:ring-offset-app"
        >
          {theme === "dark" ? (
            <Sun className="h-4 w-4 text-accent-text" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4 text-accent-text" aria-hidden="true" />
          )}
          <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
        </button>
      </div>
    </header>
  );
}
