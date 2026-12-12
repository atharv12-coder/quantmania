import { Atom, Expand, Pause, Play, RotateCcw, Sparkles, ZoomIn, ZoomOut } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { PERIODIC_ELEMENTS, type PeriodicElement } from "../../data/periodicElements";
import { PeriodicTable } from "./PeriodicTable";
import type { AtomLayers } from "./AtomScene";

const AtomScene = lazy(() => import("./AtomScene").then((module) => ({ default: module.AtomScene })));
const EnergyDensityChart = lazy(() =>
  import("./EnergyDensityChart").then((module) => ({ default: module.EnergyDensityChart })),
);

const SHELL_COLORS = [
  { name: "Quantum Cyan", color: "#22D3EE" },
  { name: "Nebula Violet", color: "#A855F7" },
  { name: "Golden Plasma", color: "#FACC15" },
  { name: "Emerald Shield", color: "#34D399" },
] as const;

const SHELL_LABELS = ["K", "L", "M", "N", "O", "P", "Q"];
const DEFAULT_ZOOM = 110;

const INITIAL_LAYERS: AtomLayers = {
  outerShell: true,
  orbits: true,
  aura: true,
  spin: true,
};

function createExcitedShells(shells: number[]) {
  const nextShells = Array.from({ length: 7 }, (_, index) => shells[index] ?? 0);
  let source = -1;

  for (let index = 6; index >= 0; index -= 1) {
    if (nextShells[index] > 0) {
      source = index;
      break;
    }
  }

  if (source === 6) {
    source = -1;
    for (let index = 5; index >= 0; index -= 1) {
      if (nextShells[index] > 0) {
        source = index;
        break;
      }
    }
  }

  if (source >= 0 && source < 6) {
    nextShells[source] -= 1;
    nextShells[source + 1] += 1;
  }

  return nextShells;
}

function formatDensity(value: number) {
  return new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 }).format(value);
}

function formatShellConfiguration(shells: number[]) {
  return shells
    .map((count, index) => (count > 0 ? `${SHELL_LABELS[index]}${count}` : null))
    .filter((shell): shell is string => shell !== null)
    .join(" · ");
}

function ParticleStat({
  label,
  value,
  unit,
  detail,
  colorClass,
  density,
}: {
  label: string;
  value: string;
  unit?: string;
  detail: string;
  colorClass: string;
  density?: number | null;
}) {
  const densityWidth =
    density === undefined || density === null
      ? "0%"
      : `${Math.max(3, Math.min(100, (density / 22.59) * 100))}%`;

  return (
    <article className="min-w-0 rounded-xl border border-outline bg-surface p-3.5">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className={`mt-2 text-2xl font-bold tracking-tight ${colorClass}`}>
        {value}
        {unit && <span className="ml-1 text-xs font-semibold">{unit}</span>}
      </p>
      {density !== undefined && (
        density === null ? (
          <p className="mt-2 text-[11px] text-muted">No published density value</p>
        ) : (
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-app"
            role="progressbar"
            aria-label="Relative density"
            aria-valuemin={0}
            aria-valuemax={22.59}
            aria-valuenow={density}
          >
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-300"
              style={{ width: densityWidth }}
            />
          </div>
        )
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-muted">{detail}</p>
    </article>
  );
}

function LayerToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={checked}
      onClick={onChange}
      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
        checked
          ? "border-accent/50 bg-accent/10 text-accent-text"
          : "border-outline bg-surface text-muted hover:text-ink"
      }`}
    >
      {label}
    </button>
  );
}

export function AtomicLearningLab() {
  const [selectedElement, setSelectedElement] = useState<PeriodicElement>(PERIODIC_ELEMENTS[5]);
  const [excitedShells, setExcitedShells] = useState<number[] | null>(null);
  const [quantumJumpKey, setQuantumJumpKey] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [spinSpeed, setSpinSpeed] = useState(0.8);
  const [expandNucleus, setExpandNucleus] = useState(false);
  const [shellColor, setShellColor] = useState<string>(SHELL_COLORS[0].color);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [layers, setLayers] = useState<AtomLayers>(INITIAL_LAYERS);

  const activeShells = excitedShells ?? selectedElement.electronShells;
  const referenceMassNumber = Math.round(selectedElement.atomicMass);
  const neutronCount = Math.max(0, referenceMassNumber - selectedElement.atomicNumber);
  const category = selectedElement.category.replace(/,.*$/, "");

  const handleSelectElement = (element: PeriodicElement) => {
    setSelectedElement(element);
    setExcitedShells(null);
  };

  const handleQuantumJump = () => {
    setExcitedShells((currentShells) =>
      createExcitedShells(currentShells ?? selectedElement.electronShells),
    );
    setQuantumJumpKey((currentKey) => currentKey + 1);
  };

  const changeZoom = (change: number) => {
    setZoom((currentZoom) => Math.max(50, Math.min(170, currentZoom + change)));
  };

  const toggleLayer = (layer: keyof AtomLayers) => {
    setLayers((currentLayers) => ({ ...currentLayers, [layer]: !currentLayers[layer] }));
  };

  return (
    <section className="relative overflow-hidden rounded-3xl border border-outline bg-gradient-to-br from-surface via-surface to-surface-raised p-4 shadow-xl shadow-black/10 sm:p-7">
      <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-accent/10 blur-3xl" />
      <div className="relative">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-accent-secondary/10 px-3 py-1.5 text-xs font-semibold text-secondary-text ring-1 ring-accent-secondary/25">
              <Atom className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Interactive atomic model</span>
            </div>
            <h2 className="mt-4 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              Explore an atom, one element at a time
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
              Choose an element, rotate its 3D model, and see how its particles and measurements
              change.
            </p>
          </div>
          <div className="flex items-center gap-3 rounded-xl border border-outline bg-app/50 px-3 py-2">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent/10 text-lg font-bold text-accent-text">
              {selectedElement.symbol}
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">{selectedElement.name}</p>
              <p className="text-xs text-muted">
                Element {selectedElement.atomicNumber} · {category}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(17rem,0.65fr)]">
          <div className="min-w-0">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-ink">3D atom view</h3>
              {excitedShells ? (
                <span className="rounded-full bg-accent-secondary/10 px-2.5 py-1 text-xs font-semibold text-secondary-text">
                  Excited state
                </span>
              ) : (
                <span className="rounded-full bg-accent/10 px-2.5 py-1 text-xs font-semibold text-accent-text">
                  Ground state
                </span>
              )}
            </div>
            <Suspense
              fallback={
                <div className="flex h-[20rem] items-center justify-center rounded-2xl border border-outline bg-app/60 text-sm text-muted sm:h-[24rem]">
                  Preparing the 3D atom…
                </div>
              }
            >
              <AtomScene
                protons={selectedElement.atomicNumber}
                neutrons={neutronCount}
                electronShells={activeShells}
                shellColor={shellColor}
                spinSpeed={spinSpeed}
                isPlaying={isPlaying}
                expandNucleus={expandNucleus}
                layers={layers}
                zoom={zoom}
                quantumJumpKey={quantumJumpKey}
                onZoomChange={(nextZoom) =>
                  setZoom((currentZoom) => (currentZoom === nextZoom ? currentZoom : nextZoom))
                }
              />
            </Suspense>
            <div className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-outline bg-app/50 p-2.5">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => changeZoom(-10)}
                disabled={zoom <= 50}
                className="rounded-lg border border-outline bg-surface p-2 text-muted transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ZoomOut className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="min-w-16 text-center text-sm font-semibold tabular-nums text-ink">
                {zoom}%
              </span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => changeZoom(10)}
                disabled={zoom >= 170}
                className="rounded-lg border border-outline bg-surface p-2 text-muted transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ZoomIn className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Fit atom model"
                onClick={() => setZoom(DEFAULT_ZOOM)}
                className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-outline bg-surface px-2.5 py-2 text-xs font-semibold text-muted transition-colors hover:border-accent/60 hover:text-ink"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Fit model
              </button>
              <span className="ml-2 hidden text-xs text-muted sm:inline">Use the wheel or drag to explore</span>
            </div>
          </div>

          <aside className="space-y-4 rounded-2xl border border-outline bg-app/35 p-4">
            <div>
              <h3 className="text-sm font-semibold text-ink">Model controls</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Adjust the view or trigger a simple electron excitation.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsPlaying((playing) => !playing)}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-outline bg-surface px-3 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-accent/60"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-4 w-4" aria-hidden="true" /> Pause
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" aria-hidden="true" /> Play
                  </>
                )}
              </button>
              <button
                type="button"
                aria-pressed={expandNucleus}
                onClick={() => setExpandNucleus((expanded) => !expanded)}
                className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${
                  expandNucleus
                    ? "border-accent/50 bg-accent/10 text-accent-text"
                    : "border-outline bg-surface text-ink hover:border-accent/60"
                }`}
              >
                <Expand className="h-4 w-4" aria-hidden="true" />
                {expandNucleus ? "Shrink nucleus" : "Expand nucleus"}
              </button>
            </div>

            <button
              type="button"
              onClick={handleQuantumJump}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-accent/85 focus-visible:outline-offset-2"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Quantum jump
            </button>
            {excitedShells && (
              <button
                type="button"
                onClick={() => setExcitedShells(null)}
                className="w-full text-xs font-semibold text-accent-text underline decoration-accent/40 underline-offset-2"
              >
                Return to ground state
              </button>
            )}

            <label className="block">
              <span className="flex items-center justify-between text-xs font-semibold text-ink">
                <span>Spin speed</span>
                <span className="tabular-nums text-muted">{spinSpeed.toFixed(1)}×</span>
              </span>
              <input
                type="range"
                min="0.2"
                max="2.4"
                step="0.1"
                value={spinSpeed}
                onChange={(event) => setSpinSpeed(Number(event.currentTarget.value))}
                className="mt-2 w-full accent-accent"
                aria-label="Spin speed"
              />
            </label>

            <fieldset>
              <legend className="text-xs font-semibold text-ink">Outer shell color</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {SHELL_COLORS.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    aria-label={item.name}
                    aria-pressed={shellColor === item.color}
                    onClick={() => setShellColor(item.color)}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                      shellColor === item.color
                        ? "border-accent/60 bg-surface text-ink"
                        : "border-outline bg-surface/60 text-muted hover:text-ink"
                    }`}
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-full ring-1 ring-white/20"
                      style={{ backgroundColor: item.color }}
                    />
                    {item.name}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend className="text-xs font-semibold text-ink">Show or hide layers</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                <LayerToggle
                  label="Outer shell"
                  checked={layers.outerShell}
                  onChange={() => toggleLayer("outerShell")}
                />
                <LayerToggle label="Orbits" checked={layers.orbits} onChange={() => toggleLayer("orbits")} />
                <LayerToggle label="Aura" checked={layers.aura} onChange={() => toggleLayer("aura")} />
                <LayerToggle label="Spin" checked={layers.spin} onChange={() => toggleLayer("spin")} />
              </div>
            </fieldset>
          </aside>
        </div>

        <section aria-labelledby="particle-stats-title" className="mt-6">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 id="particle-stats-title" className="text-sm font-semibold text-ink">
                {selectedElement.name} at a glance
              </h3>
              <p className="mt-1 text-xs text-muted">
                A neutral atom has the same number of protons and electrons.
              </p>
            </div>
            <p className="text-xs text-muted">
              Shells: {formatShellConfiguration(activeShells)}
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <ParticleStat
              label="Protons (+)"
              value={selectedElement.atomicNumber.toLocaleString()}
              detail="Positive particles in the nucleus"
              colorClass="text-proton"
            />
            <ParticleStat
              label="Neutrons (0)"
              value={neutronCount.toLocaleString()}
              detail="Reference count from rounded atomic mass; isotopes can vary"
              colorClass="text-neutron"
            />
            <ParticleStat
              label="Electrons (−)"
              value={selectedElement.atomicNumber.toLocaleString()}
              detail="Electrons in a neutral atom"
              colorClass="text-accent-text"
            />
            <ParticleStat
              label="Density"
              value={
                selectedElement.densityGcm3 === null
                  ? "—"
                  : formatDensity(selectedElement.densityGcm3)
              }
              unit={selectedElement.densityGcm3 === null ? undefined : "g/cm³"}
              detail="Relative bar is scaled to the highest listed density"
              colorClass="text-ink"
              density={selectedElement.densityGcm3}
            />
            <ParticleStat
              label="1st ionization energy"
              value={
                selectedElement.ionizationEnergyEv === null
                  ? "—"
                  : selectedElement.ionizationEnergyEv.toFixed(3)
              }
              unit={selectedElement.ionizationEnergyEv === null ? undefined : "eV"}
              detail="Energy needed to remove one electron"
              colorClass="text-accent-text"
            />
          </div>
        </section>

        <div className="mt-5">
          <Suspense
            fallback={
              <div className="flex h-64 items-center justify-center rounded-2xl border border-outline bg-app/35 text-sm text-muted">
                Preparing the element graph…
              </div>
            }
          >
            <EnergyDensityChart
              elementName={selectedElement.name}
              electronShells={activeShells}
              ionizationEnergyEv={selectedElement.ionizationEnergyEv}
              densityGcm3={selectedElement.densityGcm3}
            />
          </Suspense>
        </div>

        <div className="mt-5">
          <PeriodicTable
            selectedElement={selectedElement}
            onSelectElement={handleSelectElement}
          />
        </div>

        <p className="mt-4 text-xs leading-relaxed text-muted">
          The 3D atom is a teaching model and is not to scale. Neutron counts use a rounded
          reference atomic mass; individual isotopes can differ. The quantum jump is a simplified
          visualization of electron excitation.
        </p>
      </div>
    </section>
  );
}
