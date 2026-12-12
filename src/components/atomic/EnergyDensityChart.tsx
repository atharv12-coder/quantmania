import Chart from "chart.js/auto";
import type { Chart as ChartInstance } from "chart.js";
import { useEffect, useRef, useState } from "react";

type GraphMetric = "shells" | "ionization" | "density";

interface EnergyDensityChartProps {
  elementName: string;
  electronShells: number[];
  ionizationEnergyEv: number | null;
  densityGcm3: number | null;
}

const SHELL_LABELS = ["K", "L", "M", "N", "O", "P", "Q"];

const METRICS: { id: GraphMetric; label: string }[] = [
  { id: "shells", label: "Electrons per shell" },
  { id: "ionization", label: "Ionization energy" },
  { id: "density", label: "Density" },
];

export function EnergyDensityChart({
  elementName,
  electronShells,
  ionizationEnergyEv,
  densityGcm3,
}: EnergyDensityChartProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<ChartInstance<"bar", (number | null)[], string> | null>(null);
  const [metric, setMetric] = useState<GraphMetric>("shells");
  const [themeRevision, setThemeRevision] = useState(0);

  useEffect(() => {
    const observer = new MutationObserver(() => setThemeRevision((value) => value + 1));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    chartRef.current?.destroy();
    const styles = getComputedStyle(document.documentElement);
    const textColor = styles.getPropertyValue("--color-muted").trim();
    const accentColor = styles.getPropertyValue("--color-accent").trim();
    const protonColor = styles.getPropertyValue("--color-proton").trim();
    const gridColor = styles.getPropertyValue("--color-outline").trim();

    let labels: string[];
    let values: (number | null)[];
    let unit: string;
    let barColor: string;

    if (metric === "shells") {
      labels = SHELL_LABELS;
      values = SHELL_LABELS.map((_, index) => electronShells[index] ?? 0);
      unit = "Electrons";
      barColor = accentColor;
    } else if (metric === "ionization") {
      labels = ["First ionization"];
      values = [ionizationEnergyEv];
      unit = "eV";
      barColor = protonColor;
    } else {
      labels = ["Density"];
      values = [densityGcm3];
      unit = "g/cm³";
      barColor = accentColor;
    }

    chartRef.current = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: unit,
            data: values,
            backgroundColor: barColor,
            borderRadius: 6,
            maxBarThickness: 30,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 250 },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (context) => {
                if (context.parsed.x === null) return "No published value";
                return `${context.parsed.x} ${unit}`;
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: gridColor },
            ticks: { color: textColor },
            title: { display: true, text: unit, color: textColor },
          },
          y: {
            grid: { display: false },
            ticks: { color: textColor },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [densityGcm3, electronShells, elementName, ionizationEnergyEv, metric, themeRevision]);

  const missingMeasurement =
    (metric === "ionization" && ionizationEnergyEv === null) ||
    (metric === "density" && densityGcm3 === null);

  return (
    <section aria-labelledby="energy-graph-title" className="rounded-2xl border border-outline bg-app/35 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="energy-graph-title" className="text-lg font-semibold text-ink">
            Element measurements
          </h3>
          <p className="mt-1 text-sm text-muted">
            Compare shell population, ionization energy, and density for {elementName}.
          </p>
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl border border-outline bg-surface p-1" aria-label="Graph metric">
          {METRICS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={metric === item.id}
              onClick={() => setMetric(item.id)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                metric === item.id ? "bg-accent/15 text-accent-text" : "text-muted hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {missingMeasurement && (
        <p className="mt-4 rounded-lg border border-outline bg-surface px-3 py-2 text-sm text-muted">
          No published {metric === "density" ? "density" : "first ionization energy"} value is available for this element.
        </p>
      )}
      <div className="mt-4 h-56">
        <canvas ref={canvasRef} aria-label={`${elementName} ${metric} bar chart`} role="img" />
      </div>
    </section>
  );
}
