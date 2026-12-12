import type { CSSProperties } from "react";
import { PERIODIC_ELEMENTS, type PeriodicElement } from "../../data/periodicElements";

interface PeriodicTableProps {
  selectedElement: PeriodicElement;
  onSelectElement: (element: PeriodicElement) => void;
}

function getGridPosition(element: PeriodicElement) {
  if (element.atomicNumber >= 58 && element.atomicNumber <= 71) {
    return { column: element.atomicNumber - 54, row: 8 };
  }

  if (element.atomicNumber >= 90 && element.atomicNumber <= 103) {
    return { column: element.atomicNumber - 86, row: 9 };
  }

  return { column: element.group, row: element.period };
}

export function PeriodicTable({ selectedElement, onSelectElement }: PeriodicTableProps) {
  return (
    <section aria-labelledby="periodic-table-title" className="rounded-2xl border border-outline bg-app/35 p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="periodic-table-title" className="text-lg font-semibold text-ink">
            Choose an element
          </h3>
          <p className="mt-1 text-sm text-muted">
            Select any element to update its atom and measurements.
          </p>
        </div>
        <p className="text-xs font-medium text-muted">118 elements · 7 periods · 18 groups</p>
      </div>

      <div className="overflow-x-auto pb-2">
        <div
          aria-label="Periodic table of the elements"
          className="grid min-w-[68rem] grid-cols-[repeat(18,minmax(0,1fr))] gap-1.5"
        >
          <div
            className="flex items-center text-xs font-semibold text-muted"
            style={{ gridColumn: "1 / span 3", gridRow: 8 } satisfies CSSProperties}
          >
            Lanthanides
          </div>
          <div
            className="flex items-center text-xs font-semibold text-muted"
            style={{ gridColumn: "1 / span 3", gridRow: 9 } satisfies CSSProperties}
          >
            Actinides
          </div>
          {PERIODIC_ELEMENTS.map((element) => {
            const { column, row } = getGridPosition(element);
            const isSelected = selectedElement.atomicNumber === element.atomicNumber;
            return (
              <button
                key={element.atomicNumber}
                type="button"
                aria-label={`${element.atomicNumber}, ${element.name}, ${element.symbol}`}
                aria-pressed={isSelected}
                onClick={() => onSelectElement(element)}
                className={`group flex min-h-[4.25rem] flex-col items-center justify-center rounded-lg border px-1 py-1 text-center transition-colors ${
                  isSelected
                    ? "border-accent bg-accent/15 ring-1 ring-accent/50"
                    : "border-outline bg-surface hover:border-accent/70 hover:bg-surface-raised"
                }`}
                style={{ gridColumn: column, gridRow: row } satisfies CSSProperties}
              >
                <span className="w-full text-[9px] leading-none text-muted">
                  {element.atomicNumber}
                </span>
                <span className="mt-1 text-sm font-bold leading-none text-ink">
                  {element.symbol}
                </span>
                <span className="mt-1 w-full truncate text-[9px] leading-none text-muted">
                  {element.name}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">
        Element facts reference{" "}
        <a
          href="https://github.com/Bowserinator/Periodic-Table-JSON"
          target="_blank"
          rel="noreferrer"
          className="font-medium text-accent-text underline decoration-accent/40 underline-offset-2"
        >
          Periodic-Table-JSON
        </a>
        . Some physical measurements are unavailable and are shown as —.
      </p>
    </section>
  );
}
