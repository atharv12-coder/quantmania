export type AtomicHistorySceneKind =
  | "solid-sphere"
  | "plum-pudding"
  | "energy-quanta"
  | "photoelectric"
  | "gold-foil"
  | "xray"
  | "bohr"
  | "sommerfeld"
  | "nucleons"
  | "matter-wave"
  | "pauli"
  | "hund"
  | "quantum-cloud"
  | "dirac"
  | "qed"
  | "quarks"
  | "vortex"
  | "saturnian"
  | "cube"
  | "nuclear-electron"
  | "bks";

export interface AtomicHistoryLesson {
  id: number;
  title: string;
  scientists: string;
  year: string;
  model: string;
  scene: AtomicHistorySceneKind;
  idea: string;
  evidence: string;
  upgrade: string;
  limitation: string;
  formula: {
    name: string;
    equation: string;
    steps: string[];
  };
  sources: {
    title: string;
    year: string;
    journal: string;
    href: string;
    note?: string;
  }[];
}

const scholar = (query: string) =>
  `https://scholar.google.com/scholar?q=${encodeURIComponent(query)}`;

export const ATOMIC_HISTORY_CHAPTERS: AtomicHistoryLesson[] = [
  {
    id: 1,
    title: "The first atom ideas",
    scientists: "Democritus, Kanada, and John Dalton",
    year: "Ancient ideas; Dalton, 1808",
    model: "Tiny solid particles",
    scene: "solid-sphere",
    idea:
      "Democritus and Kanada described matter as being made of tiny pieces. Dalton turned this idea into a scientific model: each element has its own kind of atom, and compounds form when atoms join in simple whole-number ratios.",
    evidence:
      "Dalton compared measured masses in chemical reactions and found simple ratios. The ancient atom ideas were philosophical; no experiment or original research paper from Democritus or Kanada survives.",
    upgrade:
      "It gave chemistry a useful way to explain why a substance has a fixed composition and why reactions conserve atoms.",
    limitation:
      "Atoms are not indivisible solid balls. Later experiments found electrons and a tiny nucleus, and modern quantum theory describes probability rather than hard surfaces.",
    formula: {
      name: "Finding an atom ratio from measured masses",
      equation: "atom count ratio = (mass of A / relative atomic mass of A) : (mass of B / relative atomic mass of B)",
      steps: [
        "Measure how many grams of each element are in the compound.",
        "Divide each mass by that element's relative atomic mass to estimate its amount in moles.",
        "Divide both amounts by the smaller one, then round only when the evidence supports a simple whole-number ratio.",
      ],
    },
    sources: [
      {
        title: "A New System of Chemical Philosophy, Volume I",
        year: "1808",
        journal: "Book; no surviving original paper for the ancient atomists",
        href: "https://archive.org/search?query=title%3A%22A%20New%20System%20of%20Chemical%20Philosophy%22",
        note: "The link searches digitized library copies of Dalton's book.",
      },
    ],
  },
  {
    id: 2,
    title: "Electrons inside the atom",
    scientists: "J. J. Thomson",
    year: "1897 / 1904",
    model: "Plum pudding model",
    scene: "plum-pudding",
    idea:
      "Cathode-ray experiments showed that atoms contain very light, negatively charged particles: electrons. Thomson's 1904 picture placed electrons inside a spread-out positive charge, like fruit in a pudding.",
    evidence:
      "In cathode-ray tubes, the beam bent in electric and magnetic fields. The same charge-to-mass behavior appeared with different gases and electrodes, showing that electrons are parts of atoms.",
    upgrade:
      "The atom now had internal parts and a way to account for its overall electrical neutrality.",
    limitation:
      "The positive charge was spread through the whole atom. The large-angle alpha-particle deflections found by Rutherford required positive charge to be concentrated in a small nucleus.",
    formula: {
      name: "Charge balance in a neutral atom",
      equation: "Q_total = Q_positive - N_e e = 0",
      steps: [
        "Let Q_positive be the total positive charge and e the size of one electron's charge.",
        "N_e electrons contribute a total charge of -N_e e.",
        "For a neutral atom, the positive and negative charges cancel: N_e = Q_positive / e.",
      ],
    },
    sources: [
      {
        title: "On the Structure of the Atom",
        year: "1904",
        journal: "Philosophical Magazine",
        href: scholar('"On the Structure of the Atom" Thomson 1904 Philosophical Magazine'),
        note: "Scholarly search for the original article and available scans.",
      },
    ],
  },
  {
    id: 3,
    title: "Energy comes in packets",
    scientists: "Max Planck",
    year: "1900 (published 1901)",
    model: "Energy quanta",
    scene: "energy-quanta",
    idea:
      "Planck proposed that matter exchanges energy in specific packets rather than in any arbitrary amount. The size of one packet depends on the light frequency.",
    evidence:
      "His equation matched the observed spectrum of hot objects, including the way the brightness changes with wavelength.",
    upgrade:
      "Quantization explained the blackbody spectrum where classical physics failed and introduced the constant h.",
    limitation:
      "Planck's original idea described energy exchange in a particular calculation. It did not yet give a complete picture of photons or the modern atom.",
    formula: {
      name: "Energy of one quantum",
      equation: "E = hν",
      steps: [
        "ν is the frequency of the radiation and h is Planck's constant.",
        "One oscillator changes energy in whole-number steps: E_n = n hν, where n = 0, 1, 2, …",
        "The gap between neighboring steps is E_(n+1) - E_n = hν.",
      ],
    },
    sources: [
      {
        title: "Zur Theorie des Gesetzes der Energieverteilung im Normalspectrum",
        year: "1900 / 1901",
        journal: "Annalen der Physik",
        href: scholar('"Zur Theorie des Gesetzes der Energieverteilung im Normalspectrum" Planck'),
        note: "Presented in 1900 and published in the 1901 journal volume.",
      },
    ],
  },
  {
    id: 4,
    title: "Light can act like particles",
    scientists: "Albert Einstein",
    year: "1905",
    model: "Photoelectric effect and photons",
    scene: "photoelectric",
    idea:
      "Einstein suggested that light transfers energy in photon-sized packets. A single photon gives its energy to one electron in a metal.",
    evidence:
      "In the photoelectric effect, changing light frequency changes the fastest emitted electrons' energy. Increasing brightness mostly changes how many electrons are emitted.",
    upgrade:
      "It explained the frequency threshold and the immediate release of electrons, which a continuous-wave picture could not explain.",
    limitation:
      "Light also shows wave behavior. Quantum theory must account for both wave-like propagation and particle-like energy transfers.",
    formula: {
      name: "Photoelectric energy balance",
      equation: "K_max = hν - φ   and   eV_stop = K_max",
      steps: [
        "A photon brings energy hν to the metal.",
        "The electron uses φ of that energy to escape the surface.",
        "The remainder is its maximum kinetic energy: K_max = hν - φ. A stopping voltage V_stop removes that energy, so eV_stop = K_max.",
      ],
    },
    sources: [
      {
        title: "On a Heuristic Point of View Concerning the Production and Transformation of Light",
        year: "1905",
        journal: "Annalen der Physik",
        href: "https://doi.org/10.1002/andp.19053220607",
      },
    ],
  },
  {
    id: 5,
    title: "A tiny, dense nucleus",
    scientists: "Ernest Rutherford, Hans Geiger, and Ernest Marsden",
    year: "1911",
    model: "Nuclear atom",
    scene: "gold-foil",
    idea:
      "Most of an atom is empty space, with nearly all positive charge and mass packed into a tiny nucleus. Electrons occupy the much larger region around it.",
    evidence:
      "The gold-foil experiment sent alpha particles toward thin foil. Most passed through, but a small number turned through large angles or bounced back.",
    upgrade:
      "It replaced spread-out positive charge with a compact nucleus and explained rare, strong deflections.",
    limitation:
      "A classical electron orbiting a nucleus should radiate energy and spiral inward. The model also could not explain the sharp line spectra of atoms.",
    formula: {
      name: "Rutherford scattering pattern",
      equation: "dσ/dΩ = (Z z e² / (16π ε₀ E))² csc⁴(θ/2)",
      steps: [
        "The alpha particle (charge z e) is deflected by the nucleus (charge Z e) through Coulomb repulsion.",
        "For a fixed particle energy E, a closer pass gives a larger scattering angle θ.",
        "The inverse-square force predicts a csc⁴(θ/2) pattern: large-angle events are rare but possible when the charge is concentrated.",
      ],
    },
    sources: [
      {
        title: "The Scattering of α and β Particles by Matter and the Structure of the Atom",
        year: "1911",
        journal: "Philosophical Magazine",
        href: "https://doi.org/10.1080/14786440508637080",
      },
    ],
  },
  {
    id: 6,
    title: "Atomic number identifies the element",
    scientists: "Henry Moseley",
    year: "1913",
    model: "Atomic number and X-ray spectra",
    scene: "xray",
    idea:
      "Moseley showed that the positive charge of the nucleus, counted by atomic number Z, is the quantity that orders the elements—not atomic mass alone.",
    evidence:
      "He measured characteristic X-ray frequencies from different elements and found a regular sequence as the elements' atomic numbers increased.",
    upgrade:
      "It gave the periodic table a physical basis and helped identify missing elements.",
    limitation:
      "The relation describes characteristic X-ray lines; it does not by itself explain how electrons are arranged or why chemical properties repeat.",
    formula: {
      name: "Moseley's relation",
      equation: "√ν = A (Z - b)",
      steps: [
        "Measure a characteristic X-ray frequency ν for each element.",
        "Plot √ν against the element's place Z; the measurements lie close to a straight line.",
        "The slope A and offset b describe the line, while the integer Z labels the nuclear charge.",
      ],
    },
    sources: [
      {
        title: "The High-Frequency Spectra of the Elements",
        year: "1913",
        journal: "Philosophical Magazine",
        href: "https://doi.org/10.1080/14786441308635052",
      },
    ],
  },
  {
    id: 7,
    title: "Electrons occupy allowed energy levels",
    scientists: "Niels Bohr",
    year: "1913",
    model: "Quantized shell model",
    scene: "bohr",
    idea:
      "Bohr kept the nucleus but allowed electrons in hydrogen to occupy only certain stable energy levels. Light is emitted or absorbed when an electron changes levels.",
    evidence:
      "The model reproduced the main wavelengths in hydrogen's line spectrum and predicted its ionization energy.",
    upgrade:
      "It connected a nuclear atom to discrete spectral lines using a simple set of rules.",
    limitation:
      "Bohr's circular paths work best for hydrogen-like atoms. They do not accurately describe multi-electron atoms or modern orbital shapes.",
    formula: {
      name: "Hydrogen energy levels",
      equation: "E_n = -13.6 eV / n²",
      steps: [
        "The electron's attraction to the proton supplies the centripetal force: m v²/r = k e²/r².",
        "Bohr allowed angular momentum only in steps: m v r = n ħ.",
        "Combining these relations gives discrete radii and energies; for hydrogen, E_n = -13.6/n² electron-volts.",
      ],
    },
    sources: [
      {
        title: "On the Constitution of Atoms and Molecules",
        year: "1913",
        journal: "Philosophical Magazine",
        href: scholar('"On the Constitution of Atoms and Molecules" Bohr 1913'),
      },
    ],
  },
  {
    id: 8,
    title: "Elliptical orbits and fine structure",
    scientists: "Arnold Sommerfeld",
    year: "1916",
    model: "Sommerfeld extension",
    scene: "sommerfeld",
    idea:
      "Sommerfeld extended Bohr's picture with elliptical electron paths and relativistic corrections. He introduced additional quantum numbers to describe more possible motions.",
    evidence:
      "The extension helped explain small splittings in hydrogen spectral lines that the simplest Bohr model missed.",
    upgrade:
      "It improved predictions for hydrogen's fine structure and expanded the old orbit model.",
    limitation:
      "It remained a collection of classical paths with quantization rules. Wave mechanics later replaced these paths with quantum states.",
    formula: {
      name: "Quantized orbital actions",
      equation: "∮ p_r dr = n_r h,     L = l ħ",
      steps: [
        "For a repeating orbit, Sommerfeld quantized the radial action ∮p_r dr in whole multiples of h.",
        "The angular momentum L was also restricted to discrete values lħ.",
        "Relativistic corrections then shift some energies slightly, creating fine-structure splittings.",
      ],
    },
    sources: [
      {
        title: "Zur Quantentheorie der Spektrallinien",
        year: "1916",
        journal: "Annalen der Physik",
        href: "https://doi.org/10.1002/andp.19163561702",
      },
    ],
  },
  {
    id: 9,
    title: "Protons and neutrons complete the nucleus",
    scientists: "Ernest Rutherford and James Chadwick",
    year: "1919 / 1932",
    model: "Proton-neutron nucleus",
    scene: "nucleons",
    idea:
      "Rutherford identified the hydrogen nucleus as a positive particle released in nuclear reactions. Chadwick later showed that nuclei also contain neutral particles, the neutrons.",
    evidence:
      "Rutherford observed hydrogen nuclei after alpha particles struck nitrogen. Chadwick used penetrating radiation from beryllium to knock protons out of paraffin and inferred a neutral particle with similar mass to a proton.",
    upgrade:
      "The proton-neutron picture explains nuclear mass and isotopes: atoms of one element can have different neutron counts.",
    limitation:
      "Protons and neutrons are not fundamental particles; experiments at higher energies revealed quarks and gluons inside them.",
    formula: {
      name: "Counting particles in a nucleus",
      equation: "A = Z + N",
      steps: [
        "Z is the number of protons and sets the element's atomic number.",
        "N is the number of neutrons.",
        "The mass number A counts both kinds of nucleon: A = Z + N. Isotopes share Z but have different N.",
      ],
    },
    sources: [
      {
        title: "Collision of α Particles with Light Atoms",
        year: "1919",
        journal: "Philosophical Magazine",
        href: scholar('"Collision of alpha particles with light atoms" Rutherford 1919'),
      },
      {
        title: "Possible Existence of a Neutron",
        year: "1932",
        journal: "Nature",
        href: "https://doi.org/10.1038/129312a0",
      },
    ],
  },
  {
    id: 10,
    title: "Particles behave like waves",
    scientists: "Louis de Broglie",
    year: "1924",
    model: "Matter waves",
    scene: "matter-wave",
    idea:
      "De Broglie proposed that moving particles have a wavelength. For an electron, the wave can form stable patterns around a nucleus.",
    evidence:
      "Later electron-diffraction experiments showed interference patterns, confirming that electrons can behave like waves.",
    upgrade:
      "It connected Bohr's allowed orbits to standing waves and prepared the way for wave mechanics.",
    limitation:
      "A matter wave is not a tiny water-like ripple in space; its modern meaning is encoded in a probability amplitude.",
    formula: {
      name: "De Broglie wavelength",
      equation: "λ = h/p",
      steps: [
        "A particle with momentum p has wavelength λ = h/p.",
        "For a circular standing wave, the circumference must fit a whole number of wavelengths: 2πr = nλ.",
        "Using p = mv gives mvr = nħ, the same angular-momentum rule used in Bohr's model.",
      ],
    },
    sources: [
      {
        title: "Recherches sur la théorie des quanta",
        year: "1924",
        journal: "Doctoral thesis",
        href: scholar('"Recherches sur la théorie des quanta" de Broglie 1924'),
      },
    ],
  },
  {
    id: 11,
    title: "No two electrons share the same state",
    scientists: "Wolfgang Pauli",
    year: "1925",
    model: "Pauli exclusion principle",
    scene: "pauli",
    idea:
      "Pauli's rule says that no two electrons in one atom can have the same complete set of quantum numbers. Each orbital can hold at most two electrons with opposite spins.",
    evidence:
      "The rule organizes the observed electron configurations and explains much of the repeating structure of the periodic table.",
    upgrade:
      "It explained why electrons fill distinct states instead of collapsing into the lowest-energy state together.",
    limitation:
      "The exclusion principle is a rule of quantum states, not a little force that pushes electrons apart.",
    formula: {
      name: "Capacity of a subshell",
      equation: "maximum electrons = 2(2l + 1)",
      steps: [
        "For a chosen angular-momentum number l, the magnetic number m_l has 2l + 1 allowed values.",
        "Each orbital can hold two spin states: +1/2 and -1/2.",
        "Multiplying gives 2(2l + 1) electrons in the full subshell.",
      ],
    },
    sources: [
      {
        title: "Über den Zusammenhang des Abschlusses der Elektronengruppen im Atom mit der Komplexstruktur der Spektren",
        year: "1925",
        journal: "Zeitschrift für Physik",
        href: scholar('"Über den Zusammenhang des Abschlusses der Elektronengruppen im Atom" Pauli 1925'),
      },
    ],
  },
  {
    id: 12,
    title: "Electrons fill orbitals in an organized way",
    scientists: "Friedrich Hund",
    year: "1927",
    model: "Hund's rule and Aufbau filling",
    scene: "hund",
    idea:
      "Electrons fill lower-energy orbitals first. When orbitals have the same energy, Hund's rule says electrons occupy them one at a time with parallel spins before pairing.",
    evidence:
      "This pattern helps account for measured atomic spectra and the magnetic behavior of atoms with unpaired electrons.",
    upgrade:
      "It gives students a practical method for writing many ground-state electron configurations.",
    limitation:
      "The simple filling order has exceptions when orbital energies are very close, especially in transition elements.",
    formula: {
      name: "The n + l filling guide",
      equation: "lower (n + l) fills first; if tied, lower n fills first",
      steps: [
        "For each subshell, add its principal number n and angular number l.",
        "Compare the sums: the smaller n + l is usually lower in energy.",
        "If two sums tie, the subshell with smaller n is usually filled first; then apply Hund's one-per-orbital rule.",
      ],
    },
    sources: [
      {
        title: "Linienspektren und periodisches System der Elemente",
        year: "1927",
        journal: "Zeitschrift für Physik",
        href: scholar('"Linienspektren und periodisches System der Elemente" Hund 1927'),
      },
    ],
  },
  {
    id: 13,
    title: "The quantum-mechanical atom",
    scientists: "Erwin Schrödinger, Werner Heisenberg, and Max Born",
    year: "1925–1927",
    model: "Quantum wave and probability model",
    scene: "quantum-cloud",
    idea:
      "Quantum mechanics describes an electron with a wavefunction ψ. The wavefunction lets us calculate probabilities for where a measurement may find the electron; it is not a miniature orbit.",
    evidence:
      "Wave mechanics and matrix mechanics predicted atomic spectra. Born's probability interpretation and Heisenberg's uncertainty relation explain why exact classical paths are not available.",
    upgrade:
      "It works for atoms beyond hydrogen and describes orbitals, measurement probabilities, and chemical bonding.",
    limitation:
      "The equations can be difficult to solve exactly. Many-electron atoms need approximations, and a probability map is not a literal photograph of an electron.",
    formula: {
      name: "Schrödinger equation and probability",
      equation: "[-(ħ²/2m)∇² + V]ψ = Eψ,     probability density = |ψ|²",
      steps: [
        "The bracketed operator contains kinetic energy and the atom's potential energy V.",
        "Solving the equation gives allowed energies E and wavefunctions ψ.",
        "Born's rule says |ψ|² gives the probability density; integrate it over a region to find the chance of detecting the electron there.",
      ],
    },
    sources: [
      {
        title: "An Undulatory Theory of the Mechanics of Atoms and Molecules",
        year: "1926",
        journal: "Physical Review",
        href: "https://doi.org/10.1103/PhysRev.28.1049",
      },
      {
        title: "Über den anschaulichen Inhalt der quantentheoretischen Kinematik und Mechanik",
        year: "1927",
        journal: "Zeitschrift für Physik",
        href: scholar('"Über den anschaulichen Inhalt" Heisenberg 1927'),
      },
    ],
  },
  {
    id: 14,
    title: "Relativistic electrons and antimatter",
    scientists: "Paul Dirac",
    year: "1928",
    model: "Dirac equation",
    scene: "dirac",
    idea:
      "Dirac combined quantum mechanics with special relativity for the electron. His equation naturally includes electron spin and led to the prediction of a positively charged electron, the positron.",
    evidence:
      "The positron was discovered in cosmic-ray tracks in 1932, matching Dirac's prediction of an antimatter partner.",
    upgrade:
      "The theory explained electron spin from the equation rather than adding it by hand and connected particles with antimatter.",
    limitation:
      "A one-particle equation is not enough for particles to be created or destroyed; quantum field theory is needed for those processes.",
    formula: {
      name: "Relativistic energy and Dirac's linear equation",
      equation: "E² = p²c² + m²c⁴;     (iħγ^μ∂_μ - mc)ψ = 0",
      steps: [
        "Special relativity relates energy, momentum, and rest mass by E² = p²c² + m²c⁴.",
        "Quantum theory replaces E and p with energy and momentum operators.",
        "Dirac sought an equation first-order in time and space; its spinor solutions include electron spin and positive/negative energy branches.",
      ],
    },
    sources: [
      {
        title: "The Quantum Theory of the Electron",
        year: "1928",
        journal: "Proceedings of the Royal Society A",
        href: scholar('"The Quantum Theory of the Electron" Dirac 1928'),
      },
    ],
  },
  {
    id: 15,
    title: "Quantum electrodynamics",
    scientists: "Richard Feynman, Julian Schwinger, and Sin-Itiro Tomonaga",
    year: "1948–1949",
    model: "QED: quantum theory of light and charged matter",
    scene: "qed",
    idea:
      "Quantum electrodynamics (QED) describes how charged particles interact by emitting and absorbing photons. Feynman diagrams are a bookkeeping tool for calculating the possible interaction amplitudes.",
    evidence:
      "QED calculations accurately predict measurable quantities such as electron magnetic behavior and the Lamb shift.",
    upgrade:
      "It joined quantum mechanics, special relativity, and electromagnetism in one tested framework.",
    limitation:
      "The calculations require careful approximations and renormalization; a diagram is a calculation aid, not a literal track of what a photon does.",
    formula: {
      name: "Adding quantum amplitudes",
      equation: "P = |M₀ + M₁ + M₂ + …|²",
      steps: [
        "M₀, M₁, and later terms represent contributions from different interaction histories.",
        "Quantum theory adds the amplitudes before calculating a probability.",
        "Squaring the magnitude gives P; higher-order terms usually become smaller as powers of the fine-structure constant α ≈ 1/137.",
      ],
    },
    sources: [
      {
        title: "Space-Time Approach to Quantum Electrodynamics",
        year: "1949",
        journal: "Physical Review",
        href: scholar('"Space-Time Approach to Quantum Electrodynamics" Feynman 1949'),
        note: "Representative QED paper; the framework was developed independently by Feynman, Schwinger, and Tomonaga.",
      },
    ],
  },
  {
    id: 16,
    title: "Quarks inside protons and neutrons",
    scientists: "Murray Gell-Mann and George Zweig",
    year: "1964",
    model: "Quark model",
    scene: "quarks",
    idea:
      "The quark model describes protons and neutrons as combinations of smaller particles called quarks. Up and down quarks carry fractional electric charges; gluons bind quarks through the strong interaction.",
    evidence:
      "Patterns in particle properties suggested groups of quarks. Later deep-inelastic scattering experiments supported the idea of point-like constituents inside protons.",
    upgrade:
      "It explains why many strongly interacting particles fit into families and gives the proton and neutron an internal structure.",
    limitation:
      "Quarks are not observed alone in ordinary experiments: the strong force confines them inside composite particles.",
    formula: {
      name: "Quark charges",
      equation: "proton = uud: 2/3 + 2/3 - 1/3 = +1;   neutron = udd: 2/3 - 1/3 - 1/3 = 0",
      steps: [
        "An up quark has charge +2e/3 and a down quark has charge -e/3.",
        "Add the charges of the proton's two up quarks and one down quark: +1e.",
        "For a neutron, one up and two down quarks add to zero charge.",
      ],
    },
    sources: [
      {
        title: "A Schematic Model of Baryons and Mesons",
        year: "1964",
        journal: "Physics Letters",
        href: scholar('"A Schematic Model of Baryons and Mesons" Gell-Mann 1964'),
      },
    ],
  },
];
