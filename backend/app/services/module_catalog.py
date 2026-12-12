"""Catalog of the QuantumLearn AI (SIH26140) modules."""

from app.schemas.module import LearningModule

PROPOSED_MODULES: tuple[LearningModule, ...] = (
    LearningModule(
        id="quantum-foundations",
        order=1,
        title="Quantum Foundations & Qubits",
        short_title="Foundations",
        category="Core Theory",
        status="planned",
        target_phase="Phase 2",
        summary="Interactive introduction to qubits, superposition, Dirac notation, and measurement postulates.",
        planned_capabilities=[
            "Dirac ket/bra notation explorer",
            "Probability amplitude intuition checks",
            "Single- and multi-qubit basis state walkthroughs",
        ],
    ),
    LearningModule(
        id="circuit-lab",
        order=2,
        title="Quantum Gates & Circuit Lab",
        short_title="Circuit Lab",
        category="Simulation",
        status="planned",
        target_phase="Phase 2",
        summary="Visual quantum circuit composer backed by Qiskit for gate-by-gate execution.",
        planned_capabilities=[
            "Drag-and-drop single & multi-qubit gates",
            "OpenQASM export and Qiskit circuit compilation",
            "Shot-based measurement sampling via Qiskit Aer",
        ],
    ),
    LearningModule(
        id="bloch-state-visualizer",
        order=3,
        title="Bloch Sphere & State Visualizer",
        short_title="State Visualizer",
        category="Simulation",
        status="planned",
        target_phase="Phase 3",
        summary="Real-time Plotly.js 3D Bloch sphere, phase-wheel, and density matrix visualizations.",
        planned_capabilities=[
            "3D Bloch vector trajectory across gate steps",
            "Complex amplitude & phase bar charts",
            "Entanglement & reduced density diagnostics",
        ],
    ),
    LearningModule(
        id="quantum-algorithms",
        order=4,
        title="Core Quantum Algorithms",
        short_title="Algorithms",
        category="Core Theory",
        status="planned",
        target_phase="Phase 3",
        summary="Step-by-step guided simulations for Deutsch-Jozsa, Grover's Search, QFT, and Shor's subroutines.",
        planned_capabilities=[
            "Oracle construction & interference trace",
            "Grover iteration amplitude amplification plots",
            "Quantum Fourier Transform circuit decomposition",
        ],
    ),
    LearningModule(
        id="noise-error-lab",
        order=5,
        title="Noise & Error Mitigation Lab",
        short_title="Noise & Errors",
        category="Simulation",
        status="planned",
        target_phase="Phase 4",
        summary="Explore decoherence, depolarizing noise models, and basic quantum error correction codes.",
        planned_capabilities=[
            "Ideal vs. noisy Qiskit Aer backend comparison",
            "Bit-flip and phase-flip syndrome experiments",
            "Fidelity degradation curves with Plotly.js",
        ],
    ),
    LearningModule(
        id="ai-quantum-tutor",
        order=6,
        title="AI Quantum Tutor",
        short_title="AI Tutor",
        category="AI & Assessment",
        status="active",
        target_phase="Phase 1",
        summary="Ask a configured Gemini tutor questions and receive explanations about quantum science.",
        planned_capabilities=[
            "Gemini-powered quantum concept explanations",
            "Conversational follow-up questions",
            "Secure backend API key handling",
        ],
    ),
    LearningModule(
        id="challenges-quizzes",
        order=7,
        title="Interactive Challenges & Quizzes",
        short_title="Challenges",
        category="AI & Assessment",
        status="planned",
        target_phase="Phase 5",
        summary="Hands-on circuit synthesis puzzles and conceptual checkpoints verified against Qiskit statevectors.",
        planned_capabilities=[
            "Automated unitary/statevector equivalence grading",
            "Difficulty-tiered quantum gate puzzles",
            "Instant diagnostic feedback",
        ],
    ),
    LearningModule(
        id="experiment-analytics",
        order=8,
        title="Experiment History & Analytics",
        short_title="Analytics",
        category="Analytics",
        status="planned",
        target_phase="Phase 6",
        summary="Persistent experiment runs, gate depth metrics, and simulation comparison stored in PostgreSQL.",
        planned_capabilities=[
            "Saved simulation snapshots and parameters",
            "Circuit depth and CNOT count benchmarking",
            "CSV/JSON experiment export",
        ],
    ),
    LearningModule(
        id="curriculum-progress",
        order=9,
        title="Curriculum & Learning Progress",
        short_title="Curriculum",
        category="Analytics",
        status="planned",
        target_phase="Phase 6",
        summary="Structured learning pathways, milestone tracking, and mastery telemetry across all topics.",
        planned_capabilities=[
            "Guided beginner-to-advanced study tracks",
            "Per-topic mastery indicators",
            "Recommended next module routing",
        ],
    ),
    LearningModule(
        id="molecular-lab",
        order=10,
        title="Molecular Interaction Lab",
        short_title="Molecular Lab",
        category="Simulation",
        status="active",
        target_phase="Phase 1",
        summary="Interactive H₂, O₂, and H₂O molecular models with local hand-tracking gestures.",
        planned_capabilities=[
            "Three-dimensional atom and bond manipulation",
            "Local camera hand tracking and pinch gestures",
            "Periodic-table element selection",
        ],
    ),
)


def list_modules() -> list[LearningModule]:
    """Return all registered modules in display order."""
    return list(PROPOSED_MODULES)


def get_module_by_id(module_id: str) -> LearningModule | None:
    """Look up a single module by its URL-safe slug identifier."""
    for module in PROPOSED_MODULES:
        if module.id == module_id:
            return module
    return None
