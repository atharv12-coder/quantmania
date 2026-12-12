import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Camera,
  CircleCheck,
  LoaderCircle,
  LockKeyhole,
  Minus,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Square,
  Upload,
  Unlock,
} from "lucide-react";
import {
  MULTI_VIEW_ANGLES,
  type CapturedObjectView,
  type MultiViewAngleId,
  type MultiViewReconstruction,
  type ScanSessionMetadata,
  type ScannerReport,
  type ScannerStage,
} from "./objectScannerService";

const MultiViewHologramPreview = lazy(() =>
  import("./MultiViewHologramPreview").then((module) => ({
    default: module.MultiViewHologramPreview,
  })),
);

type CameraStatus = "idle" | "loading" | "active" | "error";
type ScannerConnection = "checking" | "ready" | "offline";

export interface ScannerMetrics {
  trackingFps: number;
  detectionFps: number;
  inferenceMs: number | null;
  requestMs: number | null;
}

interface ObjectScannerPanelProps {
  cameraStatus: CameraStatus;
  connection: ScannerConnection;
  enabled: boolean;
  stage: ScannerStage;
  progress: number;
  objectLabel: string | null;
  message: string;
  report: Partial<ScannerReport> | null;
  analysisComplete: boolean;
  metrics: ScannerMetrics;
  hologramLocked: boolean;
  hologramZoom: number;
  error: string | null;
  interactionStatus: string | null;
  objectTargetLocked: boolean;
  scanSession: ScanSessionMetadata | null;
  multiViewActive: boolean;
  selectedViewAngle: MultiViewAngleId;
  capturedViews: CapturedObjectView[];
  capturedViewAngles: MultiViewAngleId[];
  reconstruction: MultiViewReconstruction | null;
  reconstructionStatus: "idle" | "building" | "ready" | "error";
  reconstructionMessage: string | null;
  isStartingMultiView: boolean;
  isCapturingView: boolean;
  captureInProgressAngle: MultiViewAngleId | null;
  canStartMultiView: boolean;
  canCaptureView: boolean;
  canReconstruct: boolean;
  onToggleObjectLock: () => void;
  onStartMultiView: () => void;
  onSelectViewAngle: (angle: MultiViewAngleId) => void;
  onCaptureView: (angle: MultiViewAngleId) => void;
  onReconstruct: () => void;
  onOpenWorkspace: () => void;
  onUploadHologramImage: (file: File) => void;
  imageHologramStatus: string | null;
  onStart: () => void;
  onStop: () => void;
  onScanAgain: () => void;
  onToggleHologramLock: () => void;
  onZoomHologram: (direction: 1 | -1) => void;
  onRotateHologram: (direction: 1 | -1) => void;
}

const STAGES: { id: ScannerStage; label: string }[] = [
  { id: "camera_initialization", label: "Camera initialization" },
  { id: "object_detection", label: "Object detection" },
  { id: "boundary_detection", label: "Boundary detection" },
  { id: "holographic_scan", label: "Holographic scan" },
  { id: "material_classification", label: "Material classification" },
  { id: "surface_analysis", label: "Surface analysis" },
  { id: "condition_analysis", label: "Visible condition" },
  { id: "final_report", label: "Final report" },
];

const STAGE_ORDER = new Map(STAGES.map((stage, index) => [stage.id, index]));

function percentage(value: number): string {
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}

function getAngleMarkerPosition(angle: (typeof MULTI_VIEW_ANGLES)[number]) {
  if (angle.id === "top") return { left: 32, top: 28 };
  if (angle.id === "bottom") return { left: 68, top: 72 };
  const radians = (angle.yaw * Math.PI) / 180;
  return {
    left: 50 + Math.sin(radians) * 38,
    top: 50 - Math.cos(radians) * 38,
  };
}

export function ObjectScannerPanel({
  cameraStatus,
  connection,
  enabled,
  stage,
  progress,
  objectLabel,
  message,
  report,
  analysisComplete,
  metrics,
  hologramLocked,
  hologramZoom,
  error,
  interactionStatus,
  objectTargetLocked,
  scanSession,
  multiViewActive,
  selectedViewAngle,
  capturedViews,
  capturedViewAngles,
  reconstruction,
  reconstructionStatus,
  reconstructionMessage,
  isStartingMultiView,
  isCapturingView,
  captureInProgressAngle,
  canStartMultiView,
  canCaptureView,
  canReconstruct,
  onToggleObjectLock,
  onStartMultiView,
  onSelectViewAngle,
  onCaptureView,
  onReconstruct,
  onOpenWorkspace,
  onUploadHologramImage,
  imageHologramStatus,
  onStart,
  onStop,
  onScanAgain,
  onToggleHologramLock,
  onZoomHologram,
  onRotateHologram,
}: ObjectScannerPanelProps) {
  const activeStage = STAGE_ORDER.get(stage) ?? 0;
  const cameraLabel =
    cameraStatus === "active"
      ? "Camera ready"
      : cameraStatus === "loading"
        ? "Initializing camera"
        : cameraStatus === "error"
          ? "Camera unavailable"
          : "Camera stopped";
  const connectionLabel =
    connection === "ready"
      ? "AI models ready · local"
      : connection === "checking"
        ? "Connecting to local AI"
        : "Local AI service offline";
  const captureProgress = capturedViewAngles.length / MULTI_VIEW_ANGLES.length;
  const nextMissingAngle = MULTI_VIEW_ANGLES.find(
    (angle) => !capturedViewAngles.includes(angle.id),
  );
  const selectedAngleCaptured = capturedViewAngles.includes(selectedViewAngle);
  const selectedAngle = MULTI_VIEW_ANGLES.find(
    (angle) => angle.id === selectedViewAngle,
  );
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    const urls = Object.fromEntries(
      capturedViews.map((view) => [
        view.angleId,
        URL.createObjectURL(view.image),
      ]),
    );
    setPreviewUrls(urls);
    return () => {
      Object.values(urls).forEach((url) => URL.revokeObjectURL(url));
    };
  }, [capturedViews]);

  return (
    <aside
      aria-label="AI object scan report"
      className="pointer-events-auto absolute bottom-20 left-3 right-3 z-30 max-h-[43vh] overflow-y-auto rounded-2xl border border-lime-200/20 bg-slate-950/90 p-3 text-white shadow-[0_0_32px_rgba(74,222,128,0.12)] backdrop-blur-xl md:bottom-16 md:left-auto md:right-4 md:top-16 md:w-[min(22rem,calc(100vw-2rem))] md:max-h-none md:p-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-lime-200">
            Local AI object scanner
          </p>
          <h2 className="mt-1 text-sm font-semibold text-white">
            {objectLabel ??
              (report?.objectName
                ? `Last detected: ${report.objectName}`
                : null) ??
              (enabled ? "Scanning for objects" : "Ready to scan")}
          </h2>
        </div>
        {analysisComplete ? (
          <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-lime-300" aria-hidden="true" />
        ) : enabled ? (
          <LoaderCircle
            className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-lime-300"
            aria-hidden="true"
          />
        ) : (
          <Camera className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        )}
      </header>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-300">
        <span>{cameraLabel}</span>
        <span className={connection === "ready" ? "text-lime-200" : "text-amber-200"}>
          {connectionLabel}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[9px] text-slate-400" aria-label="Live performance metrics">
        <span>Tracking {metrics.trackingFps} FPS</span>
        <span>Detector {metrics.detectionFps} FPS</span>
        {metrics.inferenceMs !== null && <span>Model {Math.round(metrics.inferenceMs)} ms</span>}
        {metrics.requestMs !== null && <span>Request {Math.round(metrics.requestMs)} ms</span>}
      </div>
      <p className="mt-2 text-[10px] leading-relaxed text-slate-300" role="status" aria-live="polite">
        {message}
      </p>

      {error && (
        <p role="alert" className="mt-2 rounded-lg border border-rose-300/20 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-100">
          {error}
        </p>
      )}
      {interactionStatus && (
        <p role="status" className="mt-2 rounded-lg border border-fuchsia-200/20 bg-fuchsia-300/10 px-2.5 py-2 text-[10px] text-fuchsia-100">
          {interactionStatus}
        </p>
      )}

      <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-lime-200/15 bg-lime-300/[0.045] px-2.5 py-2">
        <div className="min-w-0">
          <p
            className={`text-[9px] font-bold uppercase tracking-[0.12em] ${
              objectTargetLocked ? "text-lime-200" : "text-slate-400"
            }`}
            role="status"
          >
            {objectTargetLocked ? "OBJECT LOCKED" : "OBJECT NOT LOCKED"}
          </p>
          <p className="truncate text-[9px] text-slate-400">
            {objectTargetLocked
              ? `${objectLabel ?? "Selected object"} · YOLO identity retained`
              : "Hold a closed fist for 0.9 s to lock"}
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleObjectLock}
          disabled={!objectLabel}
          aria-label={objectTargetLocked ? "Unlock selected object" : "Lock selected object"}
          className="min-h-8 shrink-0 rounded-md border border-lime-200/25 bg-lime-300/10 px-2 text-[9px] font-semibold text-lime-100 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {objectTargetLocked ? "Unlock" : "Lock object"}
        </button>
      </div>
      <p className="mt-1 text-[8px] leading-relaxed text-slate-500">
        The object lock stays active while you capture views. Use Unlock to release it; hand poses during capture will not cancel it. Pinch is only for hologram interaction.
      </p>

      <section
        className="mt-3 rounded-xl border border-sky-300/20 bg-sky-400/[0.045] p-2.5"
        aria-label="360 degree multi-view capture"
      >
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          aria-label="Choose an image for a hologram"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) onUploadHologramImage(file);
            event.currentTarget.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => imageInputRef.current?.click()}
          className="mb-2 flex min-h-9 w-full items-center justify-center gap-2 rounded-lg border border-cyan-200/30 bg-cyan-300/10 px-2 text-[10px] font-semibold text-cyan-50 transition hover:bg-cyan-300/20"
        >
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          Make hologram from image
        </button>
        <p className="mb-2 text-center text-[8px] text-slate-400">
          Upload one photo; local AI estimates depth for the 3D hologram
        </p>
        {imageHologramStatus && (
          <p
            className="mb-2 text-center text-[9px] text-cyan-100"
            role="status"
            aria-live="polite"
          >
            {imageHologramStatus}
          </p>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)_4rem_4.5rem] items-center gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-sky-200">
              360° multi-view capture
            </p>
            <p className="mt-1 text-[9px] text-slate-400">
              {multiViewActive
                ? capturedViewAngles.length === MULTI_VIEW_ANGLES.length
                  ? "All selected angle views captured · 360° capture complete"
                  : reconstructionStatus === "ready"
                    ? `Sparse reconstruction ready · ${MULTI_VIEW_ANGLES.length - capturedViewAngles.length} angles remain`
                    : `Object: ${objectLabel ?? "selected object"} · Captured ${capturedViewAngles.length}/10 · Remaining ${MULTI_VIEW_ANGLES.length - capturedViewAngles.length} · Next: ${nextMissingAngle?.label ?? "capture complete"}`
                : "Lock one detected object before starting."}
            </p>
          </div>
          <div className="relative h-16 w-16 shrink-0" aria-label="Captured viewing-angle map">
            <div
              className="absolute inset-0 rounded-full p-[3px]"
              style={{
                background: `conic-gradient(#38bdf8 ${captureProgress * 360}deg, rgba(148,163,184,0.2) 0deg)`,
              }}
              role="progressbar"
              aria-label="Captured view coverage"
              aria-valuemin={0}
              aria-valuemax={MULTI_VIEW_ANGLES.length}
              aria-valuenow={capturedViewAngles.length}
            >
              <div className="h-full w-full rounded-full bg-slate-950" />
            </div>
            <div className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-cyan-100/70 bg-cyan-300/20" aria-hidden="true" />
            <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded bg-slate-950/90 px-1 font-mono text-[8px] text-sky-100">
              {capturedViewAngles.length}/{MULTI_VIEW_ANGLES.length}
            </span>
            {MULTI_VIEW_ANGLES.map((angle) => {
              const captured = capturedViewAngles.includes(angle.id);
              const position = getAngleMarkerPosition(angle);
              return (
                <button
                  key={angle.id}
                  type="button"
                  title={`${angle.label} ${captured ? "captured" : "not captured"}`}
                  aria-label={`${angle.label} ${captured ? "captured" : "not captured"}`}
                  aria-pressed={selectedViewAngle === angle.id}
                  onClick={() => onSelectViewAngle(angle.id)}
                  disabled={!multiViewActive}
                  className={`absolute z-10 grid h-3 w-3 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border text-[7px] ${
                    captured
                      ? "border-sky-100 bg-sky-300 text-slate-950"
                      : selectedViewAngle === angle.id
                        ? "border-white bg-slate-600"
                        : "border-slate-400 bg-slate-900"
                  } disabled:cursor-default`}
                  style={{ left: `${position.left}%`, top: `${position.top}%` }}
                >
                  {captured ? "✓" : ""}
                </button>
              );
            })}
          </div>
          <Suspense
            fallback={
              <div
                className="grid h-[4.5rem] w-[4.5rem] shrink-0 place-items-center rounded-lg border border-cyan-200/20 bg-slate-950/80 px-1 text-center text-[8px] text-slate-400"
                role="status"
              >
                Loading hologram preview…
              </div>
            }
          >
            <MultiViewHologramPreview
              reconstruction={reconstruction}
              capturedViews={capturedViews}
              previewImageUrl={
                previewUrls.front ?? Object.values(previewUrls)[0] ?? null
              }
              status={reconstructionStatus}
              onOpen={onOpenWorkspace}
            />
          </Suspense>
        </div>
        {scanSession && (
          <p className="mt-1 truncate font-mono text-[8px] text-slate-500" title={scanSession.folderName}>
            Storage: {scanSession.storagePath}/
          </p>
        )}
        {!multiViewActive ? (
          <button
            type="button"
            onClick={onStartMultiView}
            disabled={!canStartMultiView || isStartingMultiView}
            className="mt-2 min-h-8 w-full rounded-lg border border-sky-200/25 bg-sky-300/10 px-2 text-[10px] font-semibold text-sky-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isStartingMultiView ? "Creating saved scan…" : "Start multi-angle capture"}
          </button>
        ) : (
          <>
            <div className="mt-2 grid grid-cols-3 gap-1">
              {MULTI_VIEW_ANGLES.map((angle) => {
                const captured = capturedViewAngles.includes(angle.id);
                const selected = angle.id === selectedViewAngle;
                const failed =
                  scanSession?.captureFailures.some(
                    (failure) => failure.angleId === angle.id,
                  ) ?? false;
                const statusClass = failed
                  ? "border-rose-300/50 bg-rose-500/15 text-rose-100"
                  : captured
                    ? "border-emerald-300/45 bg-emerald-400/15 text-emerald-100"
                    : selected
                      ? "border-white/30 bg-white/10 text-white"
                      : "border-amber-200/20 bg-amber-300/[0.04] text-amber-100/70";
                const captureLabel = failed
                  ? `Retry ${angle.label} view`
                  : captured
                    ? `Retake ${angle.label} view`
                    : `Capture ${angle.label} view`;
                return (
                  <button
                    key={angle.id}
                    type="button"
                    onClick={() => {
                      onSelectViewAngle(angle.id);
                      onCaptureView(angle.id);
                    }}
                    disabled={!canCaptureView || isCapturingView}
                    title={`${captureLabel} using the current camera frame`}
                    aria-label={
                      captureInProgressAngle === angle.id
                        ? `Saving ${angle.label} camera view`
                        : captureLabel
                    }
                    aria-pressed={selected}
                    className={`min-h-7 rounded-md border px-1 text-[9px] disabled:cursor-not-allowed disabled:opacity-45 ${statusClass}`}
                  >
                    {captureInProgressAngle === angle.id
                      ? "… "
                      : failed
                        ? "! "
                        : captured
                          ? "✓ "
                          : "· "}
                    {angle.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[9px] leading-relaxed text-slate-400">
              Click any angle to capture its current camera frame. Physically turn the same object to match each label; the camera has no pose sensor.
            </p>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onCaptureView(selectedViewAngle)}
                disabled={!canCaptureView || isCapturingView}
                className="min-h-8 rounded-lg border border-sky-200/30 bg-sky-300/15 px-2 text-[10px] font-semibold text-sky-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isCapturingView
                  ? `Saving ${MULTI_VIEW_ANGLES.find((angle) => angle.id === captureInProgressAngle)?.label ?? "view"}…`
                  : selectedAngleCaptured
                    ? `Retake ${selectedAngle?.label ?? "selected"}`
                    : `Capture ${selectedAngle?.label ?? "selected"}`}
              </button>
              <button
                type="button"
                onClick={onReconstruct}
                disabled={!canReconstruct || reconstructionStatus === "building"}
                className="min-h-8 rounded-lg border border-cyan-200/25 bg-cyan-300/10 px-2 text-[10px] font-semibold text-cyan-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {reconstructionStatus === "building"
                  ? "Matching views…"
                  : "Reconstruct"}
              </button>
            </div>
            {capturedViews.length > 0 && (
              <div className="mt-2 grid grid-cols-5 gap-1" aria-label="Saved captured view previews">
                {MULTI_VIEW_ANGLES.filter((angle) =>
                  capturedViews.some((view) => view.angleId === angle.id),
                ).map((angle) => (
                  <figure key={angle.id} className="min-w-0 overflow-hidden rounded border border-sky-200/15 bg-slate-950/70">
                    {previewUrls[angle.id] ? (
                      <img
                        src={previewUrls[angle.id]}
                        alt={`${angle.label} captured object view`}
                        className="aspect-square w-full object-cover"
                      />
                    ) : (
                      <div className="aspect-square animate-pulse bg-slate-800" />
                    )}
                    <figcaption
                      className="truncate px-0.5 py-0.5 text-center text-[7px] text-emerald-100"
                      title={
                        scanSession?.capturedViews.find(
                          (view) => view.angleId === angle.id,
                        )?.imagePath ?? angle.label
                      }
                    >
                      {scanSession?.capturedViews.find(
                        (view) => view.angleId === angle.id,
                      )?.fileName ?? angle.label}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
            {reconstructionMessage && (
              <p
                role={reconstructionStatus === "error" ? "alert" : "status"}
                className={`mt-2 text-[9px] leading-relaxed ${
                  reconstructionStatus === "error"
                    ? "text-rose-200"
                    : "text-slate-300"
                }`}
              >
                {reconstructionMessage}
              </p>
            )}
          </>
        )}
        {reconstruction && (
          <button
            type="button"
            onClick={onOpenWorkspace}
            className="mt-2 min-h-8 w-full rounded-lg border border-cyan-200/30 bg-cyan-300/15 px-2 text-[10px] font-semibold text-cyan-50"
          >
            {reconstructionStatus === "ready"
              ? multiViewActive
                ? "Open independent hologram workspace"
                : "Reopen saved hologram workspace"
              : "Open unsaved in-memory point cloud"}
          </button>
        )}
      </section>

      <section className="mt-3" aria-label="Scan progress">
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <span className="text-slate-300">
            {STAGES[activeStage]?.label ?? "Preparing scan"}
          </span>
          <span className="font-mono text-lime-200">{Math.round(progress)}%</span>
        </div>
        <div
          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10"
          role="progressbar"
          aria-label="Object scan progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-lime-400 to-emerald-200 transition-[width] duration-300"
            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
          />
        </div>
        <ol className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1">
          {STAGES.map((item, index) => {
            const complete =
              index < activeStage || (analysisComplete && index === activeStage);
            const current = index === activeStage && !analysisComplete;
            return (
              <li
                key={item.id}
                className={`truncate text-[9px] ${
                  complete
                    ? "text-lime-200"
                    : current
                      ? "text-white"
                      : "text-slate-500"
                }`}
              >
                {complete ? "✓ " : current ? "› " : "· "}
                {item.label}
              </li>
            );
          })}
        </ol>
      </section>

      {report ? (
        <section className="mt-3 space-y-1.5" aria-label="Live object analysis">
          <details open className="rounded-lg border border-white/10 bg-white/[0.035] px-2.5 py-2">
            <summary className="cursor-pointer text-[10px] font-semibold text-lime-100">Object identification</summary>
            <div className="mt-2 grid grid-cols-2 gap-2 text-[10px]">
              <p>Category <span className="text-slate-300">{report.objectCategory ?? "Analyzing…"}</span></p>
              <p>Detection <span className="text-slate-300">{typeof report.objectConfidence === "number" ? percentage(report.objectConfidence) : "Available"}</span></p>
            </div>
          </details>
          <details className="rounded-lg border border-white/10 bg-white/[0.035] px-2.5 py-2">
            <summary className="cursor-pointer text-[10px] font-semibold text-lime-100">Material analysis</summary>
            <div className="mt-2 flex items-center justify-between gap-2 text-[10px]">
              <span>{report.material ?? "Analyzing…"}</span>
              {report.mainColor && (
                <span className="flex items-center gap-1.5 text-slate-400">
                  Main color
                  {report.mainColor.startsWith("#") ? (
                    <i className="h-3 w-3 rounded-full border border-white/30" style={{ backgroundColor: report.mainColor }} />
                  ) : (
                    <span>{report.mainColor}</span>
                  )}
                </span>
              )}
            </div>
            {typeof report.materialSimilarity === "number" && (
              <p className="mt-1 text-[9px] text-slate-400">CLIP match {percentage(report.materialSimilarity)} · visual prediction, not verified composition</p>
            )}
            {report.dominantColors && (
              <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1">
                {report.dominantColors.map((color) => (
                  <span key={color} className="font-mono text-[8px] text-slate-400">{color}</span>
                ))}
              </div>
            )}
          </details>
          <details className="rounded-lg border border-white/10 bg-white/[0.035] px-2.5 py-2">
            <summary className="cursor-pointer text-[10px] font-semibold text-lime-100">Physical properties</summary>
            <div className="mt-2 space-y-1 text-[10px] text-slate-300">
              <p>Surface: {report.appearance ?? "Analyzing…"}</p>
              <p>Physical state: {report.physicalState ?? "Unknown"}</p>
              <p>Visible condition: {report.conditionStatus ?? "Analyzing…"}</p>
              <p className="text-slate-400">{report.visibleDamage ?? "Visible damage not assessed yet."}</p>
            </div>
          </details>
          <details className="rounded-lg border border-white/10 bg-white/[0.035] px-2.5 py-2">
            <summary className="cursor-pointer text-[10px] font-semibold text-lime-100">Shape & dimensions</summary>
            <div className="mt-2 space-y-1 text-[10px] text-slate-300">
              <p>Shape: {report.shape ?? "Analyzing…"}</p>
              <p>{report.dimensions ?? "Dimensions are not measurable from this camera view."}</p>
              <p className="text-[9px] leading-relaxed text-slate-400">{report.limitations ?? "Only visible surfaces are assessed; hidden or internal condition is unknown."}</p>
            </div>
          </details>
          <details className="rounded-lg border border-white/10 bg-white/[0.035] px-2.5 py-2">
            <summary className="cursor-pointer text-[10px] font-semibold text-lime-100">Hologram & interaction</summary>
            <div className="mt-2 space-y-2 text-[10px] text-slate-300">
              <p>3D form: {report.shape && report.shape !== "Uncertain" ? "Approximate shape proxy" : "Bounding-box wireframe; shape uncertain"}</p>
              <p>Position: {hologramLocked ? "Locked" : "Following detection"} · Zoom {Math.round(hologramZoom * 100)}%</p>
              <p className="text-[9px] text-slate-400">Pinch controls only this approximate hologram proxy. Closed-fist gesture or the object-lock button selects the YOLO target; pinch does not lock objects.</p>
              <div className="grid grid-cols-5 gap-1">
                <button type="button" onClick={onToggleHologramLock} disabled={!objectLabel} aria-label={hologramLocked ? "Unlock hologram" : "Lock hologram"} className="inline-flex min-h-8 items-center justify-center rounded-md border border-lime-200/20 bg-lime-300/10 text-lime-100 disabled:opacity-40">
                  {hologramLocked ? <Unlock className="h-3.5 w-3.5" aria-hidden="true" /> : <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />}
                </button>
                <button type="button" onClick={() => onZoomHologram(-1)} disabled={!objectLabel || hologramZoom <= 0.7} aria-label="Zoom hologram out" className="inline-flex min-h-8 items-center justify-center rounded-md border border-white/10 bg-white/5 disabled:opacity-40">
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => onZoomHologram(1)} disabled={!objectLabel || hologramZoom >= 1.6} aria-label="Zoom hologram in" className="inline-flex min-h-8 items-center justify-center rounded-md border border-white/10 bg-white/5 disabled:opacity-40">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => onRotateHologram(-1)} disabled={!objectLabel} aria-label="Rotate hologram left" className="inline-flex min-h-8 items-center justify-center rounded-md border border-white/10 bg-white/5 disabled:opacity-40">
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => onRotateHologram(1)} disabled={!objectLabel} aria-label="Rotate hologram right" className="inline-flex min-h-8 items-center justify-center rounded-md border border-white/10 bg-white/5 disabled:opacity-40">
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </details>
        </section>
      ) : (
        <p className="mt-3 rounded-xl border border-white/10 bg-white/[0.04] p-2.5 text-[10px] leading-relaxed text-slate-300">
          {objectLabel
            ? `Tracking ${objectLabel}. Hold it steady to classify its visible material and condition.`
            : connection === "ready"
              ? "Show a recognizable object in the camera view. YOLO detection and local CLIP analysis will produce the report."
              : "Start the local scanner service to enable object detection and analysis."}
        </p>
      )}

      <div className="mt-3 flex gap-2">
        {enabled ? (
          <button
            type="button"
            onClick={onStop}
            className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-semibold text-slate-100 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-200"
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            Stop scan
          </button>
        ) : (
          <button
            type="button"
            onClick={onStart}
            disabled={connection !== "ready" || cameraStatus !== "active"}
            className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-lime-200/30 bg-lime-300/15 px-3 text-xs font-semibold text-lime-50 transition hover:bg-lime-300/25 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-200"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Start scan
          </button>
        )}
        <button
          type="button"
          onClick={onScanAgain}
          disabled={connection !== "ready" || cameraStatus !== "active"}
          className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-lime-200/25 bg-lime-300/10 px-3 text-xs font-semibold text-lime-100 transition hover:bg-lime-300/20 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-200"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Scan again
        </button>
      </div>
    </aside>
  );
}
