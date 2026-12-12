from __future__ import annotations

import asyncio
import json
from typing import Any, Literal, NoReturn

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from scan_storage import (
    MAX_RECONSTRUCTION_BYTES,
    MAX_STORAGE_IMAGE_BYTES,
    InvalidScanDataError,
    ScanNotFoundError,
    ScanStorageError,
    scan_storage,
)


router = APIRouter(prefix="/v1/scans", tags=["scan storage"])
MAX_STATUS_REQUEST_BYTES = 16 * 1024


class CreateScanRequest(BaseModel):
    objectClass: str = Field(min_length=1, max_length=80)
    yoloConfidence: float = Field(ge=0, le=1)


class ReconstructionStatusRequest(BaseModel):
    status: Literal["building", "failed"]
    message: str | None = Field(default=None, max_length=1000)


class CaptureFailureRequest(BaseModel):
    angleId: str = Field(min_length=1, max_length=32)
    message: str = Field(min_length=1, max_length=500)


async def _read_limited_body(request: Request, maximum_bytes: int) -> bytes:
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > maximum_bytes:
                raise HTTPException(status_code=413, detail="Request body is too large.")
        except ValueError as error:
            raise HTTPException(status_code=400, detail="Invalid Content-Length header.") from error
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > maximum_bytes:
            raise HTTPException(status_code=413, detail="Request body is too large.")
        chunks.append(chunk)
    return b"".join(chunks)


def _raise_storage_error(error: Exception) -> NoReturn:
    if isinstance(error, ScanNotFoundError):
        raise HTTPException(status_code=404, detail=str(error)) from error
    if isinstance(error, InvalidScanDataError):
        raise HTTPException(status_code=422, detail=str(error)) from error
    if isinstance(error, ScanStorageError):
        raise HTTPException(status_code=500, detail=str(error)) from error
    if isinstance(error, OSError):
        raise HTTPException(status_code=500, detail="Scan storage is unavailable.") from error
    raise error


@router.post("")
async def create_scan(payload: CreateScanRequest) -> dict[str, Any]:
    try:
        return await asyncio.to_thread(
            scan_storage.create_scan,
            payload.objectClass,
            payload.yoloConfidence,
        )
    except (ScanNotFoundError, InvalidScanDataError, ScanStorageError, OSError) as error:
        _raise_storage_error(error)


@router.get("")
async def list_scans() -> list[dict[str, Any]]:
    try:
        return await asyncio.to_thread(scan_storage.list_scans)
    except (ScanNotFoundError, InvalidScanDataError, ScanStorageError, OSError) as error:
        _raise_storage_error(error)


@router.get("/{session_id}")
async def get_scan(session_id: str) -> dict[str, Any]:
    try:
        return await asyncio.to_thread(scan_storage.get_scan, session_id)
    except (ScanNotFoundError, InvalidScanDataError, ScanStorageError, OSError) as error:
        _raise_storage_error(error)


@router.put("/{session_id}/views/{angle_id}")
async def save_scan_view(
    session_id: str,
    angle_id: str,
    request: Request,
) -> dict[str, Any]:
    image_bytes = await _read_limited_body(request, MAX_STORAGE_IMAGE_BYTES)
    try:
        return await asyncio.to_thread(
            scan_storage.save_view,
            session_id,
            angle_id,
            image_bytes,
        )
    except (ScanNotFoundError, InvalidScanDataError, ScanStorageError, OSError) as error:
        _raise_storage_error(error)


@router.get("/{session_id}/views/{angle_id}")
async def get_scan_view(session_id: str, angle_id: str) -> FileResponse:
    try:
        image_path = await asyncio.to_thread(
            scan_storage.read_view,
            session_id,
            angle_id,
        )
    except (ScanNotFoundError, InvalidScanDataError, ScanStorageError, OSError) as error:
        _raise_storage_error(error)
    return FileResponse(image_path, media_type="image/jpeg", filename=image_path.name)


@router.post("/{session_id}/capture-failures")
async def record_capture_failure(
    session_id: str,
    payload: CaptureFailureRequest,
) -> dict[str, Any]:
    try:
        return await asyncio.to_thread(
            scan_storage.record_capture_failure,
            session_id,
            payload.angleId,
            payload.message,
        )
    except (ScanNotFoundError, InvalidScanDataError, ScanStorageError, OSError) as error:
        _raise_storage_error(error)


@router.put("/{session_id}/reconstruction-status")
async def update_reconstruction_status(
    session_id: str,
    payload: ReconstructionStatusRequest,
) -> dict[str, Any]:
    try:
        return await asyncio.to_thread(
            scan_storage.set_reconstruction_status,
            session_id,
            payload.status,
            payload.message,
        )
    except (ScanNotFoundError, InvalidScanDataError, ScanStorageError, OSError) as error:
        _raise_storage_error(error)


@router.put("/{session_id}/reconstruction")
async def save_scan_reconstruction(
    session_id: str,
    request: Request,
) -> dict[str, Any]:
    body = await _read_limited_body(
        request,
        MAX_RECONSTRUCTION_BYTES + MAX_STATUS_REQUEST_BYTES,
    )
    try:
        payload = json.loads(body)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=400, detail="Invalid reconstruction metadata.") from error
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Invalid reconstruction metadata.")

    ply = payload.get("ply")
    point_count = payload.get("pointCount")
    views_used = payload.get("viewsUsed")
    message = payload.get("message")
    if (
        payload.get("status") != "sparse_point_cloud"
        or payload.get("identityConsistent") is not True
        or not isinstance(ply, str)
        or not isinstance(point_count, int)
        or isinstance(point_count, bool)
        or not isinstance(views_used, int)
        or isinstance(views_used, bool)
        or not isinstance(message, str)
    ):
        raise HTTPException(status_code=422, detail="Reconstruction output is incomplete.")

    try:
        return await asyncio.to_thread(
            scan_storage.save_reconstruction,
            session_id,
            ply,
            point_count,
            views_used,
            message,
        )
    except (ScanNotFoundError, InvalidScanDataError, ScanStorageError, OSError) as error:
        _raise_storage_error(error)
