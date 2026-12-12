/**
 * Public frontend configuration loaded from Vite environment variables.
 * Never place API keys, database URLs, or credentials here.
 */

const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? "/api/v1").trim();
const parsedTimeout = Number(import.meta.env.VITE_API_TIMEOUT_MS ?? "5000");

export const appConfig = {
  appTitle: (import.meta.env.VITE_APP_TITLE ?? "QuantumLearn AI").trim() || "QuantumLearn AI",
  projectCode: (import.meta.env.VITE_PROJECT_CODE ?? "SIH26140").trim() || "SIH26140",
  apiBaseUrl: rawBaseUrl.replace(/\/+$/, ""),
  apiTimeoutMs: Number.isFinite(parsedTimeout) && parsedTimeout >= 500 ? parsedTimeout : 5000,
} as const;
