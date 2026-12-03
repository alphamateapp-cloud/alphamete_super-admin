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
  timeoutMs = 25000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out. Please check your connection and try again.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

async function request<T = any>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in with an authorized Alpha Mate admin account.');

  if (useDirectFirestore) {
    return dispatchFirestoreAdminRequest<T>(method, path, body);
  }

  const url = `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
  const timeoutMs = path.includes('/gifts/media') ? 60000 : 25000;
  try {
    let token = await user.getIdToken();
    let response = await executeFetch(method, url, token, body, timeoutMs);

    if (response.status === 401) {
      token = await user.getIdToken(true);
      response = await executeFetch(method, url, token, body, timeoutMs);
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

async function uploadMedia<T = any>(
  payload: Record<string, unknown>,
  onProgress?: (percent: number) => void,
): Promise<ApiResponse<T>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in with an authorized Alpha Mate admin account.');

  if (useDirectFirestore) {
    return dispatchFirestoreAdminRequest<T>('POST', '/api/admin/gifts/media', {
      ...payload,
      __onProgress: onProgress,
    });
  }

  const url = `${API_BASE}/api/admin/gifts/media`;
  const token = await user.getIdToken();

  try {
    const result = await new Promise<ApiResponse<T>>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.timeout = 60000;
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);

      xhr.upload.onprogress = event => {
        if (event.lengthComputable && onProgress) {
          const pct = Math.min(95, Math.max(5, Math.round((event.loaded / event.total) * 90)));
          onProgress(pct);
        }
      };

      xhr.ontimeout = () => reject(new Error('Upload timed out after 60 seconds.'));
      xhr.onerror = () => reject(new Error('Network error during media upload.'));
      xhr.onload = () => {
        const contentType = (xhr.getResponseHeader('content-type') || '').toLowerCase();
        const isJson = contentType.includes('application/json') || contentType.includes('+json');
        if (!isJson) {
          reject(Object.assign(new Error('non_json_response'), { __fallbackToDirect: true }));
          return;
        }
        let data: any = {};
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.(100);
          resolve({ data, status: xhr.status, headers: new Headers() });
          return;
        }
        if (xhr.status === 503 && data?.error === 'firebase_admin_not_configured') {
          reject(Object.assign(new Error('firebase_admin_not_configured'), { __fallbackToDirect: true }));
          return;
        }
        const error: any = new Error(data?.message || data?.error || `Media upload failed (${xhr.status})`);
        error.response = { status: xhr.status, data };
        reject(error);
      };

      xhr.send(JSON.stringify(payload));
    });
    return result;
  } catch (err: any) {
    if (err?.__fallbackToDirect || !err?.response) {
      useDirectFirestore = true;
      return dispatchFirestoreAdminRequest<T>('POST', '/api/admin/gifts/media', {
        ...payload,
        __onProgress: onProgress,
      });
    }
    throw err;
  }
}

export const api = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T = any>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  delete: <T = any>(path: string) => request<T>('DELETE', path),
  uploadMedia,
};
