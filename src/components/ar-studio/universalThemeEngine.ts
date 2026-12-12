import type { PeriodicElement } from "../../data/periodicElements";
import type { ARStudioObject } from "./arStudioTypes";

export interface ARTheme {
  id: string;
  name: string;
  background: string;
  accent: string;
  glow: string;
  particleColor: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
}

export function getElementTheme(element: PeriodicElement): ARTheme {
  const category = element.category.toLowerCase();
  if (element.symbol === "Au") {
    return { id: "gold", name: "Gold metallic", background: "#241707", accent: "#facc15", glow: "#fde68a", particleColor: "#eab308", roughness: 0.18, metalness: 1, clearcoat: 0.8 };
  }
  if (element.symbol === "Ag") {
    return { id: "silver", name: "Silver metallic", background: "#111827", accent: "#e5e7eb", glow: "#ffffff", particleColor: "#cbd5e1", roughness: 0.12, metalness: 1, clearcoat: 0.85 };
  }
  if (element.symbol === "Cu") {
    return { id: "copper", name: "Copper metallic", background: "#29130d", accent: "#f97316", glow: "#fdba74", particleColor: "#ea580c", roughness: 0.22, metalness: 0.95, clearcoat: 0.75 };
  }
  if (element.symbol === "Fe") {
    return { id: "iron", name: "Iron metallic", background: "#17191c", accent: "#94a3b8", glow: "#cbd5e1", particleColor: "#64748b", roughness: 0.32, metalness: 0.9, clearcoat: 0.55 };
  }
  if (element.symbol === "C") {
    return { id: "carbon", name: "Carbon lattice", background: "#09090b", accent: "#334155", glow: "#94a3b8", particleColor: "#475569", roughness: 0.38, metalness: 0.72, clearcoat: 0.35 };
  }
  if (element.symbol === "Si") {
    return { id: "semiconductor", name: "Semiconductor", background: "#07151a", accent: "#22d3ee", glow: "#67e8f9", particleColor: "#06b6d4", roughness: 0.26, metalness: 0.65, clearcoat: 0.6 };
  }
  if (element.symbol === "H") {
    return { id: "hydrogen", name: "Hydrogen atomic", background: "#07131c", accent: "#38bdf8", glow: "#bae6fd", particleColor: "#7dd3fc", roughness: 0.2, metalness: 0.35, clearcoat: 0.65 };
  }
  if (element.symbol === "O") {
    return { id: "oxygen", name: "Oxygen atmosphere", background: "#071c20", accent: "#22d3ee", glow: "#a5f3fc", particleColor: "#67e8f9", roughness: 0.18, metalness: 0.3, clearcoat: 0.7 };
  }
  if (category.includes("noble")) {
    return { id: "noble-gas", name: "Noble gas", background: "#160d27", accent: "#c4b5fd", glow: "#ddd6fe", particleColor: "#a78bfa", roughness: 0.15, metalness: 0.2, clearcoat: 0.75 };
  }
  if (category.includes("halogen")) {
    return { id: "halogen", name: "Halogen", background: "#26121a", accent: "#fb7185", glow: "#fecdd3", particleColor: "#f43f5e", roughness: 0.22, metalness: 0.25, clearcoat: 0.65 };
  }
  if (category.includes("lanthanide") || category.includes("actinide")) {
    return { id: "rare-earth", name: "Rare-earth spectral", background: "#17112a", accent: "#a78bfa", glow: "#ddd6fe", particleColor: "#8b5cf6", roughness: 0.28, metalness: 0.7, clearcoat: 0.55 };
  }
  return { id: "element-neutral", name: `${element.name} neutral`, background: "#0b1220", accent: "#38bdf8", glow: "#bae6fd", particleColor: "#22d3ee", roughness: 0.32, metalness: 0.45, clearcoat: 0.5 };
}

export function getAssemblyTheme(objects: ARStudioObject[], elements: PeriodicElement[]): ARTheme {
  if (elements.length === 1) return getElementTheme(elements[0]);
  if (objects.some((item) => item.elementSymbol === "H") && objects.some((item) => item.elementSymbol === "O")) {
    return { id: "water", name: "Aqueous assembly", background: "#071a2b", accent: "#38bdf8", glow: "#bae6fd", particleColor: "#0ea5e9", roughness: 0.12, metalness: 0.15, clearcoat: 0.9 };
  }
  if (objects.some((item) => item.elementSymbol === "C") && objects.some((item) => item.elementSymbol === "Si")) {
    return { id: "carbon-silicon", name: "Carbon-silicon composite", background: "#08131a", accent: "#94a3b8", glow: "#67e8f9", particleColor: "#64748b", roughness: 0.28, metalness: 0.72, clearcoat: 0.5 };
  }
  if (elements.length === 0) {
    return { id: "custom", name: "Custom assembly", background: "#101827", accent: "#22d3ee", glow: "#67e8f9", particleColor: "#38bdf8", roughness: 0.35, metalness: 0.45, clearcoat: 0.45 };
  }
  return getElementTheme(elements[0]);
}
