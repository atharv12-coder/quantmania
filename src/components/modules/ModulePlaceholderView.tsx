import { lazy, Suspense } from "react";
import { ArrowLeft, CheckCircle2, Info } from "lucide-react";
import type { LearningModule } from "../../types/module";
import { AiQuantumTutor } from "../ai-tutor/AiQuantumTutor";

const AtomicHistoryLearningModule = lazy(() =>
  import("../atomic-history/AtomicHistoryLearningModule").then((module) => ({
    default: module.AtomicHistoryLearningModule,
  })),
);
const MolecularLabExperience = lazy(() =>
  import("../molecular-lab/MolecularLabExperience").then((module) => ({
    default: module.MolecularLabExperience,
  })),
);

interface ModulePlaceholderViewProps {
  module: LearningModule;
  onBackToDashboard: () => void;
}

export function ModulePlaceholderView({
  module,
  onBackToDashboard,
}: ModulePlaceholderViewProps) {
  if (module.id === "quantum-foundations") {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={onBackToDashboard}
          className="inline-flex items-center gap-2 rounded-lg border border-outline bg-surface px-3 py-2 text-sm font-medium text-muted transition hover:border-accent/40 hover:bg-surface-raised hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Dashboard</span>
        </button>
        <Suspense
          fallback={
            <div className="rounded-2xl border border-outline bg-surface p-6 text-sm text-muted">
              Loading the interactive lessons…
            </div>
          }
        >
          <AtomicHistoryLearningModule />
        </Suspense>
      </div>
    );
  }

  if (module.id === "ai-quantum-tutor") {
    return <AiQuantumTutor onBackToDashboard={onBackToDashboard} />;
  }

  if (module.id === "molecular-lab") {
    return (
      <Suspense
        fallback={
          <div className="rounded-2xl border border-outline bg-surface p-6 text-sm text-muted">
            Loading the molecular lab…
          </div>
        }
      >
        <MolecularLabExperience onBackToDashboard={onBackToDashboard} />
      </Suspense>
    );
  }

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBackToDashboard}
        className="inline-flex items-center gap-2 rounded-lg border border-outline bg-surface px-3 py-2 text-sm font-medium text-muted transition hover:border-accent/40 hover:bg-surface-raised hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Dashboard</span>
      </button>

      <section className="rounded-3xl border border-outline bg-surface p-5 shadow-lg shadow-black/10 sm:p-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="rounded-full bg-accent/10 px-3 py-1 text-xs font-semibold text-accent-text ring-1 ring-accent/25">
            Module {String(module.order).padStart(2, "0")} of 09
          </span>
          <span className="rounded-full bg-surface-raised px-3 py-1 text-xs font-medium text-muted">
            {module.category}
          </span>
          <span className="rounded-full bg-accent-secondary/10 px-3 py-1 text-xs font-medium text-secondary-text ring-1 ring-accent-secondary/25">
            Planned for {module.target_phase}
          </span>
        </div>

        <p className="mt-6 text-xs font-semibold tracking-wider text-accent-text uppercase">
          Module overview
        </p>
        <h2 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          {module.title}
        </h2>
        <p className="mt-3 max-w-3xl text-base leading-7 text-muted">
          {module.summary}
        </p>

        <div className="mt-7 rounded-2xl border border-accent-secondary/25 bg-accent-secondary/5 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-secondary-text" />
            <div className="text-sm leading-relaxed text-muted">
              <p className="font-semibold text-secondary-text">
                This lesson is planned, not interactive yet
              </p>
              <p className="mt-1.5">
                For now, use this overview to see what you will learn. Lessons and activities are
                planned for {module.target_phase}; no simulations or saved results are available here yet.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8">
          <h3 className="text-base font-semibold text-ink">
            What you’ll learn
          </h3>
          <p className="mt-1 text-sm text-muted">
            These are the activities planned for this module.
          </p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-3">
            {module.planned_capabilities.map((capability) => (
              <li
                key={capability}
                className="flex items-start gap-2.5 rounded-2xl border border-outline bg-app/50 p-4 text-sm leading-relaxed text-muted"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" />
                <span>{capability}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
