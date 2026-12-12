"""MediaPipe dual-hand tracking and gesture classification for the lab."""

from __future__ import annotations

import math
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from enum import Enum
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import vision
from mediapipe.tasks.python.core.base_options import BaseOptions
from mediapipe.tasks.python.vision.core.vision_task_running_mode import (
    VisionTaskRunningMode,
)

MODEL_PATH = Path(__file__).parent / "models" / "hand_landmarker.task"


class GestureKind(str, Enum):
    NONE = "none"
    POINT = "point"
    PINCH = "pinch"
    SPREAD_ZOOM = "spread_zoom"
    SLINGSHOT_CHARGE = "slingshot_charge"
    SLINGSHOT_FIRE = "slingshot_fire"
    CLAP_MERGE = "clap_merge"
    COUNTER_CLOCKWISE_REWIND = "counter_clockwise_rewind"
    FIST_LOCK = "fist_lock"


@dataclass(frozen=True)
class GestureEvent:
    kind: GestureKind
    handedness: str | None = None
    value: float = 0.0


@dataclass(frozen=True)
class TrackedHand:
    handedness: str
    landmarks_xyz: tuple[tuple[float, float, float], ...]
    palm_span: float
    relative_depth_scale: float
    index_tip_xy: tuple[int, int]
    pinch_distance: float
    gesture: GestureKind


@dataclass(frozen=True)
class GestureFrame:
    hands: tuple[TrackedHand, ...]
    events: tuple[GestureEvent, ...]
    frame_size: tuple[int, int]
    timestamp: float

    @property
    def index_fingertip_xy(self) -> tuple[int, int] | None:
        if not self.hands:
            return None
        preferred = next(
            (hand for hand in self.hands if hand.handedness == "Right"),
            self.hands[0],
        )
        return preferred.index_tip_xy


@dataclass
class _PinchState:
    active: bool = False
    start_z: float = 0.0
    pull_distance: float = 0.0


class GestureTracker:
    """Track two hands and emit Point, Pinch, Zoom, Launch, Merge, Rewind, and Lock events."""

    def __init__(
        self,
        max_num_hands: int = 2,
        min_detection_confidence: float = 0.65,
        min_tracking_confidence: float = 0.65,
        depth_calibration_frames: int = 12,
        merge_cooldown_seconds: float = 0.8,
        rewind_cooldown_seconds: float = 1.0,
    ) -> None:
        if not 1 <= max_num_hands <= 2:
            raise ValueError("This tracker supports one or two hands.")
        if depth_calibration_frames < 1:
            raise ValueError("Depth calibration requires at least one frame.")
        if merge_cooldown_seconds < 0 or rewind_cooldown_seconds < 0:
            raise ValueError("Gesture cooldowns cannot be negative.")
        if not MODEL_PATH.is_file():
            raise FileNotFoundError(
                f"MediaPipe hand-landmarker model was not found: {MODEL_PATH}"
            )
        self._hands = vision.HandLandmarker.create_from_options(
            vision.HandLandmarkerOptions(
                base_options=BaseOptions(model_asset_path=str(MODEL_PATH)),
                running_mode=VisionTaskRunningMode.VIDEO,
                num_hands=max_num_hands,
                min_hand_detection_confidence=min_detection_confidence,
                min_tracking_confidence=min_tracking_confidence,
            )
        )
        self._depth_calibration_frames = depth_calibration_frames
        self._span_samples: dict[str, deque[float]] = defaultdict(
            lambda: deque(maxlen=depth_calibration_frames)
        )
        self._span_reference: dict[str, float] = {}
        self._pinches: dict[str, _PinchState] = {}
        self._rewind_angles: dict[str, float] = {}
        self._rewind_rotation: dict[str, float] = defaultdict(float)
        self._previous_hand_separation: float | None = None
        self._last_merge_time = float("-inf")
        self._last_rewind_time = float("-inf")
        self._merge_cooldown = merge_cooldown_seconds
        self._rewind_cooldown = rewind_cooldown_seconds
        self._last_timestamp_ms = -1
        self._closed = False

    def process(
        self,
        frame_bgr: np.ndarray,
        timestamp: float | None = None,
    ) -> GestureFrame:
        """Process one BGR frame and return normalized 21-point hand landmarks."""
        if self._closed:
            raise RuntimeError("GestureTracker is closed.")
        frame = np.asarray(frame_bgr)
        if frame.ndim != 3 or frame.shape[2] != 3 or frame.dtype != np.uint8:
            raise ValueError("Input frame must be a uint8 BGR image with three channels.")
        current_time = time.monotonic() if timestamp is None else timestamp
        if not math.isfinite(current_time):
            raise ValueError("Timestamp must be finite.")
        timestamp_ms = max(round(current_time * 1000), self._last_timestamp_ms + 1)
        self._last_timestamp_ms = timestamp_ms

        height, width = frame.shape[:2]
        rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
        results = self._hands.detect_for_video(image, timestamp_ms)
        landmark_sets = results.hand_landmarks or []
        classifications = results.handedness or []
        tracked_hands: list[TrackedHand] = []
        events: list[GestureEvent] = []
        visible_handedness: set[str] = set()

        for index, landmark_set in enumerate(landmark_sets):
            handedness = "Unknown"
            if index < len(classifications) and classifications[index]:
                handedness = classifications[index][0].category_name
            visible_handedness.add(handedness)
            points = np.asarray(
                [(point.x, point.y, point.z) for point in landmark_set],
                dtype=float,
            )
            if points.shape != (21, 3) or not np.isfinite(points).all():
                raise ValueError("MediaPipe returned invalid hand landmarks.")

            palm_span = float(np.linalg.norm(points[9] - points[0]))
            if palm_span <= 1e-8:
                continue
            reference = self._calibrate_depth_reference(handedness, palm_span)
            relative_depth_scale = palm_span / reference
            index_tip_xy = (
                int(round(float(points[8, 0]) * width)),
                int(round(float(points[8, 1]) * height)),
            )
            pinch_distance = float(np.linalg.norm(points[4] - points[8]))
            gesture = self._classify_hand(points, pinch_distance)
            tracked_hands.append(
                TrackedHand(
                    handedness=handedness,
                    landmarks_xyz=tuple(tuple(map(float, point)) for point in points),
                    palm_span=palm_span,
                    relative_depth_scale=relative_depth_scale,
                    index_tip_xy=index_tip_xy,
                    pinch_distance=pinch_distance,
                    gesture=gesture,
                )
            )
            if gesture is not GestureKind.NONE:
                events.append(GestureEvent(gesture, handedness))
            self._update_slingshot(
                points,
                handedness,
                pinch_distance < 0.045,
                current_time,
                events,
            )
            self._update_rewind(points, handedness, current_time, events)

        self._reset_missing_hand_state(visible_handedness)
        self._update_two_hand_gestures(tracked_hands, current_time, events)
        return GestureFrame(
            hands=tuple(tracked_hands),
            events=tuple(events),
            frame_size=(height, width),
            timestamp=current_time,
        )

    def close(self) -> None:
        if not self._closed:
            self._hands.close()
            self._closed = True

    def __enter__(self) -> GestureTracker:
        if self._closed:
            raise RuntimeError("GestureTracker is closed.")
        return self

    def __exit__(self, exc_type: object, exc_value: object, traceback: object) -> None:
        self.close()

    def _calibrate_depth_reference(self, handedness: str, palm_span: float) -> float:
        if handedness in self._span_reference:
            return self._span_reference[handedness]
        samples = self._span_samples[handedness]
        samples.append(palm_span)
        if len(samples) >= self._depth_calibration_frames:
            self._span_reference[handedness] = float(np.median(samples))
            return self._span_reference[handedness]
        return palm_span

    @staticmethod
    def _finger_extended(points: np.ndarray, tip: int, joint: int) -> bool:
        wrist_distance = float(np.linalg.norm(points[tip] - points[0]))
        joint_distance = float(np.linalg.norm(points[joint] - points[0]))
        return wrist_distance > joint_distance * 1.12

    def _classify_hand(self, points: np.ndarray, pinch_distance: float) -> GestureKind:
        if pinch_distance < 0.045:
            return GestureKind.PINCH
        extended = (
            self._finger_extended(points, 8, 6),
            self._finger_extended(points, 12, 10),
            self._finger_extended(points, 16, 14),
            self._finger_extended(points, 20, 18),
        )
        if extended[0] and not any(extended[1:]):
            return GestureKind.POINT
        if not any(extended):
            return GestureKind.FIST_LOCK
        return GestureKind.NONE

    def _update_slingshot(
        self,
        points: np.ndarray,
        handedness: str,
        is_pinching: bool,
        timestamp: float,
        events: list[GestureEvent],
    ) -> None:
        state = self._pinches.setdefault(handedness, _PinchState())
        wrist_z = float(points[0, 2])
        if is_pinching and not state.active:
            state.active = True
            state.start_z = wrist_z
            state.pull_distance = 0.0
        elif is_pinching and state.active:
            state.pull_distance = max(state.pull_distance, wrist_z - state.start_z)
            if state.pull_distance > 0.04:
                events.append(
                    GestureEvent(
                        GestureKind.SLINGSHOT_CHARGE,
                        handedness,
                        state.pull_distance,
                    )
                )
        elif not is_pinching and state.active:
            if state.pull_distance > 0.04:
                events.append(
                    GestureEvent(
                        GestureKind.SLINGSHOT_FIRE,
                        handedness,
                        state.pull_distance,
                    )
                )
            state.active = False
            state.pull_distance = 0.0

    def _update_rewind(
        self,
        points: np.ndarray,
        handedness: str,
        timestamp: float,
        events: list[GestureEvent],
    ) -> None:
        vector = points[8, :2] - points[0, :2]
        angle = math.atan2(float(vector[1]), float(vector[0]))
        previous = self._rewind_angles.get(handedness)
        self._rewind_angles[handedness] = angle
        if previous is None:
            return
        delta = (angle - previous + math.pi) % math.tau - math.pi
        self._rewind_rotation[handedness] += delta
        if (
            self._rewind_rotation[handedness] <= -1.6
            and timestamp - self._last_rewind_time >= self._rewind_cooldown
        ):
            events.append(
                GestureEvent(
                    GestureKind.COUNTER_CLOCKWISE_REWIND,
                    handedness,
                    abs(self._rewind_rotation[handedness]),
                )
            )
            self._rewind_rotation[handedness] = 0.0
            self._last_rewind_time = timestamp

    def _reset_missing_hand_state(self, visible_handedness: set[str]) -> None:
        for handedness in tuple(self._pinches):
            if handedness not in visible_handedness:
                self._pinches.pop(handedness, None)
                self._rewind_angles.pop(handedness, None)
                self._rewind_rotation.pop(handedness, None)
        if len(visible_handedness) < 2:
            self._previous_hand_separation = None

    def _update_two_hand_gestures(
        self,
        hands: list[TrackedHand],
        timestamp: float,
        events: list[GestureEvent],
    ) -> None:
        if len(hands) < 2:
            self._previous_hand_separation = None
            return
        centers = [
            np.asarray(hand.landmarks_xyz[9], dtype=float)
            for hand in hands[:2]
        ]
        separation = float(np.linalg.norm(centers[0] - centers[1]))
        if separation < 0.18 and timestamp - self._last_merge_time >= self._merge_cooldown:
            events.append(GestureEvent(GestureKind.CLAP_MERGE, value=separation))
            self._last_merge_time = timestamp
        elif self._previous_hand_separation is not None:
            change = separation - self._previous_hand_separation
            if abs(change) > 0.055:
                events.append(GestureEvent(GestureKind.SPREAD_ZOOM, value=change))
        self._previous_hand_separation = separation
