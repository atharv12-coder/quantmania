from __future__ import annotations

import json
import math
import os
import re
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import cv2
import numpy as np

SCAN_DATA_ROOT = Path(__file__).resolve().parent / "ObjectScanner" / "scan_data"
MAX_STORAGE_IMAGE_BYTES = 2 * 1024 * 1024
MAX_RECONSTRUCTION_BYTES = 12 * 1024 * 1024
MIN_IMAGE_DIMENSION = 64
MIN_LAPLACIAN_VARIANCE = 8.0
SUPPORTED_ANGLE_IDS = (
    "front",
    "front-right",
    "right",
    "back-right",
    "back",
    "back-left",
    "left",
    "front-left",
    "top",
    "bottom",
)
REQUIRED_RECONSTRUCTION_ANGLES = {"front", "right", "back", "left"}


class ScanStorageError(RuntimeError):
    """Raised when a stored scan cannot be read or safely updated."""


class ScanNotFoundError(LookupError):
    """Raised when a scan session or one of its captures does not exist."""


class InvalidScanDataError(ValueError):
    """Raised when a capture or reconstruction fails validation."""


def _utc_timestamp() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_object_slug(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", value.strip().lower()).strip("_")
    return (slug or "object")[:48]


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    temporary_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with temporary_path.open("x", encoding="utf-8") as output:
            json.dump(payload, output, ensure_ascii=True, indent=2)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary_path, path)
    finally:
        temporary_path.unlink(missing_ok=True)


class ScanStorage:
    def __init__(self, root: Path = SCAN_DATA_ROOT) -> None:
        self.root = root
        self._lock = threading.RLock()
        self._session_paths: dict[str, Path] = {}

    def create_scan(self, object_class: str, confidence: float) -> dict[str, Any]:
        clean_class = object_class.strip()
        if not clean_class or len(clean_class) > 80:
            raise InvalidScanDataError("A detected object class is required.")
        if not math.isfinite(confidence) or not 0 <= confidence <= 1:
            raise InvalidScanDataError("YOLO confidence must be between 0 and 1.")

        with self._lock:
            try:
                self.root.mkdir(parents=True, exist_ok=True)
                object_folder_name = _safe_object_slug(clean_class)
                object_folder = self.root / object_folder_name
                object_folder.mkdir(parents=True, exist_ok=True)
                existing_numbers = [
                    int(match.group(1))
                    for child in object_folder.iterdir()
                    if child.is_dir()
                    and (match := re.fullmatch(r"scan_(\d{3,})", child.name))
                ]
                sequence = max(existing_numbers, default=0) + 1
                session_id = uuid.uuid4().hex
                while True:
                    folder = object_folder / f"scan_{sequence:03d}"
                    try:
                        folder.mkdir()
                        break
                    except FileExistsError:
                        sequence += 1
                now = _utc_timestamp()
                try:
                    storage_path = folder.relative_to(
                        Path(__file__).resolve().parent
                    ).as_posix()
                except ValueError:
                    storage_path = folder.as_posix()
                metadata: dict[str, Any] = {
                    "sessionId": session_id,
                    "scanId": session_id,
                    "folderName": folder.name,
                    "objectFolderName": object_folder_name,
                    "storagePath": storage_path,
                    "objectClass": clean_class,
                    "yoloConfidence": confidence,
                    "createdAt": now,
                    "scanDateTime": now,
                    "updatedAt": now,
                    "capturedViews": [],
                    "capturedViewNames": [],
                    "missingViewNames": list(SUPPORTED_ANGLE_IDS),
                    "imageFilePaths": [],
                    "captureStatus": "pending",
                    "lastCaptureStatus": "pending",
                    "lastCaptureAngle": None,
                    "captureFailures": [],
                    "reconstructionStatus": "not_started",
                    "reconstructionMessage": None,
                    "reconstructionFile": None,
                    "pointCount": 0,
                    "viewsUsed": 0,
                }
                _atomic_write_json(folder / "metadata.json", metadata)
                self._session_paths[session_id] = folder
                return metadata
            except OSError as error:
                raise ScanStorageError("Could not create the scan storage folder.") from error

    def get_scan(self, session_id: str) -> dict[str, Any]:
        folder = self._find_scan_folder(session_id)
        try:
            with (folder / "metadata.json").open(encoding="utf-8") as source:
                metadata = json.load(source)
        except (OSError, json.JSONDecodeError) as error:
            raise ScanStorageError("Could not read scan metadata.") from error
        if not isinstance(metadata, dict) or metadata.get("sessionId") != session_id:
            raise ScanStorageError("Stored scan metadata is invalid.")
        return metadata

    def list_scans(self) -> list[dict[str, Any]]:
        if not self.root.exists():
            return []
        with self._lock:
            scans = []
            for metadata_path in self.root.rglob("metadata.json"):
                if not metadata_path.is_file():
                    continue
                try:
                    with metadata_path.open(encoding="utf-8") as source:
                        metadata = json.load(source)
                except (OSError, json.JSONDecodeError) as error:
                    raise ScanStorageError("Could not read a stored scan session.") from error
                if isinstance(metadata, dict) and isinstance(metadata.get("sessionId"), str):
                    self._session_paths[metadata["sessionId"]] = metadata_path.parent
                    scans.append(metadata)
            return sorted(scans, key=lambda scan: scan["createdAt"], reverse=True)

    def save_view(
        self,
        session_id: str,
        angle_id: str,
        image_bytes: bytes,
    ) -> dict[str, Any]:
        if angle_id not in SUPPORTED_ANGLE_IDS:
            raise InvalidScanDataError("The requested viewing angle is unsupported.")
        if not image_bytes or len(image_bytes) > MAX_STORAGE_IMAGE_BYTES:
            raise InvalidScanDataError(
                f"Image must be between 1 byte and {MAX_STORAGE_IMAGE_BYTES} bytes."
            )
        image = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
        if image is None:
            raise InvalidScanDataError("The captured frame is not a valid image.")
        height, width = image.shape[:2]
        if min(width, height) < MIN_IMAGE_DIMENSION:
            raise InvalidScanDataError(
                f"Captured images must be at least {MIN_IMAGE_DIMENSION} pixels wide and tall."
            )
        sharpness = float(
            cv2.Laplacian(cv2.cvtColor(image, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var()
        )
        if not math.isfinite(sharpness) or sharpness < MIN_LAPLACIAN_VARIANCE:
            raise InvalidScanDataError(
                "The captured view is too blurry. Hold the object steady and retry."
            )

        with self._lock:
            folder = self._find_scan_folder(session_id)
            metadata = self.get_scan(session_id)
            angle = angle_id.replace("-", "_")
            image_path = folder / f"{angle}.jpg"
            temporary_image = folder / f".{angle}.{uuid.uuid4().hex}.tmp"
            previous_image = folder / f".{angle}.{uuid.uuid4().hex}.bak"
            had_previous_image = image_path.exists()
            image_installed = False
            try:
                with temporary_image.open("xb") as output:
                    output.write(image_bytes)
                    output.flush()
                    os.fsync(output.fileno())
                if had_previous_image:
                    os.replace(image_path, previous_image)
                os.replace(temporary_image, image_path)
                image_installed = True

                captured_at = _utc_timestamp()
                captured_views = [
                    view
                    for view in metadata["capturedViews"]
                    if view["angleId"] != angle_id
                ]
                captured_views.append(
                    {
                        "angleId": angle_id,
                        "fileName": image_path.name,
                        "imagePath": (
                            f"{metadata['storagePath'].rstrip('/')}/"
                            f"{image_path.name}"
                        ),
                        "capturedAt": captured_at,
                        "width": width,
                        "height": height,
                        "sharpness": round(sharpness, 2),
                    }
                )
                metadata["capturedViews"] = sorted(
                    captured_views,
                    key=lambda view: SUPPORTED_ANGLE_IDS.index(view["angleId"]),
                )
                metadata["capturedViewNames"] = [
                    view["angleId"] for view in metadata["capturedViews"]
                ]
                metadata["missingViewNames"] = [
                    view_id
                    for view_id in SUPPORTED_ANGLE_IDS
                    if view_id not in metadata["capturedViewNames"]
                ]
                metadata["imageFilePaths"] = [
                    view["imagePath"] for view in metadata["capturedViews"]
                ]
                metadata["captureStatus"] = (
                    "complete"
                    if not metadata["missingViewNames"]
                    else "partial"
                )
                metadata["lastCaptureStatus"] = "saved"
                metadata["lastCaptureAngle"] = angle_id
                metadata["captureFailures"] = [
                    failure
                    for failure in metadata.get("captureFailures", [])
                    if failure.get("angleId") != angle_id
                ]
                metadata["updatedAt"] = captured_at
                metadata["reconstructionStatus"] = "captured"
                metadata["reconstructionMessage"] = None
                metadata["reconstructionFile"] = None
                metadata["pointCount"] = 0
                metadata["viewsUsed"] = 0
                _atomic_write_json(folder / "metadata.json", metadata)
            except OSError as error:
                if image_installed:
                    if had_previous_image and previous_image.exists():
                        os.replace(previous_image, image_path)
                    else:
                        image_path.unlink(missing_ok=True)
                raise ScanStorageError("Could not safely save the captured view.") from error
            finally:
                temporary_image.unlink(missing_ok=True)
                previous_image.unlink(missing_ok=True)
            return metadata

    def record_capture_failure(
        self,
        session_id: str,
        angle_id: str,
        message: str,
    ) -> dict[str, Any]:
        if angle_id not in SUPPORTED_ANGLE_IDS:
            raise InvalidScanDataError("The requested viewing angle is unsupported.")
        clean_message = message.strip()[:500]
        if not clean_message:
            raise InvalidScanDataError("A capture failure reason is required.")
        with self._lock:
            folder = self._find_scan_folder(session_id)
            metadata = self.get_scan(session_id)
            failed_at = _utc_timestamp()
            failures = metadata.setdefault("captureFailures", [])
            failures.append(
                {
                    "angleId": angle_id,
                    "failedAt": failed_at,
                    "message": clean_message,
                }
            )
            metadata["lastCaptureStatus"] = "failed"
            metadata["lastCaptureAngle"] = angle_id
            metadata["updatedAt"] = failed_at
            try:
                _atomic_write_json(folder / "metadata.json", metadata)
            except OSError as error:
                raise ScanStorageError("Could not record the failed capture.") from error
            return metadata

    def read_view(self, session_id: str, angle_id: str) -> Path:
        if angle_id not in SUPPORTED_ANGLE_IDS:
            raise InvalidScanDataError("The requested viewing angle is unsupported.")
        folder = self._find_scan_folder(session_id)
        metadata = self.get_scan(session_id)
        if not any(view["angleId"] == angle_id for view in metadata["capturedViews"]):
            raise ScanNotFoundError("The requested view has not been captured.")
        image_path = folder / f"{angle_id.replace('-', '_')}.jpg"
        if not image_path.is_file():
            raise ScanStorageError("Capture metadata points to a missing image.")
        return image_path

    def set_reconstruction_status(
        self,
        session_id: str,
        status: str,
        message: str | None,
    ) -> dict[str, Any]:
        if status not in {"building", "failed"}:
            raise InvalidScanDataError("The reconstruction status is unsupported.")
        with self._lock:
            folder = self._find_scan_folder(session_id)
            metadata = self.get_scan(session_id)
            metadata["reconstructionStatus"] = status
            metadata["reconstructionMessage"] = message
            metadata["updatedAt"] = _utc_timestamp()
            try:
                _atomic_write_json(folder / "metadata.json", metadata)
            except OSError as error:
                raise ScanStorageError("Could not update reconstruction status.") from error
            return metadata

    def save_reconstruction(
        self,
        session_id: str,
        ply: str,
        point_count: int,
        views_used: int,
        message: str,
    ) -> dict[str, Any]:
        if not 0 < point_count <= 200_000 or not 6 <= views_used <= 10:
            raise InvalidScanDataError("Reconstruction statistics are invalid.")
        encoded = ply.encode("utf-8")
        if not encoded or len(encoded) > MAX_RECONSTRUCTION_BYTES:
            raise InvalidScanDataError("The reconstructed point cloud is empty or too large.")
        lines = ply.splitlines()
        try:
            header_end = lines.index("end_header")
        except ValueError as error:
            raise InvalidScanDataError("The reconstructed PLY header is invalid.") from error
        header = lines[:header_end]
        vertex_count = next(
            (
                int(match.group(1))
                for line in header
                if (match := re.fullmatch(r"element vertex (\d+)", line))
            ),
            None,
        )
        if (
            "format ascii 1.0" not in header
            or vertex_count != point_count
            or len(lines) < header_end + 1 + point_count
        ):
            raise InvalidScanDataError("The PLY data does not match the reported point count.")
        for line in lines[header_end + 1 : header_end + 1 + point_count]:
            values = line.split()
            try:
                coordinates = [float(value) for value in values[:3]]
            except (ValueError, IndexError) as error:
                raise InvalidScanDataError("The PLY contains an invalid vertex.") from error
            if len(coordinates) != 3 or not all(math.isfinite(value) for value in coordinates):
                raise InvalidScanDataError("The PLY contains an invalid vertex.")

        with self._lock:
            folder = self._find_scan_folder(session_id)
            metadata = self.get_scan(session_id)
            captured_ids = {view["angleId"] for view in metadata["capturedViews"]}
            if (
                len(captured_ids) < 6
                or not REQUIRED_RECONSTRUCTION_ANGLES.issubset(captured_ids)
                or not {"top", "bottom"}.intersection(captured_ids)
                or views_used > len(captured_ids)
            ):
                raise InvalidScanDataError(
                    "The stored scan does not contain enough required views for reconstruction."
                )
            model_path = folder / "reconstructed_model.ply"
            temporary_model = folder / f".reconstructed_model.{uuid.uuid4().hex}.tmp"
            previous_model = folder / f".reconstructed_model.{uuid.uuid4().hex}.bak"
            had_previous_model = model_path.exists()
            model_installed = False
            try:
                with temporary_model.open("xb") as output:
                    output.write(encoded)
                    output.flush()
                    os.fsync(output.fileno())
                if had_previous_model:
                    os.replace(model_path, previous_model)
                os.replace(temporary_model, model_path)
                model_installed = True
                metadata["reconstructionStatus"] = "sparse_point_cloud"
                metadata["reconstructionMessage"] = message
                metadata["reconstructionFile"] = model_path.name
                metadata["pointCount"] = point_count
                metadata["viewsUsed"] = views_used
                metadata["updatedAt"] = _utc_timestamp()
                _atomic_write_json(folder / "metadata.json", metadata)
            except OSError as error:
                if model_installed:
                    if had_previous_model and previous_model.exists():
                        os.replace(previous_model, model_path)
                    else:
                        model_path.unlink(missing_ok=True)
                raise ScanStorageError("Could not safely save the reconstructed point cloud.") from error
            finally:
                temporary_model.unlink(missing_ok=True)
                previous_model.unlink(missing_ok=True)
            return metadata

    def _find_scan_folder(self, session_id: str) -> Path:
        if not re.fullmatch(r"[a-f0-9]{32}", session_id):
            raise ScanNotFoundError("The scan session does not exist.")
        cached_folder = self._session_paths.get(session_id)
        if cached_folder and (cached_folder / "metadata.json").is_file():
            return cached_folder
        if self.root.exists():
            for metadata_path in self.root.rglob("metadata.json"):
                try:
                    with metadata_path.open(encoding="utf-8") as source:
                        metadata = json.load(source)
                except (OSError, json.JSONDecodeError) as error:
                    raise ScanStorageError("Could not read stored scan metadata.") from error
                if isinstance(metadata, dict) and metadata.get("sessionId") == session_id:
                    self._session_paths[session_id] = metadata_path.parent
                    return metadata_path.parent
        raise ScanNotFoundError("The scan session does not exist.")


scan_storage = ScanStorage()
