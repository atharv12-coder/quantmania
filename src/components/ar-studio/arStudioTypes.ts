export type ARObjectType =
  | "atom"
  | "sphere"
  | "cube"
  | "cylinder"
  | "cone"
  | "torus"
  | "glb";

export interface ARStudioObject {
  id: string;
  name: string;
  type: ARObjectType;
  elementSymbol?: string;
  elementName?: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  color: string;
  visible: boolean;
  locked: boolean;
  connectionIds: string[];
  glbUrl?: string;
  parentId?: string;
  componentIds?: string[];
  themeId?: string;
  label?: string;
  description?: string;
  connectionStyle?: "chemical" | "mechanical" | "visual";
  labelsVisible?: boolean;
}

export interface ARStudioSnapshot {
  objects: ARStudioObject[];
  selectedIds: string[];
}
