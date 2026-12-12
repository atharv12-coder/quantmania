import { appConfig } from "../config/env";

export class ApiClientError extends Error {
  readonly status: number | null;
  readonly endpoint: string;

  constructor(message: string, endpoint: string, status: number | null = null) {
    super(message);
    this.name = "ApiClientError";
    this.endpoint = endpoint;
    this.status = status;
  }
}

export interface ApiResponseWithTiming<T> {
  data: T;
  latencyMs: number;
}

async function apiRequest<T>(
  path: string,
  requestOptions: RequestInit,
  timeoutMs = appConfig.apiTimeoutMs,
): Promise<ApiResponseWithTiming<T>> {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${appConfig.apiBaseUrl}${normalizedPath}`;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = performance.now();

  try {
    const response = await fetch(url, {
      ...requestOptions,
      headers: {
        Accept: "application/json",
        ...requestOptions.headers,
      },
      signal: controller.signal,
    });

    const latencyMs = Math.round(performance.now() - startedAt);

    if (!response.ok) {
      let detail = `Backend returned HTTP ${response.status}`;
      try {
        const errorBody = (await response.json()) as { detail?: string; message?: string };
        detail = errorBody.detail || errorBody.message || detail;
      } catch {
        // Keep HTTP status message when error body is not JSON.
      }
      throw new ApiClientError(detail, url, response.status);
    }

    const data = (await response.json()) as T;
    return { data, latencyMs };
  } catch (error: unknown) {
    if (error instanceof ApiClientError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiClientError(
        `Request timed out after ${timeoutMs} ms`,
        url,
        null
      );
    }
    const fallbackMessage =
      error instanceof Error
        ? `Unable to reach backend (${error.message})`
        : "Unable to reach backend API";
    throw new ApiClientError(fallbackMessage, url, null);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * Perform a typed GET request against the configured FastAPI backend with timeout handling.
 */
export function apiGet<T>(path: string): Promise<ApiResponseWithTiming<T>> {
  return apiRequest<T>(path, { method: "GET" });
}

/**
 * Perform a typed JSON POST request against the configured FastAPI backend.
 */
export function apiPost<TResponse, TBody>(
  path: string,
  body: TBody,
  timeoutMs = appConfig.apiTimeoutMs,
): Promise<ApiResponseWithTiming<TResponse>> {
  return apiRequest<TResponse>(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  }, timeoutMs);
}
