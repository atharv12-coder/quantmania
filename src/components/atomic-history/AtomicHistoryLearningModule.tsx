import { useState } from "react";
import { BookOpen, FlaskConical, Rotate3D } from "lucide-react";
import { ATOMIC_HISTORY_CHAPTERS } from "../../data/atomicHistoryChapters";
import { FLOP_ATOMIC_MODELS } from "../../data/flopAtomicModels";
import { ChapterLesson } from "./ChapterLesson";

type LearningTrack = "history" | "flops";

export function AtomicHistoryLearningModule() {
  const [track, setTrack] = useState<LearningTrack>("history");
  const [selectedId, setSelectedId] = useState(ATOMIC_HISTORY_CHAPTERS[0].id);
  const [isPlaying, setIsPlaying] = useState(true);
  const [triggerKey, setTriggerKey] = useState(0);
  const lessons = track === "history" ? ATOMIC_HISTORY_CHAPTERS : FLOP_ATOMIC_MODELS;
  const selectedLesson = lessons.find((lesson) => lesson.id === selectedId) ?? lessons[0];

  const selectTrack = (nextTrack: LearningTrack) => {
    setTrack(nextTrack);
    setSelectedId(
      nextTrack === "history" ? ATOMIC_HISTORY_CHAPTERS[0].id : FLOP_ATOMIC_MODELS[0].id,
    );
    setIsPlaying(true);
  };

  return (
    <section className="space-y-5">
      <header className="rounded-3xl border border-outline bg-gradient-to-br from-surface via-surface to-surface-raised p-5 shadow-lg shadow-black/10 sm:p-7">
        <div className="flex items-start gap-4">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent/10 text-accent-text">
            <Rotate3D className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wider text-accent-text uppercase">
              Learn by exploring
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              How our picture of the atom changed
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
              Start at the beginning, explore each 3D model, and see what evidence led scientists
              to the next idea. Each lesson includes a plain-language explanation, a worked formula,
              and links to original sources.
            </p>
          </div>
        </div>
      </header>

      <div
        className="flex flex-wrap gap-2 rounded-2xl border border-outline bg-surface p-2"
        role="tablist"
        aria-label="Atomic history learning sections"
      >
        <button
          type="button"
          role="tab"
          id="atomic-history-tab"
          aria-selected={track === "history"}
          aria-controls="atomic-history-content"
          onClick={() => selectTrack("history")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
            track === "history"
              ? "bg-accent text-slate-950"
              : "text-muted hover:bg-surface-raised hover:text-ink"
          }`}
        >
          <BookOpen className="h-4 w-4" />
          Atomic history · 16 chapters
        </button>
        <button
          type="button"
          role="tab"
          id="atomic-flops-tab"
          aria-selected={track === "flops"}
          aria-controls="atomic-history-content"
          onClick={() => selectTrack("flops")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
            track === "flops"
              ? "bg-accent text-slate-950"
              : "text-muted hover:bg-surface-raised hover:text-ink"
          }`}
        >
          <FlaskConical className="h-4 w-4" />
          Flop Atomic Diagrams · 6 models
        </button>
      </div>

      <div
        id="atomic-history-content"
        role="tabpanel"
        aria-labelledby={track === "history" ? "atomic-history-tab" : "atomic-flops-tab"}
        className="grid items-start gap-5 xl:grid-cols-[250px_minmax(0,1fr)]"
      >
        <nav
          aria-label={track === "history" ? "Atomic history chapters" : "Superseded atomic models"}
          className="rounded-2xl border border-outline bg-surface p-3 xl:sticky xl:top-4"
        >
          <p className="px-2 pb-2 text-xs font-semibold tracking-wider text-muted uppercase">
            {track === "history" ? "Chapter list" : "Model list"}
          </p>
          <ol className="grid max-h-[34rem] gap-1 overflow-y-auto sm:grid-cols-2 xl:grid-cols-1">
            {lessons.map((lesson, index) => {
              const isSelected = selectedLesson.id === lesson.id;
              return (
                <li key={lesson.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(lesson.id)}
                    aria-current={isSelected ? "step" : undefined}
                    className={`w-full rounded-xl px-3 py-2.5 text-left transition ${
                      isSelected
                        ? "bg-accent/10 text-accent-text ring-1 ring-accent/30"
                        : "text-muted hover:bg-surface-raised hover:text-ink"
                    }`}
                  >
                    <span className="block text-[11px] font-semibold tracking-wide uppercase">
                      {track === "history" ? `Chapter ${String(index + 1).padStart(2, "0")}` : `Model ${index + 1}`}
                    </span>
                    <span className="mt-1 block text-sm font-medium leading-5">
                      {lesson.title}
                    </span>
                    <span className="mt-1 block text-xs text-muted">{lesson.year}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <ChapterLesson
          lesson={selectedLesson}
          isPlaying={isPlaying}
          triggerKey={triggerKey}
          onTogglePlaying={() => setIsPlaying((playing) => !playing)}
          onTriggerEffect={() => {
            setIsPlaying(true);
            setTriggerKey((key) => key + 1);
          }}
        />
      </div>
    </section>
  );
}
