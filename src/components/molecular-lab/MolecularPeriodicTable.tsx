import { PERIODIC_ELEMENTS, type PeriodicElement } from "../../data/periodicElements";
import { useEffect, useRef } from "react";
import type { HandPosition } from "./molecularTypes";

interface MolecularPeriodicTableProps {
  selectedElement: PeriodicElement;
  onSelectElement: (element: PeriodicElement) => void;
  handPosition: HandPosition | null;
  isPinching: boolean;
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

export function MolecularPeriodicTable({
  selectedElement,
  onSelectElement,
  handPosition,
  isPinching,
}: MolecularPeriodicTableProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lastSelectionRef = useRef<number | null>(null);

  useEffect(() => {
    if (!handPosition || !isPinching) {
      lastSelectionRef.current = null;
      return;
    }
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const x = rect.left + handPosition.x * rect.width;
    const y = rect.top + handPosition.y * rect.height;
    const target = document.elementFromPoint(x, y);
    const button = target?.closest<HTMLButtonElement>("button[data-element-number]");
    if (!button) return;
    const atomicNumber = Number(button.dataset.elementNumber);
    if (!Number.isFinite(atomicNumber) || atomicNumber === lastSelectionRef.current) return;
    const element = PERIODIC_ELEMENTS.find((item) => item.atomicNumber === atomicNumber);
    if (element) {
      lastSelectionRef.current = atomicNumber;
      onSelectElement(element);
    }
  }, [handPosition, isPinching, onSelectElement]);

  return (
    <section className="rounded-2xl border border-outline bg-app/35 p-3">
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-ink">Periodic table</h3>
        <p className="mt-1 text-xs text-muted">Select H or O to form a molecular preset.</p>
      </div>
      <div className="overflow-x-auto pb-2">
        <div
          ref={containerRef}
          aria-label="Periodic table"
          className="grid min-w-[68rem] grid-cols-[repeat(18,minmax(0,1fr))] gap-1"
        >
          {PERIODIC_ELEMENTS.map((element) => {
            const position = getGridPosition(element);
            const selected = selectedElement.atomicNumber === element.atomicNumber;
            return (
              <button
                key={element.atomicNumber}
                type="button"
                data-element-number={element.atomicNumber}
                aria-pressed={selected}
                aria-label={`${element.name}, ${element.symbol}`}
                onClick={() => onSelectElement(element)}
                className={`flex min-h-[3.8rem] flex-col items-center justify-center rounded-md border px-1 text-center ${
                  selected
                    ? "border-accent bg-accent/15 ring-1 ring-accent/50"
                    : "border-outline bg-surface hover:border-accent/60"
                }`}
                style={{ gridColumn: position.column, gridRow: position.row }}
              >
                <span className="text-[8px] text-muted">{element.atomicNumber}</span>
                <span className="text-sm font-bold text-ink">{element.symbol}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
