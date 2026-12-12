import type { MolecularAtom, MolecularBond, MolecularPreset } from "./molecularTypes";

export interface MolecularDefinition {
  atoms: MolecularAtom[];
  bonds: MolecularBond[];
}

export function createMolecule(preset: MolecularPreset): MolecularDefinition {
  if (preset === "H2") {
    return {
      atoms: [
        { id: "h-1", symbol: "H", name: "Hydrogen", position: [-0.8, 0, 0] },
        { id: "h-2", symbol: "H", name: "Hydrogen", position: [0.8, 0, 0] },
      ],
      bonds: [{ from: "h-1", to: "h-2" }],
    };
  }

  if (preset === "O2") {
    return {
      atoms: [
        { id: "o-1", symbol: "O", name: "Oxygen", position: [-0.95, 0, 0] },
        { id: "o-2", symbol: "O", name: "Oxygen", position: [0.95, 0, 0] },
      ],
      bonds: [{ from: "o-1", to: "o-2" }],
    };
  }

  return {
    atoms: [
      { id: "o-1", symbol: "O", name: "Oxygen", position: [0, 0.15, 0] },
      { id: "h-1", symbol: "H", name: "Hydrogen", position: [-1.25, -0.75, 0] },
      { id: "h-2", symbol: "H", name: "Hydrogen", position: [1.25, -0.75, 0] },
    ],
    bonds: [
      { from: "o-1", to: "h-1" },
      { from: "o-1", to: "h-2" },
    ],
  };
}
