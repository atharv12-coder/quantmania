export type ModuleCategory =
  | "Core Theory"
  | "Simulation"
  | "AI & Assessment"
  | "Analytics";

export type ModuleStatus = "planned" | "in_progress" | "active";

export interface LearningModule {
  id: string;
  order: number;
  title: string;
  short_title: string;
  category: ModuleCategory;
  status: ModuleStatus;
  target_phase: string;
  summary: string;
  planned_capabilities: string[];
}

export interface ModulesCatalogResponse {
  project_code: string;
  total_modules: number;
  modules: LearningModule[];
}
