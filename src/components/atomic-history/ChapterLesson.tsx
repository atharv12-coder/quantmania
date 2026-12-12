import { ExternalLink, Pause, Play, Sparkles } from "lucide-react";
import type { AtomicHistoryLesson } from "../../data/atomicHistoryChapters";
import { AtomicHistoryScene } from "./AtomicHistoryScene";

interface ChapterLessonProps {
  lesson: AtomicHistoryLesson;
  isPlaying: boolean;
  triggerKey: number;
  onTogglePlaying: () => void;
  onTriggerEffect: () => void;
}

function LessonNote({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-outline bg-surface p-4 sm:p-5">
      <h4 className="text-sm font-semibold text-ink">{title}</h4>
      <p className="mt-2 text-sm leading-6 text-muted">{children}</p>
    </section>
  );
}

export function ChapterLesson({
  lesson,
  isPlaying,
  triggerKey,
  onTogglePlaying,
  onTriggerEffect,
}: ChapterLessonProps) {
  return (
    <article className="min-w-0 space-y-5">
      <header className="rounded-2xl border border-outline bg-surface p-5 sm:p-6">
        <p className="text-xs font-semibold tracking-wider text-accent-text uppercase">
          {lesson.year} · {lesson.scientists}
        </p>
        <h2 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          {lesson.title}
        </h2>
        <p className="mt-2 text-sm font-medium text-secondary-text">{lesson.model}</p>
        <p className="mt-4 max-w-3xl text-sm leading-7 text-muted">{lesson.idea}</p>
      </header>

      <section className="rounded-2xl border border-outline bg-surface p-3 sm:p-4">
        <AtomicHistoryScene
          key={lesson.id}
          kind={lesson.scene}
          isPlaying={isPlaying}
          triggerKey={triggerKey}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-1">
          <p className="text-xs text-muted">Explore the model in 3D</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onTogglePlaying}
              className="inline-flex items-center gap-2 rounded-lg border border-outline bg-surface-raised px-3 py-2 text-sm font-medium text-ink transition hover:border-accent/40"
              aria-label={isPlaying ? "Pause 3D animation" : "Play 3D animation"}
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {isPlaying ? "Pause" : "Play"}
            </button>
            <button
              type="button"
              onClick={onTriggerEffect}
              className="inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-slate-950 transition hover:brightness-110"
            >
              <Sparkles className="h-4 w-4" />
              Trigger effect
            </button>
          </div>
        </div>
      </section>

      <div className="grid gap-3 md:grid-cols-2">
        <LessonNote title="What scientists observed">{lesson.evidence}</LessonNote>
        <LessonNote title="What this model improved">{lesson.upgrade}</LessonNote>
        <LessonNote title="Why scientists needed a next model">{lesson.limitation}</LessonNote>
        <section className="rounded-2xl border border-accent-secondary/25 bg-accent-secondary/5 p-4 sm:p-5">
          <h4 className="text-sm font-semibold text-secondary-text">{lesson.formula.name}</h4>
          <p className="mt-2 overflow-x-auto rounded-lg bg-app/70 px-3 py-2 font-mono text-sm text-ink">
            {lesson.formula.equation}
          </p>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-muted">
            {lesson.formula.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      </div>

      <section className="rounded-2xl border border-outline bg-surface p-4 sm:p-5">
        <h3 className="text-base font-semibold text-ink">Original source and further reading</h3>
        <p className="mt-1 text-sm leading-6 text-muted">
          Source links open the publisher record or a scholarly catalog search. Some older papers
          may require library access.
        </p>
        <ul className="mt-4 space-y-3">
          {lesson.sources.map((source) => (
            <li
              key={`${source.title}-${source.year}`}
              className="flex flex-col gap-2 rounded-xl border border-outline bg-app/40 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="text-sm font-medium text-ink">{source.title}</p>
                <p className="mt-1 text-xs text-muted">
                  {source.year} · {source.journal}
                </p>
                {source.note ? <p className="mt-1 text-xs leading-5 text-muted">{source.note}</p> : null}
              </div>
              <a
                href={source.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-accent-text hover:underline"
              >
                Open source <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}
