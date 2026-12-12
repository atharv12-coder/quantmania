"""Standalone webcam and optional mobile entry point for the hologram lab."""

from __future__ import annotations

import argparse
import logging
import math
import secrets
import socket
import threading
import time
from contextlib import ExitStack
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Sequence

import cv2
import numpy as np
import pygame
import uvicorn

from atomic_db import ELEMENTS, ISOTOPES, get_element
from audio_synth import AudioSynth
from gesture_tracker import GestureFrame, GestureKind, GestureTracker
from hologram_renderer import (
    AtomRenderState,
    HologramRenderer,
    HologramRenderState,
    ParticleRenderState,
)
from mobile_server import MobileBridge, create_mobile_app
from object_detector import (
    DetectorModel,
    Detection,
    DetectionSnapshot,
    ObjectDetector,
)
from physics_engine import (
    AtomChargeState,
    ELECTRON_AFFINITIES_EV,
    FissionEvent,
    StateHistoryBuffer,
    accelerator_telemetry,
    attach_electron,
    fission_particle_identities,
    ionize_atom,
    simulate_u235_fission,
    thermal_visual_state,
    transfer_electrons,
)


LOGGER = logging.getLogger(__name__)
QUICK_SELECT_ORDER = ("water", "U-235", "Cl", "Na", "C", "Au")
ELEMENT_KEYS = {
    ord(str(index + 1)): selection
    for index, selection in enumerate(QUICK_SELECT_ORDER)
}
PROJECTILES = ("electron", "proton", "neutron", "alpha")
MATERIAL_CLASSES = (
    "water bottle",
    "cup",
    "book",
    "copper wire",
    "salt",
    "apple",
    "phone",
    "metal",
    "leaf",
    "uranium-235",
    "chlorine",
    "sodium",
    "carbon",
    "gold",
)
DETECTION_SELECTIONS = {
    "bottle": "water",
    "water bottle": "water",
    "cup": "SiO2",
    "book": "cellulose",
    "uranium": "U-235",
    "uranium-235": "U-235",
    "chlorine": "Cl",
    "cl": "Cl",
    "sodium": "Na",
    "na": "Na",
    "salt": "NaCl",
    "carbon": "C",
    "apple": "C",
    "leaf": "C",
    "gold": "Au",
    "au": "Au",
    "copper": "Cu",
    "copper wire": "Cu",
    "phone": "phone",
    "cell phone": "phone",
    "metal": "Fe",
    "iron": "Fe",
    "laptop": "phone",
}
MATERIAL_SELECTION_CODES = {
    1: "water",
    2: "phone",
    3: "SiO2",
    4: "cellulose",
    5: "Fe",
    6: "Cu",
    7: "U-235",
    8: "C",
}
FISSION_CHARGE_SECONDS = 0.55
FISSION_COMPRESSION_SECONDS = 0.65
FISSION_SEPARATION_SECONDS = 1.5
FISSION_TOTAL_SECONDS = (
    FISSION_CHARGE_SECONDS
    + FISSION_COMPRESSION_SECONDS
    + FISSION_SEPARATION_SECONDS
)
REASSEMBLY_SECONDS = 2.2


@dataclass(frozen=True)
class LabState:
    symbol: str
    mass_number: int
    electron_count: int
    zoom_level: int = 1
    temperature_k: float = 293.0
    rotation_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0)
    selected_particle: str = "electron"
    speed_fraction_c: float = 0.05
    locked: bool = False
    pair_symbols: tuple[str, ...] = ()
    pair_charges: tuple[int, ...] = ()
    fission_products: tuple[tuple[str, int], ...] = ()
    matter_label: str | None = None
    mass_u_override: float | None = None
    reaction_telemetry: str = ""
    energy_ev: float = 0.0
    injected_shell: int | None = None
    electron_injected_at: float | None = None
    status_lines: tuple[str, ...] = ()
    activity_history: tuple[str, ...] = ()
    fission_event: FissionEvent | None = None
    fission_phase: str = "idle"
    fission_progress: float = 0.0
    fission_elapsed_seconds: float = 0.0
    reassembly_elapsed_seconds: float = 0.0


def _parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run the standalone Quantum Hologram Lab."
    )
    parser.add_argument(
        "--camera",
        type=int,
        default=0,
        help="Local webcam index; use -1 for mobile-only/blank desktop rendering.",
    )
    parser.add_argument(
        "--no-local-cam",
        action="store_true",
        help="Do not open a local webcam; use the mobile bridge or blank preview instead.",
    )
    parser.add_argument(
        "--element",
        choices=sorted(ELEMENTS),
        default="H",
        help="Starting element from the included educational dataset.",
    )
    parser.add_argument(
        "--mobile",
        action="store_true",
        help="Start the optional phone HUD/WebSocket bridge.",
    )
    parser.add_argument(
        "--server-only",
        action="store_true",
        help="Run the browser bridge headlessly without opening a local webcam.",
    )
    parser.add_argument(
        "--frontend-origin",
        action="append",
        default=[],
        metavar="ORIGIN",
        help=(
            "Exact HTTP(S) frontend origin allowed to connect to the bridge. "
            "May be supplied more than once."
        ),
    )
    parser.add_argument(
        "--mobile-host",
        default="0.0.0.0",
        help="Mobile bridge bind address (default: all network interfaces).",
    )
    parser.add_argument(
        "--mobile-port",
        type=int,
        default=8050,
        help="Mobile bridge port (default: 8050).",
    )
    parser.add_argument("--tls-certfile", help="TLS certificate file for HTTPS/WSS.")
    parser.add_argument("--tls-keyfile", help="TLS private key file for HTTPS/WSS.")
    parser.add_argument(
        "--mute",
        action="store_true",
        help="Disable the optional synthesized audio.",
    )
    parser.add_argument(
        "--detector",
        choices=("off", "objects", "materials"),
        default="off",
        help="Optional background YOLO detector (default: off).",
    )
    parser.add_argument(
        "--detector-confidence",
        type=float,
        default=0.25,
        help="Minimum YOLO detection confidence (default: 0.25).",
    )
    args = parser.parse_args(argv)
    if bool(args.tls_certfile) != bool(args.tls_keyfile):
        parser.error("--tls-certfile and --tls-keyfile must be supplied together.")
    if args.camera < -1:
        parser.error("--camera must be -1 or a non-negative webcam index.")
    if args.server_only:
        args.mobile = True
        args.no_local_cam = True
    if args.no_local_cam:
        args.camera = -1
    if not 1 <= args.mobile_port <= 65535:
        parser.error("--mobile-port must be between 1 and 65535.")
    if (args.tls_certfile or args.tls_keyfile) and not args.mobile:
        parser.error("TLS options require --mobile.")
    if args.frontend_origin and not args.mobile:
        parser.error("--frontend-origin requires --mobile or --server-only.")
    if not 0.0 <= args.detector_confidence <= 1.0:
        parser.error("--detector-confidence must be between 0 and 1.")
    return args


def _new_element_state(symbol: str) -> LabState:
    element = get_element(symbol)
    mass_number = max(element.atomic_number, round(element.atomic_mass_u))
    return LabState(
        symbol=element.symbol,
        mass_number=mass_number,
        electron_count=element.atomic_number,
        locked=False,
        status_lines=(f"Selected {element.name}.",),
    )


def _quick_select_state(selection: str) -> LabState:
    if selection == "water":
        oxygen = _new_element_state("O")
        return replace(
            oxygen,
            mass_number=18,
            pair_symbols=("H", "H", "O"),
            pair_charges=(0, 0, 0),
            matter_label="Water (H2O)",
            mass_u_override=18.01528,
            status_lines=("Selected Water (H2O): two hydrogen atoms and one oxygen atom.",),
        )
    if selection == "U-235":
        uranium = _new_element_state("U")
        return replace(
            uranium,
            mass_number=235,
            electron_count=get_element("U").atomic_number,
            matter_label="Uranium-235 (U-235)",
            mass_u_override=235.043930,
            status_lines=("Selected Uranium-235.",),
        )
    if selection == "NaCl":
        sodium = _new_element_state("Na")
        return replace(
            sodium,
            mass_number=58,
            pair_symbols=("Na", "Cl"),
            pair_charges=(1, -1),
            matter_label="Sodium chloride (NaCl)",
            mass_u_override=58.439769,
            status_lines=("Selected salt (NaCl): sodium and chlorine.",),
        )
    if selection == "SiO2":
        silicon = _new_element_state("Si")
        return replace(
            silicon,
            mass_number=60,
            pair_symbols=("Si", "O", "O"),
            pair_charges=(0, 0, 0),
            matter_label="Silicon dioxide (SiO2)",
            mass_u_override=60.083,
            status_lines=("Selected cup material proxy: silicon dioxide (SiO2).",),
        )
    if selection == "cellulose":
        carbon = _new_element_state("C")
        return replace(
            carbon,
            mass_number=162,
            pair_symbols=("C", "O"),
            pair_charges=(0, 0),
            matter_label="Cellulose (C6H10O5)",
            mass_u_override=162.14,
            status_lines=("Selected book material proxy: cellulose (C6H10O5).",),
        )
    if selection == "phone":
        silicon = _new_element_state("Si")
        return replace(
            silicon,
            matter_label="Phone materials (Si/Li proxy)",
            status_lines=("Selected phone material proxy: silicon and lithium.",),
        )
    return _new_element_state(selection)


def _selection_matches_state(selection: str, state: LabState) -> bool:
    if selection == "water":
        return state.pair_symbols == ("H", "H", "O")
    if selection == "U-235":
        return state.symbol == "U" and state.mass_number == 235
    if selection == "NaCl":
        return state.pair_symbols == ("Na", "Cl")
    if selection == "SiO2":
        return state.pair_symbols == ("Si", "O", "O")
    if selection == "cellulose":
        return state.matter_label == "Cellulose (C6H10O5)"
    if selection == "phone":
        return state.matter_label == "Phone materials (Si/Li proxy)"
    return state.symbol == selection and not state.pair_symbols


def _next_quick_selection(state: LabState) -> LabState:
    current_index = next(
        (
            index
            for index, selection in enumerate(QUICK_SELECT_ORDER)
            if _selection_matches_state(selection, state)
        ),
        -1,
    )
    next_index = (current_index + 1) % len(QUICK_SELECT_ORDER)
    return _quick_select_state(QUICK_SELECT_ORDER[next_index])


def _nearest_pointed_detection(
    snapshot: DetectionSnapshot | None,
    fingertip_xy: tuple[int, int] | None,
    now: float,
) -> tuple[Detection, str] | None:
    if snapshot is None or fingertip_xy is None or now - snapshot.captured_at > 1.0:
        return None
    width, height = snapshot.image_size
    if width <= 0 or height <= 0:
        return None

    fingertip_x, fingertip_y = fingertip_xy
    roi_radius = max(28, round(min(width, height) * 0.07))
    candidates: list[tuple[float, float, Detection, str]] = []
    for detection in snapshot.detections:
        label = detection.label.strip().casefold()
        if label == "person":
            continue
        selection = DETECTION_SELECTIONS.get(label)
        if selection is None:
            continue
        x1, y1, x2, y2 = detection.bounds_xyxy
        distance_x = max(x1 - fingertip_x, 0, fingertip_x - x2)
        distance_y = max(y1 - fingertip_y, 0, fingertip_y - y2)
        distance = math.hypot(distance_x, distance_y)
        if distance <= roi_radius:
            candidates.append((distance, -detection.confidence, detection, selection))

    if not candidates:
        return None
    _, _, detection, selection = min(candidates, key=lambda candidate: candidate[:2])
    return detection, selection


def _outer_occupied_shell(shells: tuple[int, ...], electron_count: int) -> int:
    remaining = electron_count
    for index, capacity in enumerate(shells):
        if remaining <= capacity:
            return index + 1
        remaining -= capacity
    return max(1, len(shells))


def _inject_electron(state: LabState) -> LabState:
    element = get_element(state.symbol)
    atom = AtomChargeState(state.symbol, state.electron_count)
    try:
        ion = attach_electron(atom)
    except ValueError as error:
        return _set_status(state, f"Electron injection failed: {error}")
    shell = _outer_occupied_shell(element.electron_shells, ion.electron_count)
    subshell = {
        "H": "1s",
        "Li": "2s",
        "C": "2p",
        "O": "2p",
        "Na": "3s",
        "Si": "3p",
        "Cl": "3p",
        "Fe": "4s",
        "Cu": "4s",
        "Au": "6s",
        "U": "7s",
    }.get(state.symbol, f"n={shell}")
    affinity = ELECTRON_AFFINITIES_EV.get(state.symbol)
    energy_text = (
        f"+{affinity:.2f} eV electron affinity"
        if affinity is not None
        else "electron affinity not tabulated"
    )
    reaction = (
        f"INJECTED: {subshell} electron -> {element.name} ion | "
        f"Charge: {ion.charge_e:+d}e | {energy_text}"
    )
    return replace(
        state,
        electron_count=ion.electron_count,
        injected_shell=shell,
        energy_ev=affinity or 0.0,
        electron_injected_at=time.monotonic(),
        reaction_telemetry=reaction,
        status_lines=(reaction,),
    )


def _safe_process_hand_frame(
    tracker: GestureTracker,
    frame: np.ndarray,
    timestamp: float,
    source: str,
) -> tuple[GestureFrame | None, Exception | None]:
    try:
        return tracker.process(frame, timestamp=timestamp), None
    except Exception as error:
        LOGGER.exception("%s hand inference failed; continuing without it.", source)
        return None, error


def _safe_close_hand_tracker(tracker: GestureTracker, source: str) -> None:
    try:
        tracker.close()
    except Exception:
        LOGGER.exception("Could not close the %s hand tracker.", source)


def _advance_hover_switch(
    state: LabState,
    pointed_target: tuple[Detection, str] | None,
    now: float,
    hover_selection: tuple[str, float] | None,
) -> tuple[LabState, tuple[str, float] | None, bool, float]:
    if state.locked or pointed_target is None:
        return state, None, False, 0.0

    detection, selection = pointed_target
    if _selection_matches_state(selection, state):
        return state, None, False, 0.0
    if hover_selection is None or hover_selection[0] != selection:
        hover_selection = (selection, now)

    progress = min(1.0, max(0.0, (now - hover_selection[1]) / 0.8))
    if progress < 1.0:
        return state, hover_selection, True, progress

    state = _quick_select_state(selection)
    selected_name = {
        "water": "Water (H2O)",
        "U-235": "Uranium-235",
        "NaCl": "salt (NaCl)",
    }.get(selection)
    if selected_name is None:
        selected_name = get_element(selection).name
    state = _set_status(state, f"Pointed at {detection.label}: selected {selected_name}.")
    return state, None, True, 1.0


def _mobile_urls(host: str, port: int, token: str, tls_enabled: bool) -> list[str]:
    scheme = "https" if tls_enabled else "http"
    addresses: set[str] = set()
    if host not in ("0.0.0.0", "::"):
        addresses.add(host)
    else:
        try:
            addresses.update(
                result[4][0]
                for result in socket.getaddrinfo(
                    socket.gethostname(),
                    None,
                    family=socket.AF_INET,
                    type=socket.SOCK_STREAM,
                )
                if not result[4][0].startswith("127.")
            )
        except socket.gaierror as error:
            print(f"Could not enumerate local network addresses: {error}")
    if not addresses:
        print("No LAN IPv4 address was found; only the local computer URL is available.")
        addresses.add("127.0.0.1")
    return [
        f"{scheme}://{address}:{port}/#{token}"
        for address in sorted(addresses)
    ]


def _start_mobile_server(
    args: argparse.Namespace,
    bridge: MobileBridge,
    token: str,
) -> tuple[uvicorn.Server, threading.Thread]:
    application = create_mobile_app(
        bridge,
        token,
        tuple(args.frontend_origin),
    )
    config = uvicorn.Config(
        application,
        host=args.mobile_host,
        port=args.mobile_port,
        log_level="warning",
        ssl_certfile=args.tls_certfile,
        ssl_keyfile=args.tls_keyfile,
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(
        target=server.run,
        name="quantum-mobile-server",
        daemon=True,
    )
    thread.start()
    deadline = time.monotonic() + 10.0
    while thread.is_alive() and not server.started and time.monotonic() < deadline:
        time.sleep(0.05)
    if not server.started:
        server.should_exit = True
        thread.join(timeout=2.0)
        raise RuntimeError(
            "The mobile server did not start. Check the bind address, port, and TLS files."
        )
    return server, thread


def _atom_render_states(state: LabState, elapsed_seconds: float) -> tuple[AtomRenderState, ...]:
    if state.fission_phase == "reassembling" and state.fission_progress > 0.85:
        return (
            AtomRenderState(
                symbol="U",
                rotation_xyz=(
                    state.rotation_xyz[0] + elapsed_seconds * 0.12,
                    state.rotation_xyz[1] + elapsed_seconds * 0.18,
                    state.rotation_xyz[2],
                ),
                electron_shells=get_element("U").electron_shells,
                mass_number=235,
                neutron_count=143,
                nucleus_opacity=min(1.0, (state.fission_progress - 0.85) / 0.15),
            ),
        )

    if state.fission_products and state.fission_phase in ("completed", "reassembling"):
        atoms: list[AtomRenderState] = []
        positions = (-0.72, 0.72)
        nucleus_opacity = 1.0
        if state.fission_phase == "reassembling":
            nucleus_opacity = max(0.0, 1.0 - state.fission_progress / 0.15)
        for index, (symbol, mass_number) in enumerate(state.fission_products):
            element = get_element(symbol)
            atoms.append(
                AtomRenderState(
                    symbol=symbol,
                    center_xyz=(positions[index], 0.0, 0.0),
                    rotation_xyz=(
                        state.rotation_xyz[0] + elapsed_seconds * 0.13,
                        state.rotation_xyz[1] + elapsed_seconds * (0.2 if index else -0.2),
                        state.rotation_xyz[2],
                    ),
                    electron_shells=element.electron_shells,
                    mass_number=mass_number,
                    neutron_count=max(0, mass_number - element.atomic_number),
                    scale=0.82,
                    nucleus_opacity=nucleus_opacity,
                )
            )
        return tuple(atoms)

    if state.pair_symbols:
        atoms = []
        positions = (
            ((-0.58, 0.12, 0.0), (0.58, 0.12, 0.0), (0.0, -0.5, 0.0))
            if len(state.pair_symbols) == 3
            else ((-0.72, 0.0, 0.0), (0.72, 0.0, 0.0))
        )
        for index, symbol in enumerate(state.pair_symbols):
            element = get_element(symbol)
            charge = state.pair_charges[index] if index < len(state.pair_charges) else 0
            atoms.append(
                AtomRenderState(
                    symbol=symbol,
                    center_xyz=positions[index],
                    rotation_xyz=(
                        state.rotation_xyz[0] + elapsed_seconds * 0.12,
                        state.rotation_xyz[1] + elapsed_seconds * (0.18 if index else -0.18),
                        state.rotation_xyz[2],
                    ),
                    electron_shells=element.electron_shells,
                    mass_number=max(element.atomic_number, round(element.atomic_mass_u)),
                    neutron_count=max(
                        0,
                        round(element.atomic_mass_u) - element.atomic_number,
                    ),
                    charge_e=charge,
                    scale=0.82,
                )
            )
        return tuple(atoms)

    element = get_element(state.symbol)
    nucleus_scale = 1.0
    nucleus_opacity = 1.0
    if state.fission_phase == "compressing":
        nucleus_scale = 1.0 - 0.45 * state.fission_progress
    elif state.fission_phase == "separating":
        nucleus_opacity = max(0.0, 1.0 - state.fission_progress)
    elif state.fission_phase == "reassembling":
        nucleus_opacity = max(0.0, (state.fission_progress - 0.85) / 0.15)
    return (
        AtomRenderState(
            symbol=state.symbol,
            rotation_xyz=(
                state.rotation_xyz[0] + elapsed_seconds * 0.12,
                state.rotation_xyz[1] + elapsed_seconds * 0.18,
                state.rotation_xyz[2],
            ),
            electron_shells=element.electron_shells,
            mass_number=state.mass_number,
            neutron_count=max(0, state.mass_number - element.atomic_number),
            charge_e=element.atomic_number - state.electron_count,
            nucleus_scale=nucleus_scale,
            nucleus_opacity=nucleus_opacity,
        ),
    )


def _smoothstep(progress: float) -> float:
    value = min(1.0, max(0.0, progress))
    return value * value * (3.0 - 2.0 * value)


def _sphere_position(
    index: int,
    count: int,
    radius: float,
    center: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> tuple[float, float, float]:
    y = 1.0 - 2.0 * (index + 0.5) / count
    radial = math.sqrt(max(0.0, 1.0 - y * y))
    angle = math.pi * (3.0 - math.sqrt(5.0)) * index
    return (
        center[0] + math.cos(angle) * radial * radius,
        center[1] + y * radius,
        center[2] + math.sin(angle) * radial * radius,
    )


def _lerp_position(
    start: tuple[float, float, float],
    end: tuple[float, float, float],
    progress: float,
) -> tuple[float, float, float]:
    eased = _smoothstep(progress)
    return tuple(
        start[index] + (end[index] - start[index]) * eased
        for index in range(3)
    )


def _particle_status_counts(
    particles: tuple[ParticleRenderState, ...],
) -> dict[str, int]:
    counts: dict[str, int] = {}
    for particle in particles:
        counts[particle.state] = counts.get(particle.state, 0) + 1
    return counts


def _fission_products_from_event(
    event: FissionEvent,
) -> tuple[tuple[str, int], ...]:
    products: list[tuple[str, int]] = []
    for isotope_name, count in event.products:
        if isotope_name == "neutron":
            continue
        symbol, separator, mass_text = isotope_name.rpartition("-")
        if not separator or symbol not in ELEMENTS or not mass_text.isdigit():
            raise ValueError(f"Unsupported fission product: {isotope_name!r}")
        products.extend((symbol, int(mass_text)) for _ in range(count))
    return tuple(products)


def _fission_particle_states(state: LabState) -> tuple[ParticleRenderState, ...]:
    if state.fission_phase == "idle":
        return ()
    event = state.fission_event
    if event is None:
        raise ValueError(
            "A non-idle fission animation requires a validated physics event."
        )
    identities = fission_particle_identities(event)
    initial_counts: dict[str, int] = {}
    product_counts: dict[tuple[str, str], int] = {}
    product_names: list[str] = []
    separated_count = 0
    for isotope_name, count in event.products:
        if isotope_name != "neutron":
            product_names.extend(isotope_name for _ in range(count))
    product_names = list(dict.fromkeys(product_names))
    for identity in identities:
        if identity.initial_state == "BOUND":
            initial_counts[identity.particle_type] = (
                initial_counts.get(identity.particle_type, 0) + 1
            )
        if identity.final_state == "SEPARATED":
            separated_count += 1
        else:
            key = (identity.particle_type, identity.final_state)
            product_counts[key] = product_counts.get(key, 0) + 1

    if separated_count and not product_names:
        raise ValueError("Fission event has separated particles but no isotope products.")
    product_centers = {
        product_name: (
            0.0
            if len(product_names) == 1
            else -0.72 + 1.44 * index / (len(product_names) - 1)
        )
        for index, product_name in enumerate(product_names)
    }

    particle_specs: list[
        tuple[
            str,
            str,
            str,
            str,
            tuple[float, float, float],
            tuple[float, float, float],
        ]
    ] = []
    initial_ranks: dict[str, int] = {}
    product_ranks: dict[tuple[str, str], int] = {}
    separated_rank = 0
    for identity in identities:
        particle_type = identity.particle_type
        if identity.initial_state == "BOUND":
            rank = initial_ranks.get(particle_type, 0)
            initial_ranks[particle_type] = rank + 1
            initial = _sphere_position(rank, initial_counts[particle_type], 0.13)
        else:
            initial = (-1.35, 0.0, 0.0)

        if identity.final_state == "SEPARATED":
            angle = separated_rank * math.pi * (3.0 - math.sqrt(5.0))
            z = 1.0 - 2.0 * (separated_rank + 0.5) / separated_count
            radial = math.sqrt(max(0.0, 1.0 - z * z))
            target = (
                1.05 * radial * math.cos(angle),
                1.05 * radial * math.sin(angle),
                1.05 * z,
            )
            separated_rank += 1
        else:
            center_x = product_centers.get(identity.final_state)
            if center_x is None:
                raise ValueError(
                    f"Fission particle has an unsupported destination: {identity.final_state!r}"
                )
            key = (particle_type, identity.final_state)
            rank = product_ranks.get(key, 0)
            product_ranks[key] = rank + 1
            target = _sphere_position(
                rank,
                product_counts[key],
                0.11,
                (center_x, 0.0, 0.0),
            )
        particle_specs.append(
            (
                identity.particle_id,
                particle_type,
                identity.initial_state,
                identity.final_state,
                initial,
                target,
            )
        )

    particles: list[ParticleRenderState] = []
    phase = state.fission_phase
    progress = state.fission_progress
    for (
        particle_id,
        particle_type,
        initial_state,
        final_state,
        initial,
        target,
    ) in particle_specs:
        trail_start = initial
        movement_status = "stationary"
        particle_state = "ATTACHED" if initial_state == "BOUND" else "SEPARATED"
        opacity = 0.0
        current = initial

        if phase == "charging":
            if initial_state == "PROJECTILE":
                current = _lerp_position(initial, (0.0, 0.0, 0.0), progress)
                movement_status = "INCOMING"
                particle_state = "MOVING"
                opacity = 1.0
                trail_start = initial
        elif phase == "compressing":
            current = (
                (0.0, 0.0, 0.0)
                if initial_state == "PROJECTILE"
                else tuple(
                    component * (1.0 - 0.45 * progress)
                    for component in initial
                )
            )
            movement_status = "COMPRESSING"
            if initial_state == "PROJECTILE":
                particle_state = "MOVING"
        elif phase == "separating":
            compressed = (
                (0.0, 0.0, 0.0)
                if initial_state == "PROJECTILE"
                else tuple(component * 0.55 for component in initial)
            )
            current = _lerp_position(compressed, target, progress)
            trail_start = compressed
            movement_status = "SEPARATING"
            particle_state = "SEPARATING"
            opacity = 1.0
        elif phase == "completed":
            current = target
            if final_state == "SEPARATED":
                particle_state = "SEPARATED"
                movement_status = "FLOATING"
                opacity = 1.0
        elif phase == "reassembling":
            current = _lerp_position(target, initial, progress)
            trail_start = target
            particle_state = "REJOINING"
            movement_status = "REJOINING"
            if progress < 0.15:
                opacity = progress / 0.15
            elif progress > 0.85:
                opacity = (1.0 - progress) / 0.15
            else:
                opacity = 1.0
        elif phase == "restored":
            current = initial
            if initial_state == "PROJECTILE":
                particle_state = "SEPARATED"
                movement_status = "READY"
                opacity = 1.0

        particles.append(
            ParticleRenderState(
                particle_id=particle_id,
                particle_type=particle_type,
                position_xyz=current,
                trail_start_xyz=trail_start,
                state=particle_state,
                movement_status=movement_status,
                animation_progress=progress,
                opacity=min(1.0, max(0.0, opacity)),
            )
        )
    return tuple(particles)


def _bottom_hud_lines(
    state: LabState,
    particles: tuple[ParticleRenderState, ...],
) -> tuple[str, str]:
    counts = _particle_status_counts(particles)
    type_counts = {"proton": 0, "neutron": 0}
    for particle in particles:
        type_counts[particle.particle_type] += 1
    type_summary = (
        f"p:{type_counts['proton']} | n:{type_counts['neutron']}"
    )
    separated_particles = [
        particle
        for particle in particles
        if particle.state == "SEPARATED"
    ]
    separated_labels = [
        f"{particle.particle_id}:{particle.particle_type}"
        for particle in separated_particles
    ]
    separating_particles = [
        particle
        for particle in particles
        if particle.state == "SEPARATING"
    ]
    separating_labels = [
        f"{particle.particle_id}:{particle.particle_type}"
        for particle in separating_particles
    ]
    if state.fission_phase == "charging":
        incoming_labels = [
            f"{particle.particle_id}:{particle.particle_type}"
            for particle in particles
            if particle.movement_status == "INCOMING"
        ]
        return (
            f"ATOM STATUS: FISSION INITIATED | CHARGING "
            f"{state.fission_progress:.0%}",
            f"Tracked: {len(particles)} ({type_summary})"
            f" | Attached: {counts.get('ATTACHED', 0)}"
            f" | Incoming: {', '.join(incoming_labels) or 'none'}",
        )
    if state.fission_phase == "compressing":
        return (
            f"ATOM STATUS: NUCLEUS COMPRESSING {state.fission_progress:.0%}",
            f"Tracked: {len(particles)} ({type_summary})"
            f" | Attached: {counts.get('ATTACHED', 0)}"
            f" | Compressing: {sum(p.movement_status == 'COMPRESSING' for p in particles)}",
        )
    if state.fission_phase == "separating":
        return (
            f"ATOM STATUS: PARTICLES SEPARATING {state.fission_progress:.0%}",
            f"Separating: {len(separating_particles)} | "
            f"IDs: {', '.join(separating_labels[:3])} | "
            f"Tracked: {len(particles)} ({type_summary})",
        )
    if state.fission_phase == "completed":
        products = " + ".join(
            f"{symbol}-{mass_number}"
            for symbol, mass_number in state.fission_products
        )
        return (
            f"ATOM STATUS: SPLIT COMPLETED | {products or 'Products unavailable'}",
            f"Tracked: {len(particles)} ({type_summary}) | "
            f"Attached: {counts.get('ATTACHED', 0)} | Separated: "
            f"{len(separated_particles)} [{', '.join(separated_labels[:3])}]",
        )
    if state.fission_phase == "reassembling":
        rejoining_labels = [
            f"{particle.particle_id}:{particle.particle_type}"
            for particle in particles
            if particle.state == "REJOINING"
        ]
        return (
            f"ATOM STATUS: REASSEMBLING {state.fission_progress:.0%}",
            f"Rejoining: {counts.get('REJOINING', 0)} | "
            f"Tracked: {len(particles)} ({type_summary})"
            f" | IDs: {', '.join(rejoining_labels[:3])}",
        )
    if state.fission_phase == "restored":
        ready_labels = [
            f"{particle.particle_id}:{particle.particle_type}"
            for particle in particles
            if particle.movement_status == "READY"
        ]
        return (
            f"ATOM STATUS: RESTORED | {state.symbol}-{state.mass_number}",
            f"Tracked: {len(particles)} ({type_summary}) | "
            f"Bound: {counts.get('ATTACHED', 0)} | Projectile ready: "
            f"{', '.join(ready_labels) or 'none'}",
        )
    return (
        "ATOM STATUS: STABLE",
        f"{state.symbol}-{state.mass_number} | Electrons: {state.electron_count}",
    )


def _advance_fission_animation(state: LabState, delta_seconds: float) -> LabState:
    if not math.isfinite(delta_seconds) or delta_seconds < 0:
        raise ValueError("Animation delta must be finite and non-negative.")
    event = state.fission_event
    if event is None:
        if state.fission_phase == "idle":
            return state
        return _set_status(
            replace(
                state,
                fission_products=(),
                fission_phase="idle",
                fission_progress=0.0,
                fission_elapsed_seconds=0.0,
                reassembly_elapsed_seconds=0.0,
            ),
            "Fission animation cancelled: no validated simulation event exists.",
        )
    if state.fission_phase in ("charging", "compressing", "separating"):
        elapsed = state.fission_elapsed_seconds + delta_seconds
        if elapsed < FISSION_CHARGE_SECONDS:
            phase = "charging"
            updated = replace(
                state,
                fission_phase=phase,
                fission_elapsed_seconds=elapsed,
                fission_progress=elapsed / FISSION_CHARGE_SECONDS,
            )
        elif elapsed < FISSION_CHARGE_SECONDS + FISSION_COMPRESSION_SECONDS:
            progress = (
                elapsed - FISSION_CHARGE_SECONDS
            ) / FISSION_COMPRESSION_SECONDS
            phase = "compressing"
            updated = replace(
                state,
                fission_phase=phase,
                fission_elapsed_seconds=elapsed,
                fission_progress=progress,
            )
        elif elapsed < FISSION_TOTAL_SECONDS:
            progress = (
                elapsed - FISSION_CHARGE_SECONDS - FISSION_COMPRESSION_SECONDS
            ) / FISSION_SEPARATION_SECONDS
            phase = "separating"
            updated = replace(
                state,
                fission_phase=phase,
                fission_elapsed_seconds=elapsed,
                fission_progress=progress,
            )
        else:
            phase = "completed"
            updated = replace(
                state,
                fission_products=_fission_products_from_event(event),
                fission_phase=phase,
                fission_elapsed_seconds=FISSION_TOTAL_SECONDS,
                fission_progress=1.0,
            )
        if phase != state.fission_phase:
            status_by_phase = {
                "compressing": "Nucleus compression started.",
                "separating": "Particle separation started.",
                "completed": "Fission separation animation completed.",
            }
            if phase in status_by_phase:
                updated = _set_status(updated, status_by_phase[phase])
        return updated
    if state.fission_phase == "reassembling":
        elapsed = state.reassembly_elapsed_seconds + delta_seconds
        if elapsed < REASSEMBLY_SECONDS:
            return replace(
                state,
                reassembly_elapsed_seconds=elapsed,
                fission_progress=elapsed / REASSEMBLY_SECONDS,
            )
        restored = replace(
            state,
            electron_count=get_element(state.symbol).atomic_number,
            fission_products=(),
            pair_symbols=(),
            pair_charges=(),
            fission_phase="restored",
            fission_progress=1.0,
            reassembly_elapsed_seconds=REASSEMBLY_SECONDS,
            reaction_telemetry=(
                f"{state.symbol}-{state.mass_number} configuration restored; "
                "incoming projectile ready."
            ),
        )
        return _set_status(
            restored,
            f"{state.symbol}-{state.mass_number} configuration restored.",
        )
    return state


def _set_status(state: LabState, *lines: str) -> LabState:
    history = state.activity_history
    if lines and lines[0].strip():
        history = (*history, lines[0].strip())[-8:]
    return replace(
        state,
        status_lines=tuple(lines[-5:]),
        activity_history=history,
    )


def _apply_action(
    state: LabState,
    event_name: str,
    value: float,
    audio: AudioSynth | None,
) -> LabState:
    if event_name == GestureKind.POINT.value:
        return _set_status(state, f"Point gesture: {state.symbol} selected.")
    if event_name == GestureKind.PINCH.value:
        if state.electron_count == 0:
            return _set_status(state, f"{state.symbol} has no electrons left to remove.")
        atom = AtomChargeState(state.symbol, state.electron_count)
        ion = ionize_atom(atom)
        return _set_status(
            replace(state, electron_count=ion.electron_count),
            f"Electron removed: {state.symbol} charge is now {ion.charge_e:+d}e.",
        )
    if event_name == GestureKind.SPREAD_ZOOM.value:
        change = 1 if value >= 0 else -1
        zoom_level = min(4, max(1, state.zoom_level + change))
        return _set_status(
            replace(state, zoom_level=zoom_level),
            f"Deep zoom level {zoom_level}/4.",
        )
    if event_name == GestureKind.SLINGSHOT_CHARGE.value:
        speed = min(0.99, max(0.05, 0.05 + abs(value) * 4.0))
        return replace(
            state,
            speed_fraction_c=speed,
            status_lines=(f"Accelerator charging: {speed:.0%} of light speed.",),
        )
    if event_name == GestureKind.SLINGSHOT_FIRE.value:
        speed = min(0.99, max(0.05, state.speed_fraction_c))
        telemetry = accelerator_telemetry(
            state.selected_particle,
            speed,
            get_element(state.symbol).atomic_number,
            impact_parameter_fm=1.0,
            travelled_distance_fm=20.0,
        )
        if audio is not None:
            audio.play_accelerator_sweep()
        return _set_status(
            replace(
                state,
                reaction_telemetry=(
                    f"Accelerator: {telemetry.projectile} at "
                    f"{telemetry.speed_fraction_c:.0%} c | "
                    f"{telemetry.speed_km_s:,.0f} km/s | "
                    f"{telemetry.kinetic_energy_mev:.4g} MeV | "
                    f"{telemetry.travelled_distance_fm:.2f} fm"
                ),
            ),
            f"{telemetry.projectile} at {telemetry.speed_km_s:,.0f} km/s ({telemetry.speed_fraction_c:.0%} c)",
            f"Kinetic energy: {telemetry.kinetic_energy_mev:.4g} MeV",
            f"Estimated deflection: {telemetry.scattering_angle_degrees:.2f} degrees",
            telemetry.impact_result,
        )
    if event_name == "reassemble":
        if state.fission_phase != "completed":
            return _set_status(
                state,
                "Reassembly requires a completed fission event.",
            )
        return _set_status(
            replace(
                state,
                fission_phase="reassembling",
                fission_progress=0.0,
                reassembly_elapsed_seconds=0.0,
            ),
            "Particle attraction detected.",
            f"Reassembling the original {state.symbol}-{state.mass_number} configuration.",
        )
    if event_name == GestureKind.CLAP_MERGE.value:
        donor, acceptor = transfer_electrons(
            AtomChargeState("Na", get_element("Na").atomic_number),
            AtomChargeState("Cl", get_element("Cl").atomic_number),
        )
        return _set_status(
            replace(
                state,
                symbol="Na",
                mass_number=58,
                electron_count=get_element("Na").atomic_number,
                pair_symbols=("Na", "Cl"),
                pair_charges=(donor.charge_e, acceptor.charge_e),
                fission_products=(),
                fission_event=None,
                matter_label="Sodium chloride (NaCl)",
                mass_u_override=58.439769,
                fission_phase="idle",
                fission_progress=0.0,
                fission_elapsed_seconds=0.0,
                reassembly_elapsed_seconds=0.0,
                reaction_telemetry="Sodium and chlorine merged into an illustrative NaCl unit.",
                energy_ev=0.0,
                injected_shell=None,
                electron_injected_at=None,
            ),
            "Illustrative ionic transfer: Na + Cl → Na⁺ + Cl⁻.",
            "This is a visualization, not a chemical-reaction simulation.",
        )
    if event_name == GestureKind.FIST_LOCK.value:
        locked = not state.locked
        return _set_status(
            replace(state, locked=locked),
            "Atom selection locked." if locked else "Atom selection unlocked.",
        )
    return state


def _update_fist_edges(
    source: str,
    gesture_frame: GestureFrame | None,
    active_fists: set[tuple[str, str]],
) -> set[str]:
    previous = {
        handedness
        for active_source, handedness in active_fists
        if active_source == source
    }
    current = {
        hand.handedness
        for hand in (gesture_frame.hands if gesture_frame is not None else ())
        if hand.gesture is GestureKind.FIST_LOCK
    }
    active_fists.difference_update(
        {
            (active_source, handedness)
            for active_source, handedness in active_fists
            if active_source == source
        }
    )
    active_fists.update((source, handedness) for handedness in current)
    return current - previous


def _trigger_fission(
    state: LabState,
    audio: AudioSynth | None,
) -> LabState:
    if state.fission_phase in (
        "charging",
        "compressing",
        "separating",
        "completed",
        "reassembling",
    ):
        return _set_status(state, "A fission or reassembly animation is already active.")
    if (state.symbol, state.mass_number, state.selected_particle) != (
        "U",
        235,
        "neutron",
    ):
        return _set_status(
            state,
            "Fission needs Uranium-235 and the neutron projectile.",
            "Select U-235, choose neutron, then trigger fission.",
        )
    try:
        event = simulate_u235_fission("U", 235, "neutron")
        fission_particle_identities(event)
    except ValueError as error:
        LOGGER.warning("Fission was not started: %s", error)
        return _set_status(state, f"Fission unavailable: {error}")
    fission_state = replace(
        state,
        fission_products=(),
        fission_event=event,
        pair_symbols=(),
        pair_charges=(),
        fission_phase="charging",
        fission_progress=0.0,
        fission_elapsed_seconds=0.0,
        reassembly_elapsed_seconds=0.0,
        reaction_telemetry=(
            f"Fission event accepted: {event.reaction_name} "
            f"| +{event.released_energy_mev:.0f} MeV"
        ),
    )
    if audio is not None:
        audio.play_fission_shockwave()
    return _set_status(
        fission_state,
        "Fission simulation event accepted; animation started.",
        f"Energy release: about {event.released_energy_mev:.0f} MeV.",
        f"Emitted neutrons: {event.emitted_neutrons}.",
        event.note,
    )


def _mobile_action_name(event_name: str) -> str | None:
    mapping = {
        "point": GestureKind.POINT.value,
        "pinch": GestureKind.PINCH.value,
        "spread_zoom": GestureKind.SPREAD_ZOOM.value,
        "slingshot_charge": GestureKind.SLINGSHOT_CHARGE.value,
        "slingshot_fire": GestureKind.SLINGSHOT_FIRE.value,
        "clap_merge": GestureKind.CLAP_MERGE.value,
        "reassemble": "reassemble",
        "counter_clockwise_rewind": GestureKind.COUNTER_CLOCKWISE_REWIND.value,
        "fist_lock": GestureKind.FIST_LOCK.value,
    }
    return mapping.get(event_name)


def _draw_detections(
    frame: np.ndarray,
    snapshot: DetectionSnapshot | None,
) -> np.ndarray:
    if snapshot is None:
        return frame
    source_width, source_height = snapshot.image_size
    target_height, target_width = frame.shape[:2]
    scale_x = target_width / max(source_width, 1)
    scale_y = target_height / max(source_height, 1)
    result = frame
    for detection in snapshot.detections:
        x1, y1, x2, y2 = detection.bounds_xyxy
        px1 = min(target_width - 1, max(0, int(round(x1 * scale_x))))
        py1 = min(target_height - 1, max(0, int(round(y1 * scale_y))))
        px2 = min(target_width - 1, max(px1, int(round(x2 * scale_x))))
        py2 = min(target_height - 1, max(py1, int(round(y2 * scale_y))))
        cv2.rectangle(result, (px1, py1), (px2, py2), (56, 189, 248), 2)
        label = f"{detection.label} {detection.confidence:.0%}"
        cv2.putText(
            result,
            label,
            (px1, max(20, py1 - 8)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.55,
            (248, 250, 252),
            2,
            cv2.LINE_AA,
        )
    return result


def _publish_mobile_overlay(
    bridge: MobileBridge,
    state: LabState,
    detector_snapshot: DetectionSnapshot | None = None,
    fission_particles: tuple[ParticleRenderState, ...] | None = None,
) -> None:
    if fission_particles is None:
        fission_particles = _fission_particle_states(state)
    active_particle_tracks = [
        particle
        for particle in fission_particles
        if particle.state != "ATTACHED" or particle.movement_status != "stationary"
    ]
    element = get_element(state.symbol)
    isotope = ISOTOPES.get((state.symbol, state.mass_number))
    mass_u = state.mass_u_override
    if mass_u is None:
        mass_u = isotope.atomic_mass_u if isotope is not None else element.atomic_mass_u
    matter_label = state.matter_label or (
        f"{element.name}-{state.mass_number} ({state.symbol})"
        if isotope is not None
        else f"{element.name} ({state.symbol})"
    )
    orbital_shell = state.injected_shell or _outer_occupied_shell(
        element.electron_shells,
        state.electron_count,
    )
    if state.matter_label == "Cellulose (C6H10O5)":
        protons = 86
        neutral_electrons = 86
    elif state.pair_symbols:
        protons = sum(get_element(symbol).atomic_number for symbol in state.pair_symbols)
        neutral_electrons = protons
    else:
        protons = element.atomic_number
        neutral_electrons = protons
    pair_charge = sum(state.pair_charges)
    electron_count = (
        neutral_electrons
        - pair_charge
        + state.electron_count
        - element.atomic_number
    )
    charge_e = protons - electron_count
    accelerator = accelerator_telemetry(
        state.selected_particle,
        state.speed_fraction_c,
        element.atomic_number,
        impact_parameter_fm=1.0,
        travelled_distance_fm=20.0,
    )
    bridge.publish_overlay(
        {
            "element": element.name,
            "symbol": state.symbol,
            "mass_number": state.mass_number,
            "mass_u": mass_u,
            "matter_label": matter_label,
            "orbital_shell": orbital_shell,
            "energy_ev": state.energy_ev,
            "electron_injected_at": state.electron_injected_at,
            "reaction_telemetry": state.reaction_telemetry,
            "protons": protons,
            "neutrons": max(0, state.mass_number - protons),
            "electrons": electron_count,
            "electron_shells": list(element.electron_shells),
            "charge_e": charge_e,
            "zoom_level": state.zoom_level,
            "temperature_k": state.temperature_k,
            "thermal_state": thermal_visual_state(state.temperature_k).value,
            "projectile": state.selected_particle,
            "speed_fraction_c": state.speed_fraction_c,
            "velocity_km_s": accelerator.speed_km_s,
            "kinetic_energy_mev": accelerator.kinetic_energy_mev,
            "scattering_angle_degrees": accelerator.scattering_angle_degrees,
            "travelled_distance_fm": (
                accelerator.travelled_distance_fm
                if any(line.startswith("Kinetic energy:") for line in state.status_lines)
                else 0.0
            ),
            "impact_result": accelerator.impact_result,
            "locked": state.locked,
            "pair_symbols": list(state.pair_symbols),
            "pair_charges": list(state.pair_charges),
            "fission_products": [
                {"symbol": symbol, "mass_number": mass_number}
                for symbol, mass_number in state.fission_products
            ],
            "fission_phase": state.fission_phase,
            "fission_progress": state.fission_progress,
            "fission_reaction": (
                state.fission_event.reaction_name
                if state.fission_event is not None
                else None
            ),
            "particle_status_counts": _particle_status_counts(fission_particles),
            "active_particle_tracks_total": len(active_particle_tracks),
            "active_particle_tracks": [
                {
                    "id": particle.particle_id,
                    "type": particle.particle_type,
                    "state": particle.state,
                    "movement_status": particle.movement_status,
                    "animation_progress": particle.animation_progress,
                }
                for particle in active_particle_tracks[:12]
            ],
            "bottom_status": list(_bottom_hud_lines(state, fission_particles)),
            "status": list(state.status_lines),
            "activity_history": list(state.activity_history),
            "detections": [
                {
                    "label": detection.label,
                    "confidence": detection.confidence,
                    "bounds_xyxy": list(detection.bounds_xyxy),
                }
                for detection in (
                    detector_snapshot.detections
                    if detector_snapshot is not None
                    else ()
                )
            ],
        }
    )


def main(argv: Sequence[str] | None = None) -> int:
    args = _parse_args(argv)
    state = _new_element_state(args.element)
    renderer = HologramRenderer()
    history: StateHistoryBuffer[LabState] = StateHistoryBuffer(capacity=900)
    bridge = MobileBridge() if args.mobile else None
    mobile_tracker: GestureTracker | None = None
    audio: AudioSynth | None = None
    detector: ObjectDetector | None = None
    mobile_touch_position: tuple[float, float] | None = None
    last_action_times: dict[tuple[str, str], float] = {}
    active_fist_hands: set[tuple[str, str]] = set()
    started_at = time.monotonic()
    failed_camera_reads = 0

    print("Quantum Hologram Lab")
    print("Keys: 1 Water | 2 U-235 | 3 Cl | 4 Na | 5 C | 6 Au | N next")
    print("      +/- zoom | e projectile | i U isotope | f fission | a reassemble | m Na-Cl")
    print("      [ / ] temperature | L or fist lock/unlock | r rewind")
    if args.server_only:
        print("Browser server-only mode: no local webcam or desktop window is opened.")
        print("Stop this process with Ctrl+C.")
    else:
        print("      space pause | Q / ESC quit | close the window to exit")

    with ExitStack() as cleanup:
        cleanup.callback(cv2.destroyAllWindows)
        capture: cv2.VideoCapture | None = None
        if args.camera >= 0:
            capture = cv2.VideoCapture(args.camera)
            if not capture.isOpened():
                capture.release()
                raise RuntimeError(f"Could not open webcam index {args.camera}.")
            capture.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
            capture.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
            cleanup.callback(capture.release)

        desktop_tracker: GestureTracker | None = None
        if capture is not None:
            try:
                desktop_tracker = GestureTracker()
                cleanup.callback(_safe_close_hand_tracker, desktop_tracker, "desktop")
            except (FileNotFoundError, RuntimeError, ValueError) as error:
                LOGGER.exception("Desktop hand tracking is unavailable.")
                state = _set_status(state, f"Hand tracking unavailable: {error}")
        if args.mobile:
            try:
                mobile_tracker = GestureTracker()
                cleanup.callback(_safe_close_hand_tracker, mobile_tracker, "mobile")
            except (FileNotFoundError, RuntimeError, ValueError) as error:
                LOGGER.exception("Mobile hand tracking is unavailable.")
                state = _set_status(state, f"Mobile hand tracking unavailable: {error}")

        if args.detector != "off":
            try:
                lab_root = Path(__file__).resolve().parent
                if args.detector == "objects":
                    detector = ObjectDetector(
                        lab_root / "models" / "yolov8n.pt",
                        model=DetectorModel.OBJECTS,
                        confidence=args.detector_confidence,
                        max_inference_hz=15.0,
                    )
                else:
                    detector = ObjectDetector(
                        lab_root / "models" / "yolov8s-world.pt",
                        model=DetectorModel.MATERIALS,
                        custom_classes=MATERIAL_CLASSES,
                        confidence=args.detector_confidence,
                        max_inference_hz=15.0,
                    )
                detector.start(timeout_seconds=180.0)
                cleanup.callback(detector.close)
                print(f"Object detector ready: {detector.status.model_path}")
            except (FileNotFoundError, RuntimeError, TimeoutError, ValueError) as error:
                LOGGER.exception("Object detection is unavailable.")
                detector = None
                state = _set_status(state, f"Object detection unavailable: {error}")

        if not args.mute:
            try:
                audio = AudioSynth()
                audio.start()
                audio.play_orbital_hum()
                cleanup.callback(audio.close)
            except pygame.error as error:
                audio = None
                print(f"Audio is unavailable; continuing without sound: {error}")

        if bridge is not None:
            token = secrets.token_urlsafe(24)
            server, server_thread = _start_mobile_server(args, bridge, token)

            def stop_server() -> None:
                server.should_exit = True
                server_thread.join(timeout=5.0)
                if server_thread.is_alive():
                    raise RuntimeError("The mobile server did not stop cleanly.")

            cleanup.callback(stop_server)
            print("Mobile HUD session links (keep the token private):")
            print(f"WebSocket token for the QuantumLearn HUD: {token}")
            print(
                "Allowed frontend origins: "
                + (", ".join(args.frontend_origin) if args.frontend_origin else "same-origin only")
            )
            if not args.tls_certfile:
                print("Phone camera access normally requires HTTPS; HTTP may allow touch controls only.")
            for url in _mobile_urls(
                args.mobile_host,
                args.mobile_port,
                token,
                tls_enabled=bool(args.tls_certfile),
            ):
                print(f"  {url}")

        if capture is None and not args.server_only:
            print("Local webcam disabled; rendering a blank desktop preview.")

        paused = False
        last_frame_at = started_at
        window_name = "Quantum Hologram Lab — press Q or ESC to quit"
        hover_selection: tuple[str, float] | None = None
        while True:
            if capture is None:
                frame = np.zeros((720, 1280, 3), dtype=np.uint8)
            else:
                success, frame = capture.read()
                if not success:
                    failed_camera_reads += 1
                    if failed_camera_reads >= 30:
                        raise RuntimeError("The webcam stopped returning frames.")
                    time.sleep(0.01)
                    continue
                failed_camera_reads = 0
                frame = cv2.flip(frame, 1)

            now = time.monotonic()
            delta_seconds = min(0.1, max(0.0, now - last_frame_at))
            last_frame_at = now
            elapsed = now - started_at
            if not paused:
                state = _advance_fission_animation(state, delta_seconds)
            fission_particles = _fission_particle_states(state)
            history.record(state)
            if detector is not None:
                try:
                    detector.submit_frame(frame, captured_at=now)
                except (RuntimeError, ValueError) as error:
                    LOGGER.exception("Object detection stopped; continuing without YOLO.")
                    state = _set_status(state, f"Object detection stopped: {error}")
                    detector = None

            if desktop_tracker is not None:
                gesture_frame, error = _safe_process_hand_frame(
                    desktop_tracker,
                    frame,
                    now,
                    "Desktop",
                )
                if error is not None:
                    state = _set_status(state, f"Desktop hand tracking stopped: {error}")
                    _safe_close_hand_tracker(desktop_tracker, "desktop")
                    desktop_tracker = None
                    fingertip_xy = None
                    _update_fist_edges("desktop", None, active_fist_hands)
                else:
                    new_fists = _update_fist_edges(
                        "desktop",
                        gesture_frame,
                        active_fist_hands,
                    )
                    for gesture in gesture_frame.events:
                        event_name = gesture.kind.value
                        if (
                            event_name == GestureKind.FIST_LOCK.value
                            and gesture.handedness not in new_fists
                        ):
                            continue
                        action_key = ("desktop", event_name)
                        if event_name == GestureKind.COUNTER_CLOCKWISE_REWIND.value:
                            if len(history) > 1:
                                state = history.rewind(min(30, len(history) - 1))
                            continue
                        if event_name in (
                            GestureKind.PINCH.value,
                            GestureKind.FIST_LOCK.value,
                        ):
                            if now - last_action_times.get(action_key, float("-inf")) < 0.8:
                                continue
                            last_action_times[action_key] = now
                        state = _apply_action(
                            state,
                            event_name,
                            gesture.value,
                            audio,
                        )
                    fingertip_xy = gesture_frame.index_fingertip_xy
            else:
                fingertip_xy = None

            if bridge is not None:
                while True:
                    mobile_frame = bridge.take_frame()
                    if mobile_frame is None:
                        break
                    decoded = cv2.imdecode(
                        np.frombuffer(mobile_frame, dtype=np.uint8),
                        cv2.IMREAD_COLOR,
                    )
                    if decoded is None:
                        continue
                    if decoded.shape[0] > 1080 or decoded.shape[1] > 1920:
                        raise ValueError("Mobile camera frame exceeds 1920 × 1080 pixels.")
                    if detector is not None:
                        try:
                            detector.submit_frame(decoded, captured_at=now)
                        except (RuntimeError, ValueError) as error:
                            LOGGER.exception("Object detection stopped; continuing without YOLO.")
                            state = _set_status(state, f"Object detection stopped: {error}")
                            detector = None
                    if mobile_tracker is not None:
                        mobile_gestures, error = _safe_process_hand_frame(
                            mobile_tracker,
                            decoded,
                            now,
                            "Mobile",
                        )
                        if error is not None:
                            state = _set_status(state, f"Mobile hand tracking stopped: {error}")
                            _safe_close_hand_tracker(mobile_tracker, "mobile")
                            mobile_tracker = None
                            fingertip_xy = None
                            _update_fist_edges("mobile", None, active_fist_hands)
                        else:
                            new_fists = _update_fist_edges(
                                "mobile",
                                mobile_gestures,
                                active_fist_hands,
                            )
                            fingertip_xy = mobile_gestures.index_fingertip_xy
                            for gesture in mobile_gestures.events:
                                event_name = gesture.kind.value
                                if (
                                    event_name == GestureKind.FIST_LOCK.value
                                    and gesture.handedness not in new_fists
                                ):
                                    continue
                                action_key = ("mobile", event_name)
                                if event_name == GestureKind.COUNTER_CLOCKWISE_REWIND.value:
                                    if len(history) > 1:
                                        state = history.rewind(min(30, len(history) - 1))
                                    continue
                                if event_name in (
                                    GestureKind.PINCH.value,
                                    GestureKind.FIST_LOCK.value,
                                ):
                                    if now - last_action_times.get(action_key, float("-inf")) < 0.8:
                                        continue
                                    last_action_times[action_key] = now
                                state = _apply_action(
                                    state,
                                    event_name,
                                    gesture.value,
                                    audio,
                                )

                while True:
                    control = bridge.take_control()
                    if control is None:
                        break
                    if control.event == "touch_down" and control.x is not None and control.y is not None:
                        mobile_touch_position = (control.x, control.y)
                    elif control.event == "touch_move" and control.x is not None and control.y is not None:
                        if mobile_touch_position is not None and not state.locked:
                            dx = control.x - mobile_touch_position[0]
                            dy = control.y - mobile_touch_position[1]
                            state = replace(
                                state,
                                rotation_xyz=(
                                    state.rotation_xyz[0] + dy * math.tau,
                                    state.rotation_xyz[1] + dx * math.tau,
                                    state.rotation_xyz[2],
                                ),
                            )
                        mobile_touch_position = (control.x, control.y)
                    elif control.event == "touch_up":
                        mobile_touch_position = None
                    elif control.event == "set_temperature":
                        value = control.value
                        if value is None or not 0.0 <= value <= 5000.0:
                            state = _set_status(
                                state,
                                "Temperature control requires a value from 0 to 5000 K.",
                            )
                            continue
                        state = _set_status(
                            replace(state, temperature_k=value),
                            f"Temperature: {value:.0f} K.",
                            f"Visual regime: {thermal_visual_state(value).value}.",
                        )
                    elif control.event == "select_element":
                        value = control.value
                        element = next(
                            (
                                candidate
                                for candidate in ELEMENTS.values()
                                if value is not None
                                and value.is_integer()
                                and candidate.atomic_number == int(value)
                            ),
                            None,
                        )
                        if element is None:
                            state = _set_status(
                                state,
                                "That element is not available in the lab dataset.",
                            )
                            continue
                        state = _new_element_state(element.symbol)
                        hover_selection = None
                    elif control.event == "select_material":
                        value = control.value
                        if value is None or not value.is_integer():
                            state = _set_status(state, "Choose a listed material.")
                            continue
                        selection = MATERIAL_SELECTION_CODES.get(int(value))
                        if selection is None:
                            state = _set_status(state, "That material is not available.")
                            continue
                        state = _quick_select_state(selection)
                        hover_selection = None
                    elif control.event == "select_projectile":
                        value = control.value
                        if (
                            value is None
                            or not value.is_integer()
                            or not 0 <= int(value) < len(PROJECTILES)
                        ):
                            state = _set_status(state, "Choose a listed accelerator projectile.")
                            continue
                        state = replace(
                            state,
                            selected_particle=PROJECTILES[int(value)],
                        )
                    elif control.event == "set_speed_fraction":
                        value = control.value
                        if value is None or not 0.05 <= value <= 0.99:
                            state = _set_status(
                                state,
                                "Accelerator speed must be from 0.05c to 0.99c.",
                            )
                            continue
                        state = replace(state, speed_fraction_c=value)
                    elif control.event in ("zoom_in", "zoom_out"):
                        change = 1 if control.event == "zoom_in" else -1
                        state = replace(
                            state,
                            zoom_level=min(4, max(1, state.zoom_level + change)),
                        )
                    elif control.event == "trigger_fission":
                        state = _trigger_fission(
                            replace(state, selected_particle="neutron"),
                            audio,
                        )
                    elif control.event == "inject_electron":
                        state = _inject_electron(state)
                    else:
                        action_name = _mobile_action_name(control.event)
                        if action_name is not None:
                            if action_name == GestureKind.COUNTER_CLOCKWISE_REWIND.value:
                                if len(history) > 1:
                                    state = history.rewind(min(30, len(history) - 1))
                                continue
                            action_key = ("mobile-control", action_name)
                            if action_name == GestureKind.PINCH.value:
                                if now - last_action_times.get(action_key, float("-inf")) < 0.8:
                                    continue
                                last_action_times[action_key] = now
                            state = _apply_action(
                                state,
                                action_name,
                                control.value or 0.0,
                                audio,
                            )

            detector_snapshot = detector.latest if detector is not None else None
            pointed_target = _nearest_pointed_detection(
                detector_snapshot,
                fingertip_xy,
                now,
            )
            (
                state,
                hover_selection,
                selection_active,
                selection_progress,
            ) = _advance_hover_switch(state, pointed_target, now, hover_selection)

            if bridge is not None:
                _publish_mobile_overlay(
                    bridge,
                    state,
                    detector_snapshot,
                    fission_particles,
                )

            if not (state.fission_products or state.pair_symbols) and not state.locked:
                state = replace(
                    state,
                    rotation_xyz=(
                        state.rotation_xyz[0],
                        state.rotation_xyz[1],
                        state.rotation_xyz[2] + (0.0 if paused else 0.008),
                    ),
                )

            if args.server_only:
                time.sleep(1.0 / 30.0)
                continue

            render_state = HologramRenderState(
                atoms=_atom_render_states(state, elapsed if not paused else 0.0),
                fingertip_xy=fingertip_xy,
                selection_active=selection_active,
                selection_progress=selection_progress,
                zoom_level=state.zoom_level,
                temperature_k=state.temperature_k,
                time_seconds=0.0 if paused else elapsed,
                selected_particle=state.selected_particle,
                hud_lines=state.status_lines,
                bottom_hud_lines=_bottom_hud_lines(state, fission_particles),
                fission_phase=state.fission_phase,
                fission_progress=state.fission_progress,
                particles=fission_particles,
            )
            rendered = renderer.render(frame, render_state)
            if detector_snapshot is not None:
                rendered = _draw_detections(rendered, detector_snapshot)
            cv2.imshow(window_name, rendered)
            key = cv2.waitKey(1) & 0xFF
            try:
                window_visible = (
                    cv2.getWindowProperty(window_name, cv2.WND_PROP_VISIBLE) >= 1
                )
            except cv2.error:
                window_visible = False
            if key in (ord("q"), ord("Q"), 27) or not window_visible:
                if capture is not None:
                    capture.release()
                cv2.destroyAllWindows()
                break
            if key == ord(" "):
                paused = not paused
            elif key in (ord("+"), ord("=")):
                state = replace(state, zoom_level=min(4, state.zoom_level + 1))
            elif key in (ord("-"), ord("_")):
                state = replace(state, zoom_level=max(1, state.zoom_level - 1))
            elif key == ord("e"):
                index = PROJECTILES.index(state.selected_particle)
                state = replace(
                    state,
                    selected_particle=PROJECTILES[(index + 1) % len(PROJECTILES)],
                )
            elif key == ord("i") and state.symbol == "U":
                mass_number = 235 if state.mass_number != 235 else 238
                state = replace(
                    state,
                    mass_number=mass_number,
                    electron_count=get_element("U").atomic_number,
                    fission_products=(),
                    fission_event=None,
                    fission_phase="idle",
                    fission_progress=0.0,
                    fission_elapsed_seconds=0.0,
                    reassembly_elapsed_seconds=0.0,
                    status_lines=(f"Selected Uranium-{mass_number}.",),
                )
            elif key == ord("f"):
                state = _trigger_fission(state, audio)
            elif key == ord("r") and len(history) > 1:
                state = history.rewind(min(30, len(history) - 1))
            elif key in (ord("l"), ord("L")):
                state = _set_status(
                    replace(state, locked=not state.locked),
                    "Atom position locked." if not state.locked else "Atom position unlocked.",
                )
            elif key in (ord("["), ord("]")):
                temperature = min(
                    5000.0,
                    max(0.0, state.temperature_k + (100.0 if key == ord("]") else -100.0)),
                )
                state = _set_status(
                    replace(state, temperature_k=temperature),
                    f"Temperature: {temperature:.0f} K.",
                    f"Visual regime: {thermal_visual_state(temperature).value}.",
                )
            elif key in ELEMENT_KEYS:
                state = _quick_select_state(ELEMENT_KEYS[key])
                hover_selection = None
            elif key in (ord("n"), ord("N")):
                state = _next_quick_selection(state)
                hover_selection = None
            elif key == ord("m"):
                state = _apply_action(
                    state,
                    GestureKind.CLAP_MERGE.value,
                    0.0,
                    audio,
                )
            elif key == ord("a"):
                state = _apply_action(
                    state,
                    "reassemble",
                    0.0,
                    audio,
                )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
