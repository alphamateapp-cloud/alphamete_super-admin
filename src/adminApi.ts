import { auth } from './adminFirebase';
import { dispatchFirestoreAdminRequest } from './firestoreAdminClient';

const API_BASE = (import.meta.env.VITE_RAILWAY_API_URL || '').replace(/\/$/, '');
let useDirectFirestore = false;

type ApiResponse<T = any> = { data: T; status: number; headers: Headers };

async function executeFetch(
  method: string,
  url: string,
  token: string,
  body?: unknown,
): Promise<Response> {
  return fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function request<T = any>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in with an authorized Alpha Mate admin account.');

  if (useDirectFirestore) {
    return dispatchFirestoreAdminRequest<T>(method, path, body);
  }

  const url = `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
  try {
    let token = await user.getIdToken();
    let response = await executeFetch(method, url, token, body);

    if (response.status === 401) {
      token = await user.getIdToken(true);
      response = await executeFetch(method, url, token, body);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isJson = contentType.includes('application/json') || contentType.includes('+json');

    // If Vite dev/preview returned HTML instead of JSON, switch automatically to direct Firebase Firestore SDK
    if (!isJson) {
      useDirectFirestore = true;
      return dispatchFirestoreAdminRequest<T>(method, path, body);
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      // If Railway backend is missing service account config in preview (503), fall back to direct Firestore client
      if (response.status === 503 && data?.error === 'firebase_admin_not_configured') {
        useDirectFirestore = true;
        return dispatchFirestoreAdminRequest<T>(method, path, body);
      }
      const error: any = new Error(data?.message || data?.error || `API request failed (${response.status})`);
      error.response = { status: response.status, data, headers: response.headers };
      throw error;
    }

    return { data, status: response.status, headers: response.headers };
  } catch (err: any) {
    // Only fall back to direct Firestore when the HTTP backend itself is unreachable (not on 400/403/404/409 app errors)
    if (!err?.response) {
      useDirectFirestore = true;
      return dispatchFirestoreAdminRequest<T>(method, path, body);
    }
    throw err;
  }
}

export const api = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T = any>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  delete: <T = any>(path: string) => request<T>('DELETE', path),
};
