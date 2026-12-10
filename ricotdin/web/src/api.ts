import { appConfig } from "./app.config";

/** Envelope returned by the FastAPI server (same as server-a / server-b). */
export type ApiResponse<T> =
  | { success: true; code: string; data: T }
  | { success: false; error: { code: string; message: string; details?: unknown } };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

export interface ServerUser {
  id: string;
  email: string;
  displayName?: string;
  username?: string;
  isEmailVerified: boolean;
  isLinkedSSO?: boolean;
  roles?: string[];
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
}

/** Calls the backend and returns `data`, or throws ApiError with the server's code/message. */
export async function api<T>(
  path: string,
  { body, token, method }: { body?: unknown; token?: string | null; method?: string } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${appConfig.serverUrl}${path}`, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(`Không kết nối được Backend Server (${appConfig.serverUrl})`, "network_error");
  }

  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!json) throw new ApiError(`Phản hồi không hợp lệ (HTTP ${res.status})`, "invalid_response");
  if (!json.success) throw new ApiError(json.error.message, json.error.code);
  return json.data;
}

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}
