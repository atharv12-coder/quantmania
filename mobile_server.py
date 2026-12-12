"""Isolated, token-protected FastAPI/WebSocket bridge for the mobile HUD."""

from __future__ import annotations

import asyncio
import hmac
import json
import math
import queue
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping
from urllib.parse import urlsplit

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse

MAX_FRAME_BYTES = 2 * 1024 * 1024
MAX_CONTROL_MESSAGE_CHARS = 16_384
ALLOWED_CONTROL_EVENTS = {
    "touch_down",
    "touch_move",
    "touch_up",
    "point",
    "pinch",
    "spread_zoom",
    "slingshot_charge",
    "slingshot_fire",
    "clap_merge",
    "reassemble",
    "counter_clockwise_rewind",
    "fist_lock",
    "select_element",
    "select_material",
    "select_projectile",
    "set_speed_fraction",
    "set_temperature",
    "trigger_fission",
    "inject_electron",
    "zoom_in",
    "zoom_out",
}
STATIC_PAGE = Path(__file__).parent / "static" / "index.html"


@dataclass(frozen=True)
class MobileControlEvent:
    event: str
    x: float | None = None
    y: float | None = None
    value: float | None = None


class MobileBridge:
    """Thread-safe, bounded handoff between the async server and local renderer."""

    def __init__(self, frame_capacity: int = 1, control_capacity: int = 64) -> None:
        if frame_capacity < 1 or control_capacity < 1:
            raise ValueError("Bridge queue capacities must be positive.")
        self._frames: queue.Queue[bytes] = queue.Queue(maxsize=frame_capacity)
        self._controls: queue.Queue[MobileControlEvent] = queue.Queue(
            maxsize=control_capacity
        )
        self._overlay_lock = threading.Lock()
        self._overlay: dict[str, Any] = {"type": "overlay", "payload": {}}
        self._overlay_version = 0

    def submit_frame(self, jpeg_bytes: bytes) -> None:
        if not jpeg_bytes or len(jpeg_bytes) > MAX_FRAME_BYTES:
            raise ValueError(f"JPEG frame must be between 1 and {MAX_FRAME_BYTES} bytes.")
        if not jpeg_bytes.startswith(b"\xff\xd8"):
            raise ValueError("Mobile camera frames must be JPEG-encoded.")
        try:
            self._frames.put_nowait(jpeg_bytes)
        except queue.Full:
            try:
                self._frames.get_nowait()
            except queue.Empty:
                pass
            try:
                self._frames.put_nowait(jpeg_bytes)
            except queue.Full as error:
                raise RuntimeError("Could not replace the queued mobile frame.") from error

    def take_frame(self, timeout_seconds: float = 0.0) -> bytes | None:
        if timeout_seconds < 0:
            raise ValueError("Timeout cannot be negative.")
        try:
            return self._frames.get(timeout=timeout_seconds)
        except queue.Empty:
            return None

    def submit_control(self, event: MobileControlEvent) -> None:
        if event.event not in ALLOWED_CONTROL_EVENTS:
            raise ValueError(f"Unsupported mobile control event: {event.event!r}")
        values = (event.x, event.y, event.value)
        if any(value is not None and not math.isfinite(value) for value in values):
            raise ValueError("Control coordinates and values must be finite.")
        if event.x is not None and not 0.0 <= event.x <= 1.0:
            raise ValueError("Normalized touch x-coordinate must be between zero and one.")
        if event.y is not None and not 0.0 <= event.y <= 1.0:
            raise ValueError("Normalized touch y-coordinate must be between zero and one.")
        self._controls.put_nowait(event)

    def take_control(self, timeout_seconds: float = 0.0) -> MobileControlEvent | None:
        if timeout_seconds < 0:
            raise ValueError("Timeout cannot be negative.")
        try:
            return self._controls.get(timeout=timeout_seconds)
        except queue.Empty:
            return None

    def publish_overlay(self, payload: Mapping[str, Any]) -> int:
        serialized = json.dumps(payload, allow_nan=False)
        snapshot = json.loads(serialized)
        with self._overlay_lock:
            self._overlay = {"type": "overlay", "payload": snapshot}
            self._overlay_version += 1
            return self._overlay_version

    def overlay_snapshot(self) -> dict[str, Any]:
        with self._overlay_lock:
            return json.loads(json.dumps(self._overlay, allow_nan=False))

    @property
    def overlay_version(self) -> int:
        with self._overlay_lock:
            return self._overlay_version


def create_mobile_app(
    bridge: MobileBridge,
    access_token: str,
    allowed_origins: tuple[str, ...] = (),
) -> FastAPI:
    """Create an independent mobile app; the caller owns its port and TLS options."""
    if len(access_token) < 16:
        raise ValueError("Mobile access token must contain at least 16 characters.")
    normalized_origins = frozenset(
        _normalize_origin(origin) for origin in allowed_origins
    )

    application = FastAPI(
        title="Quantum Hologram Lab Mobile Bridge",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    application.state.mobile_bridge = bridge

    @application.get("/", response_class=FileResponse)
    async def mobile_hud() -> FileResponse:
        return FileResponse(STATIC_PAGE, media_type="text/html")

    @application.websocket("/ws")
    async def mobile_socket(websocket: WebSocket) -> None:
        origin = websocket.headers.get("origin")
        host = websocket.headers.get("host")
        if origin:
            try:
                normalized_origin = _normalize_origin(origin)
            except ValueError:
                await websocket.close(code=1008, reason="Invalid WebSocket origin.")
                return
            origin_host = urlsplit(normalized_origin).netloc.casefold()
            if (
                not host
                or (
                    origin_host != host.casefold()
                    and normalized_origin not in normalized_origins
                )
            ):
                await websocket.close(code=1008, reason="Cross-origin WebSocket rejected.")
                return

        await websocket.accept()
        try:
            auth_message = await asyncio.wait_for(websocket.receive(), timeout=5.0)
        except asyncio.TimeoutError:
            await websocket.close(code=1008, reason="Authentication timed out.")
            return
        if auth_message["type"] == "websocket.disconnect":
            return
        auth_text = auth_message.get("text")
        if auth_text is None or len(auth_text) > MAX_CONTROL_MESSAGE_CHARS:
            await websocket.close(code=1008, reason="Invalid authentication message.")
            return
        try:
            auth_payload = json.loads(auth_text)
        except json.JSONDecodeError:
            await websocket.close(code=1008, reason="Invalid authentication message.")
            return
        supplied_token = (
            auth_payload.get("token")
            if isinstance(auth_payload, dict) and auth_payload.get("type") == "auth"
            else None
        )
        if not isinstance(supplied_token, str) or not hmac.compare_digest(
            supplied_token,
            access_token,
        ):
            await websocket.close(code=1008, reason="Invalid session token.")
            return

        await websocket.send_json(
            {
                "type": "ready",
                "message": "Connected to the local hologram lab.",
                "overlay": bridge.overlay_snapshot(),
            }
        )
        sent_overlay_version = bridge.overlay_version
        try:
            while True:
                try:
                    message = await asyncio.wait_for(
                        websocket.receive(),
                        timeout=0.1,
                    )
                except asyncio.TimeoutError:
                    current_version = bridge.overlay_version
                    if current_version != sent_overlay_version:
                        await websocket.send_json(bridge.overlay_snapshot())
                        sent_overlay_version = current_version
                    continue
                if message["type"] == "websocket.disconnect":
                    return

                frame_bytes = message.get("bytes")
                if frame_bytes is not None:
                    try:
                        bridge.submit_frame(frame_bytes)
                    except ValueError as error:
                        await websocket.send_json({"type": "error", "message": str(error)})
                        continue
                    await websocket.send_json(
                        {
                            "type": "frame_received",
                            "overlay": bridge.overlay_snapshot(),
                        }
                    )
                    sent_overlay_version = bridge.overlay_version
                    continue

                text = message.get("text")
                if text is None:
                    await websocket.send_json(
                        {"type": "error", "message": "Unsupported WebSocket message type."}
                    )
                    continue
                if len(text) > MAX_CONTROL_MESSAGE_CHARS:
                    await websocket.send_json(
                        {"type": "error", "message": "Control message exceeds the size limit."}
                    )
                    continue

                try:
                    payload = json.loads(text)
                except json.JSONDecodeError:
                    await websocket.send_json(
                        {"type": "error", "message": "Control message must be valid JSON."}
                    )
                    continue
                if not isinstance(payload, dict):
                    await websocket.send_json(
                        {"type": "error", "message": "Control message must be a JSON object."}
                    )
                    continue

                if payload.get("type") == "ping":
                    await websocket.send_json({"type": "pong"})
                    continue
                if payload.get("type") != "control":
                    await websocket.send_json(
                        {"type": "error", "message": "Unknown message type."}
                    )
                    continue

                try:
                    event = MobileControlEvent(
                        event=str(payload.get("event", "")),
                        x=_optional_number(payload.get("x"), "x"),
                        y=_optional_number(payload.get("y"), "y"),
                        value=_optional_number(payload.get("value"), "value"),
                    )
                    bridge.submit_control(event)
                except (TypeError, ValueError, queue.Full) as error:
                    await websocket.send_json({"type": "error", "message": str(error)})
                    continue
                await websocket.send_json(
                    {
                        "type": "control_received",
                        "event": event.event,
                        "overlay": bridge.overlay_snapshot(),
                    }
                )
                sent_overlay_version = bridge.overlay_version
        except WebSocketDisconnect:
            return

    return application


def _normalize_origin(origin: str) -> str:
    parsed = urlsplit(origin)
    if (
        parsed.scheme.casefold() not in ("http", "https")
        or not parsed.netloc
        or parsed.username is not None
        or parsed.password is not None
        or parsed.path not in ("", "/")
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("WebSocket origins must be exact HTTP(S) origins.")
    try:
        parsed.port
    except ValueError as error:
        raise ValueError("WebSocket origin has an invalid port.") from error
    return f"{parsed.scheme.casefold()}://{parsed.netloc.casefold()}"


def _optional_number(value: object, field_name: str) -> float | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError(f"Control {field_name} must be a number.")
    numeric_value = float(value)
    if not math.isfinite(numeric_value):
        raise ValueError(f"Control {field_name} must be finite.")
    return numeric_value
