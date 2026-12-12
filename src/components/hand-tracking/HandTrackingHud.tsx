import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import {
  Activity,
  Atom,
  Camera,
  ChevronUp,
  CircleDot,
  Hand,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { PERIODIC_ELEMENTS } from "../../data/periodicElements";
import type {
  BackgroundMode,
  LabTelemetry,
  SceneHandInteraction,
} from "./QuantumScene";
import type {
  FissionCoordinate,
  FissionPinchGestureUpdate,
} from "./FissionLogicModule";
import {
  ObjectScannerPanel,
  type ScannerMetrics,
} from "./ObjectScannerPanel";
import {
  analyzeObject,
  createScanSession,
  detectObjects,
  generateSingleImage3D,
  getScannerHealth,
  MULTI_VIEW_ANGLES,
  recordCaptureFailure,
  reconstructMultiViewObject,
  saveCapturedView,
  saveScanReconstruction,
  setScanReconstructionStatus,
  type CapturedObjectView,
  type MultiViewAngleId,
  type MultiViewReconstruction,
  type ScanSessionMetadata,
  type ScannerDetection,
  type ScannerReport,
  type ScannerStage,
} from "./objectScannerService";
import type {
  HologramPosition,
  LockedScanTarget,
} from "./ScannedObjectOverlay";

const QuantumScene = lazy(() =>
  import("./QuantumScene").then((module) => ({ default: module.QuantumScene })),
);
const ScannedObjectOverlay = lazy(() =>
  import("./ScannedObjectOverlay").then((module) => ({
    default: module.ScannedObjectOverlay,
  })),
);
const MultiViewHologramWorkspace = lazy(() =>
  import("./MultiViewHologramWorkspace").then((module) => ({
    default: module.MultiViewHologramWorkspace,
  })),
);
const ImageBasedHologramWorkspace = lazy(() =>
  import("./ImageBasedHologramWorkspace").then((module) => ({
    default: module.ImageBasedHologramWorkspace,
  })),
);
const ARStudioExperience = lazy(() =>
  import("../ar-studio/ARStudioExperience").then((module) => ({
    default: module.ARStudioExperience,
  })),
);

const VISION_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const HAND_MODEL_URL =
  "/models/hand_landmarker.task";
const HAND_MODEL_FALLBACK_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const HUD_ACTIONS = [
  { id: "scan", label: "Scan", icon: Activity },
  { id: "atom", label: "Atom", icon: Atom },
  { id: "molecule", label: "Molecule", icon: Share2 },
  { id: "energy", label: "Energy", icon: Zap },
  { id: "focus", label: "Focus", icon: Sparkles },
] as const;

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
] as const;

const LAB_ELEMENTS = [
  { atomicNumber: 1, symbol: "H", name: "Hydrogen", massNumber: 1, massU: 1.007825, shells: [1] },
  { atomicNumber: 6, symbol: "C", name: "Carbon", massNumber: 12, massU: 12, shells: [2, 4] },
  { atomicNumber: 8, symbol: "O", name: "Oxygen", massNumber: 16, massU: 15.994915, shells: [2, 6] },
  { atomicNumber: 11, symbol: "Na", name: "Sodium", massNumber: 23, massU: 22.98977, shells: [2, 8, 1] },
  { atomicNumber: 17, symbol: "Cl", name: "Chlorine", massNumber: 35, massU: 34.968853, shells: [2, 8, 7] },
  { atomicNumber: 29, symbol: "Cu", name: "Copper", massNumber: 63, massU: 62.929598, shells: [2, 8, 18, 1] },
  { atomicNumber: 79, symbol: "Au", name: "Gold", massNumber: 197, massU: 196.96657, shells: [2, 8, 18, 32, 18, 1] },
  { atomicNumber: 92, symbol: "U", name: "Uranium-235", massNumber: 235, massU: 235.04393, shells: [2, 8, 18, 32, 21, 9, 2] },
] as const;

const PROJECTILES = ["Electron", "Proton", "Neutron", "Alpha"] as const;
const PROJECTILE_REST_ENERGY_MEV: Record<string, number> = {
  electron: 0.511,
  proton: 938.272,
  neutron: 939.565,
  alpha: 3727.38,
};
const PINCH_THRESHOLD_CM = 2.5;
const PINCH_RELEASE_THRESHOLD_CM = 3.75;
const FISSION_SPREAD_THRESHOLD_CM = 5;
const OBJECT_CONFIDENCE_THRESHOLD = 0.3;
const OBJECT_NMS_IOU_THRESHOLD = 0.35;
const OBJECT_NMS_MAX_DETECTIONS = 5;
const OBJECT_BBOX_SMOOTHING_ALPHA = 0.22;
const HAND_LANDMARK_SMOOTHING_TIME_CONSTANT_MS = 25;
const OBJECT_SCAN_MIN_INTERVAL_MS = 45;
const OBJECT_SCAN_INITIAL_INTERVAL_MS = 120;
const OBJECT_SCAN_STABLE_MS = 220;
const OBJECT_SCAN_HIT_PADDING = 0.05;
const REQUIRED_RECONSTRUCTION_ANGLES: readonly MultiViewAngleId[] = [
  "front",
  "right",
  "back",
  "left",
];
const BACKGROUND_MODES: { id: BackgroundMode; label: string }[] = [
  { id: "ar", label: "AR Dimmed" },
  { id: "xray", label: "X-Ray Blueprint" },
  { id: "dark", label: "Dark Lab" },
];

type HudAction = (typeof HUD_ACTIONS)[number]["id"];
type DisplayMode = "atom" | "molecule" | "scanning";
type CameraStatus = "idle" | "loading" | "active" | "error";
type ScannerConnection = "checking" | "ready" | "offline";
type BridgeStatus = "disconnected" | "connecting" | "connected" | "error";
type SpatialPoint = { x: number; y: number; z: number };
type NormalizedPoint = { x: number; y: number; z?: number };
type NormalizedBoundingBox = [number, number, number, number];
type ObjectDetectionPrediction = {
  class: string;
  score: number;
  normalizedBbox: NormalizedBoundingBox;
};
type WirePayload = {
  type?: string;
  message?: string;
  payload?: LabTelemetry;
  overlay?: { payload?: LabTelemetry };
};
type ScanCandidate = {
  targetId: number;
  label: string;
  startedAt: number;
  committed: boolean;
};
type HologramGesture = {
  startedAt: number;
  frameCount: number;
  captured: boolean;
  dragging: boolean;
  unlockOnly: boolean;
};

function getLandmarkDistanceInPixels(
  first: NormalizedPoint,
  second: NormalizedPoint,
  width: number,
  height: number,
): number {
  return Math.hypot(
    (first.x - second.x) * width,
    (first.y - second.y) * height,
  );
}

function getPalmCentimetersPerPixel(
  imageIndexMcp: NormalizedPoint,
  imagePinkyMcp: NormalizedPoint,
  worldIndexMcp: SpatialPoint,
  worldPinkyMcp: SpatialPoint,
  width: number,
  height: number,
): number | null {
  const palmWidthPixels = getLandmarkDistanceInPixels(
    imageIndexMcp,
    imagePinkyMcp,
    width,
    height,
  );
  const palmWidthCentimeters =
    Math.hypot(
      worldIndexMcp.x - worldPinkyMcp.x,
      worldIndexMcp.y - worldPinkyMcp.y,
      worldIndexMcp.z - worldPinkyMcp.z,
    ) * 100;
  if (
    !Number.isFinite(palmWidthPixels) ||
    !Number.isFinite(palmWidthCentimeters) ||
    palmWidthPixels <= 0 ||
    palmWidthCentimeters <= 0
  ) {
    return null;
  }
  return palmWidthCentimeters / palmWidthPixels;
}

const BACKEND_ELEMENT_SYMBOLS = new Set([
  "H", "Li", "C", "O", "Na", "Si", "Cl", "Fe", "Cu", "Kr", "Ba", "U", "Au",
]);

function getIntersectionOverUnion(
  first: NormalizedBoundingBox,
  second: NormalizedBoundingBox,
): number {
  const left = Math.max(first[0], second[0]);
  const top = Math.max(first[1], second[1]);
  const right = Math.min(first[0] + first[2], second[0] + second[2]);
  const bottom = Math.min(first[1] + first[3], second[1] + second[3]);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union =
    first[2] * first[3] + second[2] * second[3] - intersection;
  return union > 0 ? intersection / union : 0;
}

function suppressOverlappingDetections(
  predictions: ObjectDetectionPrediction[],
): ObjectDetectionPrediction[] {
  const sorted = predictions
    .filter(
      ({ score, normalizedBbox }) =>
        score >= OBJECT_CONFIDENCE_THRESHOLD &&
        Number.isFinite(score) &&
        normalizedBbox.every(Number.isFinite) &&
        normalizedBbox[2] > 0 &&
        normalizedBbox[3] > 0,
    )
    .sort((first, second) => second.score - first.score);
  const selected: ObjectDetectionPrediction[] = [];

  for (const candidate of sorted) {
    const overlapsSameClass = selected.some(
      (chosen) =>
        chosen.class === candidate.class &&
        getIntersectionOverUnion(
          chosen.normalizedBbox,
          candidate.normalizedBbox,
        ) >
          OBJECT_NMS_IOU_THRESHOLD,
    );
    if (overlapsSameClass) continue;

    selected.push(candidate);
    if (selected.length >= OBJECT_NMS_MAX_DETECTIONS) break;
  }
  return selected;
}

function smoothLandmarkFrame(
  landmarks: NormalizedPoint[][],
  previousLandmarks: NormalizedPoint[][],
  elapsedMs: number,
): NormalizedPoint[][] {
  const alpha =
    elapsedMs > 0
      ? 1 -
        Math.exp(
          -Math.min(elapsedMs, 100) /
            HAND_LANDMARK_SMOOTHING_TIME_CONSTANT_MS,
        )
      : 1;

  return landmarks.map((hand, handIndex) =>
    hand.map((point, landmarkIndex) => {
      const previous = previousLandmarks[handIndex]?.[landmarkIndex];
      if (!previous) return point;
      return {
        ...point,
        x: previous.x + (point.x - previous.x) * alpha,
        y: previous.y + (point.y - previous.y) * alpha,
        ...(point.z !== undefined && previous.z !== undefined
          ? { z: previous.z + (point.z - previous.z) * alpha }
          : {}),
      };
    }),
  );
}

function isSwipeThroughScanTarget(
  from: NormalizedPoint,
  to: NormalizedPoint,
  target: LockedScanTarget,
): boolean {
  const [x, y, width, height] = target.normalizedBbox;
  const left = x;
  const right = x + width;
  const top = y;
  const bottom = y + height;
  const centerX = (left + right) / 2;
  const deltaX = to.x - from.x;
  if (
    Math.abs(deltaX) < Math.max(0.1, (right - left) * 0.55) ||
    deltaX === 0
  ) {
    return false;
  }
  const progress = (centerX - from.x) / deltaX;
  if (progress < 0 || progress > 1) return false;
  const crossingY = from.y + (to.y - from.y) * progress;
  const verticalPadding = (bottom - top) * 0.15;
  return (
    crossingY >= top - verticalPadding &&
    crossingY <= bottom + verticalPadding
  );
}

function isPointOnHologram(
  point: { x: number; y: number },
  target: LockedScanTarget,
  viewport: DOMRect,
  position: HologramPosition | null,
): boolean {
  const scale = Math.max(
    viewport.width / target.frameWidth,
    viewport.height / target.frameHeight,
  );
  const displayedWidth = target.frameWidth * scale;
  const displayedHeight = target.frameHeight * scale;
  const offsetX = (viewport.width - displayedWidth) / 2;
  const offsetY = (viewport.height - displayedHeight) / 2;
  const [x, y, boxWidth, boxHeight] = target.normalizedBbox;
  const width = Math.max(50, boxWidth * target.frameWidth * scale);
  const height = Math.max(50, boxHeight * target.frameHeight * scale);
  const centerX = position
    ? position.x * viewport.width
    : offsetX + (1 - x - boxWidth / 2) * target.frameWidth * scale;
  const centerY = position
    ? position.y * viewport.height
    : offsetY + (y + boxHeight / 2) * target.frameHeight * scale;
  const paddingX = Math.max(28, width * 0.2);
  const paddingY = Math.max(28, height * 0.2);
  return (
    Math.abs(point.x - centerX) <= width / 2 + paddingX &&
    Math.abs(point.y - centerY) <= height / 2 + paddingY
  );
}

function drawHandSkeleton(
  canvas: HTMLCanvasElement,
  hands: NormalizedPoint[][],
  width: number,
  height: number,
  scanProgress = 0,
  scanMode = false,
) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, width, height);
  context.lineCap = "round";
  context.lineJoin = "round";
  context.lineWidth = Math.max(2, width / 320);

  const indexTip = hands[0]?.[8];
  if (indexTip) {
    const tipX = indexTip.x * width;
    const tipY = indexTip.y * height;
    const targetX = width * 0.72;
    const targetY = height * 0.5;
    const beam = context.createLinearGradient(tipX, tipY, targetX, targetY);
    beam.addColorStop(
      0,
      scanMode ? "rgba(137, 255, 91, 0.24)" : "rgba(34, 211, 238, 0.18)",
    );
    beam.addColorStop(
      1,
      scanMode ? "rgba(137, 255, 91, 0.01)" : "rgba(34, 211, 238, 0.01)",
    );
    context.fillStyle = beam;
    context.beginPath();
    context.moveTo(tipX, tipY);
    context.lineTo(targetX, targetY - height * 0.16);
    context.lineTo(targetX, targetY + height * 0.16);
    context.closePath();
    context.fill();
    if (scanProgress > 0) {
      context.beginPath();
      context.strokeStyle = "#f8fafc";
      context.lineWidth = Math.max(3, width / 140);
      context.shadowColor = scanMode ? "#85ff5b" : "#22d3ee";
      context.shadowBlur = 18;
      context.arc(
        tipX,
        tipY,
        Math.max(14, width / 36),
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * Math.min(1, scanProgress),
      );
      context.stroke();
    }
  }

  hands.forEach((landmarks, handIndex) => {
    const color = scanMode
      ? handIndex === 0
        ? "#85ff5b"
        : "#c2ff8a"
      : handIndex === 0
        ? "#67e8f9"
        : "#a5f3fc";
    context.strokeStyle = color;
    context.shadowColor = color;
    context.shadowBlur = 12;
    for (const [start, end] of HAND_CONNECTIONS) {
      const first = landmarks[start];
      const second = landmarks[end];
      if (!first || !second) continue;
      context.beginPath();
      context.moveTo(first.x * width, first.y * height);
      context.lineTo(second.x * width, second.y * height);
      context.stroke();
    }

    landmarks.forEach((landmark, index) => {
      context.beginPath();
      context.fillStyle = index === 4 || index === 8 ? "#f8fafc" : color;
      context.arc(
        landmark.x * width,
        landmark.y * height,
        index === 4 || index === 8 ? Math.max(3, width / 110) : Math.max(2, width / 180),
        0,
        Math.PI * 2,
      );
      context.fill();
    });
  });
  context.shadowBlur = 0;
}

function stopTracks(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

interface HandTrackingHudProps {
  onFissionGestureUpdate?: (update: FissionPinchGestureUpdate) => void;
}

export const HandTrackingHud = memo(function HandTrackingHud({
  onFissionGestureUpdate,
}: HandTrackingHudProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isTheater, setIsTheater] = useState(false);
  const [isElementListOpen, setIsElementListOpen] = useState(false);
  const [cameraRequested, setCameraRequested] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>("idle");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [displayMode, setDisplayMode] = useState<DisplayMode>("atom");
  const [scannerEnabled, setScannerEnabled] = useState(false);
  const [scannerConnection, setScannerConnection] =
    useState<ScannerConnection>("checking");
  const [scannerStage, setScannerStage] =
    useState<ScannerStage>("camera_initialization");
  const [scannerProgress, setScannerProgress] = useState(0);
  const [scannerReport, setScannerReport] =
    useState<Partial<ScannerReport> | null>(null);
  const [scannerMetrics, setScannerMetrics] = useState<ScannerMetrics>({
    trackingFps: 0,
    detectionFps: 0,
    inferenceMs: null,
    requestMs: null,
  });
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [scanSubtitle, setScanSubtitle] = useState(
    "Choose Scanning Mode to classify objects in the camera feed.",
  );
  const [lockedScanTarget, setLockedScanTarget] =
    useState<LockedScanTarget | null>(null);
  const [objectTargetLocked, setObjectTargetLocked] = useState(false);
  const [scanSession, setScanSession] = useState<ScanSessionMetadata | null>(null);
  const [isStartingMultiView, setIsStartingMultiView] = useState(false);
  const [isCapturingView, setIsCapturingView] = useState(false);
  const [captureInProgressAngle, setCaptureInProgressAngle] =
    useState<MultiViewAngleId | null>(null);
  const [hologramLocked, setHologramLocked] = useState(false);
  const [hologramPosition, setHologramPosition] =
    useState<HologramPosition | null>(null);
  const [hologramZoom, setHologramZoom] = useState(1);
  const [hologramRotation, setHologramRotation] = useState(0);
  const [sliceRevision, setSliceRevision] = useState(0);
  const [sliceStatus, setSliceStatus] = useState<string | null>(null);
  const [multiViewActive, setMultiViewActive] = useState(false);
  const [selectedViewAngle, setSelectedViewAngle] =
    useState<MultiViewAngleId>("front");
  const [capturedViews, setCapturedViews] = useState<CapturedObjectView[]>([]);
  const [reconstructionStatus, setReconstructionStatus] =
    useState<"idle" | "building" | "ready" | "error">("idle");
  const [reconstructionMessage, setReconstructionMessage] =
    useState<string | null>(null);
  const [reconstruction, setReconstruction] =
    useState<MultiViewReconstruction | null>(null);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [uploadedHologram, setUploadedHologram] = useState<{
    objectName: string;
    views: CapturedObjectView[];
    depthMap: Blob;
    glb: Blob;
  } | null>(null);
  const [imageHologramStatus, setImageHologramStatus] = useState<string | null>(
    null,
  );
  const [workspaceHandPosition, setWorkspaceHandPosition] =
    useState<{ x: number; y: number } | null>(null);
  const [workspaceHandPose, setWorkspaceHandPose] =
    useState<"open" | "fist" | "unknown">("unknown");
  const [handCount, setHandCount] = useState(0);
  const [handDetected, setHandDetected] = useState(false);
  const [isPinching, setIsPinching] = useState(false);
  const [isFistGesture, setIsFistGesture] = useState(false);
  const [hoveredAction, setHoveredAction] = useState<HudAction | null>(null);
  const [activeAction, setActiveAction] = useState<HudAction>("scan");
  const [lastAction, setLastAction] = useState(
    "Point at a control and pinch, or use touch and mouse.",
  );
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>("disconnected");
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [webSocketUrl, setWebSocketUrl] = useState("ws://127.0.0.1:8050/ws");
  const [accessToken, setAccessToken] = useState("");
  const [telemetry, setTelemetry] = useState<LabTelemetry>({
    element: "Hydrogen",
    symbol: "H",
    mass_number: 1,
    mass_u: 1.007825,
    matter_label: "Hydrogen-1 (H)",
    protons: 1,
    neutrons: 0,
    electrons: 1,
    electron_shells: [1],
    zoom_level: 1,
    orbital_shell: 1,
    energy_ev: 0,
    reaction_telemetry: "Point at an object to begin a scan.",
    temperature_k: 293,
    projectile: "electron",
    speed_fraction_c: 0.05,
    travelled_distance_fm: 0,
  });
  const [handInteraction, setHandInteraction] = useState<SceneHandInteraction>({
    position: null,
    grabbed: false,
    rotationX: 0,
    rotationY: 0,
    stress: 0,
    tension: null,
  });
  const [backgroundMode, setBackgroundMode] = useState<BackgroundMode>("ar");
  const [slowMotion, setSlowMotion] = useState(1);
  const [isPaused, setIsPaused] = useState(false);
  const [expandNucleus, setExpandNucleus] = useState(false);
  const [quantumJump, setQuantumJump] = useState(0);
  const [discoveryName, setDiscoveryName] = useState("");
  const [discoveryMessage, setDiscoveryMessage] = useState("");
  const displayModeRef = useRef(displayMode);
  displayModeRef.current = displayMode;
  const scannerEnabledRef = useRef(scannerEnabled);
  scannerEnabledRef.current = scannerEnabled;
  const scannerConnectionRef = useRef(scannerConnection);
  scannerConnectionRef.current = scannerConnection;
  const scannerReportRef = useRef(scannerReport);
  scannerReportRef.current = scannerReport;
  const multiViewActiveRef = useRef(multiViewActive);
  multiViewActiveRef.current = multiViewActive;
  const capturedViewsRef = useRef(capturedViews);
  capturedViewsRef.current = capturedViews;
  const workspaceOpenRef = useRef(workspaceOpen);
  workspaceOpenRef.current = workspaceOpen;
  const scannerReportComplete = scannerReport?.dimensions !== undefined;

  const videoRef = useRef<HTMLVideoElement>(null);
  const skeletonCanvasRef = useRef<HTMLCanvasElement>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const landmarkSmoothingRef = useRef<NormalizedPoint[][]>([]);
  const lastLandmarkTimestampRef = useRef<number | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const lockedScanTargetRef = useRef<LockedScanTarget | null>(null);
  const objectTargetLockedRef = useRef(false);
  const scanSessionRef = useRef<ScanSessionMetadata | null>(null);
  const startMultiViewInFlightRef = useRef(false);
  const captureViewInFlightRef = useRef(false);
  const scanFistStartedAtRef = useRef<number | null>(null);
  const scanFistTriggeredRef = useRef(false);
  const scanGestureCooldownUntilRef = useRef(0);
  const hologramLockedRef = useRef(false);
  const hologramPositionRef = useRef<HologramPosition | null>(null);
  const hologramGestureRef = useRef<HologramGesture | null>(null);
  const hologramPointerIdRef = useRef<number | null>(null);
  const lastHologramPositionUpdateAtRef = useRef(0);
  const nextScanTargetIdRef = useRef(0);
  const sliceStatusTimerRef = useRef<number | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const activeHoverRef = useRef<HudAction | null>(null);
  const handDetectedRef = useRef(false);
  const pinchingRef = useRef(false);
  const handCountRef = useRef(0);
  const onFissionGestureUpdateRef = useRef(onFissionGestureUpdate);
  onFissionGestureUpdateRef.current = onFissionGestureUpdate;
  const lastFrameSentAtRef = useRef(0);
  const lastObjectScanAtRef = useRef(0);
  const objectScanIntervalRef = useRef(OBJECT_SCAN_INITIAL_INTERVAL_MS);
  const lastDetectionCompletedAtRef = useRef(0);
  const scanRetryAtRef = useRef(0);
  const objectScanInFlightRef = useRef(false);
  const scanCandidateRef = useRef<ScanCandidate | null>(null);
  const scanAbortControllerRef = useRef<AbortController | null>(null);
  const imageDepthAbortControllerRef = useRef<AbortController | null>(null);
  const scannerSessionRef = useRef(0);
  const reconstructionAbortControllerRef = useRef<AbortController | null>(null);
  const reconstructionInFlightRef = useRef(false);
  const autoReconstructionSessionRef = useRef<string | null>(null);
  const lastWorkspaceHandUpdateAtRef = useRef(0);
  const capturedObjectNameRef = useRef<string | null>(null);
  const electronPinchOriginRef = useRef<NormalizedPoint | null>(null);
  const projectileIndexRef = useRef(0);
  const fissionPinchActiveRef = useRef(false);
  const fissionPinchDraggedRef = useRef(false);
  const fissionPinchStartRef = useRef<[NormalizedPoint, NormalizedPoint] | null>(null);
  const fissionPinchStartSeparationCmRef = useRef<number | null>(null);
  const fissionPinchSpreadCmRef = useRef(0);
  const fissionPinchHandsRef = useRef<[FissionCoordinate, FissionCoordinate] | null>(null);
  const splitTriggeredRef = useRef(false);
  const mergeTriggeredRef = useRef(false);
  const previousHandSeparationRef = useRef<number | null>(null);
  const atomGrabRef = useRef(false);
  const atomScreenPositionRef = useRef({ x: 0.5, y: 0.5 });
  const fistActiveRef = useRef(false);
  const lastSpreadZoomAtRef = useRef(0);
  const bridgeReconnectRequestedRef = useRef(false);
  const visualOnlyElementRef = useRef(false);
  const sendControlRef = useRef<(event: string, value?: number) => void>(() => {});
  const selectElementRef = useRef<(atomicNumber: number) => void>(() => {});
  const connectBackendRef = useRef<() => void>(() => {});
  const closeHudRef = useRef<() => void>(() => {});
  const startScannerRef = useRef<() => void>(() => {});
  const stopScannerRef = useRef<() => void>(() => {});

  const updateHologramPosition = (position: HologramPosition | null) => {
    hologramPositionRef.current = position;
    setHologramPosition(position);
  };

  const updateHologramLock = (locked: boolean) => {
    hologramLockedRef.current = locked;
    setHologramLocked(locked);
  };

  const updateObjectTargetLock = (locked: boolean) => {
    if (locked) {
      const target = lockedScanTargetRef.current;
      if (!target || target.confidence < 0.25) {
        setLastAction("A confident YOLO object is required before locking.");
        return false;
      }
      objectTargetLockedRef.current = true;
      setObjectTargetLocked(true);
      setScanSubtitle(
        `OBJECT LOCKED · ${target.label} · YOLO identity retained while it moves.`,
      );
      setLastAction(`Closed-fist lock selected the YOLO ${target.label}.`);
      return true;
    }

    objectTargetLockedRef.current = false;
    setObjectTargetLocked(false);
    multiViewActiveRef.current = false;
    setMultiViewActive(false);
    scanFistStartedAtRef.current = null;
    scanFistTriggeredRef.current = true;
    scanGestureCooldownUntilRef.current = performance.now() + 1200;
    setScanSubtitle(
      "Object lock released. Close and hold a fist again to select the current YOLO object.",
    );
    setLastAction("Selected YOLO object unlocked.");
    return true;
  };

  const toggleObjectTargetLock = () => {
    updateObjectTargetLock(!objectTargetLockedRef.current);
  };

  const handleUploadHologramImage = (file: File) => {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type.toLowerCase())) {
      setScannerError("Choose a PNG, JPEG, or WebP image for the hologram.");
      return;
    }

    imageDepthAbortControllerRef.current?.abort();
    const request = new AbortController();
    imageDepthAbortControllerRef.current = request;
    setUploadedHologram(null);
    setWorkspaceOpen(false);
    setImageHologramStatus(
      "Preparing image · estimating depth · generating textured 3D geometry…",
    );
    setScannerError(null);

    const imageUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(imageUrl);
      if (request.signal.aborted) return;
      if (!image.naturalWidth || !image.naturalHeight) {
        imageDepthAbortControllerRef.current = null;
        setImageHologramStatus(null);
        setScannerError("The selected image has no readable dimensions.");
        return;
      }

      const objectName = file.name.replace(/\.[^.]+$/, "").trim() || "Uploaded object";
      void generateSingleImage3D(file, objectName, request.signal)
        .then((result) => {
          if (request.signal.aborted) return;
          imageDepthAbortControllerRef.current = null;
          setUploadedHologram({
            objectName: result.objectName,
            depthMap: result.depthMap,
            glb: result.glb,
            views: [
              {
                angleId: "front",
                image: file,
                capturedAt: new Date().toISOString(),
                width: image.naturalWidth,
                height: image.naturalHeight,
              },
            ],
          });
          setImageHologramStatus(null);
          setScannerError(null);
          setWorkspaceHandPosition(null);
          setWorkspaceHandPose("unknown");
          setWorkspaceOpen(true);
        })
        .catch((error: unknown) => {
          if (request.signal.aborted) return;
          imageDepthAbortControllerRef.current = null;
          setImageHologramStatus(null);
          setScannerError(
            `3D depth estimation failed: ${
              error instanceof Error
                ? error.message
                : "The local depth model could not process this image."
            }`,
          );
        });
    };
    image.onerror = () => {
      URL.revokeObjectURL(imageUrl);
      if (request.signal.aborted) return;
      imageDepthAbortControllerRef.current = null;
      setImageHologramStatus(null);
      setScannerError("The selected image could not be decoded.");
    };
    image.src = imageUrl;
  };

  const startScanner = () => {
    scannerSessionRef.current += 1;
    reconstructionAbortControllerRef.current?.abort();
    reconstructionAbortControllerRef.current = null;
    multiViewActiveRef.current = false;
    setMultiViewActive(false);
    capturedViewsRef.current = [];
    setCapturedViews([]);
    setSelectedViewAngle("front");
    setReconstructionStatus(reconstruction ? "ready" : "idle");
    setReconstructionMessage(reconstruction?.message ?? null);
    setWorkspaceOpen(false);
    capturedObjectNameRef.current = null;
    scanAbortControllerRef.current?.abort();
    scanAbortControllerRef.current = null;
    objectScanInFlightRef.current = false;
    scannerEnabledRef.current = true;
    setScannerEnabled(true);
    objectTargetLockedRef.current = false;
    setObjectTargetLocked(false);
    scanSessionRef.current = null;
    setScanSession(null);
    startMultiViewInFlightRef.current = false;
    captureViewInFlightRef.current = false;
    setIsStartingMultiView(false);
    setIsCapturingView(false);
    setCaptureInProgressAngle(null);
    setScannerReport(null);
    scannerReportRef.current = null;
    updateHologramLock(false);
    updateHologramPosition(null);
    setHologramZoom(1);
    setHologramRotation(0);
    hologramGestureRef.current = null;
    setScannerError(null);
    setScannerStage(cameraStatus === "active" ? "object_detection" : "camera_initialization");
    setScannerProgress(cameraStatus === "active" ? 15 : 0);
    setLockedScanTarget(null);
    lockedScanTargetRef.current = null;
    scanCandidateRef.current = null;
    lastObjectScanAtRef.current = 0;
    objectScanIntervalRef.current = OBJECT_SCAN_INITIAL_INTERVAL_MS;
    lastDetectionCompletedAtRef.current = 0;
    scanRetryAtRef.current = 0;
    setScannerMetrics({
      trackingFps: 0,
      detectionFps: 0,
      inferenceMs: null,
      requestMs: null,
    });
    setScanSubtitle("Looking for an object in the camera view.");
  };
  startScannerRef.current = startScanner;

  const stopScanner = () => {
    scannerSessionRef.current += 1;
    scannerEnabledRef.current = false;
    setScannerEnabled(false);
    objectTargetLockedRef.current = false;
    setObjectTargetLocked(false);
    scanSessionRef.current = null;
    setScanSession(null);
    startMultiViewInFlightRef.current = false;
    captureViewInFlightRef.current = false;
    setIsStartingMultiView(false);
    setIsCapturingView(false);
    setCaptureInProgressAngle(null);
    scanAbortControllerRef.current?.abort();
    scanAbortControllerRef.current = null;
    objectScanInFlightRef.current = false;
    scanCandidateRef.current = null;
    setScannerReport(null);
    scannerReportRef.current = null;
    updateHologramLock(false);
    updateHologramPosition(null);
    hologramGestureRef.current = null;
    setScannerProgress(0);
    setScannerStage("camera_initialization");
    setLockedScanTarget(null);
    lockedScanTargetRef.current = null;
    setScanSubtitle("Scanning paused. Start a scan to resume local AI detection.");
  };
  stopScannerRef.current = stopScanner;

  const startMultiViewCapture = async () => {
    if (
      !scannerEnabledRef.current ||
      !lockedScanTargetRef.current ||
      !objectTargetLockedRef.current ||
      startMultiViewInFlightRef.current ||
      captureViewInFlightRef.current
    ) {
      setReconstructionMessage(
        "Lock a selected YOLO object with a closed fist or the object-lock button before starting multi-view capture.",
      );
      return;
    }
    const target = lockedScanTargetRef.current;
    startMultiViewInFlightRef.current = true;
    setIsStartingMultiView(true);
    setReconstructionStatus("building");
    setReconstructionMessage("Creating a permanent folder for this scan session…");
    try {
      const session = await createScanSession(
        target.label,
        target.confidence,
        new AbortController().signal,
      );
      if (
        !objectTargetLockedRef.current ||
        lockedScanTargetRef.current?.id !== target.id ||
        !scannerEnabledRef.current
      ) {
        setReconstructionStatus("idle");
        setReconstructionMessage(
          `Saved empty scan session ${session.folderName}; relock the selected object to begin a new session.`,
        );
        return;
      }
      scanSessionRef.current = session;
      setScanSession(session);
      multiViewActiveRef.current = true;
      setMultiViewActive(true);
      capturedObjectNameRef.current = target.label;
      capturedViewsRef.current = [];
      setCapturedViews([]);
      setSelectedViewAngle("front");
      reconstructionAbortControllerRef.current?.abort();
      reconstructionAbortControllerRef.current = null;
      setReconstructionStatus("idle");
      setReconstructionMessage(
        "Scan folder ready. Capture the locked object at each selected direction; each view is validated and saved before its counter advances.",
      );
      setReconstruction(null);
      setWorkspaceOpen(false);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not create scan storage.";
      console.error("Could not create the permanent scan session.", error);
      setReconstructionStatus("error");
      setReconstructionMessage(`Scan storage failed: ${message}`);
    } finally {
      startMultiViewInFlightRef.current = false;
      setIsStartingMultiView(false);
    }
  };

  const reportCaptureFailure = async (
    angleId: MultiViewAngleId,
    message: string,
  ) => {
    setReconstructionStatus("error");
    setReconstructionMessage(message);
    const sessionId = scanSessionRef.current?.sessionId;
    if (!sessionId) return;
    try {
      const failedSession = await recordCaptureFailure(
        sessionId,
        angleId,
        message,
        new AbortController().signal,
      );
      if (scanSessionRef.current?.sessionId === sessionId) {
        scanSessionRef.current = failedSession;
        setScanSession(failedSession);
      }
    } catch (error) {
      const storageError =
        error instanceof Error ? error.message : "Capture failure status could not be saved.";
      console.error("Could not save capture failure status.", error);
      setReconstructionMessage(
        `${message} Failure details could not be saved: ${storageError}`,
      );
    }
  };

  const captureSelectedView = async (
    requestedAngle: MultiViewAngleId = selectedViewAngle,
  ) => {
    if (captureViewInFlightRef.current) return;
    const angleId = requestedAngle;
    setSelectedViewAngle(angleId);
    const video = videoRef.current;
    const target = lockedScanTargetRef.current;
    if (
      !multiViewActiveRef.current ||
      !scannerEnabledRef.current ||
      !video ||
      video.videoWidth < 32 ||
      video.videoHeight < 32 ||
      !target ||
      !objectTargetLockedRef.current ||
      !scanSessionRef.current ||
      captureViewInFlightRef.current
    ) {
      await reportCaptureFailure(
        angleId,
        "Keep the camera active and the selected YOLO object locked before capturing this view.",
      );
      return;
    }
    if (performance.now() - target.updatedAt > 3000) {
      await reportCaptureFailure(
        angleId,
        "The object detector has not recently confirmed this target. Keep it visible and try again.",
      );
      return;
    }

    const [x, y, width, height] = target.normalizedBbox;
    const sourceLeft = Math.max(0, Math.floor(x * video.videoWidth));
    const sourceTop = Math.max(0, Math.floor(y * video.videoHeight));
    const sourceWidth = Math.min(
      video.videoWidth - sourceLeft,
      Math.ceil(width * video.videoWidth),
    );
    const sourceHeight = Math.min(
      video.videoHeight - sourceTop,
      Math.ceil(height * video.videoHeight),
    );
    if (sourceWidth < 16 || sourceHeight < 16) {
      await reportCaptureFailure(
        angleId,
        "The locked object is too small in the camera frame. Move it closer and retry.",
      );
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const context = canvas.getContext("2d");
    if (!context) {
      await reportCaptureFailure(
        angleId,
        "This browser could not prepare the captured image.",
      );
      return;
    }
    captureViewInFlightRef.current = true;
    setIsCapturingView(true);
    setCaptureInProgressAngle(angleId);
    context.fillStyle = "#111827";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const padding = Math.max(sourceWidth, sourceHeight) * 0.08;
    const cropLeft = Math.max(0, sourceLeft - padding);
    const cropTop = Math.max(0, sourceTop - padding);
    const cropRight = Math.min(
      video.videoWidth,
      sourceLeft + sourceWidth + padding,
    );
    const cropBottom = Math.min(
      video.videoHeight,
      sourceTop + sourceHeight + padding,
    );
    const cropWidth = cropRight - cropLeft;
    const cropHeight = cropBottom - cropTop;
    const scale = Math.min(448 / cropWidth, 448 / cropHeight);
    const drawnWidth = cropWidth * scale;
    const drawnHeight = cropHeight * scale;
    context.drawImage(
      video,
      cropLeft,
      cropTop,
      cropWidth,
      cropHeight,
      (512 - drawnWidth) / 2,
      (512 - drawnHeight) / 2,
      drawnWidth,
      drawnHeight,
    );

    try {
      const image = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error("The browser could not encode this camera view."));
          },
          "image/jpeg",
          0.82,
        );
      });
      if (image.size > 2 * 1024 * 1024) {
        throw new Error("Captured image exceeds the local scanner's 2 MB limit.");
      }
      const capture: CapturedObjectView = {
        angleId,
        image,
        capturedAt: new Date().toISOString(),
        width: canvas.width,
        height: canvas.height,
      };
      const currentSessionId = scanSessionRef.current?.sessionId;
      if (!currentSessionId) {
        throw new Error("The scan storage session is no longer active.");
      }
      const storedSession = await saveCapturedView(
        currentSessionId,
        capture,
        new AbortController().signal,
      );
      const storedView = storedSession.capturedViews.find(
        (view) => view.angleId === angleId,
      );
      if (!storedView) {
        throw new Error("Storage did not confirm the selected angle.");
      }
      if (scanSessionRef.current?.sessionId !== currentSessionId) return;
      const confirmedCapture: CapturedObjectView = {
        ...capture,
        capturedAt: storedView.capturedAt,
        width: storedView.width,
        height: storedView.height,
      };
      const nextViews = [
        ...capturedViewsRef.current.filter(
          (view) => view.angleId !== angleId,
        ),
        confirmedCapture,
      ];
      scanSessionRef.current = storedSession;
      setScanSession(storedSession);
      capturedViewsRef.current = nextViews;
      setCapturedViews(nextViews);
      setReconstruction(null);
      setReconstructionStatus("idle");
      autoReconstructionSessionRef.current = null;
      const angle = MULTI_VIEW_ANGLES.find(
        (item) => item.id === angleId,
      );
      const remaining = MULTI_VIEW_ANGLES.filter(
        (item) => !nextViews.some((view) => view.angleId === item.id),
      );
      setReconstructionMessage(
        `${angle?.label ?? "Selected"} view validated and saved. ${
          remaining.length
            ? `Next recommended: ${remaining[0]?.label}.`
            : "All guidance angles captured."
        }`,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not capture this view.";
      await reportCaptureFailure(angleId, message);
    } finally {
      captureViewInFlightRef.current = false;
      setIsCapturingView(false);
      setCaptureInProgressAngle(null);
    }
  };

  const capturedViewAngles = capturedViews.map((view) => view.angleId);
  const hasReconstructionCoverage =
    capturedViews.length >= 6 &&
    REQUIRED_RECONSTRUCTION_ANGLES.every((required) =>
      capturedViewAngles.includes(required),
    ) &&
    (capturedViewAngles.includes("top") ||
      capturedViewAngles.includes("bottom"));

  const reconstructCapturedViews = async () => {
    const activeScan = scanSessionRef.current;
    if (
      !hasReconstructionCoverage ||
      !capturedObjectNameRef.current ||
      !activeScan ||
      reconstructionInFlightRef.current
    ) {
      setReconstructionStatus("error");
      setReconstructionMessage(
        "Lock an object, start a saved scan session, and capture six views including front, right, back, left and top or bottom before reconstructing.",
      );
      return;
    }
    reconstructionInFlightRef.current = true;
    reconstructionAbortControllerRef.current?.abort();
    const controller = new AbortController();
    reconstructionAbortControllerRef.current = controller;
    setReconstructionStatus("building");
    setReconstructionMessage(
      "Saving reconstruction status, checking image identity, and triangulating stable visual features. Plain, reflective or blurry objects may not yield enough points.",
    );
    let completedReconstruction: MultiViewReconstruction | null = null;
    try {
      const buildingMetadata = await setScanReconstructionStatus(
        activeScan.sessionId,
        "building",
        "Checking captured view identity and matching stable image features.",
        controller.signal,
      );
      if (reconstructionAbortControllerRef.current !== controller) return;
      if (scanSessionRef.current?.sessionId === activeScan.sessionId) {
        scanSessionRef.current = buildingMetadata;
        setScanSession(buildingMetadata);
      }
      const result = await reconstructMultiViewObject(
        capturedObjectNameRef.current,
        capturedViewsRef.current,
        controller.signal,
      );
      if (reconstructionAbortControllerRef.current !== controller) return;
      completedReconstruction = result;
      setReconstruction(result);
      const savedMetadata = await saveScanReconstruction(
        activeScan.sessionId,
        result,
        controller.signal,
      );
      if (reconstructionAbortControllerRef.current !== controller) return;
      if (scanSessionRef.current?.sessionId === activeScan.sessionId) {
        scanSessionRef.current = savedMetadata;
        setScanSession(savedMetadata);
      }
      setReconstruction(result);
      setReconstructionStatus("ready");
      setReconstructionMessage(result.message);
      setWorkspaceOpen(true);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      const message =
        error instanceof Error
          ? error.message
          : "The local multi-view reconstruction failed.";
      console.error("Local multi-view reconstruction failed.", error);
      let storageMessage = "";
      if (scanSessionRef.current?.sessionId === activeScan.sessionId) {
        try {
          const failedMetadata = await setScanReconstructionStatus(
            activeScan.sessionId,
            "failed",
            message,
            new AbortController().signal,
          );
          scanSessionRef.current = failedMetadata;
          setScanSession(failedMetadata);
        } catch (statusError) {
          const statusMessage =
            statusError instanceof Error
              ? statusError.message
              : "Could not save reconstruction failure status.";
          console.error("Could not save the reconstruction failure status.", statusError);
          storageMessage = ` Scan status could not be saved: ${statusMessage}`;
        }
      }
      if (completedReconstruction) setReconstruction(completedReconstruction);
      setReconstructionStatus("error");
      setReconstructionMessage(
        completedReconstruction
          ? `Sparse reconstruction exists in memory but permanent PLY storage failed: ${message}${storageMessage}`
          : `${message}${storageMessage}`,
      );
    } finally {
      if (reconstructionAbortControllerRef.current === controller) {
        reconstructionAbortControllerRef.current = null;
      }
      reconstructionInFlightRef.current = false;
    }
  };

  useEffect(() => {
    const activeSessionId = scanSession?.sessionId;
    if (
      !multiViewActive ||
      !hasReconstructionCoverage ||
      reconstructionStatus !== "idle" ||
      !activeSessionId ||
      autoReconstructionSessionRef.current === activeSessionId
    ) {
      return;
    }
    autoReconstructionSessionRef.current = activeSessionId;
    void reconstructCapturedViews();
  }, [
    capturedViews,
    hasReconstructionCoverage,
    multiViewActive,
    reconstructionStatus,
    scanSession,
  ]);

  useEffect(() => {
    if (!isOpen || displayMode !== "scanning") return;
    let disposed = false;
    let checking = false;
    let request: AbortController | null = null;
    const checkHealth = async () => {
      if (checking || disposed) return;
      checking = true;
      request = new AbortController();
      try {
        const health = await getScannerHealth(request.signal);
        if (disposed) return;
        if (health.modelsReady && health.status === "ok") {
          setScannerConnection("ready");
          setScannerError((current) =>
            current === "Local AI scanner service is unavailable." ||
            current === "Local AI models are still loading."
              ? null
              : current,
          );
        } else {
          setScannerConnection("checking");
          setScannerError("Local AI models are still loading.");
        }
      } catch (error) {
        if (disposed || (error instanceof DOMException && error.name === "AbortError")) {
          return;
        }
        setScannerConnection("offline");
        setScannerError("Local AI scanner service is unavailable.");
      } finally {
        checking = false;
        request = null;
      }
    };

    void checkHealth();
    const timer = window.setInterval(() => void checkHealth(), 3000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      request?.abort();
    };
  }, [displayMode, isOpen]);

  const simulateLocalControl = (event: string, value?: number) => {
    if (event === "select_material") {
      const material = {
        1: {
          element: "Water",
          symbol: "H2O",
          matter_label: "Water (H2O)",
          mass_number: 18,
          mass_u: 18.01528,
          protons: 10,
          neutrons: 8,
          electrons: 10,
          electron_shells: [2, 8],
          pair_symbols: ["H", "O", "H"],
        },
        2: {
          element: "Phone materials",
          symbol: "Si",
          matter_label: "Phone materials (Si/Li proxy)",
          mass_number: 28,
          mass_u: 28.085,
          protons: 14,
          neutrons: 14,
          electrons: 14,
          electron_shells: [2, 8, 4],
          pair_symbols: undefined,
        },
        3: {
          element: "Silicon dioxide",
          symbol: "SiO2",
          matter_label: "Silicon dioxide (SiO2)",
          mass_number: 60,
          mass_u: 60.083,
          protons: 30,
          neutrons: 30,
          electrons: 30,
          electron_shells: [2, 8, 18, 2],
          pair_symbols: ["Si", "O", "O"],
        },
        4: {
          element: "Cellulose",
          symbol: "C",
          matter_label: "Cellulose (C6H10O5)",
          mass_number: 162,
          mass_u: 162.14,
          protons: 86,
          neutrons: 76,
          electrons: 86,
          electron_shells: [2, 8, 18, 32, 26],
          pair_symbols: ["C", "O"],
        },
        5: {
          element: "Iron",
          symbol: "Fe",
          matter_label: "Iron (Fe)",
          mass_number: 56,
          mass_u: 55.934936,
          protons: 26,
          neutrons: 30,
          electrons: 26,
          electron_shells: [2, 8, 14, 2],
          pair_symbols: undefined,
        },
        6: {
          element: "Copper",
          symbol: "Cu",
          matter_label: "Copper (Cu)",
          mass_number: 63,
          mass_u: 62.929598,
          protons: 29,
          neutrons: 34,
          electrons: 29,
          electron_shells: [2, 8, 18, 1],
          pair_symbols: undefined,
        },
        7: {
          element: "Uranium-235",
          symbol: "U",
          matter_label: "Uranium-235 (U-235)",
          mass_number: 235,
          mass_u: 235.04393,
          protons: 92,
          neutrons: 143,
          electrons: 92,
          electron_shells: [2, 8, 18, 32, 21, 9, 2],
          pair_symbols: undefined,
        },
        8: {
          element: "Carbon",
          symbol: "C",
          matter_label: "Carbon-12 (C)",
          mass_number: 12,
          mass_u: 12,
          protons: 6,
          neutrons: 6,
          electrons: 6,
          electron_shells: [2, 4],
          pair_symbols: undefined,
        },
      }[value ?? 0];
      if (!material) return;
      setTelemetry((previous) => ({
        ...previous,
        ...material,
        orbital_shell: material.electron_shells.length,
        pair_charges: undefined,
        charge_e: 0,
        energy_ev: 0,
        electron_injected_at: undefined,
        fission_products: [],
        reaction_telemetry: `Scanned material: ${material.matter_label}.`,
        status: [`Illustrative material mapping for ${material.matter_label}.`],
      }));
      setLastAction(`${material.matter_label} selected from the object scan.`);
    } else if (event === "inject_electron") {
      const affinities: Record<string, number> = {
        H: 0.754,
        C: 1.262,
        O: 1.461,
        Na: 0.548,
        Li: 0.618,
        Si: 1.39,
        Cl: 3.613,
        Fe: 0.151,
        Cu: 1.235,
        Au: 2.309,
      };
      setTelemetry((previous) => {
        const charge = (previous.charge_e ?? 0) - 1;
        const energy = affinities[previous.symbol ?? ""] ?? 0;
        const shell = previous.orbital_shell ?? previous.electron_shells?.length ?? 1;
        const matter = previous.matter_label ?? previous.element ?? "Atom";
        const reaction =
          `INJECTED: n=${shell} electron -> ${matter} ion | ` +
          `Charge: ${charge >= 0 ? "+" : ""}${charge}e | ` +
          (energy ? `+${energy.toFixed(2)} eV electron affinity` : "energy not tabulated");
        return {
          ...previous,
          electrons: (previous.electrons ?? 1) + 1,
          charge_e: charge,
          energy_ev: energy,
          electron_injected_at: Date.now(),
          reaction_telemetry: reaction,
          status: ["Illustrative electron-attachment simulation."],
        };
      });
      setLastAction("Electron injected in the local visual simulation.");
    } else if (event === "trigger_fission") {
      if (telemetry.symbol === "U" && telemetry.mass_number === 235) {
        setTelemetry((previous) => ({
          ...previous,
          fission_products: [
            { symbol: "Ba", mass_number: 141 },
            { symbol: "Kr", mass_number: 92 },
          ],
          pair_symbols: undefined,
          pair_charges: undefined,
          kinetic_energy_mev: 200,
          reaction_telemetry:
            "CRACKED: Barium-141 + Krypton-92 + 3 neutrons | +200 MeV",
          status: ["Illustrative U-235 fission · 200 MeV · 3 neutrons"],
        }));
        setLastAction("U-235 split in the local visual simulation.");
      } else if (telemetry.pair_symbols?.length) {
        setTelemetry((previous) => ({
          ...previous,
          pair_symbols: undefined,
          pair_charges: undefined,
          status: ["Illustrative chemical bond separation."],
        }));
        setLastAction("The local atom pair was pulled apart.");
      } else {
        setTelemetry((previous) => ({
          ...previous,
          status: ["Select U-235 to demonstrate nuclear fission."],
        }));
        setLastAction("Select U-235 before triggering fission.");
      }
    } else if (event === "clap_merge") {
      setTelemetry((previous) => ({
        ...previous,
        element: "Sodium chloride",
        symbol: "NaCl",
        mass_number: 58,
        mass_u: 58.439769,
        matter_label: "Sodium chloride (NaCl)",
        protons: 28,
        neutrons: 30,
        electrons: 28,
        electron_shells: [2, 8, 18],
        orbital_shell: 3,
        charge_e: 0,
        energy_ev: 0,
        pair_symbols: ["Na", "Cl"],
        pair_charges: [1, -1],
        fission_products: [],
        reaction_telemetry: "Sodium and chlorine merged into an illustrative NaCl unit.",
        status: ["Illustrative NaCl ionic-bond synthesis."],
      }));
      setLastAction("Sodium and chlorine merged in the local visual simulation.");
    } else if (event === "slingshot_fire") {
      const speed = Math.min(0.99, Math.max(0.05, telemetry.speed_fraction_c ?? 0.05));
      const gamma = 1 / Math.sqrt(1 - speed * speed);
      const restEnergy =
        PROJECTILE_REST_ENERGY_MEV[telemetry.projectile ?? "electron"] ?? 0.511;
      const velocity = speed * 299_792.458;
      const kineticEnergy = (gamma - 1) * restEnergy;
      setTelemetry((previous) => ({
        ...previous,
        velocity_km_s: velocity,
        kinetic_energy_mev: kineticEnergy,
        travelled_distance_fm: 0.84,
        projectile_fired_at: Date.now(),
        impact_result: "Illustrative launch; no local target collision is calculated.",
        reaction_telemetry:
          `Accelerator: ${telemetry.projectile ?? "electron"} at ${speed.toFixed(2)}c | ` +
          `${velocity.toFixed(0)} km/s | ${kineticEnergy.toPrecision(3)} MeV | 0.84 fm`,
        status: ["Browser fallback uses illustrative relativistic kinematics."],
      }));
      setQuantumJump((value) => value + 1);
      setLastAction(`${telemetry.projectile ?? "Particle"} fired in the local visual simulation.`);
    } else if (event === "counter_clockwise_rewind") {
      setTelemetry((previous) => ({
        ...previous,
        pair_symbols: undefined,
        pair_charges: undefined,
        fission_products: [],
        travelled_distance_fm: 0,
        kinetic_energy_mev: undefined,
        impact_result: undefined,
        projectile_fired_at: undefined,
        status: ["Local visual state rewound to a single intact atom."],
      }));
      setHandInteraction((previous) => ({
        ...previous,
        grabbed: false,
        stress: 0,
        tension: null,
      }));
      atomGrabRef.current = false;
      atomScreenPositionRef.current = { x: 0.5, y: 0.5 };
      setLastAction("Local visual simulation rewound.");
    } else if (event === "fist_lock") {
      setTelemetry((previous) => {
        const locked = !previous.locked;
        return {
          ...previous,
          locked,
          status: [locked ? "Atom locked in the local view." : "Atom unlocked in the local view."],
        };
      });
      setLastAction("Atom lock toggled in the local visual simulation.");
    }
  };

  const selectCompound = (formula: "H2O" | "NaCl") => {
    if (formula === "H2O") {
      sendControl("select_material", 1);
      setLastAction("Water molecule selected in the local visual simulation.");
      return;
    }

    sendControl("clap_merge");
    setLastAction("Sodium chloride selected in the visual simulation.");
  };

  sendControlRef.current = (event, value) => {
    if (event === "select_material") visualOnlyElementRef.current = false;
    simulateLocalControl(event, value);
    if (visualOnlyElementRef.current) return;
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(JSON.stringify({ type: "control", event, value }));
    } catch (error) {
      setBridgeError(
        error instanceof Error ? error.message : "Could not send a lab control.",
      );
      setBridgeStatus("error");
    }
  };

  const sendControl = (event: string, value?: number) => {
    sendControlRef.current(event, value);
  };

  const activateAction = useCallback((action: HudAction) => {
    const selected = HUD_ACTIONS.find((item) => item.id === action);
    if (!selected) return;
    setActiveAction(action);
    setLastAction(`${selected.label} display selected.`);
    if (action === "atom" || action === "molecule" || action === "scan") {
      const nextMode =
        action === "atom" ? "atom" : action === "molecule" ? "molecule" : "scanning";
      displayModeRef.current = nextMode;
      setDisplayMode(nextMode);
      setScanSubtitle(
        nextMode === "scanning"
          ? "Looking for an object in the camera view."
          : "Atom hologram active. Select Scanning Mode to classify an object.",
      );
      scanCandidateRef.current = null;
      previousHandSeparationRef.current = null;
      lockedScanTargetRef.current = null;
      setLockedScanTarget(null);
      setSliceRevision(0);
      setSliceStatus(null);
      if (sliceStatusTimerRef.current !== null) {
        window.clearTimeout(sliceStatusTimerRef.current);
        sliceStatusTimerRef.current = null;
      }
      if (nextMode === "scanning") {
        startScannerRef.current();
        lastObjectScanAtRef.current = 0;
        atomGrabRef.current = false;
        setHandInteraction((previous) => ({
          ...previous,
          grabbed: false,
          stress: 0,
          tension: null,
        }));
      } else {
        stopScannerRef.current();
      }
    }
    const backendEvents: Record<HudAction, string> = {
      scan: "point",
      atom: "zoom_in",
      molecule: "zoom_in",
      energy: "slingshot_fire",
      focus: "fist_lock",
    };
    sendControlRef.current(backendEvents[action]);
    if (action === "atom") {
      setQuantumJump((value) => value + 1);
      setTelemetry((previous) => ({
        ...previous,
        zoom_level: Math.min(4, (previous.zoom_level ?? 1) + 1),
      }));
    }
  }, []);

  const updateTelemetry = (candidate: LabTelemetry | undefined) => {
    if (!candidate || visualOnlyElementRef.current) return;
    setTelemetry((previous) =>
      JSON.stringify({ ...previous, ...candidate }) === JSON.stringify(previous)
        ? previous
        : { ...previous, ...candidate },
    );
  };

  const connectBackend = () => {
    setBridgeError(null);
    if (!accessToken.trim()) {
      bridgeReconnectRequestedRef.current = false;
      setBridgeError("Paste the session token printed by the Python server.");
      setBridgeStatus("error");
      return;
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(webSocketUrl);
    } catch {
      bridgeReconnectRequestedRef.current = false;
      setBridgeError("Enter a valid WebSocket URL, such as ws://127.0.0.1:8050/ws.");
      setBridgeStatus("error");
      return;
    }
    if (!["ws:", "wss:"].includes(parsedUrl.protocol)) {
      bridgeReconnectRequestedRef.current = false;
      setBridgeError("The bridge URL must use ws:// or wss://.");
      setBridgeStatus("error");
      return;
    }

    bridgeReconnectRequestedRef.current = true;
    socketRef.current?.close(1000, "Replacing the QuantumLearn bridge connection.");
    setBridgeStatus("connecting");
    const socket = new WebSocket(parsedUrl.toString());
    socketRef.current = socket;
    socket.onopen = () => {
      if (socketRef.current !== socket) return;
      socket.send(JSON.stringify({ type: "auth", token: accessToken.trim() }));
    };
    socket.onmessage = (event) => {
      if (socketRef.current !== socket) return;
      try {
        const message = JSON.parse(String(event.data)) as WirePayload;
        if (message.type === "ready") {
          setBridgeStatus("connected");
          setBridgeError(null);
          updateTelemetry(message.overlay?.payload);
        } else if (message.type === "overlay") {
          updateTelemetry(message.payload);
        } else {
          updateTelemetry(message.overlay?.payload);
          if (message.type === "error") {
            setBridgeError(message.message ?? "The Python bridge rejected a message.");
          }
        }
      } catch (error) {
        setBridgeError(
          error instanceof Error ? error.message : "The bridge sent unreadable data.",
        );
        setBridgeStatus("error");
      }
    };
    socket.onerror = () => {
      if (socketRef.current === socket) {
        setBridgeError("Could not reach the Python bridge. Check that port 8050 is running.");
        setBridgeStatus("error");
      }
    };
    socket.onclose = (event) => {
      if (socketRef.current === socket) {
        socketRef.current = null;
        if (event.code === 1008) {
          bridgeReconnectRequestedRef.current = false;
          setBridgeError("Bridge rejected the connection. Check the session token and allowed origin.");
          setBridgeStatus("error");
        } else {
          setBridgeStatus("disconnected");
        }
      }
    };
  };
  connectBackendRef.current = connectBackend;

  useEffect(() => {
    if (!isOpen) return;
    const retry = window.setInterval(() => {
      if (!bridgeReconnectRequestedRef.current || !accessToken.trim()) return;
      const socket = socketRef.current;
      if (
        socket &&
        (socket.readyState === WebSocket.CONNECTING ||
          socket.readyState === WebSocket.OPEN)
      ) {
        return;
      }
      if (bridgeStatus === "connected" || bridgeStatus === "connecting") return;
      connectBackendRef.current();
    }, 2000);
    return () => window.clearInterval(retry);
  }, [accessToken, bridgeStatus, isOpen]);

  const closeHud = () => {
    imageDepthAbortControllerRef.current?.abort();
    imageDepthAbortControllerRef.current = null;
    setImageHologramStatus(null);
    setUploadedHologram(null);
    stopTracks(mediaStreamRef.current);
    mediaStreamRef.current = null;
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    const video = videoRef.current;
    if (video) video.srcObject = null;
    const socket = socketRef.current;
    socketRef.current = null;
    if (
      socket &&
      (socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING)
    ) {
      socket.close(1000, "JARVIS HUD closed.");
    }
    bridgeReconnectRequestedRef.current = false;
    visualOnlyElementRef.current = false;
    atomGrabRef.current = false;
    stopScannerRef.current();
    setIsElementListOpen(false);
    setCameraRequested(false);
    lockedScanTargetRef.current = null;
    setLockedScanTarget(null);
    setSliceRevision(0);
    setSliceStatus(null);
    if (sliceStatusTimerRef.current !== null) {
      window.clearTimeout(sliceStatusTimerRef.current);
      sliceStatusTimerRef.current = null;
    }
    setCameraStatus("idle");
    setCameraError(null);
    setBridgeStatus("disconnected");
    setBridgeError(null);
    setAccessToken("");
    setIsMinimized(false);
    setIsTheater(false);
    setHandInteraction({
      position: null,
      grabbed: false,
      rotationX: 0,
      rotationY: 0,
      stress: 0,
      tension: null,
    });
    setIsOpen(false);
  };
  closeHudRef.current = closeHud;

  const stopCamera = () => {
    const stream = mediaStreamRef.current;
    mediaStreamRef.current = null;
    stopTracks(stream);
    const landmarker = landmarkerRef.current;
    landmarkerRef.current = null;
    landmarker?.close();
    if (videoRef.current) videoRef.current.srcObject = null;
    stopScannerRef.current();
    setCameraRequested(false);
    lockedScanTargetRef.current = null;
    setLockedScanTarget(null);
    setSliceRevision(0);
    setSliceStatus(null);
    if (sliceStatusTimerRef.current !== null) {
      window.clearTimeout(sliceStatusTimerRef.current);
      sliceStatusTimerRef.current = null;
    }
    setCameraStatus("idle");
    setCameraError(null);
    setHandDetected(false);
    setHandCount(0);
    setIsPinching(false);
    atomGrabRef.current = false;
    setHandInteraction((previous) => ({
      ...previous,
      grabbed: false,
      stress: 0,
      tension: null,
    }));
  };

  useEffect(() => {
    if (!lockedScanTarget) return;
    const targetId = lockedScanTarget.id;
    const detectionLatencyMs = Math.max(
      scannerMetrics.requestMs ?? 0,
      scannerMetrics.inferenceMs ?? 0,
    );
    const staleAfterMs = Math.max(
      3000,
      Math.min(10000, detectionLatencyMs * 2 + 1000),
    );
    const timer = window.setTimeout(() => {
      const current = lockedScanTargetRef.current;
      if (
        !hologramLockedRef.current &&
        !objectTargetLockedRef.current &&
        current?.id === targetId &&
        performance.now() - current.updatedAt >= staleAfterMs
      ) {
        lockedScanTargetRef.current = null;
        setLockedScanTarget(null);
        hologramPositionRef.current = null;
        setHologramPosition(null);
        setSliceRevision(0);
        setSliceStatus(null);
        if (displayModeRef.current === "scanning") {
          setScanSubtitle("Point at an object to lock and scan it.");
        }
      }
    }, staleAfterMs);
    return () => window.clearTimeout(timer);
  }, [
    hologramLocked,
    lockedScanTarget,
    scannerMetrics.inferenceMs,
    scannerMetrics.requestMs,
  ]);

  useEffect(
    () => () => {
      if (sliceStatusTimerRef.current !== null) {
        window.clearTimeout(sliceStatusTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!isOpen || !cameraRequested) return;

    let cancelled = false;
    let stream: MediaStream | null = null;
    let landmarker: HandLandmarker | null = null;
    let animationFrame = 0;
    let videoFrameCallbackId: number | null = null;
    let lastVideoTime = -1;
    let fpsWindowStartedAt = performance.now();
    let processedFrameCount = 0;
    const scanFrameCanvas = document.createElement("canvas");
    const scanFrameContext = scanFrameCanvas.getContext("2d");

    const updateHover = (action: HudAction | null) => {
      if (activeHoverRef.current === action) return;
      activeHoverRef.current = action;
      setHoveredAction(action);
    };

    const updateHand = (detected: boolean) => {
      if (handDetectedRef.current === detected) return;
      handDetectedRef.current = detected;
      setHandDetected(detected);
    };

    const updateHandCount = (count: number) => {
      if (handCountRef.current === count) return;
      handCountRef.current = count;
      setHandCount(count);
    };

    const endFissionPinch = (
      released: boolean,
      finalHands?: [FissionCoordinate, FissionCoordinate],
    ) => {
      if (!fissionPinchActiveRef.current) return;

      if (finalHands) fissionPinchHandsRef.current = finalHands;
      const hands = fissionPinchHandsRef.current;
      const dragged = fissionPinchDraggedRef.current;
      if (hands) {
        onFissionGestureUpdateRef.current?.({
          phase: released ? "release" : "cancel",
          hands,
          dragged,
          spreadDistanceCm: fissionPinchSpreadCmRef.current,
        });
        if (released && dragged) {
          sendControlRef.current("trigger_fission");
          setLastAction("Pinch drag released · daughter nuclei spawned at each hand.");
        }
      }

      fissionPinchActiveRef.current = false;
      fissionPinchDraggedRef.current = false;
      fissionPinchStartRef.current = null;
      fissionPinchStartSeparationCmRef.current = null;
      fissionPinchSpreadCmRef.current = 0;
      fissionPinchHandsRef.current = null;
      splitTriggeredRef.current = false;
    };

    const endHologramGesture = () => {
      const gesture = hologramGestureRef.current;
      if (gesture?.dragging) {
        updateHologramLock(true);
        setSliceStatus("Hologram locked at its current display position.");
        setLastAction("Hologram grabbed and locked.");
      }
      hologramGestureRef.current = null;
    };

    const clearTrackingOverlay = () => {
      endFissionPinch(false);
      endHologramGesture();
      const canvas = skeletonCanvasRef.current;
      if (canvas) {
        const context = canvas.getContext("2d");
        context?.clearRect(0, 0, canvas.width, canvas.height);
      }
      if (cursorRef.current) cursorRef.current.style.opacity = "0";
      updateHover(null);
      updateHand(false);
      updateHandCount(0);
      if (pinchingRef.current) {
        pinchingRef.current = false;
        setIsPinching(false);
      }
      setIsFistGesture(false);
      splitTriggeredRef.current = false;
      mergeTriggeredRef.current = false;
      previousHandSeparationRef.current = null;
      atomGrabRef.current = false;
      fistActiveRef.current = false;
      setHandInteraction({
        position: null,
        grabbed: false,
        rotationX: 0,
        rotationY: 0,
        stress: 0,
        tension: null,
      });
    };

    const streamFrameToBackend = (video: HTMLVideoElement, timestamp: number) => {
      const socket = socketRef.current;
      const canvas = frameCanvasRef.current;
      if (
        !socket ||
        socket.readyState !== WebSocket.OPEN ||
        !canvas ||
        timestamp - lastFrameSentAtRef.current < 250 ||
        socket.bufferedAmount > 700_000
      ) {
        return;
      }
      lastFrameSentAtRef.current = timestamp;
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (
            !blob ||
            socketRef.current !== socket ||
            socket.readyState !== WebSocket.OPEN ||
            blob.size > 2 * 1024 * 1024
          ) {
            return;
          }
          socket.send(blob);
        },
        "image/jpeg",
        0.68,
      );
    };

    const scanPointedObject = (
      video: HTMLVideoElement,
      indexTip: NormalizedPoint | null,
      timestamp: number,
    ) => {
      if (
        displayModeRef.current !== "scanning" ||
        !scannerEnabledRef.current ||
        scannerConnectionRef.current !== "ready" ||
        performance.now() < scanRetryAtRef.current ||
        (hologramLockedRef.current &&
          scannerReportRef.current?.dimensions !== undefined &&
          !objectTargetLockedRef.current &&
          !multiViewActiveRef.current) ||
        !scanFrameContext ||
        video.videoWidth === 0 ||
        video.videoHeight === 0 ||
        objectScanInFlightRef.current ||
        timestamp - lastObjectScanAtRef.current < objectScanIntervalRef.current
      ) {
        return;
      }
      lastObjectScanAtRef.current = timestamp;
      objectScanInFlightRef.current = true;
      const session = scannerSessionRef.current;
      const controller = new AbortController();
      scanAbortControllerRef.current = controller;
      scanFrameCanvas.width = Math.min(960, video.videoWidth);
      scanFrameCanvas.height = Math.round(
        (scanFrameCanvas.width * video.videoHeight) / video.videoWidth,
      );
      scanFrameContext.drawImage(video, 0, 0, scanFrameCanvas.width, scanFrameCanvas.height);

      void (async () => {
        const requestStartedAt = performance.now();
        const image = await new Promise<Blob>((resolve, reject) => {
          scanFrameCanvas.toBlob(
            (blob) => {
              if (blob) resolve(blob);
              else reject(new Error("Could not encode the current camera frame."));
            },
            "image/jpeg",
            0.78,
          );
        });
        const response = await detectObjects(image, controller.signal);
        const requestCompletedAt = performance.now();
        const previousDetectionAt = lastDetectionCompletedAtRef.current;
        lastDetectionCompletedAtRef.current = requestCompletedAt;
        objectScanIntervalRef.current = Math.max(
          OBJECT_SCAN_MIN_INTERVAL_MS,
          Math.min(500, response.inferenceMs * 1.15),
        );
        if (
          cancelled ||
          session !== scannerSessionRef.current ||
          displayModeRef.current !== "scanning" ||
          !scannerEnabledRef.current
        ) {
          return;
        }
        setScannerMetrics((previous) => ({
          ...previous,
          detectionFps:
            previousDetectionAt > 0
              ? Math.round(1000 / (requestCompletedAt - previousDetectionAt))
              : 0,
          inferenceMs: response.inferenceMs,
          requestMs: requestCompletedAt - requestStartedAt,
        }));

        const predictions = suppressOverlappingDetections(
          response.detections
            .filter((detection) => detection.label.toLowerCase() !== "person")
            .map((detection) => ({
              class: detection.label.toLowerCase(),
              score: detection.confidence,
              normalizedBbox: detection.bbox,
            })),
        );
        const pointX = indexTip ? indexTip.x * response.imageWidth : null;
        const pointY = indexTip ? indexTip.y * response.imageHeight : null;
        const maxDistance =
          Math.min(response.imageWidth, response.imageHeight) *
          OBJECT_SCAN_HIT_PADDING;
        const withDistance = predictions.map((prediction) => {
          const [x, y, width, height] = prediction.normalizedBbox;
          const distance =
            pointX === null || pointY === null
              ? Number.POSITIVE_INFINITY
              : Math.hypot(
                  Math.max(
                    x * response.imageWidth - pointX,
                    0,
                    pointX - (x + width) * response.imageWidth,
                  ),
                  Math.max(
                    y * response.imageHeight - pointY,
                    0,
                    pointY - (y + height) * response.imageHeight,
                  ),
                );
          return { prediction, distance };
        });
        const pointedObject = withDistance
          .filter((item) => item.distance <= maxDistance)
          .sort((first, second) => first.distance - second.distance)[0];
        const captureTarget = lockedScanTargetRef.current;
        const useLockedTarget =
          objectTargetLockedRef.current || multiViewActiveRef.current;
        const lockedCandidate = useLockedTarget && captureTarget
          ? predictions
              .filter((prediction) => prediction.class === captureTarget.label)
              .map((prediction) => {
                const [x, y, width, height] = prediction.normalizedBbox;
                const [oldX, oldY, oldWidth, oldHeight] =
                  captureTarget.normalizedBbox;
                const centerDistance = Math.hypot(
                  x + width / 2 - (oldX + oldWidth / 2),
                  y + height / 2 - (oldY + oldHeight / 2),
                );
                const areaRatio =
                  (width * height) / Math.max(0.0001, oldWidth * oldHeight);
                return { prediction, centerDistance, areaRatio };
              })
              .filter(
                (item) =>
                  item.centerDistance <= 0.22 &&
                  item.areaRatio >= 0.25 &&
                  item.areaRatio <= 4,
              )
              .sort(
                (first, second) =>
                  first.centerDistance - second.centerDistance,
              )[0]?.prediction
          : null;
        const selected = useLockedTarget
          ? lockedCandidate
          : pointedObject?.prediction ??
            [...predictions].sort((first, second) => second.score - first.score)[0];

        if (!selected) {
          scanCandidateRef.current = null;
          setScannerStage("object_detection");
          setScannerProgress(18);
          const previousTarget = lockedScanTargetRef.current;
          setScanSubtitle(
            previousTarget && useLockedTarget
              ? `Locked ${previousTarget.label} not confidently detected in this frame; another object cannot replace it. Move the same object back into view.`
              : previousTarget
                ? `${previousTarget.label} not confidently detected in this frame; retaining its last boundary.`
              : "No confident object detected yet. Adjust the camera view or lighting.",
          );
          return;
        }

        const now = performance.now();
        const previousTarget = lockedScanTargetRef.current;
        if (
          useLockedTarget &&
          previousTarget &&
          previousTarget.label !== selected.class
        ) {
          setScanSubtitle(
            `The locked ${previousTarget.label} is no longer the detected target. Return it to view before capturing another angle.`,
          );
          return;
        }
        const sameFrozenTarget = Boolean(
          previousTarget &&
            previousTarget.label === selected.class &&
            getIntersectionOverUnion(
              previousTarget.normalizedBbox,
              selected.normalizedBbox,
            ) > 0.12,
        );
        if (
          hologramLockedRef.current &&
          previousTarget &&
          !sameFrozenTarget &&
          !useLockedTarget
        ) {
          return;
        }
        const isSameTrack = Boolean(
          previousTarget &&
            previousTarget.label === selected.class &&
            (useLockedTarget ||
              ((hologramLockedRef.current ||
                now - previousTarget.updatedAt < 1600) &&
                getIntersectionOverUnion(
                  previousTarget.normalizedBbox,
                  selected.normalizedBbox,
                ) > 0.12)),
        );
        const smoothedBbox: NormalizedBoundingBox =
          isSameTrack &&
          previousTarget &&
          hologramLockedRef.current &&
          !useLockedTarget
            ? previousTarget.normalizedBbox
            : isSameTrack && previousTarget
            ? [
                previousTarget.normalizedBbox[0] *
                  (1 - OBJECT_BBOX_SMOOTHING_ALPHA) +
                  selected.normalizedBbox[0] * OBJECT_BBOX_SMOOTHING_ALPHA,
                previousTarget.normalizedBbox[1] *
                  (1 - OBJECT_BBOX_SMOOTHING_ALPHA) +
                  selected.normalizedBbox[1] * OBJECT_BBOX_SMOOTHING_ALPHA,
                previousTarget.normalizedBbox[2] *
                  (1 - OBJECT_BBOX_SMOOTHING_ALPHA) +
                  selected.normalizedBbox[2] * OBJECT_BBOX_SMOOTHING_ALPHA,
                previousTarget.normalizedBbox[3] *
                  (1 - OBJECT_BBOX_SMOOTHING_ALPHA) +
                  selected.normalizedBbox[3] * OBJECT_BBOX_SMOOTHING_ALPHA,
              ]
            : selected.normalizedBbox;
        const targetId =
          isSameTrack && previousTarget
            ? previousTarget.id
            : ++nextScanTargetIdRef.current;
        const previousReport = scannerReportRef.current;
        const currentReport =
          isSameTrack &&
          previousReport?.objectName?.toLowerCase() === selected.class
            ? previousReport
            : null;
        if (!isSameTrack) {
          setSliceRevision(0);
          if (!hologramLockedRef.current) updateHologramLock(false);
          updateHologramPosition(null);
          scanCandidateRef.current = null;
        }
        const initialReport: Partial<ScannerReport> = {
          ...(currentReport ?? {}),
          objectName: selected.class,
          objectConfidence: isSameTrack && previousTarget
            ? previousTarget.confidence * 0.65 + selected.score * 0.35
            : selected.score,
        };
        scannerReportRef.current = initialReport;
        setScannerReport(initialReport);
        const trackedTarget: LockedScanTarget = {
          id: targetId,
          label: selected.class,
          normalizedBbox: smoothedBbox,
          frameWidth: response.imageWidth,
          frameHeight: response.imageHeight,
          confidence:
            isSameTrack && previousTarget
              ? previousTarget.confidence * 0.65 + selected.score * 0.35
              : selected.score,
          material: currentReport?.material ?? "Awaiting local material analysis",
          shape: currentReport?.shape ?? "Uncertain",
          phase: "Not determined from a single camera image",
          updatedAt: now,
        };
        lockedScanTargetRef.current = trackedTarget;
        setLockedScanTarget(trackedTarget);
        if (currentReport?.dimensions !== undefined) {
          setScannerStage("final_report");
          setScannerProgress(100);
          setScanSubtitle(
            `${currentReport.objectName} · ${currentReport.material ?? "Material uncertain"} · ${currentReport.conditionStatus ?? "Condition uncertain"}.`,
          );
          return;
        }
        setScannerStage("boundary_detection");
        setScannerProgress(32);
        setScanSubtitle(
          `YOLO detected ${trackedTarget.label} · ${Math.round(trackedTarget.confidence * 100)}% detection confidence.`,
        );

        let candidate = scanCandidateRef.current;
        if (!candidate || candidate.targetId !== trackedTarget.id) {
          candidate = {
            targetId: trackedTarget.id,
            label: trackedTarget.label,
            startedAt: now,
            committed: false,
          };
          scanCandidateRef.current = candidate;
        }
        if (now - candidate.startedAt >= 350 && !candidate.committed) {
          setScannerStage("holographic_scan");
          setScannerProgress(48);
        }
        if (candidate.committed || now - candidate.startedAt < OBJECT_SCAN_STABLE_MS) {
          return;
        }

        candidate.committed = true;
        const analysisDetection: ScannerDetection = {
          label: trackedTarget.label,
          confidence: trackedTarget.confidence,
          bbox: trackedTarget.normalizedBbox,
        };
        const report = await analyzeObject(
          image,
          analysisDetection,
          controller.signal,
          (stage, progress) => {
            if (
              session === scannerSessionRef.current &&
              scannerEnabledRef.current
            ) {
              setScannerStage(stage);
              setScannerProgress(progress);
            }
          },
          (partialReport) => {
            if (
              session !== scannerSessionRef.current ||
              !scannerEnabledRef.current
            ) {
              return;
            }
            const nextReport = {
              ...(scannerReportRef.current ?? {}),
              ...partialReport,
              objectName: trackedTarget.label,
              objectConfidence: trackedTarget.confidence,
            };
            scannerReportRef.current = nextReport;
            setScannerReport(nextReport);
            if (partialReport.material || partialReport.shape) {
              const current = lockedScanTargetRef.current;
              if (current?.id === trackedTarget.id) {
                const updatedTarget = {
                  ...current,
                  material: partialReport.material ?? current.material,
                  shape: partialReport.shape ?? current.shape,
                };
                lockedScanTargetRef.current = updatedTarget;
                setLockedScanTarget(updatedTarget);
              }
            }
          },
        );
        if (
          cancelled ||
          session !== scannerSessionRef.current ||
          !scannerEnabledRef.current
        ) {
          return;
        }
        scannerReportRef.current = report;
        setScannerReport(report);
        const currentTarget = lockedScanTargetRef.current;
        if (currentTarget?.id === trackedTarget.id) {
          const analyzedTarget: LockedScanTarget = {
            ...currentTarget,
            material: report.material,
            shape: report.shape,
            updatedAt: performance.now(),
          };
          lockedScanTargetRef.current = analyzedTarget;
          setLockedScanTarget(analyzedTarget);
        }
        scanRetryAtRef.current = 0;
        setScannerError(null);
        setScannerStage("final_report");
        setScannerProgress(100);
        setScanSubtitle(
          `${report.objectName} · ${report.material} · ${report.conditionStatus}.`,
        );
      })()
        .catch((error: unknown) => {
          if (
            cancelled ||
            session !== scannerSessionRef.current ||
            (error instanceof DOMException && error.name === "AbortError")
          ) {
            return;
          }
          const message =
            error instanceof Error ? error.message : "Local object analysis failed.";
          console.error("Local AI object scan failed.", error);
          scanRetryAtRef.current = performance.now() + 1500;
          if (scanCandidateRef.current) {
            scanCandidateRef.current.committed = false;
          }
          setScannerError(`Local scan failed: ${message}`);
          setScanSubtitle("Local AI analysis failed. The camera and hand tracker remain active.");
        })
        .finally(() => {
          if (scanAbortControllerRef.current === controller) {
            scanAbortControllerRef.current = null;
            objectScanInFlightRef.current = false;
          }
        });
    };

    const processFrame = (timestamp: number) => {
      const video = videoRef.current;
      if (cancelled || !video || !landmarker) return;
      if (
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        video.currentTime !== lastVideoTime
      ) {
        lastVideoTime = video.currentTime;
        try {
          const result = landmarker.detectForVideo(video, timestamp);
          processedFrameCount += 1;
          const fpsNow = performance.now();
          const fpsElapsed = fpsNow - fpsWindowStartedAt;
          if (fpsElapsed >= 1000) {
            setScannerMetrics((previous) => ({
              ...previous,
              trackingFps: Math.round(
                (processedFrameCount * 1000) / fpsElapsed,
              ),
            }));
            processedFrameCount = 0;
            fpsWindowStartedAt = fpsNow;
          }
          const rawHands: NormalizedPoint[][] = result.landmarks ?? [];
          const previousLandmarkTimestamp = lastLandmarkTimestampRef.current;
          const hands = smoothLandmarkFrame(
            rawHands,
            landmarkSmoothingRef.current,
            previousLandmarkTimestamp === null
              ? 0
              : timestamp - previousLandmarkTimestamp,
          );
          landmarkSmoothingRef.current = hands;
          lastLandmarkTimestampRef.current = timestamp;
          const worldHands = result.worldLandmarks ?? [];
          const canvas = skeletonCanvasRef.current;
          if (canvas && video.videoWidth > 0 && video.videoHeight > 0) {
            const scanCandidate = scanCandidateRef.current;
            const scanProgress = scanCandidate
              ? Math.min(1, (timestamp - scanCandidate.startedAt) / 800)
              : 0;
            drawHandSkeleton(
              canvas,
              hands,
              video.videoWidth,
              video.videoHeight,
              scanProgress,
              displayModeRef.current === "scanning",
            );
          }
          updateHandCount(hands.length);

          const firstHand = hands[0];
          const indexTip = firstHand?.[8];
          const thumbTip = firstHand?.[4];
          const wrist = firstHand?.[0];
          const curledFingers =
            wrist &&
            ([8, 12, 16, 20] as const).every((tipIndex) => {
              const tip = firstHand?.[tipIndex];
              const pip = firstHand?.[tipIndex - 2];
              if (!tip || !pip) return false;
              return (
                Math.hypot(tip.x - wrist.x, tip.y - wrist.y) <
                Math.hypot(pip.x - wrist.x, pip.y - wrist.y) * 0.92
              );
            });
          const isFist = Boolean(curledFingers);
          setIsFistGesture(isFist);
          const handConfidence = result.handedness?.[0]?.[0]?.score ?? 0;
          const openPalm =
            Boolean(wrist) &&
            ([8, 12, 16, 20] as const).every((tipIndex) => {
              const tip = firstHand?.[tipIndex];
              const pip = firstHand?.[tipIndex - 2];
              if (!tip || !pip || !wrist) return false;
              return (
                Math.hypot(tip.x - wrist.x, tip.y - wrist.y) >
                Math.hypot(pip.x - wrist.x, pip.y - wrist.y) * 1.12
              );
            });
          if (workspaceOpenRef.current) {
            setWorkspaceHandPose(
              isFist ? "fist" : openPalm ? "open" : "unknown",
            );
          }
          const scanGestureMode =
            displayModeRef.current === "scanning" &&
            !workspaceOpenRef.current;
          const confidentFist = isFist && handConfidence >= 0.65;
          if (scanGestureMode && confidentFist) {
            if (scanFistStartedAtRef.current === null) {
              scanFistStartedAtRef.current = timestamp;
            }
            if (
              !scanFistTriggeredRef.current &&
              timestamp - scanFistStartedAtRef.current >= 900 &&
              timestamp >= scanGestureCooldownUntilRef.current
            ) {
              scanFistTriggeredRef.current = true;
              if (!objectTargetLockedRef.current) {
                if (
                  lockedScanTargetRef.current &&
                  lockedScanTargetRef.current.confidence >= 0.25 &&
                  updateObjectTargetLock(true)
                ) {
                  scanGestureCooldownUntilRef.current = timestamp + 1200;
                } else {
                  setLastAction(
                    "Keep a confident YOLO object visible before holding the fist to lock.",
                  );
                }
              }
            }
          } else {
            scanFistStartedAtRef.current = null;
            scanFistTriggeredRef.current = false;
          }
          if (
            isFist &&
            !fistActiveRef.current &&
            displayModeRef.current === "atom"
          ) {
            sendControlRef.current("fist_lock");
            setLastAction("Fist gesture toggled the local atom lock.");
          }
          fistActiveRef.current =
            displayModeRef.current === "atom" && isFist;
          scanPointedObject(video, indexTip, timestamp);
          if (indexTip && thumbTip) {
            const x = 1 - indexTip.x;
            const y = indexTip.y;
            const cursor = cursorRef.current;
            const bounds = video.getBoundingClientRect();
            const coverScale = Math.max(
              bounds.width / video.videoWidth,
              bounds.height / video.videoHeight,
            );
            const displayedWidth = video.videoWidth * coverScale;
            const displayedHeight = video.videoHeight * coverScale;
            const displayX =
              (bounds.width - displayedWidth) / 2 + x * displayedWidth;
            const displayY =
              (bounds.height - displayedHeight) / 2 + y * displayedHeight;
            if (
              workspaceOpenRef.current &&
              timestamp - lastWorkspaceHandUpdateAtRef.current >= 50
            ) {
              lastWorkspaceHandUpdateAtRef.current = timestamp;
              setWorkspaceHandPosition({
                x: Math.max(0, Math.min(1, displayX / bounds.width)),
                y: Math.max(0, Math.min(1, displayY / bounds.height)),
              });
            }
            if (cursor) {
              cursor.style.left = `${(displayX / bounds.width) * 100}%`;
              cursor.style.top = `${(displayY / bounds.height) * 100}%`;
              cursor.style.opacity = "1";
            }

            const pointedNode = document.elementFromPoint(
              bounds.left + displayX,
              bounds.top + displayY,
            );
            const hovered =
              pointedNode?.closest<HTMLButtonElement>("[data-hud-action]");
            const elementListToggle =
              pointedNode?.closest<HTMLButtonElement>("[data-element-list-toggle]");
            const elementButton =
              pointedNode?.closest<HTMLButtonElement>("[data-element-number]");
            const pointedElementNumber = Number(elementButton?.dataset.elementNumber);
            const action = hovered?.dataset.hudAction as HudAction | undefined;
            const nextHover =
              action && HUD_ACTIONS.some((item) => item.id === action)
                ? action
                : null;
            updateHover(nextHover);
            updateHand(true);

            const pinchDistance = Math.hypot(
              indexTip.x - thumbTip.x,
              indexTip.y - thumbTip.y,
            );
            const pinching = pinchingRef.current
              ? pinchDistance < 0.075
              : pinchDistance < 0.05;
            if (pinching !== pinchingRef.current) {
              if (pinching) {
                electronPinchOriginRef.current = { x, y };
                const target = lockedScanTargetRef.current;
                if (
                  displayModeRef.current === "scanning" &&
                  !workspaceOpenRef.current &&
                  target &&
                  isPointOnHologram(
                    { x: displayX, y: displayY },
                    target,
                    bounds,
                    hologramPositionRef.current,
                  )
                ) {
                  hologramGestureRef.current = {
                    startedAt: timestamp,
                    frameCount: 0,
                    captured: false,
                    dragging: false,
                    unlockOnly: hologramLockedRef.current,
                  };
                }
              } else {
                const origin = electronPinchOriginRef.current;
                const hologramGesture = hologramGestureRef.current;
                const position = {
                  x: Math.max(0, Math.min(1, displayX / bounds.width)),
                  y: Math.max(0, Math.min(1, displayY / bounds.height)),
                };
                if (hologramGesture?.dragging) {
                  updateHologramPosition(position);
                  updateHologramLock(true);
                  setSliceStatus("Hologram locked at its current display position.");
                  setLastAction("Hologram grabbed and locked.");
                } else if (
                  origin &&
                  displayModeRef.current === "scanning" &&
                  !hologramGesture?.captured
                ) {
                  const target = lockedScanTargetRef.current;
                  if (target && isSwipeThroughScanTarget(origin, { x, y }, target)) {
                    setSliceRevision((revision) => revision + 1);
                    setSliceStatus(
                      `Pinch-swipe sliced ${target.label}; revealing its estimated 3D proxy interior.`,
                    );
                    if (sliceStatusTimerRef.current !== null) {
                      window.clearTimeout(sliceStatusTimerRef.current);
                    }
                    sliceStatusTimerRef.current = window.setTimeout(
                      () => setSliceStatus(null),
                      3200,
                    );
                    setLastAction(
                      `Pinch-swipe sliced the locked ${target.label} proxy.`,
                    );
                  }
                } else if (
                  origin &&
                  displayModeRef.current === "atom" &&
                  !atomGrabRef.current &&
                  Math.hypot(x - origin.x, y - origin.y) > 0.18
                ) {
                  if (origin.x > 0.78 && x < 0.72) {
                    sendControlRef.current("inject_electron");
                    setLastAction("Electron flick launched toward the atom.");
                  } else {
                    sendControlRef.current("slingshot_fire");
                    setLastAction("Pinch-and-pull launched the selected particle.");
                  }
                  setQuantumJump((value) => value + 1);
                }
                electronPinchOriginRef.current = null;
                hologramGestureRef.current = null;
              }
              pinchingRef.current = pinching;
              setIsPinching(pinching);
              if (pinching && nextHover && !hologramGestureRef.current) {
                activateAction(nextHover);
              }
              else if (
                pinching &&
                !hologramGestureRef.current &&
                elementButton &&
                Number.isInteger(pointedElementNumber)
              ) {
                selectElementRef.current(pointedElementNumber);
              } else if (
                pinching &&
                !hologramGestureRef.current &&
                elementListToggle
              ) {
                setIsElementListOpen(true);
              }
            }
            const hologramGesture = hologramGestureRef.current;
            if (pinching && hologramGesture) {
              hologramGesture.frameCount += 1;
            }
            if (
              pinching &&
              hologramGesture &&
              !hologramGesture.captured &&
              hologramGesture.frameCount >= 3 &&
              timestamp - hologramGesture.startedAt >= 350
            ) {
              hologramGesture.captured = true;
              if (hologramGesture.unlockOnly) {
                updateHologramLock(false);
                updateHologramPosition(null);
                setSliceStatus("Hologram unlocked; it will follow detection again.");
                setLastAction("Hologram unlocked with a stable pinch.");
              } else {
                hologramGesture.dragging = true;
                updateHologramPosition({
                  x: Math.max(0, Math.min(1, displayX / bounds.width)),
                  y: Math.max(0, Math.min(1, displayY / bounds.height)),
                });
                setSliceStatus("Hologram grabbed. Move your pinched fingers, then release to lock.");
              }
            }
            if (
              pinching &&
              hologramGesture?.dragging &&
              timestamp - lastHologramPositionUpdateAtRef.current >= 50
            ) {
              lastHologramPositionUpdateAtRef.current = timestamp;
              updateHologramPosition({
                x: Math.max(0, Math.min(1, displayX / bounds.width)),
                y: Math.max(0, Math.min(1, displayY / bounds.height)),
              });
            }
            const atomDistance = Math.hypot(
              x - atomScreenPositionRef.current.x,
              y - atomScreenPositionRef.current.y,
            );
            if (
              (displayModeRef.current === "atom" || displayModeRef.current === "molecule") &&
              pinching &&
              !nextHover &&
              (displayModeRef.current === "molecule" || atomDistance < 0.24) &&
              !splitTriggeredRef.current
            ) {
              atomGrabRef.current = true;
            }
            if (atomGrabRef.current && pinching) {
              atomScreenPositionRef.current = { x, y };
              const wrist = firstHand?.[0];
              setHandInteraction((previous) => ({
                ...previous,
                position: { x, y },
                grabbed: true,
                rotationX: wrist
                  ? Math.max(-0.7, Math.min(0.7, (indexTip.y - wrist.y) * 2.8))
                  : previous.rotationX,
                rotationY: wrist
                  ? Math.max(-0.7, Math.min(0.7, (wrist.x - indexTip.x) * 2.8))
                  : previous.rotationY,
              }));
            } else if (atomGrabRef.current && !pinching) {
              atomGrabRef.current = false;
              setHandInteraction((previous) => ({
                ...previous,
                grabbed: false,
                stress: 0,
                tension: null,
              }));
              setLastAction("Atom released at the hand position.");
            }
          } else {
            electronPinchOriginRef.current = null;
            if (workspaceOpenRef.current) {
              setWorkspaceHandPosition(null);
              setWorkspaceHandPose("unknown");
            }
            endHologramGesture();
            if (cursorRef.current) cursorRef.current.style.opacity = "0";
            updateHover(null);
            updateHand(hands.length > 0);
            if (pinchingRef.current) {
              pinchingRef.current = false;
              setIsPinching(false);
            }
            if (atomGrabRef.current) {
              atomGrabRef.current = false;
              setHandInteraction((previous) => ({
                ...previous,
                grabbed: false,
                stress: 0,
                tension: null,
              }));
            }
          }

          if (hands.length >= 2 && displayModeRef.current === "atom") {
            const first = hands[0];
            const second = hands[1];
            const firstWrist = first?.[0];
            const secondWrist = second?.[0];
            const firstThumb = first?.[4];
            const firstIndex = first?.[8];
            const secondThumb = second?.[4];
            const secondIndex = second?.[8];
            const firstIndexMcp = first?.[5];
            const firstPinkyMcp = first?.[17];
            const secondIndexMcp = second?.[5];
            const secondPinkyMcp = second?.[17];
            const firstWorldHand = worldHands[0];
            const secondWorldHand = worldHands[1];
            const firstWorldIndexMcp = firstWorldHand?.[5];
            const firstWorldPinkyMcp = firstWorldHand?.[17];
            const secondWorldIndexMcp = secondWorldHand?.[5];
            const secondWorldPinkyMcp = secondWorldHand?.[17];
            if (
              firstWrist &&
              secondWrist &&
              firstThumb &&
              firstIndex &&
              secondThumb &&
              secondIndex &&
              firstIndexMcp &&
              firstPinkyMcp &&
              secondIndexMcp &&
              secondPinkyMcp &&
              firstWorldIndexMcp &&
              firstWorldPinkyMcp &&
              secondWorldIndexMcp &&
              secondWorldPinkyMcp
            ) {
              const separation = Math.hypot(
                firstWrist.x - secondWrist.x,
                firstWrist.y - secondWrist.y,
              );
              const firstPalmCmPerPixel = getPalmCentimetersPerPixel(
                firstIndexMcp,
                firstPinkyMcp,
                firstWorldIndexMcp,
                firstWorldPinkyMcp,
                video.videoWidth,
                video.videoHeight,
              );
              const secondPalmCmPerPixel = getPalmCentimetersPerPixel(
                secondIndexMcp,
                secondPinkyMcp,
                secondWorldIndexMcp,
                secondWorldPinkyMcp,
                video.videoWidth,
                video.videoHeight,
              );
              const firstPinchDistance = getLandmarkDistanceInPixels(
                firstThumb,
                firstIndex,
                video.videoWidth,
                video.videoHeight,
              );
              const secondPinchDistance = getLandmarkDistanceInPixels(
                secondThumb,
                secondIndex,
                video.videoWidth,
                video.videoHeight,
              );
              const firstPinchDistanceCm =
                firstPalmCmPerPixel === null
                  ? Number.POSITIVE_INFINITY
                  : firstPinchDistance * firstPalmCmPerPixel;
              const secondPinchDistanceCm =
                secondPalmCmPerPixel === null
                  ? Number.POSITIVE_INFINITY
                  : secondPinchDistance * secondPalmCmPerPixel;
              const pinchThresholdCm = fissionPinchActiveRef.current
                ? PINCH_RELEASE_THRESHOLD_CM
                : PINCH_THRESHOLD_CM;
              const bothPinching =
                firstPinchDistanceCm < pinchThresholdCm &&
                secondPinchDistanceCm < pinchThresholdCm;

              const firstPinchPoint = {
                x: 1 - (firstThumb.x + firstIndex.x) / 2,
                y: (firstThumb.y + firstIndex.y) / 2,
              };
              const secondPinchPoint = {
                x: 1 - (secondThumb.x + secondIndex.x) / 2,
                y: (secondThumb.y + secondIndex.y) / 2,
              };
              const pinchHands: [FissionCoordinate, FissionCoordinate] = [
                {
                  ...firstPinchPoint,
                  z: ((firstThumb.z ?? 0) + (firstIndex.z ?? 0)) / 2,
                },
                {
                  ...secondPinchPoint,
                  z: ((secondThumb.z ?? 0) + (secondIndex.z ?? 0)) / 2,
                },
              ];
              const nearAtom =
                Math.hypot(
                  firstPinchPoint.x - atomScreenPositionRef.current.x,
                  firstPinchPoint.y - atomScreenPositionRef.current.y,
                ) < 0.3 &&
                Math.hypot(
                  secondPinchPoint.x - atomScreenPositionRef.current.x,
                  secondPinchPoint.y - atomScreenPositionRef.current.y,
                ) < 0.3;

              if (bothPinching && (nearAtom || fissionPinchActiveRef.current)) {
                if (!fissionPinchActiveRef.current) {
                  fissionPinchActiveRef.current = true;
                  fissionPinchDraggedRef.current = false;
                  fissionPinchStartRef.current = [
                    firstPinchPoint,
                    secondPinchPoint,
                  ];
                  const startCmPerPixel =
                    firstPalmCmPerPixel !== null &&
                    secondPalmCmPerPixel !== null
                      ? (firstPalmCmPerPixel + secondPalmCmPerPixel) / 2
                      : null;
                  fissionPinchStartSeparationCmRef.current =
                    startCmPerPixel === null
                      ? null
                      : getLandmarkDistanceInPixels(
                          firstPinchPoint,
                          secondPinchPoint,
                          video.videoWidth,
                          video.videoHeight,
                        ) * startCmPerPixel;
                  fissionPinchSpreadCmRef.current = 0;
                  splitTriggeredRef.current = true;
                  atomGrabRef.current = false;
                  setHandInteraction((previous) => ({
                    ...previous,
                    grabbed: false,
                    stress: 0,
                    tension: null,
                  }));
                  setLastAction(
                    "Pinch both thumb/index pairs over the nucleus · move hands 5 cm apart, then release.",
                  );
                }

                const pinchStart = fissionPinchStartRef.current;
                const startSeparationCm =
                  fissionPinchStartSeparationCmRef.current;
                let spreadDistanceCm = 0;
                if (
                  pinchStart &&
                  startSeparationCm !== null &&
                  firstPalmCmPerPixel !== null &&
                  secondPalmCmPerPixel !== null
                ) {
                  const currentSeparation = getLandmarkDistanceInPixels(
                    firstPinchPoint,
                    secondPinchPoint,
                    video.videoWidth,
                    video.videoHeight,
                  );
                  const currentCmPerPixel =
                    (firstPalmCmPerPixel + secondPalmCmPerPixel) / 2;
                  spreadDistanceCm = Math.max(
                    0,
                    currentSeparation * currentCmPerPixel - startSeparationCm,
                  );
                }
                fissionPinchSpreadCmRef.current = spreadDistanceCm;
                if (
                  spreadDistanceCm >= FISSION_SPREAD_THRESHOLD_CM &&
                  !fissionPinchDraggedRef.current
                ) {
                  fissionPinchDraggedRef.current = true;
                  setLastAction(
                    "5 cm hand spread reached · release to split the nucleus.",
                  );
                }
                fissionPinchHandsRef.current = pinchHands;
                onFissionGestureUpdateRef.current?.({
                  phase: "tracking",
                  hands: pinchHands,
                  dragged: fissionPinchDraggedRef.current,
                  spreadDistanceCm,
                });

                setHandInteraction((previous) => ({
                  ...previous,
                  stress: Math.min(
                    1,
                    spreadDistanceCm / FISSION_SPREAD_THRESHOLD_CM,
                  ),
                  tension: { from: firstPinchPoint, to: secondPinchPoint },
                }));
              } else {
                if (fissionPinchActiveRef.current) {
                  endFissionPinch(true, pinchHands);
                } else {
                  splitTriggeredRef.current = false;
                }
                setHandInteraction((previous) => ({
                  ...previous,
                  stress: 0,
                  tension: null,
                }));
              }

              const previousSeparation = previousHandSeparationRef.current;
              const separationChange =
                previousSeparation === null ? 0 : separation - previousSeparation;
              if (
                !bothPinching &&
                timestamp - lastSpreadZoomAtRef.current > 800 &&
                Math.abs(separationChange) > 0.06 &&
                separation > 0.15
              ) {
                lastSpreadZoomAtRef.current = timestamp;
                const direction = separationChange > 0 ? 1 : -1;
                sendControlRef.current(direction > 0 ? "zoom_in" : "zoom_out");
                setTelemetry((previous) => ({
                  ...previous,
                  zoom_level: Math.min(
                    4,
                    Math.max(1, (previous.zoom_level ?? 1) + direction),
                  ),
                }));
                setLastAction(
                  direction > 0
                    ? "Two-hand spread zoomed into the atom."
                    : "Two-hand movement zoomed out.",
                );
              }
              if (
                previousSeparation !== null &&
                previousSeparation > 0.23 &&
                separation < 0.14 &&
                !mergeTriggeredRef.current
              ) {
                mergeTriggeredRef.current = true;
                sendControlRef.current("clap_merge");
                setLastAction("Hands came together · merge request sent.");
              } else if (separation > 0.25) {
                mergeTriggeredRef.current = false;
              }
              previousHandSeparationRef.current = separation;
            }
          } else {
            endFissionPinch(displayModeRef.current === "atom");
            splitTriggeredRef.current = false;
            mergeTriggeredRef.current = false;
            previousHandSeparationRef.current = null;
            fistActiveRef.current = false;
            setHandInteraction((previous) => ({
              ...previous,
              stress: 0,
              tension: null,
            }));
          }
          streamFrameToBackend(video, timestamp);
        } catch (error) {
          if (!cancelled) {
            setCameraError(
              error instanceof Error
                ? error.message
                : "Hand tracking stopped unexpectedly.",
            );
            setCameraStatus("error");
          }
          stopTracks(stream);
          mediaStreamRef.current = null;
          video.srcObject = null;
          landmarker?.close();
          landmarker = null;
          landmarkerRef.current = null;
          clearTrackingOverlay();
          return;
        }
      }
      scheduleNextFrame();
    };
    let scheduleNextFrame = () => {
      const video = videoRef.current;
      if (video && typeof video.requestVideoFrameCallback === "function") {
        videoFrameCallbackId = video.requestVideoFrameCallback((now) => {
          videoFrameCallbackId = null;
          processFrame(now);
        });
      } else {
        animationFrame = window.requestAnimationFrame(processFrame);
      }
    };

    const startTracking = async () => {
      setCameraStatus("loading");
      setCameraError(null);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera access is not available in this browser.");
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
        });
        mediaStreamRef.current = stream;
        if (cancelled) {
          stopTracks(stream);
          return;
        }

        const video = videoRef.current;
        if (!video) throw new Error("The HUD camera preview could not be initialized.");
        video.srcObject = stream;
        await video.play();
        await new Promise<void>((resolve) => {
          if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
            resolve();
            return;
          }
          video.addEventListener("loadedmetadata", () => resolve(), { once: true });
        });
        if (video.videoWidth === 0 || video.videoHeight === 0) {
          await new Promise<void>((resolve) => {
            video.addEventListener("loadeddata", () => resolve(), { once: true });
          });
        }
        if (cancelled) return;

        const fileset = await FilesetResolver.forVisionTasks(VISION_WASM_URL);
        if (cancelled) return;
        const createHandLandmarker = (delegate: "CPU" | "GPU") =>
          HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate },
            runningMode: "VIDEO",
            numHands: 2,
            minHandDetectionConfidence: 0.55,
            minHandPresenceConfidence: 0.55,
            minTrackingConfidence: 0.5,
          });
        try {
          landmarker = await createHandLandmarker("GPU");
        } catch (gpuError: unknown) {
          if (cancelled) return;
          console.warn(
            "GPU hand tracking is unavailable; retrying the CPU delegate.",
            gpuError,
          );
          try {
            landmarker = await createHandLandmarker("CPU");
          } catch (cpuError: unknown) {
            if (cancelled) return;
            const fallbackLandmarker = await HandLandmarker.createFromOptions(fileset, {
              baseOptions: {
                modelAssetPath: HAND_MODEL_FALLBACK_URL,
                delegate: "CPU",
              },
              runningMode: "VIDEO",
              numHands: 2,
              minHandDetectionConfidence: 0.45,
              minHandPresenceConfidence: 0.45,
              minTrackingConfidence: 0.45,
            }).catch((fallbackError: unknown) => {
              throw fallbackError ?? cpuError;
            });
            landmarker = fallbackLandmarker;
          }
        }
        landmarkerRef.current = landmarker;
        if (cancelled) {
          landmarker.close();
          landmarker = null;
          landmarkerRef.current = null;
          return;
        }

        setCameraStatus("active");
        scheduleNextFrame();
      } catch (error) {
        if (cancelled) return;
        setCameraStatus("error");
        setCameraError(
          error instanceof Error
            ? error.message
            : "Unable to start camera hand tracking.",
        );
        stopTracks(stream);
        mediaStreamRef.current = null;
        const video = videoRef.current;
        if (video) video.srcObject = null;
      }
    };

    void startTracking();
    return () => {
      cancelled = true;
      scannerSessionRef.current += 1;
      scanAbortControllerRef.current?.abort();
      scanAbortControllerRef.current = null;
      objectScanInFlightRef.current = false;
      window.cancelAnimationFrame(animationFrame);
      const video = videoRef.current;
      if (videoFrameCallbackId !== null && video) {
        video.cancelVideoFrameCallback(videoFrameCallbackId);
      }
      if (landmarker && landmarkerRef.current === landmarker) {
        landmarkerRef.current = null;
        landmarker.close();
      }
      stopTracks(stream);
      if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
      if (video && video.srcObject === stream) video.srcObject = null;
      landmarkSmoothingRef.current = [];
      lastLandmarkTimestampRef.current = null;
      clearTrackingOverlay();
    };
  }, [activateAction, cameraRequested, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable);
      if (
        event.key === "Escape" ||
        (event.key.toLowerCase() === "q" && !typing)
      ) {
        event.preventDefault();
        closeHudRef.current();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  useEffect(
    () => () => {
      stopTracks(mediaStreamRef.current);
      mediaStreamRef.current = null;
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
      const socket = socketRef.current;
      socketRef.current = null;
      if (
        socket &&
        (socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING)
      ) {
        socket.close(1000, "JARVIS HUD unmounted.");
      }
    },
    [],
  );

  const selectElement = (atomicNumber: number) => {
    const element = PERIODIC_ELEMENTS.find(
      (candidate) => candidate.atomicNumber === atomicNumber,
    );
    if (!element) return;
    setIsElementListOpen(false);

    const isUranium235 = element.symbol === "U";
    visualOnlyElementRef.current =
      !isUranium235 && !BACKEND_ELEMENT_SYMBOLS.has(element.symbol);
    if (isUranium235) {
      sendControl("select_material", 7);
    } else if (!visualOnlyElementRef.current) {
      sendControl("select_element", element.atomicNumber);
    }

    const massNumber = isUranium235
      ? 235
      : Math.max(element.atomicNumber, Math.round(element.atomicMass));
    setTelemetry((previous) => ({
      ...previous,
      element: isUranium235 ? "Uranium-235" : element.name,
      symbol: element.symbol,
      mass_number: massNumber,
      mass_u: isUranium235 ? 235.04393 : element.atomicMass,
      matter_label: isUranium235
        ? "Uranium-235 (U-235)"
        : `${element.name} (${element.symbol})`,
      orbital_shell: element.electronShells.length,
      energy_ev: 0,
      charge_e: 0,
      electron_injected_at: undefined,
      reaction_telemetry: "",
      protons: element.atomicNumber,
      neutrons: massNumber - element.atomicNumber,
      electrons: element.atomicNumber,
      electron_shells: [...element.electronShells],
      pair_symbols: undefined,
      pair_charges: undefined,
      fission_products: [],
      projectile_fired_at: undefined,
      kinetic_energy_mev: undefined,
      velocity_km_s: undefined,
      travelled_distance_fm: 0,
      impact_result: undefined,
      status: [],
    }));
    setLastAction(`${element.name} selected in the atom view.`);
  };
  selectElementRef.current = selectElement;

  useEffect(() => {
    if (!isOpen) return;
    const handleLabKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      const elements: Record<string, number> = {
        "3": 17,
        "4": 11,
        "5": 6,
        "6": 79,
      };
      if (key === "1") {
        selectCompound("H2O");
      } else if (key === "2") {
        sendControl("select_material", 7);
      } else if (elements[key] !== undefined) {
        selectElement(elements[key]);
      } else if (key === "e") {
        sendControl("inject_electron");
      } else if (key === "p") {
        selectProjectile((projectileIndexRef.current + 1) % PROJECTILES.length);
      } else if (key === "f") {
        sendControl("trigger_fission");
      } else if (key === "r") {
        sendControl("counter_clockwise_rewind");
      } else {
        return;
      }
      event.preventDefault();
    };
    document.addEventListener("keydown", handleLabKeyDown);
    return () => document.removeEventListener("keydown", handleLabKeyDown);
  }, [isOpen]);

  const selectProjectile = (index: number) => {
    projectileIndexRef.current = index;
    sendControl("select_projectile", index);
    setTelemetry((previous) => ({
      ...previous,
      projectile: PROJECTILES[index].toLowerCase(),
    }));
    setLastAction(`${PROJECTILES[index]} selected for the accelerator.`);
  };

  const changeZoom = (direction: 1 | -1) => {
    sendControl(direction > 0 ? "zoom_in" : "zoom_out");
    setTelemetry((previous) => ({
      ...previous,
      zoom_level: Math.min(4, Math.max(1, (previous.zoom_level ?? 1) + direction)),
    }));
  };

  const toggleHologramLock = () => {
    const nextLocked = !hologramLockedRef.current;
    updateHologramLock(nextLocked);
    if (!nextLocked) updateHologramPosition(null);
    setSliceStatus(
      nextLocked
        ? "Hologram locked at its current display position."
        : "Hologram unlocked; it will follow detection again.",
    );
  };

  const adjustHologramZoom = (direction: 1 | -1) => {
    setHologramZoom((previous) =>
      Math.max(0.7, Math.min(1.6, previous + direction * 0.1)),
    );
  };

  const rotateHologram = (direction: 1 | -1) => {
    setHologramRotation((previous) => (previous + direction * 30 + 360) % 360);
  };

  const handleHologramPointerDown = (
    event: ReactPointerEvent<HTMLElement>,
  ) => {
    if (
      displayMode !== "scanning" ||
      !lockedScanTargetRef.current ||
      (event.target instanceof Element &&
        event.target.closest("button, aside, input, select, [data-hud-action]"))
    ) {
      return;
    }
    const video = videoRef.current;
    const target = lockedScanTargetRef.current;
    if (!video || !target) return;
    const bounds = video.getBoundingClientRect();
    const localPoint = {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    };
    if (
      !isPointOnHologram(
        localPoint,
        target,
        bounds,
        hologramPositionRef.current,
      )
    ) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    hologramPointerIdRef.current = event.pointerId;
    lastHologramPositionUpdateAtRef.current = performance.now();
    updateHologramLock(false);
    updateHologramPosition({
      x: Math.max(0, Math.min(1, localPoint.x / bounds.width)),
      y: Math.max(0, Math.min(1, localPoint.y / bounds.height)),
    });
    setSliceStatus("Hologram grabbed. Drag to move it, then release to lock.");
  };

  const handleHologramPointerMove = (
    event: ReactPointerEvent<HTMLElement>,
    force = false,
  ) => {
    if (hologramPointerIdRef.current !== event.pointerId) return;
    const now = performance.now();
    if (!force && now - lastHologramPositionUpdateAtRef.current < 50) return;
    lastHologramPositionUpdateAtRef.current = now;
    const bounds = videoRef.current?.getBoundingClientRect();
    if (!bounds) return;
    updateHologramPosition({
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    });
  };

  const handleHologramPointerUp = (
    event: ReactPointerEvent<HTMLElement>,
  ) => {
    if (hologramPointerIdRef.current !== event.pointerId) return;
    handleHologramPointerMove(event, true);
    hologramPointerIdRef.current = null;
    updateHologramLock(true);
    setSliceStatus("Hologram locked at its current display position.");
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const shareDiscoveryCertificate = async () => {
    const name = discoveryName.trim();
    if (!name) {
      setDiscoveryMessage("Enter a proposed name before creating the certificate.");
      return;
    }
    const certificate = `QuantumLearn AI · Hypothetical element Z=119 · Proposed name: ${name}. This is a learning mock-up, not a confirmed discovery.`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Hypothetical Element Certificate", text: certificate });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(certificate);
      } else {
        throw new Error("Sharing or clipboard access is unavailable in this browser.");
      }
      setDiscoveryMessage("Hypothetical element certificate shared or copied.");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setDiscoveryMessage(
        error instanceof Error ? error.message : "Could not share the certificate.",
      );
    }
  };

  const openHud = () => {
    bridgeReconnectRequestedRef.current = false;
    setAccessToken("");
    setCameraRequested(true);
    setIsOpen(true);
  };

  const panelClass = isTheater
    ? "fixed left-[2.5vw] top-[5vh] z-[80] flex h-[90vh] w-[95vw] max-w-none flex-col overflow-hidden rounded-2xl border border-cyan-300/40 bg-slate-950/95 text-slate-100 shadow-[0_0_70px_rgba(8,145,178,0.38)] backdrop-blur-2xl"
    : "fixed bottom-20 right-5 z-50 flex max-h-[85vh] w-[min(60rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-cyan-300/30 bg-slate-950/95 text-slate-100 shadow-[0_0_45px_rgba(8,145,178,0.24)] backdrop-blur-xl";

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={openHud}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full border border-cyan-300/50 bg-slate-950/90 px-4 py-3 text-sm font-semibold text-cyan-100 shadow-[0_0_24px_rgba(34,211,238,0.28)] backdrop-blur transition hover:border-cyan-200 hover:bg-slate-900 hover:shadow-[0_0_32px_rgba(34,211,238,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
          aria-label="Open JARVIS hand tracking HUD"
        >
          <Sparkles className="h-4 w-4 text-cyan-300" />
          JARVIS HUD
        </button>
      )}

      {isOpen && isMinimized && (
        <button
          type="button"
          onClick={() => setIsMinimized(false)}
          className="fixed bottom-5 right-5 z-[80] inline-flex items-center gap-2 rounded-full border border-cyan-300/60 bg-slate-950/95 px-4 py-3 text-sm font-semibold text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.35)] backdrop-blur-xl"
          aria-label="Restore minimized JARVIS HUD"
        >
          <Sparkles className="h-4 w-4 text-cyan-300" />
          JARVIS HUD
          <span className="h-2 w-2 rounded-full bg-emerald-300" />
        </button>
      )}

      {isOpen && (
        <section
          aria-label="Full-screen JARVIS quantum and atomic lab"
          className="fixed inset-0 z-[9999] h-[100dvh] w-screen overflow-hidden bg-slate-950 text-slate-100"
          onPointerDown={handleHologramPointerDown}
          onPointerMove={handleHologramPointerMove}
          onPointerUp={handleHologramPointerUp}
          onPointerCancel={handleHologramPointerUp}
        >
          <video
            ref={videoRef}
            muted
            playsInline
            className="absolute inset-0 h-full w-full object-cover"
            style={{
              transform: "scaleX(-1)",
              filter:
                displayMode === "scanning"
                  ? "brightness(0.82) saturate(1.08)"
                  : "brightness(0.35) saturate(0.78)",
            }}
            aria-label="Dimmed live camera background"
          />
          {displayMode === "atom" && (
            <Suspense fallback={null}>
              <QuantumScene
                telemetry={telemetry}
                backgroundMode="ar"
                playbackRate={isPaused ? 0 : slowMotion}
                expandNucleus={expandNucleus}
                quantumJump={quantumJump}
                overlay
                handInteraction={handInteraction}
                onZoomChange={changeZoom}
              />
            </Suspense>
          )}
          {displayMode === "molecule" && (
            <>
              <Suspense fallback={null}>
                <ARStudioExperience
                  handPosition={
                    handInteraction.position
                      ? { ...handInteraction.position, z: 0 }
                      : null
                  }
                  isPinching={isPinching}
                  isFist={isFistGesture}
                />
              </Suspense>
            </>
          )}
          <canvas
            ref={skeletonCanvasRef}
            className="pointer-events-none absolute inset-0 z-[2] h-full w-full object-cover"
            style={{ transform: "scaleX(-1)", objectFit: "cover" }}
            aria-hidden="true"
          />
          {displayMode === "scanning" && lockedScanTarget && (
            <Suspense fallback={null}>
              <ScannedObjectOverlay
                target={lockedScanTarget}
                sliceRevision={sliceRevision}
                hologramPosition={hologramPosition}
                zoom={hologramZoom}
                rotation={hologramRotation}
              />
            </Suspense>
          )}
          <div
            className={`pointer-events-none absolute inset-0 z-[3] bg-[length:100%_5px] ${
              displayMode === "scanning"
                ? "bg-[linear-gradient(transparent_50%,rgba(137,255,91,0.045)_50%)]"
                : "bg-[linear-gradient(transparent_50%,rgba(34,211,238,0.04)_50%)]"
            }`}
          />
          {displayMode === "scanning" && (
            <>
              <div
                className="pointer-events-none absolute inset-3 z-[4] rounded-2xl border border-lime-300/50 shadow-[inset_0_0_45px_rgba(137,255,91,0.1)]"
                aria-hidden="true"
              />
              <ObjectScannerPanel
                cameraStatus={cameraStatus}
                connection={scannerConnection}
                enabled={scannerEnabled}
                stage={scannerStage}
                progress={scannerProgress}
                objectLabel={lockedScanTarget?.label ?? null}
                message={scanSubtitle}
                report={scannerReport}
                analysisComplete={scannerReportComplete}
                metrics={scannerMetrics}
                hologramLocked={hologramLocked}
                hologramZoom={hologramZoom}
                error={scannerError}
                interactionStatus={sliceStatus}
                objectTargetLocked={objectTargetLocked}
                scanSession={scanSession}
                multiViewActive={multiViewActive}
                selectedViewAngle={selectedViewAngle}
                capturedViews={capturedViews}
                capturedViewAngles={capturedViewAngles}
                reconstruction={reconstruction}
                reconstructionStatus={reconstructionStatus}
                reconstructionMessage={reconstructionMessage}
                isStartingMultiView={isStartingMultiView}
                isCapturingView={isCapturingView}
                captureInProgressAngle={captureInProgressAngle}
                canStartMultiView={Boolean(
                  scannerEnabled &&
                    cameraStatus === "active" &&
                    lockedScanTarget &&
                    objectTargetLocked &&
                    !isStartingMultiView,
                )}
                canCaptureView={Boolean(
                  scannerEnabled &&
                    cameraStatus === "active" &&
                    lockedScanTarget &&
                    objectTargetLocked &&
                    scanSession &&
                    multiViewActive &&
                    !isCapturingView,
                )}
                canReconstruct={hasReconstructionCoverage}
                onToggleObjectLock={toggleObjectTargetLock}
                onStartMultiView={startMultiViewCapture}
                onSelectViewAngle={setSelectedViewAngle}
                onCaptureView={(angle) => void captureSelectedView(angle)}
                onReconstruct={() => void reconstructCapturedViews()}
                onOpenWorkspace={() => setWorkspaceOpen(true)}
                onUploadHologramImage={handleUploadHologramImage}
                imageHologramStatus={imageHologramStatus}
                onStart={() => startScannerRef.current()}
                onStop={() => stopScannerRef.current()}
                onScanAgain={() => startScannerRef.current()}
                onToggleHologramLock={toggleHologramLock}
                onZoomHologram={adjustHologramZoom}
                onRotateHologram={rotateHologram}
              />
            </>
          )}
          <div className="absolute left-4 top-4 z-40 flex gap-2 rounded-xl border border-white/10 bg-slate-950/75 p-1.5 backdrop-blur-md">
            <button
              type="button"
              data-hud-action="atom"
              aria-pressed={displayMode === "atom"}
              onClick={() => activateAction("atom")}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                displayMode === "atom"
                  ? "bg-cyan-300/20 text-cyan-50 shadow-[0_0_14px_rgba(34,211,238,0.22)]"
                  : "text-slate-300 hover:bg-white/10"
              }`}
            >
              Atom Mode
            </button>
            <button
              type="button"
              data-hud-action="molecule"
              aria-pressed={displayMode === "molecule"}
              onClick={() => activateAction("molecule")}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                displayMode === "molecule"
                  ? "bg-fuchsia-300/20 text-fuchsia-50 shadow-[0_0_14px_rgba(232,121,249,0.24)]"
                  : "text-slate-300 hover:bg-white/10"
              }`}
            >
              Molecule Mode
            </button>
            <button
              type="button"
              data-hud-action="scan"
              aria-pressed={displayMode === "scanning"}
              onClick={() => activateAction("scan")}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                displayMode === "scanning"
                  ? "bg-lime-300/20 text-lime-50 shadow-[0_0_14px_rgba(137,255,91,0.24)]"
                  : "text-slate-300 hover:bg-white/10"
              }`}
            >
              Scanning Mode
            </button>
          </div>
          {cameraStatus === "active" && (
            <div
              ref={cursorRef}
              className={`pointer-events-none absolute z-20 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-[opacity,transform] ${
                isPinching
                  ? displayMode === "scanning"
                    ? "scale-75 border-lime-100 bg-lime-300/35 shadow-[0_0_20px_rgba(137,255,91,0.85)]"
                    : "scale-75 border-fuchsia-200 bg-fuchsia-300/30 shadow-[0_0_20px_rgba(232,121,249,0.8)]"
                  : displayMode === "scanning"
                    ? "border-lime-100 bg-lime-300/20 shadow-[0_0_20px_rgba(137,255,91,0.8)]"
                    : "border-cyan-100 bg-cyan-300/20 shadow-[0_0_20px_rgba(34,211,238,0.8)]"
              }`}
              style={{ opacity: 0 }}
            />
          )}
          <button
            type="button"
            onClick={closeHud}
            className="absolute right-4 top-4 z-50 grid h-11 w-11 place-items-center rounded-full border border-white/30 bg-slate-950/80 text-white shadow-[0_0_22px_rgba(34,211,238,0.28)] backdrop-blur transition hover:border-rose-200 hover:text-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
            aria-label="Close hologram and stop camera"
            title="Close hologram"
          >
            <X className="h-5 w-5" />
          </button>
          {workspaceOpen && uploadedHologram && (
            <Suspense fallback={<div className="fixed inset-0 z-[10000] bg-slate-950" />}>
              <ImageBasedHologramWorkspace
                objectName={uploadedHologram.objectName}
                views={uploadedHologram.views}
                depthMap={uploadedHologram.depthMap}
                modelFile={uploadedHologram.glb}
                imageRelief
                onClose={() => {
                  setWorkspaceOpen(false);
                  setUploadedHologram(null);
                  setWorkspaceHandPosition(null);
                  setWorkspaceHandPose("unknown");
                }}
              />
            </Suspense>
          )}
          {workspaceOpen && !uploadedHologram && reconstruction && (
            <Suspense fallback={<div className="fixed inset-0 z-[10000] bg-slate-950" />}>
              <MultiViewHologramWorkspace
                reconstruction={reconstruction}
                handPinching={isPinching}
                handPosition={workspaceHandPosition}
                handPose={workspaceHandPose}
                onClose={() => {
                  setWorkspaceOpen(false);
                  setWorkspaceHandPosition(null);
                  setWorkspaceHandPose("unknown");
                }}
              />
            </Suspense>
          )}
          {workspaceOpen &&
            !uploadedHologram &&
            !reconstruction &&
            capturedViews.length >= 2 && (
            <Suspense fallback={<div className="fixed inset-0 z-[10000] bg-slate-950" />}>
              <ImageBasedHologramWorkspace
                objectName={
                  capturedObjectNameRef.current ??
                  scanSession?.objectClass ??
                  "Captured object"
                }
                views={capturedViews}
                onClose={() => {
                  setWorkspaceOpen(false);
                  setWorkspaceHandPosition(null);
                  setWorkspaceHandPose("unknown");
                }}
              />
            </Suspense>
          )}
          <div
            className="absolute bottom-3 left-3 z-40"
          >
            {isElementListOpen && (
              <div
                className="absolute bottom-[calc(100%+0.5rem)] left-0 max-h-[55vh] w-24 overflow-y-auto overscroll-contain rounded-xl border border-cyan-200/15 bg-slate-950/85 p-1.5 shadow-[0_0_24px_rgba(8,145,178,0.2)] backdrop-blur-xl"
              >
                <div
                  id="jarvis-element-list"
                  role="listbox"
                  aria-label="All 118 elements"
                  className="flex flex-col gap-0.5"
                >
                  {PERIODIC_ELEMENTS.map((element) => {
                    const isSelected =
                      telemetry.symbol === element.symbol &&
                      !telemetry.pair_symbols?.length;
                    return (
                      <button
                        key={element.atomicNumber}
                        type="button"
                        role="option"
                        data-element-number={element.atomicNumber}
                        aria-label={`${element.name} (${element.symbol})`}
                        aria-selected={isSelected}
                        onClick={() => selectElement(element.atomicNumber)}
                        className={`grid h-7 shrink-0 place-items-center rounded border text-xs font-bold leading-none transition-colors ${
                          isSelected
                            ? "border-cyan-100 bg-cyan-300/35 text-white shadow-[0_0_12px_rgba(34,211,238,0.65)]"
                            : "border-cyan-100/10 bg-slate-950/75 text-cyan-100 hover:border-cyan-200/60 hover:bg-cyan-300/20"
                        }`}
                      >
                        {element.symbol}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <button
              type="button"
              data-element-list-toggle
              aria-label={isElementListOpen ? "Close element list" : "Open element list"}
              aria-expanded={isElementListOpen}
              aria-controls={isElementListOpen ? "jarvis-element-list" : undefined}
              onClick={() => setIsElementListOpen((open) => !open)}
              className="flex h-11 min-w-14 items-center justify-center gap-1.5 rounded-xl border border-cyan-200/20 bg-slate-950/85 px-3 text-sm font-bold text-cyan-100 shadow-[0_0_20px_rgba(8,145,178,0.2)] backdrop-blur-xl transition hover:border-cyan-200/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
            >
              <span>{telemetry.symbol}</span>
              <ChevronUp
                className={`h-3.5 w-3.5 transition-transform ${
                  isElementListOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>
          </div>
          <canvas ref={frameCanvasRef} className="hidden" aria-hidden="true" />
        </section>
      )}

      {false && isOpen && !isMinimized && (
        <section
          aria-label="JARVIS holographic quantum and atomic lab"
          className={panelClass}
        >
          <header className="flex shrink-0 items-center justify-between border-b border-cyan-300/15 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="grid h-9 w-9 place-items-center rounded-xl border border-cyan-300/30 bg-cyan-300/10 text-cyan-200">
                <Activity className="h-4 w-4" />
              </div>
              <div>
                <p className="text-xs font-bold tracking-[0.2em] text-cyan-200">J.A.R.V.I.S.</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  QUANTUM & ATOMIC LAB ·{" "}
                  {bridgeStatus === "connected"
                    ? "CONNECTED (PORT 8050)"
                    : bridgeStatus.toUpperCase()}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsPaused((paused) => !paused)}
                className="rounded-lg p-2 text-slate-300 transition hover:bg-white/10 hover:text-white"
                aria-label={isPaused ? "Play atom animation" : "Pause atom animation"}
                title={isPaused ? "Play" : "Pause"}
              >
                {isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setIsTheater((value) => !value)}
                className="rounded-lg p-2 text-slate-300 transition hover:bg-white/10 hover:text-white"
                aria-label={isTheater ? "Exit theater mode" : "Enter fullscreen theater mode"}
                title={isTheater ? "Exit theater mode" : "Fullscreen / Theater Mode"}
              >
                <Maximize2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                className="rounded-lg p-2 text-slate-300 transition hover:bg-white/10 hover:text-white"
                aria-label="Minimize JARVIS HUD"
                title="Minimize"
              >
                <Minimize2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={closeHud}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-slate-300 transition hover:bg-rose-400/10 hover:text-rose-100"
                aria-label="Close JARVIS HUD"
                title="Close"
              >
                <X className="h-4 w-4" />
                <span className="hidden text-xs sm:inline">Close</span>
              </button>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
            <div className="space-y-3">
              <div>
                <div className="relative aspect-video min-h-[18rem] overflow-hidden rounded-xl border border-cyan-300/25 bg-slate-900">
                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    className="absolute inset-0 h-full w-full object-cover"
                    style={{
                      transform: "scaleX(-1)",
                      filter:
                        cameraStatus === "active"
                          ? `brightness(${
                              backgroundMode === "dark"
                                ? 0.08
                                : backgroundMode === "xray"
                                  ? 0.24
                                  : 0.45
                            })`
                          : undefined,
                    }}
                    aria-label="Mirrored webcam preview for dual-hand tracking"
                  />
                  <Suspense
                    fallback={
                      <div className="pointer-events-none absolute inset-0 z-[1] grid place-items-center text-xs text-cyan-100/70">
                        Loading atom hologram…
                      </div>
                    }
                  >
                    <QuantumScene
                      telemetry={telemetry}
                      backgroundMode={backgroundMode}
                      playbackRate={isPaused ? 0 : slowMotion}
                      expandNucleus={expandNucleus}
                      quantumJump={quantumJump}
                      overlay
                      handInteraction={handInteraction}
                      onZoomChange={changeZoom}
                    />
                  </Suspense>
                  <canvas
                    ref={skeletonCanvasRef}
                    className="pointer-events-none absolute inset-0 z-[2] h-full w-full"
                    style={{ transform: "scaleX(-1)" }}
                    aria-hidden="true"
                  />
                  {cameraStatus === "active" && (
                    <>
                      <div className="pointer-events-none absolute inset-0 z-[3] bg-[linear-gradient(transparent_50%,rgba(34,211,238,0.045)_50%)] bg-[length:100%_5px]" />
                      {HUD_ACTIONS.map(({ id, label, icon: Icon }, index) => (
                        <button
                          key={id}
                          type="button"
                          data-hud-action={id}
                          onClick={() => activateAction(id)}
                          className={`absolute z-10 inline-flex min-w-20 items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[10px] font-bold uppercase tracking-[0.12em] backdrop-blur-md transition ${
                            index < 2 ? "top-3" : "bottom-3"
                          } ${
                            index % 2 === 0 ? "left-3" : "right-3"
                          } ${
                            hoveredAction === id
                              ? "scale-105 border-cyan-100 bg-cyan-300/30 text-white shadow-[0_0_18px_rgba(34,211,238,0.65)]"
                              : activeAction === id
                                ? "border-cyan-300/70 bg-cyan-300/15 text-cyan-100 shadow-[0_0_14px_rgba(34,211,238,0.25)]"
                                : "border-cyan-200/25 bg-slate-950/70 text-cyan-100/90 hover:border-cyan-200/60"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          {label}
                        </button>
                      ))}
                      <div
                        ref={cursorRef}
                        className={`pointer-events-none absolute z-20 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-[opacity,transform] ${
                          isPinching
                            ? "scale-75 border-fuchsia-200 bg-fuchsia-300/30 shadow-[0_0_20px_rgba(232,121,249,0.8)]"
                            : "border-cyan-100 bg-cyan-300/20 shadow-[0_0_20px_rgba(34,211,238,0.8)]"
                        }`}
                        style={{ opacity: 0 }}
                      />
                    </>
                  )}

                  {cameraStatus !== "active" && (
                    <div className="pointer-events-none absolute inset-0 z-[5] flex flex-col items-center justify-center gap-3 px-6 text-center">
                      {cameraStatus === "error" ? (
                        <>
                          <div className="rounded-xl border border-rose-300/30 bg-slate-950/85 px-5 py-4">
                          <p className="text-sm font-semibold text-rose-200">Camera unavailable</p>
                          <p className="mt-1 text-xs text-slate-300">{cameraError}</p>
                          <button
                            type="button"
                            onClick={stopCamera}
                            className="pointer-events-auto mt-3 rounded-lg border border-cyan-300/40 px-3 py-1.5 text-xs text-cyan-100 hover:bg-cyan-300/10"
                          >
                            Reset camera
                          </button>
                          </div>
                        </>
                      ) : cameraStatus === "loading" ? (
                        <>
                          <CircleDot className="h-6 w-6 animate-pulse text-cyan-300" />
                          <p className="rounded-lg bg-slate-950/75 px-3 py-2 text-xs text-cyan-100">Starting one browser camera stream…</p>
                        </>
                      ) : (
                        <>
                          <div className="rounded-xl border border-cyan-300/20 bg-slate-950/85 px-5 py-4">
                          <Camera className="mx-auto h-8 w-8 text-cyan-300" />
                          <div className="mt-2">
                            <p className="text-sm font-semibold text-slate-100">Camera is off</p>
                            <p className="mt-1 text-xs leading-relaxed text-slate-400">
                              Touch, mouse, and the atom hologram still work without a camera.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setCameraRequested(true)}
                            className="pointer-events-auto mt-3 inline-flex items-center gap-2 rounded-lg border border-cyan-300/50 bg-cyan-300/10 px-4 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-300/20"
                          >
                            <Hand className="h-4 w-4" />
                            Enable camera
                          </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                  <div className="pointer-events-none absolute bottom-2 left-2 z-20 rounded-md bg-slate-950/75 px-2 py-1 text-[10px] text-cyan-100">
                    {cameraStatus === "active"
                      ? handDetected
                        ? `${handCount}/2 hands · 21-point skeleton`
                        : "Show up to two hands · 21-point skeleton"
                      : "Touch / mouse fallback"}
                  </div>
                  {cameraStatus === "active" && (
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="absolute bottom-2 right-2 z-30 rounded-md border border-rose-300/40 bg-slate-950/85 px-2.5 py-1.5 text-[10px] font-semibold text-rose-100 hover:bg-rose-400/10"
                    >
                      Stop camera
                    </button>
                  )}
                </div>

                <div className="mt-3 rounded-xl border border-cyan-300/15 bg-slate-900/70 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-cyan-200">
                        Python lab bridge · port 8050
                      </p>
                      <p className="mt-1 text-[10px] text-slate-400">
                        Browser owns the camera; Python should run with <code>--server-only</code>.
                      </p>
                      <p className="mt-1 break-words text-[10px] text-slate-500">
                        Start from the lab folder: <code>python main.py --server-only --mute --frontend-origin http://127.0.0.1:5173</code>
                      </p>
                    </div>
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        bridgeStatus === "connected"
                          ? "animate-pulse bg-emerald-300"
                          : bridgeStatus === "error"
                            ? "bg-rose-400"
                            : bridgeStatus === "connecting"
                              ? "animate-pulse bg-amber-300"
                              : "bg-slate-500"
                      }`}
                    />
                  </div>
                  <label className="mb-1 block text-[10px] text-slate-400" htmlFor="jarvis-ws-url">
                    WebSocket URL
                  </label>
                  <input
                    id="jarvis-ws-url"
                    value={webSocketUrl}
                    onChange={(event) => setWebSocketUrl(event.target.value)}
                    disabled={bridgeStatus === "connected"}
                    className="mb-2 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-cyan-300/60"
                    autoComplete="url"
                  />
                  <label className="mb-1 block text-[10px] text-slate-400" htmlFor="jarvis-token">
                    Session token from the Python terminal
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="jarvis-token"
                      value={accessToken}
                      onChange={(event) => setAccessToken(event.target.value)}
                      disabled={bridgeStatus === "connected"}
                      type="password"
                      className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-cyan-300/60"
                      autoComplete="off"
                    />
                    {bridgeStatus === "connected" ? (
                      <button
                        type="button"
                        onClick={() => {
                          bridgeReconnectRequestedRef.current = false;
                          const socket = socketRef.current;
                          socketRef.current = null;
                          socket?.close(1000, "Bridge disconnected by user.");
                          setBridgeStatus("disconnected");
                        }}
                        className="rounded-md border border-rose-300/30 px-3 text-xs text-rose-100 hover:bg-rose-400/10"
                      >
                        Disconnect
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={connectBackend}
                        disabled={bridgeStatus === "connecting"}
                        className="rounded-md border border-cyan-300/40 bg-cyan-300/10 px-3 text-xs font-semibold text-cyan-100 hover:bg-cyan-300/20 disabled:opacity-50"
                      >
                        {bridgeStatus === "connecting" ? "Connecting…" : "Connect & retry"}
                      </button>
                    )}
                  </div>
                  {bridgeError && <p className="mt-2 text-xs text-rose-200">{bridgeError}</p>}
                  <p className="mt-2 text-[10px] leading-relaxed text-cyan-100/70">
                    After Connect, the HUD retries every 2 seconds. Offline hand controls use an illustrative browser simulation.
                  </p>
                  <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
                    For a phone, use HTTPS/WSS and the computer’s LAN address; camera access may be blocked on plain HTTP.
                  </p>
                </div>
              </div>

              <div className="flex min-h-[20rem] flex-col gap-3">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Stat label="Protons" value={telemetry?.protons ?? "—"} accent="text-fuchsia-200" />
                  <Stat label="Neutrons" value={telemetry?.neutrons ?? "—"} accent="text-violet-200" />
                  <Stat label="Electrons" value={telemetry?.electrons ?? "—"} accent="text-cyan-200" />
                  <Stat
                    label="Temperature"
                    value={`${Math.round(telemetry?.temperature_k ?? 293)} K`}
                    accent="text-amber-100"
                  />
                  <Stat
                    label="Velocity"
                    value={
                      telemetry.velocity_km_s !== undefined
                        ? `${Math.round(telemetry.velocity_km_s ?? 0).toLocaleString()} km/s`
                        : "—"
                    }
                    accent="text-cyan-100"
                  />
                  <Stat
                    label="Kinetic energy"
                    value={
                      telemetry.kinetic_energy_mev !== undefined
                        ? `${(telemetry.kinetic_energy_mev ?? 0).toPrecision(3)} MeV`
                        : "—"
                    }
                    accent="text-amber-100"
                  />
                  <Stat
                    label="Coulomb deflection"
                    value={
                      telemetry.scattering_angle_degrees !== undefined
                        ? `${(telemetry.scattering_angle_degrees ?? 0).toFixed(1)}°`
                        : "—"
                    }
                    accent="text-violet-100"
                  />
                  <Stat
                    label="Travel"
                    value={
                      telemetry?.travelled_distance_fm !== undefined
                        ? `${telemetry.travelled_distance_fm} fm`
                        : "—"
                    }
                    accent="text-cyan-100"
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 grid gap-3 xl:grid-cols-2">
              <section className="rounded-xl border border-cyan-300/15 bg-slate-900/70 p-3">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-100">
                      Quantum lab controls
                    </h2>
                    <p className="mt-1 text-[10px] text-slate-400">
                      Controls work locally; the connected Python lab adds synchronized physics telemetry.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => sendControl("counter_clockwise_rewind")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300/30 px-2.5 py-2 text-[10px] font-semibold text-violet-100 hover:bg-violet-300/10"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Rewind
                  </button>
                </div>

                <label className="mb-1 flex justify-between text-[10px] text-slate-300">
                  <span>Temperature / plasma</span>
                  <span>{Math.round(telemetry?.temperature_k ?? 293)} K</span>
                </label>
                <input
                  type="range"
                  min="0"
                  max="5000"
                  value={telemetry?.temperature_k ?? 293}
                  step="1"
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    setTelemetry((previous) => ({ ...previous, temperature_k: value }));
                    sendControl("set_temperature", value);
                  }}
                  className="mb-3 w-full accent-cyan-300"
                  aria-label="Temperature from zero to five thousand kelvin"
                />
                <label className="mb-1 flex justify-between text-[10px] text-slate-300">
                  <span>Bullet-time playback</span>
                  <span>{slowMotion.toFixed(2)}×</span>
                </label>
                <input
                  type="range"
                  min="0.05"
                  max="1"
                  step="0.05"
                  value={slowMotion}
                  onChange={(event) => setSlowMotion(Number(event.target.value))}
                  className="mb-3 w-full accent-fuchsia-300"
                  aria-label="Animation playback speed"
                />

                <div className="mb-3 flex flex-wrap gap-1.5">
                  {BACKGROUND_MODES.map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setBackgroundMode(mode.id)}
                      className={`rounded-md border px-2 py-1.5 text-[10px] ${
                        backgroundMode === mode.id
                          ? "border-cyan-200/60 bg-cyan-300/15 text-cyan-50"
                          : "border-slate-700 text-slate-400 hover:border-slate-500"
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setExpandNucleus((value) => !value)}
                    className={`rounded-md border px-2 py-1.5 text-[10px] ${
                      expandNucleus
                        ? "border-fuchsia-200/60 bg-fuchsia-300/15 text-fuchsia-50"
                        : "border-slate-700 text-slate-400 hover:border-slate-500"
                    }`}
                  >
                    {expandNucleus ? "Collapse nucleus" : "Expand nucleus"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuantumJump((value) => value + 1)}
                    className="rounded-md border border-amber-300/30 px-2 py-1.5 text-[10px] text-amber-100 hover:bg-amber-300/10"
                  >
                    Quantum jump
                  </button>
                </div>

                <div className="mb-3 flex flex-wrap gap-1.5">
                  {LAB_ELEMENTS.map((element) => (
                    <button
                      key={element.symbol}
                      type="button"
                      onClick={() => selectElement(element.atomicNumber)}
                      className={`rounded-lg border px-2 py-1.5 text-[10px] ${
                        telemetry?.symbol === element.symbol
                          ? "border-cyan-200/60 bg-cyan-300/15 text-cyan-50"
                          : "border-slate-700 text-slate-300 hover:border-cyan-300/40"
                      }`}
                      title={element.name}
                    >
                      {element.symbol === "U" ? "U-235" : `${element.symbol} · Z${element.atomicNumber}`}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => selectCompound("H2O")}
                    className={`rounded-lg border px-2 py-1.5 text-[10px] ${
                      telemetry?.symbol === "H2O"
                        ? "border-cyan-200/60 bg-cyan-300/15 text-cyan-50"
                        : "border-slate-700 text-slate-300 hover:border-cyan-300/40"
                    }`}
                  >
                    H2O · water
                  </button>
                  <button
                    type="button"
                    onClick={() => selectCompound("NaCl")}
                    className={`rounded-lg border px-2 py-1.5 text-[10px] ${
                      telemetry?.symbol === "NaCl"
                        ? "border-cyan-200/60 bg-cyan-300/15 text-cyan-50"
                        : "border-slate-700 text-slate-300 hover:border-cyan-300/40"
                    }`}
                  >
                    NaCl · salt
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {PROJECTILES.map((projectile, index) => (
                    <button
                      key={projectile}
                      type="button"
                      onClick={() => selectProjectile(index)}
                      className={`rounded-md border px-2 py-1.5 text-[10px] ${
                        telemetry?.projectile === projectile.toLowerCase()
                          ? "border-fuchsia-200/50 bg-fuchsia-300/10 text-fuchsia-100"
                          : "border-slate-700 text-slate-400 hover:border-slate-500"
                      }`}
                    >
                      {projectile}
                    </button>
                  ))}
                  <label className="ml-auto flex min-w-36 flex-1 items-center gap-2 text-[10px] text-slate-300">
                    <span>{Math.round((telemetry?.speed_fraction_c ?? 0.05) * 100)}% c</span>
                    <input
                      type="range"
                      min="0.05"
                      max="0.99"
                      step="0.01"
                      value={telemetry?.speed_fraction_c ?? 0.05}
                      onChange={(event) => {
                        const value = Number(event.target.value);
                        setTelemetry((previous) => ({ ...previous, speed_fraction_c: value }));
                        sendControl("set_speed_fraction", value);
                      }}
                      className="min-w-16 flex-1 accent-fuchsia-300"
                      aria-label="Accelerator speed from five to ninety-nine percent of light speed"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => sendControl("slingshot_fire")}
                    className="rounded-md border border-amber-300/40 bg-amber-300/10 px-3 py-1.5 text-[10px] font-bold text-amber-100 hover:bg-amber-300/20"
                  >
                    Fire
                  </button>
                  <button
                    type="button"
                    onClick={() => sendControl("trigger_fission")}
                    className="rounded-md border border-rose-300/40 bg-rose-300/10 px-3 py-1.5 text-[10px] font-bold text-rose-100 hover:bg-rose-300/20"
                  >
                    Trigger U-235 fission
                  </button>
                  <button
                    type="button"
                    onClick={() => sendControl("clap_merge")}
                    className="rounded-md border border-emerald-300/40 bg-emerald-300/10 px-3 py-1.5 text-[10px] font-bold text-emerald-100 hover:bg-emerald-300/20"
                  >
                    Merge atoms
                  </button>
                  <button
                    type="button"
                    onClick={() => sendControl("fist_lock")}
                    className="rounded-md border border-slate-600 px-3 py-1.5 text-[10px] font-semibold text-slate-200 hover:border-cyan-300/40"
                  >
                    Lock / unlock
                  </button>
                </div>
              </section>

              <section className="rounded-xl border border-cyan-300/15 bg-slate-900/70 p-3">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-100">
                      Element discovery sandbox
                    </h2>
                    <p className="mt-1 text-[10px] text-slate-400">
                      A hypothetical naming certificate, not a confirmed discovery.
                    </p>
                  </div>
                  <span className="rounded-md border border-violet-300/30 bg-violet-300/10 px-2 py-1 text-[10px] font-bold text-violet-100">
                    Z = 119*
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    value={discoveryName}
                    onChange={(event) => setDiscoveryName(event.target.value)}
                    maxLength={32}
                    placeholder="Proposed element name"
                    className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-violet-300/60"
                    aria-label="Proposed hypothetical element name"
                  />
                  <button
                    type="button"
                    onClick={() => void shareDiscoveryCertificate()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-violet-300/40 bg-violet-300/10 px-3 text-xs text-violet-100 hover:bg-violet-300/20"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    Share
                  </button>
                </div>
                {discoveryMessage && (
                  <p className="mt-2 text-[10px] text-violet-100">{discoveryMessage}</p>
                )}
                <div className="mt-3 rounded-lg border border-cyan-300/10 bg-cyan-300/[0.04] px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-cyan-200">
                    {activeAction} interface
                  </p>
                  <p className="mt-1 text-xs text-slate-300">{lastAction}</p>
                  {telemetry?.status?.map((status) => (
                    <p key={status} className="mt-1 text-[10px] text-slate-400">{status}</p>
                  ))}
                  {telemetry?.impact_result && (
                    <p className="mt-1 text-[10px] text-amber-100">
                      Impact estimate: {telemetry.impact_result}
                    </p>
                  )}
                </div>
              </section>
            </div>
          </div>
        </section>
      )}
      <canvas ref={frameCanvasRef} className="hidden" aria-hidden="true" />
    </>
  );
});

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string | number;
  accent: string;
}) {
  return (
    <div className="rounded-lg border border-cyan-200/10 bg-slate-950/70 px-2.5 py-2">
      <p className="text-[9px] uppercase tracking-[0.12em] text-slate-500">{label}</p>
      <p className={`mt-1 break-words text-sm font-semibold ${accent}`}>{value}</p>
    </div>
  );
}
