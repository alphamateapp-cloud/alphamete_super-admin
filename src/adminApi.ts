import { auth } from './adminFirebase';

const API_BASE = (import.meta.env.VITE_RAILWAY_API_URL || '').replace(/\/$/, '');

type ApiResponse<T = any> = { data: T; status: number; headers: Headers };

async function request<T = any>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in with the authorized Alpha Mate admin Google account.');
  const token = await user.getIdToken();
  const response = await fetch(`${API_BASE}${path.startsWith('/') ? path : `/${path}`}`, {
    method,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error: any = new Error(data?.message || data?.error || `API request failed (${response.status})`);
    error.response = { status: response.status, data, headers: response.headers };
    throw error;
  }
  return { data, status: response.status, headers: response.headers };
}

export const api = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T = any>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  delete: <T = any>(path: string) => request<T>('DELETE', path),
};
