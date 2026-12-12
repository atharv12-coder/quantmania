"""Educational motion, collision, reaction, thermal, and rewind helpers."""

from __future__ import annotations

import math
import random
from collections import deque
from copy import deepcopy
from dataclasses import dataclass
from enum import Enum
from functools import lru_cache
from typing import Generic, TypeVar

import numpy as np
from scipy.spatial.transform import Rotation

from atomic_db import PARTICLES, REACTIONS, get_element, get_isotope

SPEED_OF_LIGHT_M_S = 299_792_458.0
ELEMENTARY_CHARGE_C = 1.602_176_634e-19
ELECTRONVOLT_J = ELEMENTARY_CHARGE_C
COULOMB_CONSTANT_N_M2_C2 = 8.987_551_792_3e9
FM_TO_M = 1e-15

PROJECTILES: dict[str, tuple[float, float]] = {
    "electron": (PARTICLES["electron"].charge_e, PARTICLES["electron"].mass_kg),
    "proton": (PARTICLES["proton"].charge_e, PARTICLES["proton"].mass_kg),
    "neutron": (PARTICLES["neutron"].charge_e, PARTICLES["neutron"].mass_kg),
    "alpha": (2.0, 6.644_657_3357e-27),
}

ELECTRON_AFFINITIES_EV: dict[str, float] = {
    "H": 0.754,
    "C": 1.262,
    "O": 1.461,
    "Na": 0.548,
    "Li": 0.618,
    "Si": 1.390,
    "Cl": 3.613,
    "Fe": 0.151,
    "Cu": 1.235,
    "Au": 2.309,
}

DECAY_MODES: dict[tuple[str, int], str] = {
    ("H", 3): "beta-minus",
    ("C", 14): "beta-minus",
    ("Kr", 92): "beta-minus",
    ("Ba", 141): "beta-minus",
    ("U", 235): "alpha",
    ("U", 238): "alpha",
}


@dataclass(frozen=True)
class AcceleratorTelemetry:
    projectile: str
    speed_m_s: float
    speed_km_s: float
    speed_fraction_c: float
    kinetic_energy_ev: float
    kinetic_energy_mev: float
    scattering_angle_degrees: float
    travelled_distance_fm: float
    impact_result: str


@dataclass(frozen=True)
class FissionEvent:
    reaction_name: str
    products: tuple[tuple[str, int], ...]
    emitted_neutrons: int
    released_energy_mev: float
    note: str


@dataclass(frozen=True)
class FissionParticleIdentity:
    particle_id: str
    particle_type: str
    initial_state: str
    final_state: str


@dataclass(frozen=True)
class DecayEvent:
    isotope: str
    mode: str
    elapsed_seconds: float
    probability: float


@dataclass(frozen=True)
class AtomChargeState:
    symbol: str
    electron_count: int

    def __post_init__(self) -> None:
        element = get_element(self.symbol)
        if isinstance(self.electron_count, bool) or not isinstance(self.electron_count, int):
            raise ValueError("Electron count must be an integer.")
        if self.electron_count < 0:
            raise ValueError("An atom cannot have a negative electron count.")
        if self.electron_count > element.atomic_number + 100:
            raise ValueError("Electron count is outside the supported visualization range.")
        object.__setattr__(self, "symbol", element.symbol)

    @property
    def atomic_number(self) -> int:
        return get_element(self.symbol).atomic_number

    @property
    def charge_e(self) -> int:
        return self.atomic_number - self.electron_count


class ThermalVisualState(str, Enum):
    ULTRACOLD = "ultracold_visualization"
    STANDARD_MATTER = "standard_matter_visualization"
    IONIZED_PLASMA = "ionized_plasma_visualization"


def rotation_matrix_xyz(angles_radians: tuple[float, float, float]) -> np.ndarray:
    """Return a 3D rotation matrix for X, Y, and Z Euler angles."""
    angles = np.asarray(angles_radians, dtype=float)
    if angles.shape != (3,) or not np.isfinite(angles).all():
        raise ValueError("Provide three finite Euler angles in radians.")
    return Rotation.from_euler("xyz", angles).as_matrix()


def rotate_points_xyz(points: np.ndarray, angles_radians: tuple[float, float, float]) -> np.ndarray:
    """Rotate an array shaped (n, 3) about its origin."""
    coordinates = np.asarray(points, dtype=float)
    if coordinates.ndim != 2 or coordinates.shape[1] != 3:
        raise ValueError("Points must be an array shaped (n, 3).")
    if not np.isfinite(coordinates).all():
        raise ValueError("Point coordinates must be finite.")
    return Rotation.from_euler("xyz", angles_radians).apply(coordinates)


def perspective_project(
    points: np.ndarray,
    image_size: tuple[int, int],
    focal_length_px: float,
    camera_distance: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Project camera-space points and return pixels, depth, and a visibility mask."""
    coordinates = np.asarray(points, dtype=float)
    if coordinates.ndim != 2 or coordinates.shape[1] != 3:
        raise ValueError("Points must be an array shaped (n, 3).")
    height, width = image_size
    if height < 1 or width < 1 or focal_length_px <= 0 or camera_distance <= 0:
        raise ValueError("Image dimensions, focal length, and camera distance must be positive.")
    if not np.isfinite(coordinates).all():
        raise ValueError("Point coordinates must be finite.")

    depth = camera_distance - coordinates[:, 2]
    visible = depth > 1e-9
    pixels = np.full((coordinates.shape[0], 2), np.nan, dtype=float)
    pixels[visible, 0] = (
        focal_length_px * coordinates[visible, 0] / depth[visible] + width / 2
    )
    pixels[visible, 1] = (
        focal_length_px * coordinates[visible, 1] / depth[visible] + height / 2
    )
    return pixels, depth, visible


def depth_sort_indices(depth: np.ndarray) -> np.ndarray:
    """Return particle indices ordered far-to-near for layered rendering."""
    distances = np.asarray(depth, dtype=float)
    if distances.ndim != 1 or not np.isfinite(distances).all():
        raise ValueError("Depth values must be a one-dimensional finite array.")
    return np.argsort(distances)[::-1]


def rutherford_scattering_angle_degrees(
    projectile_charge_e: float,
    target_charge_e: float,
    kinetic_energy_ev: float,
    impact_parameter_fm: float,
) -> float:
    """Estimate a classical Coulomb deflection; not a nuclear-interaction model."""
    if kinetic_energy_ev <= 0 or impact_parameter_fm < 0:
        raise ValueError("Energy must be positive and impact parameter cannot be negative.")
    if not all(math.isfinite(value) for value in (
        projectile_charge_e,
        target_charge_e,
        kinetic_energy_ev,
        impact_parameter_fm,
    )):
        raise ValueError("Scattering inputs must be finite.")
    if projectile_charge_e == 0 or target_charge_e == 0:
        return 0.0
    if impact_parameter_fm == 0:
        return 180.0

    charge_product = abs(projectile_charge_e * target_charge_e) * ELEMENTARY_CHARGE_C**2
    energy_joules = kinetic_energy_ev * ELECTRONVOLT_J
    impact_parameter_m = impact_parameter_fm * FM_TO_M
    tangent = (
        COULOMB_CONSTANT_N_M2_C2
        * charge_product
        / (2 * energy_joules * impact_parameter_m)
    )
    return math.degrees(2 * math.atan(tangent))


def _impact_description(
    projectile: str,
    kinetic_energy_ev: float,
    impact_parameter_fm: float,
) -> str:
    if projectile == "neutron":
        if impact_parameter_fm <= 1.0:
            return "Nuclear interaction candidate; neutron cross-sections are not simulated."
        return "Neutron passage candidate; outcome depends on nuclear cross-section."
    if impact_parameter_fm <= 1.0 and kinetic_energy_ev >= 1e6:
        return "Close nuclear-collision candidate; strong-force dynamics are not simulated."
    if kinetic_energy_ev >= 13.6:
        return "Ionization or electronic-excitation candidate."
    return "Coulomb deflection candidate."


def accelerator_telemetry(
    projectile: str,
    speed_fraction_c: float,
    target_atomic_number: int,
    impact_parameter_fm: float,
    travelled_distance_fm: float = 0.0,
) -> AcceleratorTelemetry:
    """Calculate relativistic speed, kinetic energy, and illustrative impact telemetry."""
    if projectile not in PROJECTILES:
        raise ValueError(f"Unsupported projectile type: {projectile!r}")
    if not 0.05 <= speed_fraction_c <= 0.99:
        raise ValueError("Accelerator speed must be between 0.05c and 0.99c.")
    if target_atomic_number < 1 or impact_parameter_fm < 0 or travelled_distance_fm < 0:
        raise ValueError("Target charge must be positive; distances cannot be negative.")
    if not all(
        math.isfinite(value)
        for value in (speed_fraction_c, impact_parameter_fm, travelled_distance_fm)
    ):
        raise ValueError("Accelerator inputs must be finite.")

    charge_e, mass_kg = PROJECTILES[projectile]
    speed_m_s = speed_fraction_c * SPEED_OF_LIGHT_M_S
    gamma = 1 / math.sqrt(1 - speed_fraction_c**2)
    kinetic_energy_j = (gamma - 1) * mass_kg * SPEED_OF_LIGHT_M_S**2
    kinetic_energy_ev = kinetic_energy_j / ELECTRONVOLT_J
    scattering_angle = rutherford_scattering_angle_degrees(
        charge_e,
        target_atomic_number,
        kinetic_energy_ev,
        impact_parameter_fm,
    )
    return AcceleratorTelemetry(
        projectile=projectile,
        speed_m_s=speed_m_s,
        speed_km_s=speed_m_s / 1000,
        speed_fraction_c=speed_fraction_c,
        kinetic_energy_ev=kinetic_energy_ev,
        kinetic_energy_mev=kinetic_energy_ev / 1e6,
        scattering_angle_degrees=scattering_angle,
        travelled_distance_fm=travelled_distance_fm,
        impact_result=_impact_description(
            projectile,
            kinetic_energy_ev,
            impact_parameter_fm,
        ),
    )


def predict_scattering_trajectory_fm(
    scattering_angle_degrees: float,
    impact_parameter_fm: float,
    span_fm: float = 20.0,
    samples: int = 64,
) -> np.ndarray:
    """Build a simple 2D Coulomb-deflection guide curve in femtometres."""
    if not 0 <= scattering_angle_degrees <= 180:
        raise ValueError("Scattering angle must be between 0 and 180 degrees.")
    if impact_parameter_fm < 0 or span_fm <= 0 or samples < 4:
        raise ValueError("Impact distance, span, or sample count is invalid.")

    angle = math.radians(scattering_angle_degrees)
    half = samples // 2
    incoming_x = np.linspace(-span_fm, 0.0, half, endpoint=False)
    incoming_y = np.full(half, impact_parameter_fm, dtype=float)
    outgoing_distance = np.linspace(0.0, span_fm, samples - half)
    outgoing_x = outgoing_distance * math.cos(angle)
    outgoing_y = impact_parameter_fm + outgoing_distance * math.sin(angle)
    return np.column_stack(
        (
            np.concatenate((incoming_x, outgoing_x)),
            np.concatenate((incoming_y, outgoing_y)),
            np.zeros(samples, dtype=float),
        )
    )


def simulate_u235_fission(
    target_symbol: str,
    mass_number: int,
    incident_particle: str,
) -> FissionEvent:
    """Return the representative U-235 thermal-neutron fission channel."""
    get_isotope(target_symbol, mass_number)
    if (target_symbol, mass_number, incident_particle) != ("U", 235, "neutron"):
        raise ValueError("This educational fission rule models U-235 struck by a neutron.")
    reaction = REACTIONS["uranium_235_thermal_fission"]
    return FissionEvent(
        reaction_name=reaction.name,
        products=reaction.products,
        emitted_neutrons=3,
        released_energy_mev=reaction.released_energy_mev,
        note=reaction.note,
    )


@lru_cache(maxsize=32)
def fission_particle_identities(
    event: FissionEvent,
) -> tuple[FissionParticleIdentity, ...]:
    """Assign stable nucleon IDs to a supported event after checking conservation."""
    reaction = next(
        (candidate for candidate in REACTIONS.values() if candidate.name == event.reaction_name),
        None,
    )
    if reaction is None:
        raise ValueError(f"Unsupported fission reaction: {event.reaction_name!r}")
    if event.products != reaction.products:
        raise ValueError("Fission event products do not match the supported reaction.")
    if (
        isinstance(event.emitted_neutrons, bool)
        or not isinstance(event.emitted_neutrons, int)
        or event.emitted_neutrons < 0
    ):
        raise ValueError("Emitted neutron count must be a non-negative integer.")

    def isotope_parts(name: str) -> tuple[str, int] | None:
        if name == "neutron":
            return None
        symbol, separator, mass_text = name.rpartition("-")
        if not separator or not mass_text.isdigit():
            raise ValueError(f"Unsupported nuclear product: {name!r}")
        return symbol, int(mass_text)

    initial_protons = 0
    initial_neutrons = 0
    incoming_free_neutrons = 0
    for name, count in reaction.reactants:
        if isinstance(count, bool) or not isinstance(count, int) or count < 1:
            raise ValueError("Reactant counts must be positive integers.")
        isotope = isotope_parts(name)
        if isotope is None:
            if name != "neutron":
                raise ValueError(f"Unsupported fission reactant: {name!r}")
            incoming_free_neutrons += count
            initial_neutrons += count
            continue
        symbol, mass_number = isotope
        isotope_data = get_isotope(symbol, mass_number)
        protons = get_element(symbol).atomic_number
        initial_protons += protons * count
        initial_neutrons += isotope_data.neutron_count * count

    product_protons = 0
    product_neutrons = 0
    product_parts: list[tuple[str, int, int, int]] = []
    product_free_neutrons = 0
    for name, count in event.products:
        if isinstance(count, bool) or not isinstance(count, int) or count < 1:
            raise ValueError("Product counts must be positive integers.")
        isotope = isotope_parts(name)
        if isotope is None:
            if name != "neutron":
                raise ValueError(f"Unsupported fission product: {name!r}")
            product_free_neutrons += count
            product_neutrons += count
            continue
        symbol, mass_number = isotope
        isotope_data = get_isotope(symbol, mass_number)
        protons = get_element(symbol).atomic_number
        neutrons = isotope_data.neutron_count
        product_parts.append((name, count, protons, neutrons))
        product_protons += protons * count
        product_neutrons += neutrons * count

    if product_free_neutrons != event.emitted_neutrons:
        raise ValueError(
            "Fission event neutron products do not match its emitted-neutron count."
        )
    if (initial_protons, initial_neutrons) != (product_protons, product_neutrons):
        raise ValueError(
            "Fission event does not conserve proton and neutron counts."
        )

    proton_destinations = [
        isotope_name
        for isotope_name, count, protons, _ in product_parts
        for _ in range(count)
        for _ in range(protons)
    ]
    neutron_destinations = [
        isotope_name
        for isotope_name, count, _, neutrons in product_parts
        for _ in range(count)
        for _ in range(neutrons)
    ]
    neutron_destinations.extend(
        "SEPARATED" for _ in range(product_free_neutrons)
    )

    bound_neutron_count = initial_neutrons - incoming_free_neutrons
    if (
        len(proton_destinations) != initial_protons
        or len(neutron_destinations) != initial_neutrons
        or bound_neutron_count < 0
    ):
        raise ValueError("Fission event cannot be mapped to stable particle identities.")

    particles = [
        FissionParticleIdentity(
            particle_id=f"P-{index + 1:03d}",
            particle_type="proton",
            initial_state="BOUND",
            final_state=destination,
        )
        for index, destination in enumerate(proton_destinations)
    ]
    particles.extend(
        FissionParticleIdentity(
            particle_id=f"N-{index + 1:03d}",
            particle_type="neutron",
            initial_state="BOUND" if index < bound_neutron_count else "PROJECTILE",
            final_state=destination,
        )
        for index, destination in enumerate(neutron_destinations)
    )
    return tuple(particles)


def ionize_atom(atom: AtomChargeState, electrons_removed: int = 1) -> AtomChargeState:
    """Return the ion state after removing one or more electrons."""
    if electrons_removed < 1:
        raise ValueError("At least one electron must be removed.")
    if electrons_removed > atom.electron_count:
        raise ValueError("Cannot remove more electrons than the atom currently has.")
    return AtomChargeState(atom.symbol, atom.electron_count - electrons_removed)


def attach_electron(atom: AtomChargeState) -> AtomChargeState:
    """Return the atom's illustrative charge state after accepting one electron."""
    return AtomChargeState(atom.symbol, atom.electron_count + 1)


def transfer_electrons(
    donor: AtomChargeState,
    acceptor: AtomChargeState,
    electron_count: int = 1,
) -> tuple[AtomChargeState, AtomChargeState]:
    """Return new donor and acceptor charge states after electron transfer."""
    if electron_count < 1:
        raise ValueError("At least one electron must be transferred.")
    if electron_count > donor.electron_count:
        raise ValueError("The donor does not have enough electrons to transfer.")
    return (
        AtomChargeState(donor.symbol, donor.electron_count - electron_count),
        AtomChargeState(acceptor.symbol, acceptor.electron_count + electron_count),
    )


def thermal_visual_state(
    temperature_k: float,
    plasma_threshold_k: float = 3000.0,
) -> ThermalVisualState:
    """Select a visual regime; this is not a pressure-dependent phase solver."""
    if not math.isfinite(temperature_k) or temperature_k < 0:
        raise ValueError("Temperature must be a finite value at or above 0 K.")
    if plasma_threshold_k <= 0 or not math.isfinite(plasma_threshold_k):
        raise ValueError("Plasma threshold must be a positive finite temperature.")
    if temperature_k < 1.0:
        return ThermalVisualState.ULTRACOLD
    if temperature_k >= plasma_threshold_k:
        return ThermalVisualState.IONIZED_PLASMA
    return ThermalVisualState.STANDARD_MATTER


def sample_isotope_decay(
    symbol: str,
    mass_number: int,
    elapsed_seconds: float,
    rng: random.Random | None = None,
) -> DecayEvent | None:
    """Sample a single decay event using the isotope's exponential half-life law."""
    if elapsed_seconds < 0 or not math.isfinite(elapsed_seconds):
        raise ValueError("Elapsed time must be finite and non-negative.")
    isotope = get_isotope(symbol, mass_number)
    if isotope.half_life_seconds is None:
        return None

    probability = -math.expm1(
        -math.log(2) * elapsed_seconds / isotope.half_life_seconds
    )
    if probability <= 0.0:
        return None
    generator = rng if rng is not None else random.Random()
    if generator.random() >= probability:
        return None
    return DecayEvent(
        isotope=f"{isotope.symbol}-{isotope.mass_number}",
        mode=DECAY_MODES[(isotope.symbol, isotope.mass_number)],
        elapsed_seconds=elapsed_seconds,
        probability=probability,
    )


T = TypeVar("T")


class StateHistoryBuffer(Generic[T]):
    """Bounded snapshot history with explicit frame-by-frame rewind."""

    def __init__(self, capacity: int = 900) -> None:
        if capacity < 2:
            raise ValueError("History capacity must be at least two snapshots.")
        self._states: deque[T] = deque(maxlen=capacity)

    def record(self, state: T) -> None:
        self._states.append(deepcopy(state))

    def latest(self) -> T:
        if not self._states:
            raise IndexError("No state snapshots have been recorded.")
        return deepcopy(self._states[-1])

    def rewind(self, frames: int = 1) -> T:
        if frames < 1:
            raise ValueError("Rewind frame count must be at least one.")
        if frames >= len(self._states):
            raise IndexError("Not enough recorded snapshots to rewind that far.")
        for _ in range(frames):
            self._states.pop()
        return deepcopy(self._states[-1])

    def __len__(self) -> int:
        return len(self._states)
