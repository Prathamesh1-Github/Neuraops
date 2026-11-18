import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';

export const API_BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000/api/v1';

/**
 * The access token lives only in memory (never localStorage). A page reload gets a new one from the
 * httpOnly refresh cookie via `refreshAccessToken()`.
 */
let accessToken: string | null = null;
export const getAccessToken = () => accessToken;
export const setAccessToken = (token: string | null) => {
  accessToken = token;
};

/** Session events the AuthProvider listens to. */
export const authEvents = new EventTarget();
export type BlockedDetail = { code: string; message: string };

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 30000,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.set('Authorization', `Bearer ${accessToken}`);
  return config;
});

let refreshing: Promise<string | null> | null = null;

/** One refresh at a time, shared by every request that hit a 401 meanwhile. */
export function refreshAccessToken(): Promise<string | null> {
  refreshing ??= axios
    .post<{ accessToken: string }>(`${API_BASE_URL}/auth/refresh`, {}, { withCredentials: true, headers: { 'X-NeuraOps-CSRF': '1' } })
    .then((r) => {
      setAccessToken(r.data.accessToken);
      return r.data.accessToken;
    })
    .catch((e: unknown) => {
      setAccessToken(null);
      const data = (e as AxiosError<ApiErrorBody>).response?.data;
      if (data?.code && BLOCKING_CODES.has(data.code)) {
        authEvents.dispatchEvent(new CustomEvent<BlockedDetail>('blocked', { detail: { code: data.code, message: data.message ?? '' } }));
      }
      return null;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** 403 codes that end access to the whole app (not just one page). */
export const BLOCKING_CODES = new Set([
  'COMPANY_SUSPENDED',
  'COMPANY_ARCHIVED',
  'COMPANY_NOT_ACTIVE',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_DEACTIVATED',
  'EMAIL_NOT_VERIFIED',
  'NO_COMPANY',
]);

type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean };

api.interceptors.response.use(undefined, async (error: AxiosError<ApiErrorBody>) => {
  const config = error.config as RetriableConfig | undefined;
  const status = error.response?.status;
  const code = error.response?.data?.code;
  const isAuthCall = config?.url?.startsWith('/auth/') && config.url !== '/auth/me';
  if (status === 401 && config && !config._retried && !isAuthCall) {
    config._retried = true;
    if (await refreshAccessToken()) return api(config);
    authEvents.dispatchEvent(new CustomEvent('signed-out', { detail: { code } }));
  } else if (status === 403 && code && BLOCKING_CODES.has(code)) {
    authEvents.dispatchEvent(new CustomEvent<BlockedDetail>('blocked', { detail: { code, message: error.response?.data?.message ?? '' } }));
  }
  return Promise.reject(error);
});

export interface ApiErrorBody {
  message?: string;
  error?: string;
  code?: string;
  fields?: Record<string, string>;
}

/** Human-readable message from any API / network error. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError(err)) {
    const e = err as AxiosError<ApiErrorBody>;
    if (!e.response) return 'Cannot reach the server. Check that the backend is running and try again.';
    if (e.response.status === 429) return 'Too many attempts. Wait a minute and try again.';
    const message = e.response.data?.message || e.response.data?.error || fallback;
    // Server errors carry a request id: show its start so support can find the log line.
    const ref = (e.response.data as { requestId?: string } | undefined)?.requestId;
    return e.response.status >= 500 && ref ? `${message} (reference ${ref.slice(0, 8)})` : message;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}

/** Machine-readable error code (e.g. MODULE_NOT_ENABLED), when the API sent one. */
export function errorCode(err: unknown): string | undefined {
  return axios.isAxiosError(err) ? (err.response?.data as ApiErrorBody | undefined)?.code : undefined;
}

/** Field-level errors returned by the API (e.g. duplicate code, invalid value). */
export function fieldErrors(err: unknown): Record<string, string> {
  if (axios.isAxiosError(err)) return (err.response?.data as ApiErrorBody | undefined)?.fields ?? {};
  return {};
}
