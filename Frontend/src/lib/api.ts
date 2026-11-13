import axios, { AxiosError } from 'axios';

export const API_BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000/api/v1';

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 30000,
});

export interface ApiErrorBody {
  message?: string;
  error?: string;
  fields?: Record<string, string>;
}

/** Human-readable message from any API / network error. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError(err)) {
    const e = err as AxiosError<ApiErrorBody>;
    if (!e.response) return 'Cannot reach the server. Check that the backend is running and try again.';
    return e.response.data?.message || e.response.data?.error || fallback;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}

/** Field-level errors returned by the API (e.g. duplicate code, invalid value). */
export function fieldErrors(err: unknown): Record<string, string> {
  if (axios.isAxiosError(err)) return (err.response?.data as ApiErrorBody | undefined)?.fields ?? {};
  return {};
}
