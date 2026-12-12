import type { PeriodicElement } from "../../data/periodicElements";
import type { ARStudioObject } from "./arStudioTypes";

export interface AssemblyInformation {
  title: string;
  formula: string | null;
  kind: "single-element" | "verified-compound" | "custom-assembly";
  description: string;
  components: string[];
  connectionCount: number;
}

const verifiedCompounds: Record<string, { name: string; formula: string; description: string }> = {
  "H2:O": { name: "Water", formula: "H2O", description: "A widely verified polar molecular compound consisting of two hydrogen atoms and one oxygen atom." },
  "H:O": { name: "Hydroxyl pair", formula: "HO", description: "A hydroxyl grouping shown as a custom structural visualization; it does not identify a complete isolated compound." },
  "C:O2": { name: "Carbon dioxide", formula: "CO2", description: "A widely verified linear molecule consisting of one carbon atom and two oxygen atoms." },
  "H3:N": { name: "Ammonia", formula: "NH3", description: "A widely verified trigonal-pyramidal compound consisting of nitrogen and hydrogen." },
  "H4:C": { name: "Methane", formula: "CH4", description: "A widely verified tetrahedral compound consisting of carbon and hydrogen." },
  "Cl:H": { name: "Hydrogen chloride", formula: "HCl", description: "A widely verified diatomic compound consisting of hydrogen and chlorine." },
  "Cl:Na": { name: "Sodium chloride", formula: "NaCl", description: "A widely verified ionic compound consisting of sodium and chloride." },
};

function symbolCounts(objects: ARStudioObject[]) {
  const counts = new Map<string, number>();
  objects.forEach((item) => {
    if (item.elementSymbol) counts.set(item.elementSymbol, (counts.get(item.elementSymbol) ?? 0) + 1);
  });
  return counts;
}

export function getAssemblyInformation(
  objects: ARStudioObject[],
  elements: PeriodicElement[],
): AssemblyInformation {
  const components = objects.map((item) => item.label ?? item.elementSymbol ?? item.name);
  const connectionCount = objects.reduce((sum, item) => sum + item.connectionIds.length, 0) / 2;
  if (objects.length === 1 && objects[0].elementSymbol) {
    const element = elements.find((item) => item.symbol === objects[0].elementSymbol);
    return {
      title: objects[0].name,
      formula: objects[0].elementSymbol,
      kind: "single-element",
      description: element
        ? `${element.name} is element ${element.atomicNumber}, category ${element.category}, with atomic mass ${element.atomicMass}.`
        : "Periodic element information unavailable.",
      components,
      connectionCount,
    };
  }

  const counts = symbolCounts(objects);
  const key = [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([symbol, count]) => `${symbol}${count > 1 ? count : ""}`)
    .join(":");
  const compound = verifiedCompounds[key];
  if (compound) {
    return {
      title: compound.name,
      formula: compound.formula,
      kind: "verified-compound",
      description: compound.description,
      components,
      connectionCount,
    };
  }
  return {
    title: "Custom Assembly",
    formula: null,
    kind: "custom-assembly",
    description: "Creative assembly. Arbitrary connections are visual or mechanical unless supported by verified chemistry data.",
    components,
    connectionCount,
  };
}
