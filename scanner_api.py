from __future__ import annotations

import asyncio
import base64
import binascii
import itertools
import json
import logging
import math
import os
import struct
import uuid
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import clip
import cv2
import numpy as np
import torch
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from PIL import Image
from ultralytics import YOLO
from scan_storage_routes import router as scan_storage_router


LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent
MAX_IMAGE_BYTES = 2 * 1024 * 1024
MAX_MULTI_VIEW_REQUEST_BYTES = 12 * 1024 * 1024
MAX_MULTI_VIEW_COUNT = 10
MIN_MULTI_VIEW_COUNT = 6
MULTI_VIEW_ANGLES: dict[str, tuple[float, float]] = {
    "front": (0.0, 0.0),
    "front-right": (45.0, 0.0),
    "right": (90.0, 0.0),
    "back-right": (135.0, 0.0),
    "back": (180.0, 0.0),
    "back-left": (225.0, 0.0),
    "left": (270.0, 0.0),
    "front-left": (315.0, 0.0),
    "top": (0.0, 65.0),
    "bottom": (0.0, -55.0),
}
OPEN_VOCABULARY_LABELS = [
    "glass object",
    "plastic bottle",
    "wooden box",
    "cardboard box",
    "metal object",
    "metal utensil",
    "paper sheet",
    "book",
    "mobile phone",
    "electronic device",
    "stone",
    "fabric item",
    "ceramic cup",
    "plastic container",
    "wooden object",
    "cardboard package",
    "household object",
]

PROMPTS: dict[str, list[tuple[str, str]]] = {
    "category": [
        ("container", "a photo of a container or vessel"),
        ("electronic device", "a photo of an electronic device"),
        ("packaging", "a photo of a package or packaging"),
        ("glassware", "a photo of glassware"),
        ("tool", "a photo of a hand tool"),
        ("food", "a photo of a food item"),
        ("clothing or fabric item", "a photo of clothing or a fabric item"),
        ("furniture", "a photo of a piece of furniture"),
        ("paper product", "a photo of a paper product"),
        ("building material", "a photo of a building material"),
        ("personal accessory", "a photo of a personal accessory"),
        ("household item", "a photo of a household item"),
    ],
    "material": [
        ("glass", "a close-up photo of an object made mostly of glass"),
        ("plastic", "a close-up photo of an object made mostly of plastic"),
        ("wood", "a close-up photo of an object made mostly of wood"),
        ("metal", "a close-up photo of an object made mostly of metal"),
        ("cardboard", "a close-up photo of an object made mostly of cardboard"),
        ("paper", "a close-up photo of an object made mostly of paper"),
        ("stone", "a close-up photo of an object made mostly of stone"),
        ("fabric", "a close-up photo of an object made mostly of fabric"),
        ("ceramic", "a close-up photo of an object made mostly of ceramic"),
        ("rubber", "a close-up photo of an object made mostly of rubber"),
        ("mixed materials", "a close-up photo of an object made from mixed materials"),
    ],
    "appearance": [
        ("smooth", "a photo showing a smooth object surface"),
        ("rough", "a photo showing a rough object surface"),
        ("transparent", "a photo showing a transparent object surface"),
        ("reflective", "a photo showing a reflective object surface"),
        ("matte", "a photo showing a matte object surface"),
        ("glossy", "a photo showing a glossy object surface"),
        ("textured", "a photo showing a visibly textured object surface"),
        ("soft or fabric-like", "a photo showing a soft fabric-like surface"),
    ],
    "shape": [
        ("box-shaped", "a photo of an object with a box-like three-dimensional shape"),
        ("cylindrical", "a photo of a cylindrical or tube-shaped object"),
        ("spherical", "a photo of a spherical or round three-dimensional object"),
        ("flat or rectangular", "a photo of a flat, thin, or rectangular object"),
        ("irregular", "a photo of an irregularly shaped object"),
    ],
    "condition": [
        ("no obvious visible damage", "a photo of an intact object with no obvious visible damage"),
        ("visible crack or break", "a photo of an object with a clearly visible crack or break"),
        ("visible dent or deformation", "a photo of an object with a clearly visible dent or deformation"),
        ("visible scratch or abrasion", "a photo of an object with a clearly visible scratch or abrasion"),
        ("visible tear or puncture", "a photo of an object with a clearly visible tear or puncture"),
        ("visible chip or missing piece", "a photo of an object with a clearly visible chip or missing piece"),
    ],
}

MINIMUM_MATCH_SCORE = {
    "category": 0.22,
    "material": 0.23,
    "appearance": 0.22,
    "shape": 0.22,
    "condition": 0.24,
}
MINIMUM_MATCH_MARGIN = {
    "category": 0.012,
    "material": 0.015,
    "appearance": 0.012,
    "shape": 0.012,
    "condition": 0.018,
}


def _event(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, separators=(',', ':'))}\n\n"


def _camera_projection(
    yaw_degrees: float,
    pitch_degrees: float,
    width: int,
    height: int,
) -> tuple[np.ndarray, np.ndarray]:
    yaw = math.radians(yaw_degrees)
    pitch = math.radians(pitch_degrees)
    camera_center = np.array(
        [
            2.8 * math.cos(pitch) * math.sin(yaw),
            2.8 * math.sin(pitch),
            2.8 * math.cos(pitch) * math.cos(yaw),
        ],
        dtype=np.float64,
    )
    forward = -camera_center / np.linalg.norm(camera_center)
    world_up = np.array([0.0, 1.0, 0.0])
    if abs(float(np.dot(forward, world_up))) > 0.96:
        world_up = np.array([0.0, 0.0, 1.0])
    right = np.cross(forward, world_up)
    right /= np.linalg.norm(right)
    up = np.cross(right, forward)
    rotation = np.stack((right, up, forward))
    translation = -rotation @ camera_center
    intrinsic = np.array(
        [
            [max(width, height) * 1.15, 0.0, width / 2],
            [0.0, max(width, height) * 1.15, height / 2],
            [0.0, 0.0, 1.0],
        ],
        dtype=np.float64,
    )
    projection = intrinsic @ np.column_stack((rotation, translation))
    return intrinsic, projection


def _sparse_point_cloud(
    images: list[np.ndarray],
    angles: list[tuple[float, float]],
) -> list[dict[str, Any]]:
    if len(images) != len(angles) or len(images) < MIN_MULTI_VIEW_COUNT:
        raise HTTPException(
            status_code=422,
            detail="At least six matched angle views are required for reconstruction.",
        )
    height, width = images[0].shape[:2]
    if any(image.shape[:2] != (height, width) for image in images):
        raise HTTPException(
            status_code=400,
            detail="Captured views must have matching image dimensions.",
        )
    sift = cv2.SIFT_create(nfeatures=1800, contrastThreshold=0.025)
    features = []
    for image in images:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        keypoints, descriptors = sift.detectAndCompute(gray, None)
        features.append((keypoints, descriptors))

    projections = [
        _camera_projection(yaw, pitch, width, height)[1] for yaw, pitch in angles
    ]
    matcher = cv2.BFMatcher(cv2.NORM_L2)
    points: list[dict[str, Any]] = []
    for first_index, second_index in itertools.combinations(range(len(images)), 2):
        first_keypoints, first_descriptors = features[first_index]
        second_keypoints, second_descriptors = features[second_index]
        if first_descriptors is None or second_descriptors is None:
            continue
        candidates = matcher.knnMatch(first_descriptors, second_descriptors, k=2)
        matches = [
            pair[0]
            for pair in candidates
            if len(pair) == 2 and pair[0].distance < 0.72 * pair[1].distance
        ]
        if len(matches) < 12:
            continue
        first_pixels = np.float32(
            [first_keypoints[match.queryIdx].pt for match in matches]
        )
        second_pixels = np.float32(
            [second_keypoints[match.trainIdx].pt for match in matches]
        )
        _, inlier_mask = cv2.findFundamentalMat(
            first_pixels,
            second_pixels,
            cv2.FM_RANSAC,
            2.5,
            0.99,
        )
        if inlier_mask is None:
            continue
        inliers = inlier_mask.reshape(-1).astype(bool)
        if int(np.count_nonzero(inliers)) < 10:
            continue
        first_inliers = first_pixels[inliers]
        second_inliers = second_pixels[inliers]
        homogeneous = cv2.triangulatePoints(
            projections[first_index].astype(np.float64),
            projections[second_index].astype(np.float64),
            first_inliers.T.astype(np.float64),
            second_inliers.T.astype(np.float64),
        )
        valid_w = np.abs(homogeneous[3]) > 1e-8
        if not np.any(valid_w):
            continue
        xyz = (homogeneous[:3, valid_w] / homogeneous[3, valid_w]).T
        first_projection = projections[first_index]
        second_projection = projections[second_index]
        xyz_homogeneous = np.column_stack((xyz, np.ones(len(xyz)))).T
        first_reprojected = first_projection @ xyz_homogeneous
        second_reprojected = second_projection @ xyz_homogeneous
        first_depth = first_reprojected[2]
        second_depth = second_reprojected[2]
        first_reprojected = (first_reprojected[:2] / first_depth).T
        second_reprojected = (second_reprojected[:2] / second_depth).T
        valid = (
            (first_depth > 0)
            & (second_depth > 0)
            & (np.linalg.norm(first_reprojected - first_inliers[valid_w], axis=1) < 6)
            & (np.linalg.norm(second_reprojected - second_inliers[valid_w], axis=1) < 6)
            & (np.linalg.norm(xyz, axis=1) < 8)
        )
        for point, pixel in zip(xyz[valid], first_inliers[valid_w][valid]):
            x = max(0, min(width - 1, int(round(float(pixel[0])))))
            y = max(0, min(height - 1, int(round(float(pixel[1])))))
            blue, green, red = (int(channel) for channel in images[first_index][y, x])
            points.append(
                {
                    "position": [round(float(value), 5) for value in point],
                    "color": [red, green, blue],
                }
            )
        if len(points) >= 5000:
            break
    if len(points) < 30:
        raise HTTPException(
            status_code=422,
            detail=(
                "The captured views did not contain enough stable, overlapping "
                "visual features to reconstruct a point cloud. Use a textured, "
                "matte object, keep it centered, and recapture all required angles."
            ),
        )
    deduplicated: dict[tuple[int, int, int], dict[str, Any]] = {}
    for point in points:
        position = point["position"]
        key = tuple(int(round(value * 80)) for value in position)
        deduplicated.setdefault(key, point)
    return list(deduplicated.values())[:5000]


def _point_cloud_ply(points: list[dict[str, Any]]) -> str:
    header = "\n".join(
        (
            "ply",
            "format ascii 1.0",
            f"element vertex {len(points)}",
            "property float x",
            "property float y",
            "property float z",
            "property uchar red",
            "property uchar green",
            "property uchar blue",
            "end_header",
        )
    )
    rows = [
        " ".join(
            (
                *(f"{value:.5f}" for value in point["position"]),
                *(str(channel) for channel in point["color"]),
            )
        )
        for point in points
    ]
    return f"{header}\n" + "\n".join(rows) + "\n"


def _create_textured_depth_glb(
    image: np.ndarray,
    depth: np.ndarray,
) -> tuple[bytes, dict[str, Any]]:
    height, width = image.shape[:2]
    if width < 32 or height < 32:
        raise HTTPException(status_code=400, detail="Image dimensions are too small for 3D reconstruction.")

    max_dimension = 384
    scale = min(1.0, max_dimension / max(width, height))
    preview_width = max(64, round(width * scale))
    preview_height = max(64, round(height * scale))
    image_preview = cv2.resize(image, (preview_width, preview_height), interpolation=cv2.INTER_AREA)
    depth_preview = cv2.resize(depth, (preview_width, preview_height), interpolation=cv2.INTER_CUBIC)

    mask = np.zeros(depth_preview.shape[:2], dtype=np.uint8)
    rect = (
        max(2, preview_width // 20),
        max(2, preview_height // 20),
        max(4, preview_width - preview_width // 10),
        max(4, preview_height - preview_height // 10),
    )
    bgd = np.zeros((1, 65), dtype=np.float64)
    fgd = np.zeros((1, 65), dtype=np.float64)
    try:
        cv2.grabCut(image_preview, mask, rect, bgd, fgd, 3, cv2.GC_INIT_WITH_RECT)
        foreground = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 1.0, 0.0)
    except cv2.error:
        foreground = np.ones(depth_preview.shape[:2], dtype=np.float32)

    depth_preview = depth_preview.astype(np.float32)
    finite = np.isfinite(depth_preview)
    if finite.any():
        low, high = np.percentile(depth_preview[finite], [5, 95])
        if high - low > 1e-6:
            depth_preview = np.clip((depth_preview - low) / (high - low), 0.0, 1.0)
        else:
            depth_preview[:] = 0.5
    else:
        depth_preview[:] = 0.5

    grid_x = 48
    grid_y = 36
    ys = np.linspace(0, preview_height - 1, grid_y).round().astype(int)
    xs = np.linspace(0, preview_width - 1, grid_x).round().astype(int)
    aspect = preview_width / preview_height
    width_world = 2.6 if aspect >= 1 else 2.6 * aspect
    height_world = 2.6 if aspect <= 1 else 2.6 / aspect
    thickness = 0.34

    positions: list[list[float]] = []
    uvs: list[list[float]] = []
    front_indices: list[list[int]] = []

    def add_vertex(x: int, y: int, z: float) -> int:
        uv_x = x / max(1, preview_width - 1)
        uv_y = 1.0 - y / max(1, preview_height - 1)
        positions.append(
            [
                (uv_x - 0.5) * width_world,
                (0.5 - uv_y) * height_world,
                z,
            ]
        )
        uvs.append([uv_x, uv_y])
        return len(positions) - 1

    front_vertex_ids: list[list[int]] = []
    for y in ys:
        row: list[int] = []
        for x in xs:
            foreground_weight = float(foreground[y, x])
            relief = (float(depth_preview[y, x]) - 0.5) * 0.82
            z = 0.16 + relief * foreground_weight
            row.append(add_vertex(int(x), int(y), z))
        front_vertex_ids.append(row)

    base_vertex_start = len(positions)
    back_vertex_ids: list[list[int]] = []
    for y in ys:
        row: list[int] = []
        for x in xs:
            uv_x = x / max(1, preview_width - 1)
            uv_y = 1.0 - y / max(1, preview_height - 1)
            positions.append(
                [
                    (uv_x - 0.5) * width_world,
                    (0.5 - uv_y) * height_world,
                    -thickness,
                ]
            )
            uvs.append([uv_x, uv_y])
            row.append(len(positions) - 1)
        back_vertex_ids.append(row)

    for y in range(grid_y - 1):
        for x in range(grid_x - 1):
            a = front_vertex_ids[y][x]
            b = front_vertex_ids[y][x + 1]
            c = front_vertex_ids[y + 1][x + 1]
            d = front_vertex_ids[y + 1][x]
            front_indices.append([a, b, c])
            front_indices.append([a, c, d])

            ba = back_vertex_ids[y][x]
            bb = back_vertex_ids[y][x + 1]
            bc = back_vertex_ids[y + 1][x + 1]
            bd = back_vertex_ids[y + 1][x]
            front_indices.append([ba, bc, bb])
            front_indices.append([ba, bd, bc])

    for x in range(grid_x - 1):
        for side, first_row, second_row in (
            ("top", 0, 0),
            ("bottom", grid_y - 1, grid_y - 1),
        ):
            del side
            a = front_vertex_ids[first_row][x]
            b = front_vertex_ids[first_row][x + 1]
            c = back_vertex_ids[second_row][x + 1]
            d = back_vertex_ids[second_row][x]
            front_indices.append([a, b, c])
            front_indices.append([a, c, d])
    for y in range(grid_y - 1):
        a = front_vertex_ids[y][0]
        b = back_vertex_ids[y][0]
        c = back_vertex_ids[y + 1][0]
        d = front_vertex_ids[y + 1][0]
        front_indices.append([a, b, c])
        front_indices.append([a, c, d])

        a = front_vertex_ids[y][grid_x - 1]
        b = front_vertex_ids[y + 1][grid_x - 1]
        c = back_vertex_ids[y + 1][grid_x - 1]
        d = back_vertex_ids[y][grid_x - 1]
        front_indices.append([a, b, c])
        front_indices.append([a, c, d])

    flat_positions = np.asarray(positions, dtype=np.float32)
    flat_uvs = np.asarray(uvs, dtype=np.float32)
    indices = np.asarray([index for triangle in front_indices for index in triangle], dtype=np.uint32)

    normals = np.zeros_like(flat_positions)
    for triangle_start in range(0, len(indices), 3):
        ia, ib, ic = indices[triangle_start : triangle_start + 3]
        edge_a = flat_positions[ib] - flat_positions[ia]
        edge_b = flat_positions[ic] - flat_positions[ia]
        normal = np.cross(edge_a, edge_b)
        normals[ia] += normal
        normals[ib] += normal
        normals[ic] += normal
    norms = np.linalg.norm(normals, axis=1)
    norms[norms < 1e-8] = 1.0
    normals /= norms[:, None]

    position_bytes = flat_positions.tobytes()
    normal_bytes = normals.astype(np.float32).tobytes()
    uv_bytes = flat_uvs.astype(np.float32).tobytes()
    index_bytes = indices.tobytes()

    texture_image = cv2.resize(image_preview, (256, 256), interpolation=cv2.INTER_AREA)
    texture_ok, texture_encoded = cv2.imencode(".png", texture_image)
    if not texture_ok:
        raise HTTPException(status_code=500, detail="Could not encode the reconstructed texture.")
    texture_bytes = texture_encoded.tobytes()

    mesh_bin = bytearray()
    views: list[dict[str, Any]] = []
    accessors: list[dict[str, Any]] = []

    def append_view(data: bytes, target: int | None = None) -> dict[str, Any]:
        alignment = len(mesh_bin) % 4
        if alignment:
            mesh_bin.extend(b"\0" * (4 - alignment))
        offset = len(mesh_bin)
        mesh_bin.extend(data)
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        if target is not None:
            view["target"] = target
        views.append(view)
        return view

    position_view = append_view(position_bytes, 34962)
    position_accessor_index = len(accessors)
    mins = flat_positions.min(axis=0).tolist()
    maxs = flat_positions.max(axis=0).tolist()
    accessors.append(
        {
            "bufferView": len(views) - 1,
            "byteOffset": 0,
            "componentType": 5126,
            "count": len(flat_positions),
            "type": "VEC3",
            "min": mins,
            "max": maxs,
        }
    )

    normal_view = append_view(normal_bytes, 34962)
    del normal_view
    accessors.append(
        {
            "bufferView": len(views) - 1,
            "byteOffset": 0,
            "componentType": 5126,
            "count": len(flat_positions),
            "type": "VEC3",
        }
    )

    uv_view = append_view(uv_bytes, 34962)
    del uv_view
    accessors.append(
        {
            "bufferView": len(views) - 1,
            "byteOffset": 0,
            "componentType": 5126,
            "count": len(flat_positions),
            "type": "VEC2",
        }
    )

    index_alignment = len(mesh_bin) % 4
    if index_alignment:
        mesh_bin.extend(b"\0" * (4 - index_alignment))
    index_offset = len(mesh_bin)
    mesh_bin.extend(index_bytes)
    views.append(
        {"buffer": 0, "byteOffset": index_offset, "byteLength": len(index_bytes), "target": 34963}
    )
    accessors.append(
        {
            "bufferView": len(views) - 1,
            "byteOffset": 0,
            "componentType": 5125,
            "count": len(indices),
            "type": "SCALAR",
        }
    )

    texture_alignment = len(mesh_bin) % 4
    if texture_alignment:
        mesh_bin.extend(b"\0" * (4 - texture_alignment))
    texture_offset = len(mesh_bin)
    mesh_bin.extend(texture_bytes)
    views.append(
        {"buffer": 0, "byteOffset": texture_offset, "byteLength": len(texture_bytes)}
    )

    gltf = {
        "asset": {"version": "2.0", "generator": "QuantumLearn AI local depth reconstruction"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "ReconstructedObject"}],
        "meshes": [
            {
                "name": "TexturedDepthShell",
                "primitives": [
                    {
                        "attributes": {
                            "POSITION": position_accessor_index,
                            "NORMAL": position_accessor_index + 1,
                            "TEXCOORD_0": position_accessor_index + 2,
                        },
                        "indices": position_accessor_index + 3,
                        "material": 0,
                        "mode": 4,
                    }
                ],
            }
        ],
        "materials": [
            {
                "name": "ReconstructedSurface",
                "pbrMetallicRoughness": {
                    "baseColorTexture": {"index": 0},
                    "metallicFactor": 0.0,
                    "roughnessFactor": 0.72,
                },
                "doubleSided": True,
            }
        ],
        "textures": [{"source": 0, "sampler": 0}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "images": [{"bufferView": len(views) - 1, "mimeType": "image/png"}],
        "buffers": [{"byteLength": len(mesh_bin)}],
        "bufferViews": views,
        "accessors": accessors,
    }

    json_bytes = json.dumps(gltf, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    json_bytes += b" " * ((4 - len(json_bytes) % 4) % 4)
    total_length = 12 + 8 + len(json_bytes) + 8 + len(mesh_bin)
    glb = bytearray()
    glb.extend(b"glTF")
    glb.extend(struct.pack("<II", 2, total_length))
    glb.extend(struct.pack("<I4s", len(json_bytes), b"JSON"))
    glb.extend(json_bytes)
    glb.extend(struct.pack("<I4s", len(mesh_bin), b"BIN\0"))
    glb.extend(mesh_bin)

    metadata = {
        "provider": "local_depth_shell",
        "model": "MiDaS_small + textured depth shell",
        "format": "glb",
        "vertexCount": len(flat_positions),
        "triangleCount": len(indices) // 3,
        "foregroundPixelRatio": round(float(np.mean(foreground)), 4),
        "limitation": "Estimated from one photograph; hidden and side surfaces are AI-estimated.",
    }
    return bytes(glb), metadata


def _dominant_colors(image: np.ndarray, limit: int = 3) -> list[str]:
    resized = cv2.resize(image, (64, 64), interpolation=cv2.INTER_AREA)
    pixels = cv2.cvtColor(resized, cv2.COLOR_BGR2RGB).reshape(-1, 3)
    bins = pixels // 32
    indices = bins[:, 0] * 64 + bins[:, 1] * 8 + bins[:, 2]
    counts = np.bincount(indices, minlength=512)
    colors: list[str] = []
    for index in np.argsort(counts)[::-1]:
        if counts[index] == 0:
            break
        red = min(255, int(index // 64) * 32 + 16)
        green = min(255, int((index % 64) // 8) * 32 + 16)
        blue = min(255, int(index % 8) * 32 + 16)
        colors.append(f"#{red:02X}{green:02X}{blue:02X}")
        if len(colors) == limit:
            break
    return colors


class ScannerEngine:
    def __init__(self) -> None:
        detector_path = Path(
            os.getenv("SCANNER_YOLO_MODEL", str(ROOT / "models" / "yolov8n.pt"))
        )
        open_vocabulary_path = Path(
            os.getenv(
                "SCANNER_YOLOWORLD_MODEL",
                str(ROOT / "models" / "yolov8s-world.pt"),
            )
        )
        clip_path = Path(
            os.getenv(
                "SCANNER_CLIP_MODEL",
                str(ROOT / "weights" / "clip" / "ViT-B-32.pt"),
            )
        )
        for model_path in (detector_path, open_vocabulary_path, clip_path):
            if not model_path.is_file():
                raise FileNotFoundError(f"Local scanner model is missing: {model_path}")

        torch.set_num_threads(max(1, min(2, os.cpu_count() or 1)))
        self._device = "cpu"
        self._detector = YOLO(str(detector_path))
        self._open_vocabulary_detector = YOLO(str(open_vocabulary_path))
        self._open_vocabulary_detector.set_classes(OPEN_VOCABULARY_LABELS)
        self._last_world_fallback_at = 0.0
        self._depth_model: torch.nn.Module | None = None
        self._depth_transform: Any | None = None
        self._depth_model_lock = threading.Lock()
        self._depth_inference_lock = threading.Lock()
        self._clip_model, self._preprocess = clip.load(
            str(clip_path), device=self._device, jit=False
        )
        self._clip_model.eval()
        self._text_features: dict[str, torch.Tensor] = {}
        self._labels: dict[str, list[str]] = {}
        with torch.inference_mode():
            for group, candidates in PROMPTS.items():
                tokens = clip.tokenize([prompt for _, prompt in candidates]).to(
                    self._device
                )
                features = self._clip_model.encode_text(tokens)
                self._text_features[group] = features / features.norm(
                    dim=-1, keepdim=True
                )
                self._labels[group] = [label for label, _ in candidates]

    def decode_image(self, image_bytes: bytes) -> np.ndarray:
        if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"Image must be between 1 byte and {MAX_IMAGE_BYTES} bytes.",
            )
        image = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
        if image is None:
            raise HTTPException(status_code=400, detail="Request body is not a valid image.")
        height, width = image.shape[:2]
        if width < 32 or height < 32 or width > 2560 or height > 1440:
            raise HTTPException(status_code=400, detail="Image dimensions are unsupported.")
        return image

    def _load_depth_model(self) -> tuple[torch.nn.Module, Any]:
        if self._depth_model is not None and self._depth_transform is not None:
            return self._depth_model, self._depth_transform

        with self._depth_model_lock:
            if self._depth_model is not None and self._depth_transform is not None:
                return self._depth_model, self._depth_transform
            try:
                backbone = torch.hub.load(
                    "rwightman/gen-efficientnet-pytorch",
                    "tf_efficientnet_lite3",
                    pretrained=False,
                    trust_repo=True,
                    verbose=False,
                )
                del backbone
                model = torch.hub.load(
                    "intel-isl/MiDaS",
                    "MiDaS_small",
                    trust_repo=True,
                    verbose=False,
                )
                transforms = torch.hub.load(
                    "intel-isl/MiDaS",
                    "transforms",
                    trust_repo=True,
                    verbose=False,
                )
            except (ImportError, OSError, RuntimeError, ValueError) as error:
                LOGGER.exception("Could not load the local MiDaS depth model.")
                raise HTTPException(
                    status_code=503,
                    detail=(
                        "The local depth model could not be loaded. Connect to the "
                        "internet once to cache MiDaS and its weights, then retry. "
                        "Uploaded images are processed locally."
                    ),
                ) from error

            self._depth_model = model.to(self._device).eval()
            self._depth_transform = transforms.small_transform
            return self._depth_model, self._depth_transform

    def estimate_depth(self, image: np.ndarray) -> dict[str, Any]:
        inference_started_at = time.perf_counter()
        model, transform = self._load_depth_model()
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        input_tensor = transform(rgb).to(self._device)
        with self._depth_inference_lock, torch.inference_mode():
            prediction = model(input_tensor)
            prediction = torch.nn.functional.interpolate(
                prediction.unsqueeze(1),
                size=rgb.shape[:2],
                mode="bicubic",
                align_corners=False,
            ).squeeze(0).squeeze(0)

        depth = prediction.cpu().numpy().astype(np.float32, copy=False)
        finite_mask = np.isfinite(depth)
        if not finite_mask.any():
            raise HTTPException(
                status_code=422,
                detail="The uploaded image did not produce a usable depth estimate.",
            )
        low, high = np.percentile(depth[finite_mask], [2, 98])
        if not np.isfinite(low) or not np.isfinite(high) or high - low < 1e-6:
            raise HTTPException(
                status_code=422,
                detail=(
                    "The image has too little depth information. Try a clear photo "
                    "of one object with visible edges and a distinct background."
                ),
            )

        normalized = np.zeros(depth.shape, dtype=np.uint8)
        normalized[finite_mask] = np.clip(
            (depth[finite_mask] - low) / (high - low) * 255,
            0,
            255,
        ).astype(np.uint8)
        height, width = normalized.shape
        scale = min(1.0, 384 / max(width, height))
        output_size = (
            max(2, round(width * scale)),
            max(2, round(height * scale)),
        )
        depth_image = cv2.resize(
            normalized,
            output_size,
            interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC,
        )
        encoded_ok, encoded_depth = cv2.imencode(".png", depth_image)
        if not encoded_ok:
            raise RuntimeError("Could not encode the estimated depth map.")

        return {
            "depthMap": base64.b64encode(encoded_depth).decode("ascii"),
            "width": output_size[0],
            "height": output_size[1],
            "model": "MiDaS_small",
            "inferenceMs": round((time.perf_counter() - inference_started_at) * 1000, 1),
        }

    def detect(self, image: np.ndarray) -> dict[str, Any]:
        inference_started_at = time.perf_counter()
        height, width = image.shape[:2]
        results = self._detector.predict(
            source=image,
            imgsz=416,
            conf=0.5,
            iou=0.45,
            max_det=12,
            agnostic_nms=False,
            device=self._device,
            verbose=False,
        )
        boxes = results[0].boxes if results else None
        needs_open_vocabulary = boxes is None or not any(
            str(results[0].names[int(box.cls.item())]).casefold() != "person"
            for box in boxes
        )
        if needs_open_vocabulary and (
            time.monotonic() - self._last_world_fallback_at >= 0.55
        ):
            self._last_world_fallback_at = time.monotonic()
            results = self._open_vocabulary_detector.predict(
                source=image,
                imgsz=416,
                conf=0.38,
                iou=0.45,
                max_det=12,
                agnostic_nms=False,
                device=self._device,
                verbose=False,
            )
            boxes = results[0].boxes if results else None
        elif needs_open_vocabulary:
            boxes = None

        detections: list[dict[str, Any]] = []
        if boxes is not None:
            names = results[0].names
            for box in boxes:
                class_id = int(box.cls.item())
                label = str(names[class_id])
                if label.casefold() == "person":
                    continue
                x1, y1, x2, y2 = (float(value) for value in box.xyxy[0].tolist())
                detections.append(
                    {
                        "label": label,
                        "confidence": float(box.conf.item()),
                        "bbox": [
                            max(0.0, min(1.0, x1 / width)),
                            max(0.0, min(1.0, y1 / height)),
                            max(0.0, min(1.0, (x2 - x1) / width)),
                            max(0.0, min(1.0, (y2 - y1) / height)),
                        ],
                    }
                )
        detections.sort(key=lambda item: item["confidence"], reverse=True)
        return {
            "imageWidth": width,
            "imageHeight": height,
            "detections": detections,
            "inferenceMs": round((time.perf_counter() - inference_started_at) * 1000, 1),
        }

    def crop(self, image: np.ndarray, box: tuple[float, float, float, float]) -> np.ndarray:
        height, width = image.shape[:2]
        x, y, box_width, box_height = box
        left = max(0, int(x * width))
        top = max(0, int(y * height))
        right = min(width, math.ceil((x + box_width) * width))
        bottom = min(height, math.ceil((y + box_height) * height))
        if right <= left or bottom <= top:
            raise HTTPException(status_code=400, detail="The selected object box is empty.")
        return image[top:bottom, left:right]

    def encode_image(self, image: np.ndarray) -> torch.Tensor:
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        pil_image = Image.fromarray(rgb)
        tensor = self._preprocess(pil_image).unsqueeze(0).to(self._device)
        with torch.inference_mode():
            features = self._clip_model.encode_image(tensor)
            return features / features.norm(dim=-1, keepdim=True)

    def classify(self, features: torch.Tensor, group: str) -> dict[str, Any]:
        similarities = (features @ self._text_features[group].T).squeeze(0)
        best_indices = torch.argsort(similarities, descending=True)
        best_index = int(best_indices[0].item())
        score = float(similarities[best_index].item())
        runner_up = float(similarities[int(best_indices[1].item())].item())
        margin = score - runner_up
        uncertain = (
            score < MINIMUM_MATCH_SCORE[group]
            or margin < MINIMUM_MATCH_MARGIN[group]
        )
        return {
            "label": self._labels[group][best_index],
            "score": max(0.0, min(1.0, score)),
            "margin": max(0.0, min(1.0, margin)),
            "uncertain": uncertain,
        }


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.engine = await asyncio.to_thread(ScannerEngine)
    yield
    app.state.engine = None


app = FastAPI(title="QuantumLearn Local Object Scanner", lifespan=lifespan)
app.include_router(scan_storage_router)


def _engine(request: Request) -> ScannerEngine:
    engine = getattr(request.app.state, "engine", None)
    if engine is None:
        raise HTTPException(status_code=503, detail="Scanner models are not ready.")
    return engine


async def _read_image(request: Request) -> bytes:
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_IMAGE_BYTES:
                raise HTTPException(
                    status_code=413, detail="Image exceeds the 2 MB upload limit."
                )
        except ValueError as error:
            raise HTTPException(status_code=400, detail="Invalid Content-Length header.") from error
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail="Image exceeds the 2 MB upload limit.")
        chunks.append(chunk)
    return b"".join(chunks)


@app.get("/health")
async def health(request: Request) -> dict[str, Any]:
    engine = getattr(request.app.state, "engine", None)
    return {
        "status": "ok" if engine else "loading",
        "modelsReady": engine is not None,
        "device": "cpu",
        "processing": "local-only",
    }


@app.post("/v1/detect")
async def detect(request: Request) -> dict[str, Any]:
    engine = _engine(request)
    image = engine.decode_image(await _read_image(request))
    return await asyncio.to_thread(engine.detect, image)


@app.post("/v1/depth-estimate")
async def depth_estimate(request: Request) -> dict[str, Any]:
    engine = _engine(request)
    image = engine.decode_image(await _read_image(request))
    return await asyncio.to_thread(engine.estimate_depth, image)


def _external_reconstruction_provider(image_bytes: bytes, object_name: str) -> tuple[bytes, dict[str, Any]]:
    provider_url = os.getenv("IMAGE3D_API_URL", "").strip()
    if not provider_url:
        return b"", {}
    api_key = os.getenv("IMAGE3D_API_KEY", "").strip()
    try:
        import urllib.request

        boundary = f"----QuantumLearn{uuid.uuid4().hex}"
        body = bytearray()
        body.extend(
            (
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="image"; filename="object.jpg"\r\n'
                "Content-Type: image/jpeg\r\n\r\n"
            ).encode("utf-8")
        )
        body.extend(image_bytes)
        body.extend(
            (
                f"\r\n--{boundary}\r\n"
                'Content-Disposition: form-data; name="object_name"\r\n\r\n'
                f"{object_name}\r\n"
                f"--{boundary}--\r\n"
            ).encode("utf-8")
        )
        request = urllib.request.Request(
            provider_url,
            data=bytes(body),
            method="POST",
            headers={
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                **({"Authorization": f"Bearer {api_key}"} if api_key else {}),
            },
        )
        with urllib.request.urlopen(request, timeout=180) as response:
            payload = response.read()
            content_type = response.headers.get("Content-Type", "").lower()
        if content_type.startswith("application/json"):
            decoded = json.loads(payload.decode("utf-8"))
            glb_base64 = decoded.get("glbBase64") or decoded.get("glb") or decoded.get("model")
            if isinstance(glb_base64, str):
                try:
                    return base64.b64decode(glb_base64, validate=True), {
                        "provider": "external_image3d",
                        "model": str(decoded.get("modelName") or "configured provider"),
                        "format": "glb",
                        "limitation": "Hidden surfaces are estimated by the configured reconstruction provider.",
                    }
                except (binascii.Error, ValueError):
                    pass
        if payload[:4] == b"glTF":
            return payload, {
                "provider": "external_image3d",
                "model": "configured image-to-3D provider",
                "format": "glb",
                "limitation": "Hidden surfaces are estimated by the configured reconstruction provider.",
            }
    except Exception as error:
        LOGGER.warning("External image-to-3D provider failed: %s", error)
    return b"", {}


@app.post("/v1/single-image-3d")
async def generate_single_image_3d(request: Request) -> dict[str, Any]:
    engine = _engine(request)
    image_bytes = await _read_image(request)
    object_name = request.query_params.get("objectName", "Uploaded object").strip()[:80]
    provider = os.getenv("IMAGE3D_PROVIDER", "local").strip().lower()

    glb_bytes = b""
    metadata: dict[str, Any] = {}
    if provider not in ("", "local", "none"):
        glb_bytes, metadata = await asyncio.to_thread(
            _external_reconstruction_provider,
            image_bytes,
            object_name,
        )

    image = engine.decode_image(image_bytes)
    depth_result = await asyncio.to_thread(engine.estimate_depth, image)
    depth_bytes = base64.b64decode(depth_result["depthMap"], validate=True)
    depth = cv2.imdecode(np.frombuffer(depth_bytes, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
    if depth is None:
        raise HTTPException(status_code=422, detail="The depth result could not be decoded.")
    depth = cv2.resize(depth, (image.shape[1], image.shape[0]), interpolation=cv2.INTER_CUBIC)

    if not glb_bytes:
        glb_bytes, metadata = await asyncio.to_thread(
            _create_textured_depth_glb,
            image,
            depth,
        )

    return {
        "status": "completed",
        "objectName": object_name,
        "glb": base64.b64encode(glb_bytes).decode("ascii"),
        "depthMap": depth_result["depthMap"],
        "progress": 100,
        "stages": [
            {"stage": "Preparing image", "progress": 12, "completed": True},
            {"stage": "Estimating depth", "progress": 55, "completed": True},
            {"stage": "Generating 3D geometry", "progress": 82, "completed": True},
            {"stage": "Applying texture", "progress": 92, "completed": True},
            {"stage": "Generation completed", "progress": 100, "completed": True},
        ],
        "metadata": metadata,
    }


@app.post("/v1/reconstruct")
async def reconstruct(request: Request) -> dict[str, Any]:
    engine = _engine(request)
    body = await request.body()
    if not body or len(body) > MAX_MULTI_VIEW_REQUEST_BYTES:
        raise HTTPException(
            status_code=413,
            detail="The multi-view capture must be non-empty and no larger than 12 MB.",
        )
    try:
        payload = json.loads(body)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=400, detail="Invalid reconstruction JSON.") from error
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Invalid reconstruction request.")
    object_name = payload.get("objectName")
    views = payload.get("views")
    if not isinstance(object_name, str) or not object_name.strip() or len(object_name) > 80:
        raise HTTPException(status_code=400, detail="A detected object name is required.")
    if (
        not isinstance(views, list)
        or len(views) < MIN_MULTI_VIEW_COUNT
        or len(views) > MAX_MULTI_VIEW_COUNT
    ):
        raise HTTPException(
            status_code=422,
            detail="Capture six to ten different angles before reconstructing.",
        )

    angle_ids: list[str] = []
    images: list[np.ndarray] = []
    for view in views:
        if not isinstance(view, dict):
            raise HTTPException(status_code=400, detail="Invalid captured view.")
        angle_id = view.get("angleId")
        encoded_image = view.get("image")
        if angle_id not in MULTI_VIEW_ANGLES or angle_id in angle_ids:
            raise HTTPException(
                status_code=422,
                detail="Each supported viewing angle must be captured at most once.",
            )
        if not isinstance(encoded_image, str) or not encoded_image:
            raise HTTPException(status_code=400, detail="A captured image is missing.")
        try:
            image_bytes = base64.b64decode(encoded_image, validate=True)
        except (binascii.Error, ValueError) as error:
            raise HTTPException(status_code=400, detail="A captured image is invalid.") from error
        if len(image_bytes) > MAX_IMAGE_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Each captured view must be no larger than 2 MB.",
            )
        angle_ids.append(angle_id)
        images.append(engine.decode_image(image_bytes))

    required_angles = {"front", "right", "back", "left"}
    if not required_angles.issubset(angle_ids) or not {"top", "bottom"}.intersection(angle_ids):
        raise HTTPException(
            status_code=422,
            detail=(
                "Capture the front, right, back and left views, plus at least one "
                "top or bottom view before reconstruction."
            ),
        )

    image_features = await asyncio.gather(
        *(asyncio.to_thread(engine.encode_image, image) for image in images)
    )
    reference = image_features[0]
    identity_scores = [
        float((reference @ features.T).squeeze().item())
        for features in image_features
    ]
    if min(identity_scores) < 0.18:
        raise HTTPException(
            status_code=409,
            detail=(
                "The captured views may contain different objects or inconsistent "
                "lighting. Keep the same object locked and recapture the mismatched angles."
            ),
        )

    angles = [MULTI_VIEW_ANGLES[angle_id] for angle_id in angle_ids]
    points = await asyncio.to_thread(_sparse_point_cloud, images, angles)
    return {
        "objectName": object_name.strip(),
        "status": "sparse_point_cloud",
        "message": (
            "A sparse, approximate point cloud was triangulated from matched image "
            "features and user-selected view angles. Camera pose is not calibrated, "
            "and detector-box crops may retain background. This is not a watertight "
            "mesh; textureless and unobserved surfaces are not reconstructed."
        ),
        "identityConsistent": True,
        "viewsUsed": len(images),
        "pointCount": len(points),
        "pointCloud": points,
        "ply": _point_cloud_ply(points),
    }


@app.post("/v1/analyze")
async def analyze(
    request: Request,
    label: str = Query(min_length=1, max_length=80),
    confidence: float = Query(ge=0, le=1),
    x: float = Query(ge=0, le=1),
    y: float = Query(ge=0, le=1),
    width: float = Query(gt=0, le=1),
    height: float = Query(gt=0, le=1),
) -> StreamingResponse:
    engine = _engine(request)
    image = engine.decode_image(await _read_image(request))
    crop = engine.crop(image, (x, y, width, height))
    colors = _dominant_colors(crop)

    async def stream():
        yield _event({"type": "stage", "stage": "holographic_scan", "progress": 48})
        features = await asyncio.to_thread(engine.encode_image, crop)

        yield _event(
            {"type": "stage", "stage": "material_classification", "progress": 64}
        )
        material = await asyncio.to_thread(engine.classify, features, "material")
        material_label = "Material Uncertain" if material["uncertain"] else material["label"]
        yield _event(
            {
                "type": "partial",
                "report": {
                    "material": material_label,
                    "materialSimilarity": material["score"],
                },
            }
        )

        yield _event(
            {"type": "stage", "stage": "surface_analysis", "progress": 77}
        )
        category, shape, appearance = await asyncio.gather(
            asyncio.to_thread(engine.classify, features, "category"),
            asyncio.to_thread(engine.classify, features, "shape"),
            asyncio.to_thread(engine.classify, features, "appearance"),
        )
        category_label = "Uncertain" if category["uncertain"] else category["label"]
        shape_label = "Uncertain" if shape["uncertain"] else shape["label"]
        appearance_label = "Uncertain" if appearance["uncertain"] else appearance["label"]
        yield _event(
            {
                "type": "partial",
                "report": {
                    "objectCategory": category_label,
                    "categorySimilarity": category["score"],
                    "shape": shape_label,
                    "shapeSimilarity": shape["score"],
                    "appearance": appearance_label,
                    "appearanceSimilarity": appearance["score"],
                    "dominantColors": colors,
                    "mainColor": colors[0] if colors else "Uncertain",
                },
            }
        )

        yield _event(
            {"type": "stage", "stage": "condition_analysis", "progress": 89}
        )
        condition = await asyncio.to_thread(engine.classify, features, "condition")
        if condition["uncertain"]:
            condition_status = "Uncertain"
            visible_damage = "Uncertain from this view"
        elif condition["label"] == "no obvious visible damage":
            condition_status = "Good Visible Condition"
            visible_damage = "No obvious visible damage detected"
        else:
            condition_status = "Damaged"
            visible_damage = condition["label"]
        yield _event(
            {
                "type": "partial",
                "report": {
                    "conditionStatus": condition_status,
                    "visibleDamage": visible_damage,
                    "conditionSimilarity": condition["score"],
                },
            }
        )

        report = {
            "objectName": label,
            "objectConfidence": max(0.0, min(1.0, confidence)),
            "objectCategory": category_label,
            "categorySimilarity": category["score"],
            "material": material_label,
            "materialSimilarity": material["score"],
            "dominantColors": colors,
            "mainColor": colors[0] if colors else "Uncertain",
            "appearance": appearance_label,
            "appearanceSimilarity": appearance["score"],
            "shape": shape_label,
            "shapeSimilarity": shape["score"],
            "conditionStatus": condition_status,
            "visibleDamage": visible_damage,
            "conditionSimilarity": condition["score"],
            "dimensions": "Not measurable from a single uncalibrated camera image",
            "physicalState": "Unknown from a 2D camera image",
            "limitations": "Visual estimates only; internal condition and hidden surfaces are not assessed.",
        }
        yield _event(
            {
                "type": "result",
                "stage": "final_report",
                "progress": 100,
                "report": report,
            }
        )

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
