export type MolecularPreset = "H2" | "O2" | "H2O";

export interface MolecularAtom {
  id: string;
  symbol: "H" | "O";
  name: "Hydrogen" | "Oxygen";
  position: [number, number, number];
}

export interface MolecularBond {
  from: string;
  to: string;
}

export interface HandPosition {
  x: number;
  y: number;
  z: number;
}
