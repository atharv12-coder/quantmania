import type { AtomicHistoryLesson } from "./atomicHistoryChapters";

const scholar = (query: string) =>
  `https://scholar.google.com/scholar?q=${encodeURIComponent(query)}`;

export const FLOP_ATOMIC_MODELS: AtomicHistoryLesson[] = [
  {
    id: 101,
    title: "Kelvin's vortex atom",
    scientists: "Lord Kelvin (William Thomson)",
    year: "1867",
    model: "Vortex rings in a perfect fluid",
    scene: "vortex",
    idea:
      "Kelvin imagined atoms as stable knots or rings of motion in an ideal fluid. Different knots might correspond to different chemical elements.",
    evidence:
      "This was a mathematical analogy inspired by fluid mechanics, not a model established by direct measurements of atoms.",
    upgrade:
      "It encouraged scientists to look for a physical explanation of matter and explored how stable patterns might persist.",
    limitation:
      "No experiment connected particular vortex knots to measured atomic spectra or chemical properties. The proposal did not produce a testable, successful classification of elements.",
    formula: {
      name: "Fluid circulation",
      equation: "Γ = ∮ v · dl",
      steps: [
        "Choose a closed path through the fluid.",
        "At each small segment dl, take the component of fluid velocity v along the path.",
        "Add those components around the loop to get circulation Γ; this describes fluid motion, not an observed atomic property.",
      ],
    },
    sources: [
      {
        title: "On Vortex Atoms",
        year: "1867",
        journal: "Proceedings of the Royal Society of Edinburgh",
        href: scholar('"On Vortex Atoms" William Thomson 1867'),
      },
    ],
  },
  {
    id: 102,
    title: "Thomson's plum pudding",
    scientists: "J. J. Thomson",
    year: "1904; superseded after 1911",
    model: "Electrons embedded in spread-out positive charge",
    scene: "plum-pudding",
    idea:
      "Thomson placed negative electrons inside a diffuse sphere of positive charge so that the atom as a whole would be neutral.",
    evidence:
      "The discovery of electrons showed that atoms had internal structure, but it did not establish the proposed positive sphere.",
    upgrade:
      "It was an early attempt to explain how electrons could be part of a stable, neutral atom.",
    limitation:
      "The diffuse positive charge could not account for the rare, very large deflections in Rutherford's gold-foil experiment. Concentrating the positive charge in a nucleus explained those events.",
    formula: {
      name: "Why a diffuse atom struggles with large deflections",
      equation: "dσ/dΩ ∝ csc⁴(θ/2) for a concentrated Coulomb charge",
      steps: [
        "A fast alpha particle is much heavier than an electron, so an electron alone cannot reverse it in one ordinary collision.",
        "A spread-out positive charge gives many weak nudges rather than one strong, close encounter.",
        "Rutherford observed a small number of large-angle events, which are naturally explained by a compact, highly charged nucleus.",
      ],
    },
    sources: [
      {
        title: "On the Structure of the Atom",
        year: "1904",
        journal: "Philosophical Magazine",
        href: scholar('"On the Structure of the Atom" Thomson 1904 Philosophical Magazine'),
      },
    ],
  },
  {
    id: 103,
    title: "Nagaoka's Saturnian atom",
    scientists: "Hantaro Nagaoka",
    year: "1904",
    model: "Electrons in rings around a massive center",
    scene: "saturnian",
    idea:
      "Nagaoka pictured a large positive center surrounded by rings of electrons, loosely resembling Saturn and its rings.",
    evidence:
      "It was a theoretical model, not a confirmed account of atomic structure. Nagaoka recognized that ring stability was an important question.",
    upgrade:
      "It anticipated a compact positive center and explored how electron arrangements might produce spectral patterns.",
    limitation:
      "Classical charged particles moving on curved paths radiate energy. Without a quantum rule to prevent energy loss, the ring arrangement is not a stable atomic model.",
    formula: {
      name: "Classical radiation from an accelerating charge",
      equation: "P = e²a² / (6π ε₀ c³)",
      steps: [
        "An electron moving in a circle continually accelerates toward the center.",
        "Classical electrodynamics says an accelerating charge radiates power P.",
        "Losing energy changes the orbit, so a classical ring cannot remain unchanged indefinitely.",
      ],
    },
    sources: [
      {
        title: "Kinetics of a System of Particles Illustrating the Line and the Band Spectrum and the Phenomena of Radioactivity",
        year: "1904",
        journal: "Philosophical Magazine",
        href: "https://doi.org/10.1080/14786440409463141",
      },
    ],
  },
  {
    id: 104,
    title: "The cubical atom",
    scientists: "Gilbert N. Lewis; later developed by Irving Langmuir",
    year: "1916 / 1919",
    model: "Electrons arranged at cube corners",
    scene: "cube",
    idea:
      "Lewis represented valence electrons as points at the corners of a cube. Shared pairs between atoms were used to explain chemical bonds.",
    evidence:
      "The picture helped chemists reason about electron pairs and bonding, but it was a simplified chemical diagram rather than a complete physical model of the atom.",
    upgrade:
      "It made shared electron pairs and the octet idea easy to visualize in introductory chemistry.",
    limitation:
      "Electrons are not fixed at cube corners. The model cannot reproduce atomic spectra or the orbital shapes and measured behavior described by quantum mechanics.",
    formula: {
      name: "Electrostatic energy depends on separation",
      equation: "U = Σ k q_i q_j / r_ij",
      steps: [
        "For each pair of charges, calculate the Coulomb energy k q_i q_j/r_ij.",
        "Add the pair energies to estimate the arrangement's total electrostatic energy.",
        "A static cube alone does not determine the allowed quantum states or explain the observed spectral lines.",
      ],
    },
    sources: [
      {
        title: "The Atom and the Molecule",
        year: "1916",
        journal: "Journal of the American Chemical Society",
        href: scholar('"The Atom and the Molecule" Gilbert N. Lewis 1916'),
      },
    ],
  },
  {
    id: 105,
    title: "Electrons proposed inside the nucleus",
    scientists: "Early nuclear models before the neutron was discovered",
    year: "Before 1932",
    model: "Proton-electron nucleus hypothesis",
    scene: "nuclear-electron",
    idea:
      "Before the neutron was known, some models tried to account for nuclear charge and mass by placing electrons alongside protons inside the nucleus.",
    evidence:
      "The hypothesis was motivated by measured nuclear masses and charges, but it did not provide a successful account of nuclear behavior.",
    upgrade:
      "It was an attempt to reconcile the known proton with the neutral mass that seemed to be present in nuclei.",
    limitation:
      "Confining an electron to a nuclear-size region implies a very large momentum spread by the uncertainty principle. Chadwick's neutron discovery provided a neutral nuclear constituent without this problem.",
    formula: {
      name: "Uncertainty estimate for a confined electron",
      equation: "Δp ≥ ħ/(2Δx);   if Δx ≈ 1 fm, then Δp c is on the order of 100 MeV",
      steps: [
        "A nucleus is only about a femtometre across, so an electron confined there has a very small position uncertainty Δx.",
        "The uncertainty relation requires a large momentum uncertainty: Δp ≥ ħ/(2Δx).",
        "That implies an energy scale far above the typical energies of nuclear beta electrons; neutrons explain nuclear mass without putting electrons in the nucleus.",
      ],
    },
    sources: [
      {
        title: "Possible Existence of a Neutron",
        year: "1932",
        journal: "Nature",
        href: "https://doi.org/10.1038/129312a0",
        note: "Chadwick's paper established the neutron as a neutral nuclear particle.",
      },
      {
        title: "Über den anschaulichen Inhalt der quantentheoretischen Kinematik und Mechanik",
        year: "1927",
        journal: "Zeitschrift für Physik",
        href: scholar('"Über den anschaulichen Inhalt" Heisenberg 1927'),
        note: "Heisenberg's uncertainty relation provides the localization argument.",
      },
    ],
  },
  {
    id: 106,
    title: "The BKS radiation theory",
    scientists: "Niels Bohr, Hendrik Kramers, and John C. Slater",
    year: "1924; tested in 1925",
    model: "Statistical conservation theory",
    scene: "bks",
    idea:
      "The BKS proposal treated radiation as waves and suggested that energy and momentum might be conserved statistically across many events rather than in every individual emission or collision.",
    evidence:
      "Bothe and Geiger measured coincident recoil and radiation events. Compton and Simon also tested individual scattering events; the results supported event-by-event conservation.",
    upgrade:
      "It was a serious attempt to reconcile wave descriptions of light with the puzzling energy transfers seen in quantum experiments.",
    limitation:
      "Coincidence measurements showed correlations expected when energy and momentum are conserved in individual events, contradicting the proposal's statistical-only conservation.",
    formula: {
      name: "Compton wavelength shift",
      equation: "λ′ - λ = h/(m_e c) (1 - cos θ)",
      steps: [
        "Treat the photon and electron as an initial two-particle system and conserve total energy and momentum.",
        "The scattered photon leaves at angle θ; the electron recoils with the remaining momentum.",
        "Solving those conservation equations gives the wavelength change above, which can be tested for each scattering event.",
      ],
    },
    sources: [
      {
        title: "The Quantum Theory of Radiation",
        year: "1924",
        journal: "Philosophical Magazine",
        href: "https://doi.org/10.1080/14786442408565262",
      },
    ],
  },
];
