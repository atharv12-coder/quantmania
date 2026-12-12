import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { ArrowLeft, Camera, CameraOff, RotateCcw } from "lucide-react";
import { PERIODIC_ELEMENTS, type PeriodicElement } from "../../data/periodicElements";
import { CameraHandTracker } from "./CameraHandTracker";
import { MolecularPeriodicTable } from "./MolecularPeriodicTable";
import type { HandPosition, MolecularPreset } from "./molecularTypes";

const MolecularScene = lazy(() =>
  import("./MolecularScene").then((module) => ({ default: module.MolecularScene })),
);

interface MolecularLabExperienceProps {
  onBackToDashboard: () => void;
}

export function MolecularLabExperience({
  onBackToDashboard,
}: MolecularLabExperienceProps) {
  const [preset, setPreset] = useState<MolecularPreset>("H2O");
  const [selectedAtomId, setSelectedAtomId] = useState<string | null>("o-1");
  const [selectedElement, setSelectedElement] = useState<PeriodicElement>(
    PERIODIC_ELEMENTS.find((element) => element.atomicNumber === 8) ?? PERIODIC_ELEMENTS[0],
  );
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [handPosition, setHandPosition] = useState<HandPosition | null>(null);
  const [isPinching, setIsPinching] = useState(false);

  const handleHandUpdate = useCallback((hand: HandPosition | null, pinching: boolean) => {
    setHandPosition(hand);
    setIsPinching(pinching);
  }, []);

  const handleMoveAtom = useCallback((_atomId: string, _position: [number, number, number]) => {
    // Atom state is maintained by the Three.js scene during this interaction.
  }, []);

  const presetLabel = useMemo(() => {
    if (preset === "H2") return "Hydrogen molecule";
    if (preset === "O2") return "Oxygen molecule";
    return "Water molecule";
  }, [preset]);

  const changePreset = (nextPreset: MolecularPreset) => {
    setPreset(nextPreset);
    setSelectedAtomId(nextPreset === "H2" ? "h-1" : "o-1");
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBackToDashboard}
        className="inline-flex items-center gap-2 rounded-lg border border-outline bg-surface px-3 py-2 text-sm font-medium text-muted transition hover:border-accent/40 hover:bg-surface-raised hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Dashboard
      </button>

      <section className="rounded-3xl border border-outline bg-surface p-4 shadow-xl shadow-black/10 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wider text-accent-text uppercase">
              Molecular interaction lab
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-ink">
              {presetLabel}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
              Explore atoms and molecular bonds with touch, mouse, or a locally processed hand pinching gesture.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCameraEnabled((enabled) => !enabled)}
            className="inline-flex items-center gap-2 rounded-xl border border-outline bg-app/50 px-3 py-2 text-sm font-semibold text-ink"
          >
            {cameraEnabled ? (
              <>
                <CameraOff className="h-4 w-4" /> Stop camera
              </>
            ) : (
              <>
                <Camera className="h-4 w-4" /> Start camera
              </>
            )}
          </button>
        </div>

        <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_21rem]">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {(["H2", "O2", "H2O"] as MolecularPreset[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={preset === item}
                  onClick={() => changePreset(item)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                    preset === item
                      ? "border-accent/50 bg-accent/10 text-accent-text"
                      : "border-outline bg-app/40 text-muted"
                  }`}
                >
                  {item === "H2" ? "H₂" : item === "O2" ? "O₂" : "H₂O"}
                </button>
              ))}
              <button
                type="button"
                onClick={() => changePreset(preset)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-outline px-3 py-2 text-xs font-semibold text-muted"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            </div>

            <Suspense
              fallback={
                <div className="flex h-[22rem] items-center justify-center rounded-2xl border border-outline bg-app/60 text-sm text-muted sm:h-[28rem]">
                  Preparing the molecular scene…
                </div>
              }
            >
              <MolecularScene
                preset={preset}
                handPosition={handPosition}
                isPinching={isPinching}
                selectedAtomId={selectedAtomId}
                onSelectAtom={setSelectedAtomId}
                onMoveAtom={handleMoveAtom}
              />
            </Suspense>
          </div>

          <div className="space-y-4">
            <CameraHandTracker enabled={cameraEnabled} onHandUpdate={handleHandUpdate} />
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-outline bg-app/40 p-3">
                <p className="text-xs text-muted">Hand status</p>
                <p className="mt-1 text-sm font-semibold text-ink">
                  {!cameraEnabled ? "Stopped" : handPosition ? "Tracking" : "Searching"}
                </p>
              </div>
              <div className="rounded-xl border border-outline bg-app/40 p-3">
                <p className="text-xs text-muted">Gesture</p>
                <p className="mt-1 text-sm font-semibold text-ink">
                  {isPinching ? "Pinching" : "Release"}
                </p>
              </div>
            </div>
            {selectedAtomId && (
              <div className="rounded-xl border border-outline bg-app/40 p-3">
                <p className="text-xs text-muted">Selected atom</p>
                <p className="mt-1 text-sm font-semibold text-accent-text">
                  {selectedAtomId.startsWith("o") ? "Oxygen" : "Hydrogen"}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="mt-5">
          <MolecularPeriodicTable
            selectedElement={selectedElement}
            onSelectElement={(element) => {
              setSelectedElement(element);
              if (element.atomicNumber === 1) changePreset("H2");
              if (element.atomicNumber === 8) changePreset("O2");
            }}
            handPosition={handPosition}
            isPinching={isPinching}
          />
        </div>
      </section>
    </div>
  );
}
