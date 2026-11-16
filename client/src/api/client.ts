import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { AuthResponse } from '../types';

// Same-origin in production and through Vite's development proxy by default.
export const API_URL = import.meta.env.VITE_API_URL || '';
export const api = axios.create({
  baseURL: `${API_URL}/api`, withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

// Access tokens stay in memory; only the HttpOnly refresh cookie survives reloads.
let accessToken: string | null = null;
let sessionRevision = 0;
export function setAccessToken(token: string | null) { accessToken = token; sessionRevision++; }
export function getAccessToken() { return accessToken; }
export function invalidateSession() {
  setAccessToken(null);
  sessionListeners.forEach((listener) => listener(null));
}

const sessionListeners = new Set<(session: AuthResponse | null) => void>();
let refreshPromise: Promise<AuthResponse> | null = null;
export function subscribeSession(listener: (session: AuthResponse | null) => void) {
  sessionListeners.add(listener);
  return () => { sessionListeners.delete(listener); };
}

// Boot and all 401 retries share one promise. Failures reject every waiter.
export function refreshSession(): Promise<AuthResponse> {
  if (refreshPromise) return refreshPromise;
  const revision = sessionRevision;
  refreshPromise = axios.post<AuthResponse>(`${API_URL}/api/auth/refresh`, {}, { withCredentials: true })
    .then(({ data }) => {
      if (revision !== sessionRevision) throw new Error('Session changed during refresh');
      setAccessToken(data.accessToken);
      sessionListeners.forEach((listener) => listener(data));
      return data;
    })
    .catch((error: unknown) => {
      if (revision === sessionRevision && axios.isAxiosError(error)
        && (error.response?.status === 401 || error.response?.data?.code === 'ACCOUNT_BLOCKED')) {
        invalidateSession();
      }
      throw error;
    })
    .finally(() => { refreshPromise = null; });
  return refreshPromise;
}

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const code = (error.response?.data as { code?: string } | undefined)?.code;
    if (code === 'ACCOUNT_BLOCKED' || code === 'SESSION_REVOKED' || code === 'ACCOUNT_DELETED') {
      invalidateSession();
      return Promise.reject(error);
    }
    const request = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
    if (!request || error.response?.status !== 401 || request._retry || /^\/auth\/(login|register|refresh|logout)(?:[/?]|$)/.test(request.url || '')) {
      return Promise.reject(error);
    }
    request._retry = true;
    // A late 401 may belong to a request sent before another request refreshed.
    if (accessToken && request.headers.Authorization !== `Bearer ${accessToken}`) {
      request.headers.Authorization = `Bearer ${accessToken}`;
      return api(request);
    }
    const session = await refreshSession();
    request.headers.Authorization = `Bearer ${session.accessToken}`;
    return api(request);
  },
);

export function getErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) return err.response?.data?.error || err.message || 'Ошибка запроса';
  return err instanceof Error ? err.message : 'Неизвестная ошибка';
}
