"""Latest-frame, background-thread object and material detection."""

from __future__ import annotations

import logging
import math
import queue
import threading
import time
from dataclasses import dataclass
from enum import Enum
from pathlib import Path
from typing import Sequence

import numpy as np

LOGGER = logging.getLogger(__name__)


class DetectorModel(str, Enum):
    OBJECTS = "objects"
    MATERIALS = "materials"


@dataclass(frozen=True)
class Detection:
    label: str
    confidence: float
    bounds_xyxy: tuple[int, int, int, int]


@dataclass(frozen=True)
class DetectionSnapshot:
    model: DetectorModel
    captured_at: float
    image_size: tuple[int, int]
    detections: tuple[Detection, ...]


@dataclass(frozen=True)
class DetectorStatus:
    state: str
    model_path: str
    error: str | None = None


class ObjectDetector:
    """Run Ultralytics inference off the camera thread and retain only latest frames."""

    def __init__(
        self,
        model_path: str | Path,
        model: DetectorModel = DetectorModel.OBJECTS,
        custom_classes: Sequence[str] = (),
        confidence: float = 0.25,
        max_inference_hz: float = 15.0,
    ) -> None:
        self.model_path = Path(model_path)
        if not 0.0 <= confidence <= 1.0 or not math.isfinite(confidence):
            raise ValueError("Detection confidence must be finite and between zero and one.")
        if max_inference_hz <= 0 or not math.isfinite(max_inference_hz):
            raise ValueError("Maximum inference rate must be a positive finite value.")
        normalized_classes = tuple(
            label.strip() for label in custom_classes if label.strip()
        )
        if model is DetectorModel.MATERIALS and not normalized_classes:
            raise ValueError("The materials model requires at least one custom class.")
        if len(set(normalized_classes)) != len(normalized_classes):
            raise ValueError("Custom detection classes must be unique.")

        self.model = model
        self.custom_classes = normalized_classes
        self.confidence = confidence
        self.max_inference_hz = max_inference_hz
        self._frames: queue.Queue[tuple[np.ndarray, float]] = queue.Queue(maxsize=1)
        self._ready = threading.Event()
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self._state = "created"
        self._error: Exception | None = None
        self._latest: DetectionSnapshot | None = None
        self._thread: threading.Thread | None = None

    def start(self, timeout_seconds: float = 90.0) -> None:
        """Load the selected model on the worker thread and wait for its result."""
        if timeout_seconds <= 0 or not math.isfinite(timeout_seconds):
            raise ValueError("Startup timeout must be a positive finite value.")
        with self._lock:
            if self._state != "created":
                raise RuntimeError(f"Detector cannot start from state {self._state!r}.")
            if not self.model_path.is_file():
                raise FileNotFoundError(f"Ultralytics model file does not exist: {self.model_path}")
            self._state = "starting"
            self._thread = threading.Thread(
                target=self._run,
                name=f"quantum-detector-{self.model.value}",
                daemon=True,
            )
            self._thread.start()

        if not self._ready.wait(timeout_seconds):
            self.close()
            raise TimeoutError(
                f"Timed out loading the Ultralytics model: {self.model_path}"
            )
        self.raise_if_failed()

    def submit_frame(
        self,
        frame_bgr: np.ndarray,
        captured_at: float | None = None,
    ) -> None:
        """Queue a copy of the newest BGR frame without waiting for inference."""
        self.raise_if_failed()
        if self.status.state != "ready":
            raise RuntimeError("Start the detector successfully before submitting frames.")
        frame = np.asarray(frame_bgr)
        if frame.ndim != 3 or frame.shape[2] != 3 or frame.dtype != np.uint8:
            raise ValueError("Detector input must be a uint8 BGR image with three channels.")
        timestamp = time.monotonic() if captured_at is None else captured_at
        if not math.isfinite(timestamp):
            raise ValueError("Frame timestamp must be finite.")
        item = (frame.copy(), timestamp)
        try:
            self._frames.put_nowait(item)
        except queue.Full:
            try:
                self._frames.get_nowait()
            except queue.Empty:
                pass
            try:
                self._frames.put_nowait(item)
            except queue.Full as error:
                raise RuntimeError("Could not replace the queued detector frame.") from error

    @property
    def latest(self) -> DetectionSnapshot | None:
        with self._lock:
            return self._latest

    @property
    def status(self) -> DetectorStatus:
        with self._lock:
            state = self._state
            error = str(self._error) if self._error is not None else None
        return DetectorStatus(state=state, model_path=str(self.model_path), error=error)

    def raise_if_failed(self) -> None:
        with self._lock:
            error = self._error
        if error is not None:
            raise RuntimeError(
                f"Ultralytics detector failed for {self.model_path}: {error}"
            ) from error

    def close(self, timeout_seconds: float = 15.0) -> None:
        """Stop the worker and raise if it does not exit within the timeout."""
        if timeout_seconds <= 0 or not math.isfinite(timeout_seconds):
            raise ValueError("Shutdown timeout must be a positive finite value.")
        self._stop.set()
        thread = self._thread
        if thread is not None:
            thread.join(timeout_seconds)
            if thread.is_alive():
                raise TimeoutError("Ultralytics detector worker did not stop in time.")
        with self._lock:
            self._state = "closed"

    def _run(self) -> None:
        try:
            if self.model is DetectorModel.MATERIALS:
                from ultralytics import YOLOWorld

                model = YOLOWorld(str(self.model_path))
                model.set_classes(list(self.custom_classes))
            else:
                from ultralytics import YOLO

                model = YOLO(str(self.model_path))
            with self._lock:
                self._state = "ready"
            self._ready.set()

            minimum_interval = 1.0 / self.max_inference_hz
            last_inference_at = 0.0
            while not self._stop.is_set():
                try:
                    frame, captured_at = self._frames.get(timeout=0.1)
                except queue.Empty:
                    continue
                wait_seconds = minimum_interval - (time.monotonic() - last_inference_at)
                if wait_seconds > 0 and self._stop.wait(wait_seconds):
                    break
                results = model.predict(
                    source=frame,
                    conf=self.confidence,
                    verbose=False,
                )
                last_inference_at = time.monotonic()
                if not results:
                    raise RuntimeError("Ultralytics returned no prediction result.")
                self._publish_snapshot(results[0], frame, captured_at, model.names)
        except Exception as error:
            LOGGER.exception("Ultralytics detector worker failed.")
            with self._lock:
                self._error = error
                self._state = "failed"
            self._ready.set()
        finally:
            with self._lock:
                if self._state not in ("failed", "closed"):
                    self._state = "closed"
            self._ready.set()

    def _publish_snapshot(
        self,
        result: object,
        frame: np.ndarray,
        captured_at: float,
        class_names: object,
    ) -> None:
        height, width = frame.shape[:2]
        boxes = getattr(result, "boxes", None)
        detections: list[Detection] = []
        if boxes is not None:
            for box in boxes:
                class_index = int(box.cls[0].item())
                confidence = float(box.conf[0].item())
                label = self._class_name(class_names, class_index)
                if label.strip().casefold() == "person" or (
                    self.model is DetectorModel.OBJECTS and class_index == 0
                ):
                    continue
                coordinates = box.xyxy[0].cpu().numpy()
                if len(coordinates) != 4 or not np.isfinite(coordinates).all():
                    raise ValueError("Ultralytics returned invalid bounding-box coordinates.")
                bounds = tuple(
                    int(round(float(np.clip(value, 0, limit))))
                    for value, limit in zip(coordinates, (width, height, width, height))
                )
                detections.append(
                    Detection(
                        label=label,
                        confidence=confidence,
                        bounds_xyxy=bounds,
                    )
                )
        snapshot = DetectionSnapshot(
            model=self.model,
            captured_at=captured_at,
            image_size=(width, height),
            detections=tuple(detections),
        )
        with self._lock:
            self._latest = snapshot

    @staticmethod
    def _class_name(class_names: object, class_index: int) -> str:
        if isinstance(class_names, dict):
            try:
                return str(class_names[class_index])
            except KeyError as error:
                raise ValueError(
                    f"Ultralytics returned unknown class index {class_index}."
                ) from error
        if isinstance(class_names, (list, tuple)) and 0 <= class_index < len(class_names):
            return str(class_names[class_index])
        raise ValueError(f"Ultralytics returned unknown class index {class_index}.")
