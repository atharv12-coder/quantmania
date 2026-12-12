"""OpenCV renderer for the standalone quantum and atomic hologram lab."""

from __future__ import annotations

import math
from dataclasses import dataclass

import cv2
import numpy as np

from atomic_db import PARTICLES, get_element
from physics_engine import depth_sort_indices, perspective_project, rotate_points_xyz

BGR = {
    "electron": (255, 235, 80),
    "proton": (190, 70, 235),
    "neutron": (235, 190, 115),
    "x_axis": (45, 50, 255),
    "y_axis": (70, 235, 80),
    "z_axis": (255, 235, 50),
    "reticle": (245, 220, 95),
    "white": (240, 250, 255),
    "muted": (185, 210, 220),
    "quark_up": (70, 225, 255),
    "quark_down": (235, 80, 190),
    "gluon": (185, 100, 255),
    "energy": (255, 220, 90),
}


@dataclass(frozen=True)
class AtomRenderState:
    symbol: str
    center_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0)
    rotation_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0)
    electron_shells: tuple[int, ...] = ()
    mass_number: int | None = None
    neutron_count: int | None = None
    charge_e: int = 0
    scale: float = 1.0
    nucleus_scale: float = 1.0
    nucleus_opacity: float = 1.0

    def __post_init__(self) -> None:
        get_element(self.symbol)
        if len(self.center_xyz) != 3 or len(self.rotation_xyz) != 3:
            raise ValueError("Atom position and rotation must each contain three values.")
        values = (
            *self.center_xyz,
            *self.rotation_xyz,
            self.scale,
            self.nucleus_scale,
            self.nucleus_opacity,
        )
        if (
            not all(math.isfinite(value) for value in values)
            or self.scale <= 0
            or self.nucleus_scale <= 0
            or not 0.0 <= self.nucleus_opacity <= 1.0
        ):
            raise ValueError("Atom position, rotation, and scale must be finite; scale must be positive.")
        if any(count < 0 for count in self.electron_shells):
            raise ValueError("Electron shell populations cannot be negative.")
        if self.mass_number is not None and self.mass_number < 1:
            raise ValueError("Mass number must be positive.")
        if self.neutron_count is not None and self.neutron_count < 0:
            raise ValueError("Neutron count cannot be negative.")


@dataclass(frozen=True)
class ParticleRenderState:
    particle_id: str
    particle_type: str
    position_xyz: tuple[float, float, float]
    trail_start_xyz: tuple[float, float, float]
    state: str
    movement_status: str
    animation_progress: float
    opacity: float = 1.0

    def __post_init__(self) -> None:
        if not self.particle_id or self.particle_type not in ("proton", "neutron"):
            raise ValueError("Tracked particle ID and type must be valid.")
        values = (
            *self.position_xyz,
            *self.trail_start_xyz,
            self.animation_progress,
            self.opacity,
        )
        if (
            len(self.position_xyz) != 3
            or len(self.trail_start_xyz) != 3
            or not all(math.isfinite(value) for value in values)
            or not 0.0 <= self.animation_progress <= 1.0
            or not 0.0 <= self.opacity <= 1.0
        ):
            raise ValueError("Particle positions, progress, and opacity must be finite and in range.")


@dataclass(frozen=True)
class HologramRenderState:
    atoms: tuple[AtomRenderState, ...]
    fingertip_xy: tuple[int, int] | None = None
    selection_active: bool = False
    selection_progress: float = 0.0
    zoom_level: int = 1
    temperature_k: float = 293.0
    time_seconds: float = 0.0
    selected_particle: str | None = None
    hud_lines: tuple[str, ...] = ()
    bottom_hud_lines: tuple[str, ...] = ()
    fission_phase: str = "idle"
    fission_progress: float = 0.0
    particles: tuple[ParticleRenderState, ...] = ()


class HologramRenderer:
    """Draw hologram overlays without opening or owning a camera device."""

    def __init__(
        self,
        camera_brightness: float = 0.45,
        bloom_sigma: float = 10.0,
        scanline_spacing: int = 3,
    ) -> None:
        if not 0.0 <= camera_brightness <= 1.0:
            raise ValueError("Camera brightness must be between zero and one.")
        if bloom_sigma <= 0 or scanline_spacing < 1:
            raise ValueError("Bloom sigma and scanline spacing must be positive.")
        self.camera_brightness = camera_brightness
        self.bloom_sigma = bloom_sigma
        self.scanline_spacing = scanline_spacing

    def render(self, frame_bgr: np.ndarray, state: HologramRenderState) -> np.ndarray:
        """Return a new camera frame with additive hologram, bloom, and HUD overlays."""
        frame = np.asarray(frame_bgr)
        if frame.ndim != 3 or frame.shape[2] != 3 or frame.dtype != np.uint8:
            raise ValueError("Camera frame must be a uint8 BGR image with three channels.")
        if state.zoom_level not in (1, 2, 3, 4):
            raise ValueError("Hologram zoom level must be between one and four.")
        if not math.isfinite(state.temperature_k) or state.temperature_k < 0:
            raise ValueError("Temperature must be a finite value at or above 0 K.")
        if not math.isfinite(state.time_seconds):
            raise ValueError("Animation time must be finite.")
        if not math.isfinite(state.selection_progress):
            raise ValueError("Selection progress must be finite.")
        if not math.isfinite(state.fission_progress) or not 0.0 <= state.fission_progress <= 1.0:
            raise ValueError("Fission progress must be finite and between zero and one.")

        height, width = frame.shape[:2]
        darkened = cv2.convertScaleAbs(frame, alpha=self.camera_brightness, beta=0)
        overlay = np.zeros_like(frame)
        centers: list[tuple[int, int]] = []
        for atom in state.atoms:
            center = self._project_atom_center(atom, width, height)
            if center is None:
                continue
            centers.append(center)
            self._draw_atom(overlay, atom, state, width, height)
            self._draw_reticle(overlay, center, min(width, height), state.time_seconds)

        if state.particles:
            self._draw_particles(overlay, state.particles, width, height)
        if state.fission_phase not in ("idle", "completed", "restored"):
            self._draw_energy_wave(overlay, state, width, height)

        if state.fingertip_xy is not None and centers:
            self._draw_projection_cone(overlay, state.fingertip_xy, centers[0])

        self._apply_scanlines(overlay)
        bloom = cv2.GaussianBlur(overlay, (0, 0), sigmaX=self.bloom_sigma)
        hologram = cv2.addWeighted(overlay, 0.9, bloom, 0.95, 0)
        composed = cv2.add(darkened, hologram)
        self._draw_hud(composed, state, width, height)
        self._draw_bottom_hud(composed, state.bottom_hud_lines, width, height)
        if state.selection_active and state.fingertip_xy is not None:
            self._draw_selection_ring(
                composed,
                state.fingertip_xy,
                min(1.0, max(0.0, state.selection_progress)),
            )
        return composed

    def _project(
        self,
        points: np.ndarray,
        width: int,
        height: int,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        focal_length = min(width, height) * 1.25
        return perspective_project(
            points,
            (height, width),
            focal_length_px=focal_length,
            camera_distance=8.0,
        )

    def _project_atom_center(
        self,
        atom: AtomRenderState,
        width: int,
        height: int,
    ) -> tuple[int, int] | None:
        point = np.asarray([atom.center_xyz], dtype=float)
        pixels, _, visible = self._project(point, width, height)
        if not visible[0]:
            return None
        return tuple(np.rint(pixels[0]).astype(int))

    def _draw_atom(
        self,
        overlay: np.ndarray,
        atom: AtomRenderState,
        state: HologramRenderState,
        width: int,
        height: int,
    ) -> None:
        element = get_element(atom.symbol)
        center = np.asarray(atom.center_xyz, dtype=float)
        rotation = atom.rotation_xyz
        if state.zoom_level == 1:
            shells = atom.electron_shells or element.electron_shells
            self._draw_orbitals(overlay, atom, shells, state.time_seconds, width, height)
        if state.zoom_level in (1, 2):
            self._draw_nucleus(overlay, atom, element.atomic_number, width, height)
        if state.zoom_level in (3, 4):
            self._draw_nucleon_interior(
                overlay,
                center,
                rotation,
                state.selected_particle or "proton",
                atom.scale,
                width,
                height,
            )
        self._draw_axes(overlay, atom, width, height)
        label = f"{element.symbol}  Z={element.atomic_number}  q={atom.charge_e:+d}e"
        self._draw_label(overlay, label, center, width, height)

    def _draw_orbitals(
        self,
        overlay: np.ndarray,
        atom: AtomRenderState,
        electron_shells: tuple[int, ...],
        time_seconds: float,
        width: int,
        height: int,
    ) -> None:
        center = np.asarray(atom.center_xyz, dtype=float)
        for shell_index, electron_count in enumerate(electron_shells[:7]):
            radius = (0.42 + shell_index * 0.19) * atom.scale
            angles = np.linspace(0.0, math.tau, 180, endpoint=False)
            circle = np.column_stack(
                (
                    np.cos(angles) * radius,
                    np.sin(angles) * radius,
                    np.zeros_like(angles),
                )
            )
            tilt = (0.45 + shell_index * 0.27, 0.35 * shell_index, 0.58 * shell_index)
            ring_points = rotate_points_xyz(circle, tilt) + center
            ring_pixels, _, ring_visible = self._project(ring_points, width, height)
            visible_ring = np.rint(ring_pixels[ring_visible]).astype(np.int32)
            if len(visible_ring) > 2:
                cv2.polylines(
                    overlay,
                    [visible_ring],
                    isClosed=True,
                    color=BGR["z_axis"],
                    thickness=1,
                    lineType=cv2.LINE_AA,
                )

            if electron_count < 1:
                continue
            phases = (
                np.arange(electron_count, dtype=float) * (math.tau / electron_count)
                + time_seconds * (2.1 / (shell_index + 1))
            )
            local_electrons = np.column_stack(
                (
                    np.cos(phases) * radius,
                    np.sin(phases) * radius,
                    np.zeros_like(phases),
                )
            )
            electron_points = rotate_points_xyz(local_electrons, tilt) + center
            pixels, depths, visible = self._project(electron_points, width, height)
            for index in depth_sort_indices(depths):
                if not visible[index]:
                    continue
                depth_factor = float(np.clip(1.3 - depths[index] / 12.0, 0.35, 1.0))
                point = tuple(np.rint(pixels[index]).astype(int))
                glow_color = tuple(int(channel * depth_factor) for channel in BGR["electron"])
                glow_radius = max(3, int(round(6 * depth_factor)))
                cv2.circle(overlay, point, glow_radius * 2, glow_color, -1, cv2.LINE_AA)
                cv2.circle(overlay, point, glow_radius, BGR["white"], -1, cv2.LINE_AA)

    def _draw_nucleus(
        self,
        overlay: np.ndarray,
        atom: AtomRenderState,
        proton_count: int,
        width: int,
        height: int,
    ) -> None:
        if atom.neutron_count is not None:
            neutron_count = atom.neutron_count
        elif atom.mass_number is not None:
            neutron_count = max(0, atom.mass_number - proton_count)
        else:
            neutron_count = proton_count
        protons_to_draw = min(proton_count, 16)
        neutrons_to_draw = min(neutron_count, 16)
        total_to_draw = protons_to_draw + neutrons_to_draw
        if total_to_draw < 1:
            return
        center = np.asarray(atom.center_xyz, dtype=float)
        golden_angle = math.pi * (3 - math.sqrt(5))
        local_points: list[tuple[float, float, float]] = []
        colors: list[tuple[int, int, int]] = []
        for index in range(total_to_draw):
            y = 1 - 2 * (index + 0.5) / total_to_draw
            radial = math.sqrt(max(0.0, 1 - y * y))
            angle = golden_angle * index
            local_points.append(
                (
                    math.cos(angle) * radial * 0.13 * atom.scale * atom.nucleus_scale,
                    y * 0.13 * atom.scale * atom.nucleus_scale,
                    math.sin(angle) * radial * 0.13 * atom.scale * atom.nucleus_scale,
                )
            )
            colors.append(BGR["proton"] if index < protons_to_draw else BGR["neutron"])
        points = np.asarray(local_points, dtype=float) + center
        pixels, depths, visible = self._project(points, width, height)
        for index in depth_sort_indices(depths):
            if not visible[index]:
                continue
            point = tuple(np.rint(pixels[index]).astype(int))
            radius = max(
                1,
                int(
                    round(
                        4
                        * atom.nucleus_scale
                        * np.clip(1.2 - depths[index] / 14, 0.4, 1)
                    )
                ),
            )
            color = tuple(
                int(channel * atom.nucleus_opacity)
                for channel in colors[index]
            )
            if atom.nucleus_opacity > 0:
                cv2.circle(overlay, point, radius, color, -1, cv2.LINE_AA)

    def _draw_particles(
        self,
        overlay: np.ndarray,
        particles: tuple[ParticleRenderState, ...],
        width: int,
        height: int,
    ) -> None:
        visible_particles = [particle for particle in particles if particle.opacity > 0.02]
        if not visible_particles:
            return
        current_points = np.asarray(
            [particle.position_xyz for particle in visible_particles],
            dtype=float,
        )
        start_points = np.asarray(
            [particle.trail_start_xyz for particle in visible_particles],
            dtype=float,
        )
        projected, depths, visible = self._project(
            np.concatenate((current_points, start_points), axis=0),
            width,
            height,
        )
        count = len(visible_particles)
        for index, particle in enumerate(visible_particles):
            if not visible[index]:
                continue
            point = tuple(np.rint(projected[index]).astype(int))
            color_key = "proton" if particle.particle_type == "proton" else "neutron"
            color = BGR[color_key]
            opacity = particle.opacity
            start_index = count + index
            moving = particle.movement_status in (
                "INCOMING",
                "SEPARATING",
                "REJOINING",
            )
            if moving and visible[start_index]:
                start = tuple(np.rint(projected[start_index]).astype(int))
                trail_color = tuple(int(channel * opacity * 0.48) for channel in color)
                cv2.line(overlay, start, point, trail_color, 1, cv2.LINE_AA)
            depth_factor = float(np.clip(1.3 - depths[index] / 12.0, 0.35, 1.0))
            glow_color = tuple(
                int(channel * opacity * depth_factor * 0.3)
                for channel in color
            )
            core_color = tuple(
                int(channel * opacity * depth_factor)
                for channel in color
            )
            cv2.circle(overlay, point, 5, glow_color, -1, cv2.LINE_AA)
            cv2.circle(overlay, point, 2, core_color, -1, cv2.LINE_AA)

    def _draw_nucleon_interior(
        self,
        overlay: np.ndarray,
        center: np.ndarray,
        rotation: tuple[float, float, float],
        particle_name: str,
        scale: float,
        width: int,
        height: int,
    ) -> None:
        particle = PARTICLES.get(particle_name)
        if particle is None or particle_name not in ("proton", "neutron"):
            particle_name = "proton"
            particle = PARTICLES[particle_name]
        quarks = particle.quark_content
        radius = 0.34 * scale
        angles = np.arange(len(quarks), dtype=float) * (math.tau / len(quarks))
        local = np.column_stack(
            (
                np.cos(angles) * radius,
                np.sin(angles) * radius,
                np.sin(angles * 2) * radius * 0.35,
            )
        )
        quark_points = rotate_points_xyz(local, rotation) + center
        pixels, depths, visible = self._project(quark_points, width, height)
        ordered = depth_sort_indices(depths)
        projected = np.rint(pixels[visible]).astype(np.int32)
        if len(projected) > 1:
            cv2.polylines(
                overlay,
                [projected],
                isClosed=True,
                color=BGR["gluon"],
                thickness=2,
                lineType=cv2.LINE_AA,
            )
        for index in ordered:
            if not visible[index]:
                continue
            color = BGR["quark_up"] if quarks[index] == "u" else BGR["quark_down"]
            point = tuple(np.rint(pixels[index]).astype(int))
            cv2.circle(overlay, point, 11, BGR["gluon"], 2, cv2.LINE_AA)
            cv2.circle(overlay, point, 7, color, -1, cv2.LINE_AA)
            cv2.putText(
                overlay,
                quarks[index],
                (point[0] + 8, point[1] - 8),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.42,
                BGR["white"],
                1,
                cv2.LINE_AA,
            )

    def _draw_axes(
        self,
        overlay: np.ndarray,
        atom: AtomRenderState,
        width: int,
        height: int,
    ) -> None:
        center = np.asarray(atom.center_xyz, dtype=float)
        axes = (
            (np.asarray((0.58, 0.0, 0.0)), BGR["x_axis"], "X"),
            (np.asarray((0.0, 0.58, 0.0)), BGR["y_axis"], "Y"),
            (np.asarray((0.0, 0.0, 0.58)), BGR["z_axis"], "Z"),
        )
        for vector, color, label in axes:
            endpoint = rotate_points_xyz(vector.reshape(1, 3), atom.rotation_xyz)[0]
            pixels, _, visible = self._project(np.vstack((center, center + endpoint)), width, height)
            if visible.all():
                start = tuple(np.rint(pixels[0]).astype(int))
                end = tuple(np.rint(pixels[1]).astype(int))
                cv2.arrowedLine(overlay, start, end, color, 1, cv2.LINE_AA, tipLength=0.18)
                cv2.putText(
                    overlay,
                    label,
                    (end[0] + 3, end[1] - 3),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.36,
                    color,
                    1,
                    cv2.LINE_AA,
                )

    def _draw_reticle(
        self,
        overlay: np.ndarray,
        center: tuple[int, int],
        min_dimension: int,
        time_seconds: float,
    ) -> None:
        radius = max(48, int(min_dimension * 0.38))
        for index, direction in enumerate((1.0, -0.65, 0.38)):
            axes = (radius - index * 12, radius - index * 12)
            angle = time_seconds * 18 * direction
            cv2.ellipse(
                overlay,
                center,
                axes,
                angle,
                12 + index * 22,
                300 - index * 14,
                BGR["reticle"],
                1,
                cv2.LINE_AA,
            )
        cv2.circle(overlay, center, 4, BGR["white"], -1, cv2.LINE_AA)

    def _draw_projection_cone(
        self,
        overlay: np.ndarray,
        fingertip_xy: tuple[int, int],
        atom_center: tuple[int, int],
    ) -> None:
        finger = np.asarray(fingertip_xy, dtype=float)
        target = np.asarray(atom_center, dtype=float)
        direction = target - finger
        length = float(np.linalg.norm(direction))
        if length < 1:
            return
        perpendicular = np.asarray((-direction[1], direction[0])) / length
        spread = min(42.0, max(10.0, length * 0.12))
        base_a = np.rint(finger + perpendicular * spread).astype(int)
        base_b = np.rint(finger - perpendicular * spread).astype(int)
        polygon = np.asarray([fingertip_xy, base_a, target, base_b], dtype=np.int32)
        cv2.fillPoly(overlay, [polygon], color=(38, 42, 16), lineType=cv2.LINE_AA)
        cv2.polylines(
            overlay,
            [polygon],
            isClosed=True,
            color=BGR["z_axis"],
            thickness=1,
            lineType=cv2.LINE_AA,
        )
        cv2.circle(overlay, fingertip_xy, 7, BGR["white"], -1, cv2.LINE_AA)

    def _draw_label(
        self,
        overlay: np.ndarray,
        text: str,
        center_xyz: np.ndarray,
        width: int,
        height: int,
    ) -> None:
        projected, _, visible = self._project(center_xyz.reshape(1, 3), width, height)
        if not visible[0]:
            return
        center = np.rint(projected[0]).astype(int)
        cv2.putText(
            overlay,
            text,
            (int(center[0] - 45), int(center[1] + min(height * 0.27, 150))),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.5,
            BGR["muted"],
            1,
            cv2.LINE_AA,
        )

    def _apply_scanlines(self, overlay: np.ndarray) -> None:
        scanlines = overlay[:: self.scanline_spacing]
        overlay[:: self.scanline_spacing] = (scanlines.astype(np.float32) * 0.72).astype(
            np.uint8
        )

    def _draw_hud(
        self,
        image: np.ndarray,
        state: HologramRenderState,
        width: int,
        height: int,
    ) -> None:
        hud = [
            "QUANTUM HOLOGRAM LAB",
            f"ZOOM {state.zoom_level}/4  |  TEMP {state.temperature_k:,.1f} K",
        ]
        if state.selected_particle in PARTICLES:
            particle = PARTICLES[state.selected_particle]
            hud.append(
                f"{particle.name}: q={particle.charge_e:+.3g}e  "
                f"m={particle.mass_kg:.3g} kg / {particle.mass_mev_c2:.4g} MeV/c^2"
            )
        hud.extend(state.hud_lines[:5])
        font = cv2.FONT_HERSHEY_SIMPLEX
        scale = 0.48
        thickness = 1
        line_height = 22
        visible_line_count = max(1, (height - 16) // line_height)
        hud = hud[:visible_line_count]
        widths = [
            cv2.getTextSize(line[:64], font, scale, thickness)[0][0]
            for line in hud
        ]
        x = max(12, width - max(widths, default=0) - 24)
        baseline = 26
        panel = image.copy()
        for index, text_width in enumerate(widths):
            y = baseline + index * line_height
            cv2.rectangle(
                panel,
                (max(0, x - 8), max(0, y - 17)),
                (min(width - 1, x + text_width + 8), min(height - 1, y + 6)),
                (8, 12, 24),
                -1,
            )
        cv2.addWeighted(panel, 0.65, image, 0.35, 0, image)
        y = baseline
        for line in hud:
            cv2.putText(
                image,
                line[:64],
                (x, y),
                font,
                scale,
                BGR["white"],
                thickness,
                cv2.LINE_AA,
            )
            y += line_height

    @staticmethod
    def _draw_bottom_hud(
        image: np.ndarray,
        lines: tuple[str, ...],
        width: int,
        height: int,
    ) -> None:
        if not lines:
            return
        panel_height = min(50, height)
        panel_width = max(0, width - 24)
        x = 12
        y = max(0, height - panel_height - 8)
        panel = image.copy()
        cv2.rectangle(
            panel,
            (x, y),
            (min(width - 1, x + panel_width), min(height - 1, y + panel_height)),
            (8, 12, 24),
            -1,
        )
        cv2.addWeighted(panel, 0.68, image, 0.32, 0, image)
        cv2.rectangle(
            image,
            (x, y),
            (min(width - 1, x + panel_width), min(height - 1, y + panel_height)),
            (95, 155, 175),
            1,
            cv2.LINE_AA,
        )
        font = cv2.FONT_HERSHEY_SIMPLEX
        scale = 0.42
        thickness = 1
        max_characters = max(24, int(panel_width / 8))
        baselines = (y + 19, y + 39)
        for index, line in enumerate(lines[:2]):
            cv2.putText(
                image,
                line[:max_characters],
                (x + 12, baselines[index]),
                font,
                scale,
                BGR["energy"] if index == 0 else BGR["muted"],
                thickness,
                cv2.LINE_AA,
            )

    @staticmethod
    def _draw_energy_wave(
        overlay: np.ndarray,
        state: HologramRenderState,
        width: int,
        height: int,
    ) -> None:
        phase = state.fission_phase
        progress = state.fission_progress
        max_radius = max(18, int(min(width, height) * 0.24))
        if phase == "charging":
            radius = int(18 + progress * max_radius * 0.3)
            opacity = 0.48 + 0.2 * progress
        elif phase == "compressing":
            radius = int(max_radius * (0.32 + progress * 0.12))
            opacity = 0.58
        elif phase == "separating":
            radius = int(max_radius * (0.44 + progress * 0.56))
            opacity = max(0.25, 0.75 * (1.0 - progress))
        else:
            radius = int(max_radius * (1.0 - progress))
            opacity = max(0.2, 0.6 * (1.0 - progress))
        center = (width // 2, height // 2)
        color = tuple(int(channel * opacity) for channel in BGR["energy"])
        cv2.circle(overlay, center, max(2, radius), color, 2, cv2.LINE_AA)
        inner_radius = max(2, int(radius * 0.82))
        cv2.circle(
            overlay,
            center,
            inner_radius,
            tuple(int(channel * opacity * 0.45) for channel in BGR["energy"]),
            1,
            cv2.LINE_AA,
        )

    @staticmethod
    def _draw_selection_ring(
        image: np.ndarray,
        center: tuple[int, int],
        progress: float,
    ) -> None:
        cv2.circle(image, center, 18, (8, 12, 24), 4, cv2.LINE_AA)
        if progress > 0:
            cv2.ellipse(
                image,
                center,
                (18, 18),
                -90,
                0,
                int(round(360 * progress)),
                (255, 211, 34),
                3,
                cv2.LINE_AA,
            )
        cv2.circle(image, center, 3, (255, 245, 220), -1, cv2.LINE_AA)
