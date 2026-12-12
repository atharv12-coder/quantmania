export type ScannerStage =
  | "camera_initialization"
  | "object_detection"
  | "boundary_detection"
  | "holographic_scan"
  | "material_classification"
  | "surface_analysis"
  | "condition_analysis"
  | "final_report";

export interface ScannerDetection {
  label: string;
  confidence: number;
  bbox: [number, number, number, number];
}

export interface ScannerDetectionResponse {
  imageWidth: number;
  imageHeight: number;
  inferenceMs: number;
  detections: ScannerDetection[];
}

export interface ScannerReport {
  objectName: string;
  objectConfidence: number;
  objectCategory: string;
  categorySimilarity: number;
  material: string;
  materialSimilarity: number;
  mainColor: string;
  dominantColors: string[];
  appearance: string;
  appearanceSimilarity: number;
  shape: string;
  shapeSimilarity: number;
  physicalState: string;
  conditionStatus: "Normal" | "Good Visible Condition" | "Damaged" | "Uncertain";
  visibleDamage: string;
  conditionSimilarity: number;
  dimensions: string;
  limitations: string;
}

export interface ScannerHealth {
  status: "ok" | "loading";
  modelsReady: boolean;
  device: "cpu";
  processing: "local-only";
}

export const MULTI_VIEW_ANGLES = [
  { id: "front", label: "Front", yaw: 0, pitch: 0 },
  { id: "front-right", label: "Front-right", yaw: 45, pitch: 0 },
  { id: "right", label: "Right", yaw: 90, pitch: 0 },
  { id: "back-right", label: "Back-right", yaw: 135, pitch: 0 },
  { id: "back", label: "Back", yaw: 180, pitch: 0 },
  { id: "back-left", label: "Back-left", yaw: 225, pitch: 0 },
  { id: "left", label: "Left", yaw: 270, pitch: 0 },
  { id: "front-left", label: "Front-left", yaw: 315, pitch: 0 },
  { id: "top", label: "Top", yaw: 0, pitch: 65 },
  { id: "bottom", label: "Bottom", yaw: 0, pitch: -55 },
] as const;

export type MultiViewAngleId = (typeof MULTI_VIEW_ANGLES)[number]["id"];

export interface CapturedObjectView {
  angleId: MultiViewAngleId;
  image: Blob;
  capturedAt: string;
  width: number;
  height: number;
}

export interface StoredScanView {
  angleId: MultiViewAngleId;
  fileName: string;
  imagePath: string;
  capturedAt: string;
  width: number;
  height: number;
  sharpness: number;
}

export interface ScanCaptureFailure {
  angleId: MultiViewAngleId;
  failedAt: string;
  message: string;
}

export interface ScanSessionMetadata {
  sessionId: string;
  scanId: string;
  folderName: string;
  objectFolderName: string;
  storagePath: string;
  objectClass: string;
  yoloConfidence: number;
  createdAt: string;
  scanDateTime: string;
  updatedAt: string;
  capturedViews: StoredScanView[];
  capturedViewNames: MultiViewAngleId[];
  missingViewNames: MultiViewAngleId[];
  imageFilePaths: string[];
  captureStatus: "pending" | "partial" | "complete";
  lastCaptureStatus: "pending" | "saved" | "failed";
  lastCaptureAngle: MultiViewAngleId | null;
  captureFailures: ScanCaptureFailure[];
  reconstructionStatus:
    | "not_started"
    | "captured"
    | "building"
    | "failed"
    | "sparse_point_cloud";
  reconstructionMessage: string | null;
  reconstructionFile: string | null;
  pointCount: number;
  viewsUsed: number;
}

export interface ReconstructedPoint {
  position: [number, number, number];
  color: [number, number, number];
}

export interface MultiViewReconstruction {
  objectName: string;
  status: "sparse_point_cloud";
  message: string;
  identityConsistent: boolean;
  viewsUsed: number;
  pointCount: number;
  pointCloud: ReconstructedPoint[];
  ply: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isReconstructedPoint(value: unknown): value is ReconstructedPoint {
  return (
    isRecord(value) &&
    Array.isArray(value.position) &&
    value.position.length === 3 &&
    value.position.every((coordinate) => typeof coordinate === "number") &&
    Array.isArray(value.color) &&
    value.color.length === 3 &&
    value.color.every((channel) => typeof channel === "number")
  );
}

function isMultiViewReconstruction(
  value: unknown,
): value is MultiViewReconstruction {
  return (
    isRecord(value) &&
    typeof value.objectName === "string" &&
    value.status === "sparse_point_cloud" &&
    typeof value.message === "string" &&
    value.identityConsistent === true &&
    typeof value.viewsUsed === "number" &&
    typeof value.pointCount === "number" &&
    Array.isArray(value.pointCloud) &&
    value.pointCloud.every(isReconstructedPoint) &&
    typeof value.ply === "string"
  );
}

function isScanSessionMetadata(value: unknown): value is ScanSessionMetadata {
  const isAngleId = (angleId: unknown): angleId is MultiViewAngleId =>
    MULTI_VIEW_ANGLES.some((angle) => angle.id === angleId);
  return (
    isRecord(value) &&
    typeof value.sessionId === "string" &&
    typeof value.scanId === "string" &&
    typeof value.folderName === "string" &&
    typeof value.objectFolderName === "string" &&
    typeof value.storagePath === "string" &&
    typeof value.objectClass === "string" &&
    typeof value.yoloConfidence === "number" &&
    typeof value.createdAt === "string" &&
    typeof value.scanDateTime === "string" &&
    typeof value.updatedAt === "string" &&
    Array.isArray(value.capturedViews) &&
    value.capturedViews.every(
      (view) =>
        isRecord(view) &&
        isAngleId(view.angleId) &&
        typeof view.fileName === "string" &&
        typeof view.imagePath === "string" &&
        typeof view.capturedAt === "string" &&
        typeof view.width === "number" &&
        typeof view.height === "number" &&
        typeof view.sharpness === "number",
    ) &&
    Array.isArray(value.capturedViewNames) &&
    value.capturedViewNames.every(isAngleId) &&
    Array.isArray(value.missingViewNames) &&
    value.missingViewNames.every(isAngleId) &&
    Array.isArray(value.imageFilePaths) &&
    value.imageFilePaths.every((path) => typeof path === "string") &&
    (value.captureStatus === "pending" ||
      value.captureStatus === "partial" ||
      value.captureStatus === "complete") &&
    (value.lastCaptureStatus === "pending" ||
      value.lastCaptureStatus === "saved" ||
      value.lastCaptureStatus === "failed") &&
    (value.lastCaptureAngle === null || isAngleId(value.lastCaptureAngle)) &&
    Array.isArray(value.captureFailures) &&
    value.captureFailures.every(
      (failure) =>
        isRecord(failure) &&
        isAngleId(failure.angleId) &&
        typeof failure.failedAt === "string" &&
        typeof failure.message === "string",
    ) &&
    (value.reconstructionStatus === "not_started" ||
      value.reconstructionStatus === "captured" ||
      value.reconstructionStatus === "building" ||
      value.reconstructionStatus === "failed" ||
      value.reconstructionStatus === "sparse_point_cloud") &&
    (typeof value.reconstructionMessage === "string" ||
      value.reconstructionMessage === null) &&
    (typeof value.reconstructionFile === "string" ||
      value.reconstructionFile === null) &&
    typeof value.pointCount === "number" &&
    typeof value.viewsUsed === "number"
  );
}

async function encodeBlob(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function isScannerHealth(value: unknown): value is ScannerHealth {
  return (
    isRecord(value) &&
    (value.status === "ok" || value.status === "loading") &&
    typeof value.modelsReady === "boolean" &&
    value.device === "cpu" &&
    value.processing === "local-only"
  );
}

function isScannerDetection(value: unknown): value is ScannerDetection {
  return (
    isRecord(value) &&
    typeof value.label === "string" &&
    typeof value.confidence === "number" &&
    Array.isArray(value.bbox) &&
    value.bbox.length === 4 &&
    value.bbox.every((coordinate) => typeof coordinate === "number")
  );
}

function isScannerDetectionResponse(
  value: unknown,
): value is ScannerDetectionResponse {
  return (
    isRecord(value) &&
    typeof value.imageWidth === "number" &&
    typeof value.imageHeight === "number" &&
    typeof value.inferenceMs === "number" &&
    Array.isArray(value.detections) &&
    value.detections.every(isScannerDetection)
  );
}

function isScannerReport(value: unknown): value is ScannerReport {
  return (
    isRecord(value) &&
    typeof value.objectName === "string" &&
    typeof value.objectConfidence === "number" &&
    typeof value.objectCategory === "string" &&
    typeof value.categorySimilarity === "number" &&
    typeof value.material === "string" &&
    typeof value.materialSimilarity === "number" &&
    typeof value.mainColor === "string" &&
    Array.isArray(value.dominantColors) &&
    value.dominantColors.every((color) => typeof color === "string") &&
    typeof value.appearance === "string" &&
    typeof value.appearanceSimilarity === "number" &&
    typeof value.shape === "string" &&
    typeof value.shapeSimilarity === "number" &&
    typeof value.physicalState === "string" &&
    (value.conditionStatus === "Normal" ||
      value.conditionStatus === "Good Visible Condition" ||
      value.conditionStatus === "Damaged" ||
      value.conditionStatus === "Uncertain") &&
    typeof value.visibleDamage === "string" &&
    typeof value.conditionSimilarity === "number" &&
    typeof value.dimensions === "string" &&
    typeof value.limitations === "string"
  );
}

function isScannerReportUpdate(value: unknown): value is Partial<ScannerReport> {
  if (!isRecord(value) || Object.keys(value).length === 0) return false;
  const stringFields = [
    "objectName",
    "objectCategory",
    "material",
    "mainColor",
    "appearance",
    "shape",
    "physicalState",
    "visibleDamage",
    "dimensions",
    "limitations",
  ];
  const numberFields = [
    "objectConfidence",
    "categorySimilarity",
    "materialSimilarity",
    "appearanceSimilarity",
    "shapeSimilarity",
    "conditionSimilarity",
  ];
  if (
    stringFields.some(
      (field) => field in value && typeof value[field] !== "string",
    ) ||
    numberFields.some(
      (field) => field in value && typeof value[field] !== "number",
    ) ||
    ("dominantColors" in value &&
      (!Array.isArray(value.dominantColors) ||
        !value.dominantColors.every((color) => typeof color === "string"))) ||
    ("conditionStatus" in value &&
      value.conditionStatus !== "Normal" &&
      value.conditionStatus !== "Good Visible Condition" &&
      value.conditionStatus !== "Damaged" &&
      value.conditionStatus !== "Uncertain")
  ) {
    return false;
  }
  return true;
}

async function getErrorMessage(response: Response): Promise<string> {
  const body = await response.text();
  try {
    const parsed: unknown = JSON.parse(body);
    if (isRecord(parsed) && typeof parsed.detail === "string") {
      return parsed.detail;
    }
  } catch {
    return body || `Scanner request failed (${response.status}).`;
  }
  return body || `Scanner request failed (${response.status}).`;
}

export async function getScannerHealth(
  signal: AbortSignal,
): Promise<ScannerHealth> {
  const response = await fetch("/scanner-api/health", { signal });
  if (!response.ok) {
    throw new Error(await getErrorMessage(response));
  }
  const value: unknown = await response.json();
  if (!isScannerHealth(value)) {
    throw new Error("Scanner health response has an unexpected format.");
  }
  return value;
}

export async function detectObjects(
  image: Blob,
  signal: AbortSignal,
): Promise<ScannerDetectionResponse> {
  const response = await fetch("/scanner-api/v1/detect", {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: image,
    signal,
  });
  if (!response.ok) {
    throw new Error(await getErrorMessage(response));
  }
  const value: unknown = await response.json();
  if (!isScannerDetectionResponse(value)) {
    throw new Error("Object detection response has an unexpected format.");
  }
  return value;
}

async function prepareDepthInput(image: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(image);
  try {
    if (bitmap.width < 32 || bitmap.height < 32) {
      throw new Error("Choose an image at least 32 pixels wide and high.");
    }
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(32, Math.round(bitmap.width * scale));
    canvas.height = Math.max(32, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("The browser could not prepare this image for depth estimation.");
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (preparedImage) => {
          if (preparedImage) {
            resolve(preparedImage);
          } else {
            reject(new Error("The browser could not encode the image for depth estimation."));
          }
        },
        "image/jpeg",
        0.9,
      );
    });
  } finally {
    bitmap.close();
  }
}

export async function estimateImageDepth(
  image: Blob,
  signal: AbortSignal,
): Promise<Blob> {
  const preparedImage = await prepareDepthInput(image);
  const response = await fetch("/scanner-api/v1/depth-estimate", {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: preparedImage,
    signal,
  });
  if (!response.ok) {
    throw new Error(await getErrorMessage(response));
  }

  const value: unknown = await response.json();
  if (
    !isRecord(value) ||
    typeof value.depthMap !== "string" ||
    typeof value.width !== "number" ||
    value.width < 2 ||
    typeof value.height !== "number" ||
    value.height < 2 ||
    value.model !== "MiDaS_small"
  ) {
    throw new Error("The depth model returned an unexpected response.");
  }

  try {
    const binary = atob(value.depthMap);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new Blob([bytes], { type: "image/png" });
  } catch {
    throw new Error("The depth model returned an invalid depth map.");
  }
}

export interface SingleImage3DResult {
  objectName: string;
  glb: Blob;
  depthMap: Blob;
  metadata: Record<string, unknown>;
  progress: number;
  stages: Array<{ stage: string; progress: number; completed: boolean }>;
}

export async function generateSingleImage3D(
  image: File,
  objectName: string,
  signal: AbortSignal,
): Promise<SingleImage3DResult> {
  const preparedImage = await prepareDepthInput(image);
  const response = await fetch(
    `/scanner-api/v1/single-image-3d?objectName=${encodeURIComponent(objectName)}`,
    {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: preparedImage,
      signal,
    },
  );
  if (!response.ok) {
    throw new Error(await getErrorMessage(response));
  }
  const value: unknown = await response.json();
  if (
    !isRecord(value) ||
    typeof value.glb !== "string" ||
    typeof value.depthMap !== "string" ||
    typeof value.objectName !== "string"
  ) {
    throw new Error("The 3D reconstruction service returned an unexpected response.");
  }

  try {
    const glbBinary = atob(value.glb);
    const glbBytes = new Uint8Array(glbBinary.length);
    for (let index = 0; index < glbBinary.length; index += 1) {
      glbBytes[index] = glbBinary.charCodeAt(index);
    }
    const depthBinary = atob(value.depthMap);
    const depthBytes = new Uint8Array(depthBinary.length);
    for (let index = 0; index < depthBinary.length; index += 1) {
      depthBytes[index] = depthBinary.charCodeAt(index);
    }
    return {
      objectName: value.objectName,
      glb: new Blob([glbBytes], { type: "model/gltf-binary" }),
      depthMap: new Blob([depthBytes], { type: "image/png" }),
      metadata: isRecord(value.metadata) ? value.metadata : {},
      progress: typeof value.progress === "number" ? value.progress : 100,
      stages: Array.isArray(value.stages)
        ? value.stages.filter(
            (stage): stage is { stage: string; progress: number; completed: boolean } =>
              isRecord(stage) &&
              typeof stage.stage === "string" &&
              typeof stage.progress === "number" &&
              typeof stage.completed === "boolean",
          )
        : [],
    };
  } catch {
    throw new Error("The 3D reconstruction service returned invalid model data.");
  }
}

export async function createScanSession(
  objectClass: string,
  yoloConfidence: number,
  signal: AbortSignal,
): Promise<ScanSessionMetadata> {
  const response = await fetch("/scanner-api/v1/scans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ objectClass, yoloConfidence }),
    signal,
  });
  if (!response.ok) throw new Error(await getErrorMessage(response));
  const value: unknown = await response.json();
  if (!isScanSessionMetadata(value)) {
    throw new Error("Scan storage returned unexpected session metadata.");
  }
  return value;
}

export async function saveCapturedView(
  sessionId: string,
  view: CapturedObjectView,
  signal: AbortSignal,
): Promise<ScanSessionMetadata> {
  const response = await fetch(
    `/scanner-api/v1/scans/${encodeURIComponent(sessionId)}/views/${encodeURIComponent(view.angleId)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      body: view.image,
      signal,
    },
  );
  if (!response.ok) throw new Error(await getErrorMessage(response));
  const value: unknown = await response.json();
  if (!isScanSessionMetadata(value)) {
    throw new Error("Scan storage did not confirm the saved view.");
  }
  return value;
}

export async function recordCaptureFailure(
  sessionId: string,
  angleId: MultiViewAngleId,
  message: string,
  signal: AbortSignal,
): Promise<ScanSessionMetadata> {
  const response = await fetch(
    `/scanner-api/v1/scans/${encodeURIComponent(sessionId)}/capture-failures`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ angleId, message }),
      signal,
    },
  );
  if (!response.ok) throw new Error(await getErrorMessage(response));
  const value: unknown = await response.json();
  if (!isScanSessionMetadata(value)) {
    throw new Error("Scan storage did not confirm the capture failure.");
  }
  return value;
}

export async function setScanReconstructionStatus(
  sessionId: string,
  status: "building" | "failed",
  message: string | null,
  signal: AbortSignal,
): Promise<ScanSessionMetadata> {
  const response = await fetch(
    `/scanner-api/v1/scans/${encodeURIComponent(sessionId)}/reconstruction-status`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, message }),
      signal,
    },
  );
  if (!response.ok) throw new Error(await getErrorMessage(response));
  const value: unknown = await response.json();
  if (!isScanSessionMetadata(value)) {
    throw new Error("Scan storage returned unexpected reconstruction metadata.");
  }
  return value;
}

export async function saveScanReconstruction(
  sessionId: string,
  reconstruction: MultiViewReconstruction,
  signal: AbortSignal,
): Promise<ScanSessionMetadata> {
  const response = await fetch(
    `/scanner-api/v1/scans/${encodeURIComponent(sessionId)}/reconstruction`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reconstruction),
      signal,
    },
  );
  if (!response.ok) throw new Error(await getErrorMessage(response));
  const value: unknown = await response.json();
  if (!isScanSessionMetadata(value)) {
    throw new Error("Scan storage did not confirm the reconstructed model.");
  }
  return value;
}

export async function reconstructMultiViewObject(
  objectName: string,
  views: CapturedObjectView[],
  signal: AbortSignal,
): Promise<MultiViewReconstruction> {
  const encodedViews = await Promise.all(
    views.map(async (view) => ({
      angleId: view.angleId,
      image: await encodeBlob(view.image),
    })),
  );
  const response = await fetch("/scanner-api/v1/reconstruct", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ objectName, views: encodedViews }),
    signal,
  });
  if (!response.ok) {
    throw new Error(await getErrorMessage(response));
  }
  const value: unknown = await response.json();
  if (!isMultiViewReconstruction(value)) {
    throw new Error("Multi-view reconstruction response has an unexpected format.");
  }
  return value;
}

export async function analyzeObject(
  image: Blob,
  detection: ScannerDetection,
  signal: AbortSignal,
  onStage: (stage: ScannerStage, progress: number) => void,
  onPartial: (report: Partial<ScannerReport>) => void,
): Promise<ScannerReport> {
  const [x, y, width, height] = detection.bbox;
  const query = new URLSearchParams({
    label: detection.label,
    confidence: String(detection.confidence),
    x: String(x),
    y: String(y),
    width: String(width),
    height: String(height),
  });
  const response = await fetch(`/scanner-api/v1/analyze?${query}`, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: image,
    signal,
  });
  if (!response.ok) {
    throw new Error(await getErrorMessage(response));
  }
  if (!response.body) {
    throw new Error("Scanner analysis did not return a progress stream.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let report: ScannerReport | null = null;
  const processLine = (line: string) => {
    if (!line.startsWith("data:")) return;
    const payload: unknown = JSON.parse(line.slice(5).trim());
    if (!isRecord(payload)) {
      throw new Error("Scanner progress event has an unexpected format.");
    }
    if (payload.type === "stage" && typeof payload.progress === "number") {
      const stage = payload.stage;
      if (
        stage === "holographic_scan" ||
        stage === "material_classification" ||
        stage === "surface_analysis" ||
        stage === "condition_analysis"
      ) {
        onStage(stage, payload.progress);
      }
    }
    if (payload.type === "partial") {
      if (!isScannerReportUpdate(payload.report)) {
        throw new Error("Scanner partial report has an unexpected format.");
      }
      onPartial(payload.report);
    }
    if (payload.type === "result") {
      if (!isScannerReport(payload.report)) {
        throw new Error("Scanner final report has an unexpected format.");
      }
      report = payload.report;
      onStage("final_report", 100);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.forEach((line) => processLine(line.trimEnd()));
    if (done) break;
  }
  if (buffer.trim()) processLine(buffer.trimEnd());
  if (!report) {
    throw new Error("Scanner analysis finished without a final report.");
  }
  return report;
}
