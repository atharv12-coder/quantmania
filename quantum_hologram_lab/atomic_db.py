"""Static atomic, particle, isotope, and reaction data for the standalone lab."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Isotope:
    symbol: str
    mass_number: int
    atomic_mass_u: float
    half_life_seconds: float | None = None

    @property
    def neutron_count(self) -> int:
        return self.mass_number - ELEMENTS[self.symbol].atomic_number


@dataclass(frozen=True)
class Element:
    atomic_number: int
    symbol: str
    name: str
    atomic_mass_u: float
    electron_shells: tuple[int, ...]


@dataclass(frozen=True)
class Particle:
    name: str
    charge_e: float
    mass_kg: float
    mass_mev_c2: float
    radius_fm: float | None = None
    quark_content: tuple[str, ...] = ()


@dataclass(frozen=True)
class Reaction:
    name: str
    reactants: tuple[tuple[str, int], ...]
    products: tuple[tuple[str, int], ...]
    released_energy_mev: float = 0.0
    note: str = ""


ELEMENTS: dict[str, Element] = {
    "H": Element(1, "H", "Hydrogen", 1.008, (1,)),
    "Li": Element(3, "Li", "Lithium", 6.94, (2, 1)),
    "C": Element(6, "C", "Carbon", 12.011, (2, 4)),
    "O": Element(8, "O", "Oxygen", 15.999, (2, 6)),
    "Na": Element(11, "Na", "Sodium", 22.989769, (2, 8, 1)),
    "Si": Element(14, "Si", "Silicon", 28.085, (2, 8, 4)),
    "Cl": Element(17, "Cl", "Chlorine", 35.45, (2, 8, 7)),
    "Fe": Element(26, "Fe", "Iron", 55.845, (2, 8, 14, 2)),
    "Cu": Element(29, "Cu", "Copper", 63.546, (2, 8, 18, 1)),
    "Kr": Element(36, "Kr", "Krypton", 83.798, (2, 8, 18, 8)),
    "Ba": Element(56, "Ba", "Barium", 137.327, (2, 8, 18, 18, 8, 2)),
    "U": Element(92, "U", "Uranium", 238.02891, (2, 8, 18, 32, 21, 9, 2)),
    "Au": Element(79, "Au", "Gold", 196.96657, (2, 8, 18, 32, 18, 1)),
}

ISOTOPES: dict[tuple[str, int], Isotope] = {
    ("H", 1): Isotope("H", 1, 1.007825),
    ("H", 2): Isotope("H", 2, 2.014102),
    ("H", 3): Isotope("H", 3, 3.016049, 3.887e8),
    ("Li", 7): Isotope("Li", 7, 7.016004),
    ("C", 12): Isotope("C", 12, 12.0),
    ("C", 14): Isotope("C", 14, 14.003242, 1.808e11),
    ("O", 16): Isotope("O", 16, 15.994915),
    ("O", 18): Isotope("O", 18, 17.999160),
    ("Na", 23): Isotope("Na", 23, 22.989770),
    ("Si", 28): Isotope("Si", 28, 27.976927),
    ("Cl", 35): Isotope("Cl", 35, 34.968853),
    ("Cl", 37): Isotope("Cl", 37, 36.965903),
    ("Fe", 56): Isotope("Fe", 56, 55.934936),
    ("Cu", 63): Isotope("Cu", 63, 62.929598),
    ("Cu", 65): Isotope("Cu", 65, 64.927790),
    ("Kr", 92): Isotope("Kr", 92, 91.926156, 1.84),
    ("Ba", 141): Isotope("Ba", 141, 140.914411, 1096.2),
    ("Au", 197): Isotope("Au", 197, 196.966569),
    ("U", 235): Isotope("U", 235, 235.043930, 2.22e16),
    ("U", 238): Isotope("U", 238, 238.050788, 1.409e17),
}

PARTICLES: dict[str, Particle] = {
    "electron": Particle("electron", -1.0, 9.1093837e-31, 0.510999),
    "proton": Particle(
        "proton",
        1.0,
        1.6726219e-27,
        938.272088,
        radius_fm=0.84,
        quark_content=("u", "u", "d"),
    ),
    "neutron": Particle(
        "neutron",
        0.0,
        1.6749275e-27,
        939.565420,
        radius_fm=0.84,
        quark_content=("u", "d", "d"),
    ),
    "up_quark": Particle("up quark", 2 / 3, 3.85e-30, 2.16),
    "down_quark": Particle("down quark", -1 / 3, 8.33e-30, 4.67),
}

REACTIONS: dict[str, Reaction] = {
    "uranium_235_thermal_fission": Reaction(
        name="Uranium-235 thermal-neutron fission (representative channel)",
        reactants=(("U-235", 1), ("neutron", 1)),
        products=(("Ba-141", 1), ("Kr-92", 1), ("neutron", 3)),
        released_energy_mev=200.0,
        note=(
            "One representative fission channel; actual fission products and "
            "neutron count vary between events."
        ),
    ),
}

CHEMICAL_REACTIONS: dict[str, Reaction] = {
    "water_formation": Reaction(
        name="Water formation",
        reactants=(("H2", 2), ("O2", 1)),
        products=(("H2O", 2),),
        note="Balanced demonstration equation; reaction conditions are not modeled.",
    ),
    "sodium_chloride_formation": Reaction(
        name="Sodium chloride formation",
        reactants=(("Na", 2), ("Cl2", 1)),
        products=(("NaCl", 2),),
        note="Balanced demonstration equation for an ionic compound.",
    ),
}


def get_element(symbol: str) -> Element:
    """Return an element by symbol, raising a useful error for unknown symbols."""
    normalized_symbol = symbol.strip().capitalize()
    try:
        return ELEMENTS[normalized_symbol]
    except KeyError as error:
        raise KeyError(f"Element symbol is not in the lab database: {symbol!r}") from error


def get_isotope(symbol: str, mass_number: int) -> Isotope:
    """Return a listed isotope by element symbol and mass number."""
    normalized_symbol = symbol.strip().capitalize()
    key = (normalized_symbol, mass_number)
    try:
        return ISOTOPES[key]
    except KeyError as error:
        raise KeyError(
            f"Isotope is not in the lab database: {normalized_symbol}-{mass_number}"
        ) from error
