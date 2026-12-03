import { auth } from './adminFirebase';
import { dispatchFirestoreAdminRequest } from './firestoreAdminClient';

const isHostedRailwayOrigin =
  typeof window !== 'undefined' &&
  /(?:^|\.)alphamate\.app$|\.up\.railway\.app$/i.test(window.location.hostname);

function resolveApiBase(): string {
  // On the hosted Railway Admin server itself (admin2.alphamate.app / *.up.railway.app),
  // the Admin API is always mounted on the same origin at /api/admin/*.
  // Ignoring VITE_RAILWAY_API_URL here prevents misconfigured values like bare "alphamate.app"
  // from turning API calls into broken relative paths (/alphamate.app/api/admin/* -> 200 index.html).
  if (isHostedRailwayOrigin) return '';
  const raw = String(import.meta.env.VITE_RAILWAY_API_URL || '').trim().replace(/\/$/, '');
  if (!raw) return '';
  if (/^https?:\/\/[^/\s]+/i.test(raw)) return raw;
  return '';
}

const API_BASE = resolveApiBase();

let useDirectFirestore = false;

export function isUsingDirectFirestore(): boolean {
  return useDirectFirestore;
}

type ApiResponse<T = any> = { data: T; status: number; headers: Headers };

async function executeFetch(
  method: string,
  url: string,
  token: string,
  body?: unknown,
  timeoutMs = 35000,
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
      throw Object.assign(new Error('Request timed out. Please check your connection and try again.'), {
        __isTimeout: true,
      });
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
  const timeoutMs = path.includes('/gifts/media') ? 180000 : 35000;
  try {
    let token = await user.getIdToken();
    let response = await executeFetch(method, url, token, body, timeoutMs);

    if (response.status === 401) {
      token = await user.getIdToken(true);
      response = await executeFetch(method, url, token, body, timeoutMs);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isJson = contentType.includes('application/json') || contentType.includes('+json');

    // Only switch to direct Firebase SDK when Vite dev/preview returns HTML SPA fallback (200 OK text/html),
    // NEVER poison Railway sessions on transient 502/504 edge HTML errors.
    if (!isJson) {
      if (response.status === 200 && contentType.includes('text/html') && !isHostedRailwayOrigin) {
        useDirectFirestore = true;
        return dispatchFirestoreAdminRequest<T>(method, path, body);
      }
      if (!isHostedRailwayOrigin && response.status >= 400 && response.status < 500) {
        useDirectFirestore = true;
        return dispatchFirestoreAdminRequest<T>(method, path, body);
      }
      const err: any = new Error(`Server returned an unexpected response (${response.status}). Please retry.`);
      err.response = { status: response.status, data: { error: 'unexpected_server_response' }, headers: response.headers };
      throw err;
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      // If Railway backend is missing service account config in preview (503), fall back to direct Firestore client
      if (response.status === 503 && data?.error === 'firebase_admin_not_configured') {
        useDirectFirestore = true;
        return dispatchFirestoreAdminRequest<T>(method, path, body);
      }
      // If a newer client-backed admin route is not yet mounted on Railway (404 API endpoint not found),
      // execute only this single request via Firestore SDK without disabling Railway for other routes.
      if (response.status === 404 && data?.error === 'API endpoint not found.') {
        return dispatchFirestoreAdminRequest<T>(method, path, body);
      }
      const error: any = new Error(data?.message || data?.error || `API request failed (${response.status})`);
      error.response = { status: response.status, data, headers: response.headers };
      throw error;
    }

    return { data, status: response.status, headers: response.headers };
  } catch (err: any) {
    // On hosted Railway origin (admin2.alphamate.app), NEVER permanently bypass the Railway Admin SDK on a transient
    // mobile network drop or timeout — surface the real error so the user can retry through Railway Admin SDK.
    if (!err?.response && !isHostedRailwayOrigin && !err?.__isTimeout) {
      useDirectFirestore = true;
      return dispatchFirestoreAdminRequest<T>(method, path, body);
    }
    throw err;
  }
}

export type UploadMediaPayload = {
  giftId: string;
  filename: string;
  contentType: string;
  kind: 'icon' | 'animation';
  file?: File;
  base64?: string;
};

async function sendMediaXhr<T = any>(
  url: string,
  token: string,
  payload: UploadMediaPayload,
  onProgress?: (percent: number) => void,
): Promise<ApiResponse<T>> {
  return new Promise<ApiResponse<T>>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const useRawBinary = payload.file instanceof Blob;
    const targetUrl = useRawBinary
      ? `${url}?giftId=${encodeURIComponent(payload.giftId)}&kind=${encodeURIComponent(payload.kind)}&filename=${encodeURIComponent(payload.filename)}&contentType=${encodeURIComponent(payload.contentType)}`
      : url;

    xhr.open('POST', targetUrl, true);
    xhr.timeout = 180000;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader(
      'Content-Type',
      useRawBinary ? payload.contentType || 'application/octet-stream' : 'application/json',
    );

    xhr.upload.onprogress = event => {
      if (event.lengthComputable && onProgress) {
        const pct = Math.min(95, Math.max(5, Math.round((event.loaded / event.total) * 90)));
        onProgress(pct);
      }
    };

    xhr.ontimeout = () =>
      reject(Object.assign(new Error('Upload timed out. Please check your connection and try again.'), { __isTimeout: true }));
    xhr.onerror = () => reject(new Error('Network error during media upload. Please retry.'));
    xhr.onload = () => {
      const contentType = (xhr.getResponseHeader('content-type') || '').toLowerCase();
      const isJson = contentType.includes('application/json') || contentType.includes('+json');
      if (!isJson) {
        if (xhr.status === 200 && contentType.includes('text/html') && !isHostedRailwayOrigin) {
          reject(Object.assign(new Error('non_json_response'), { __fallbackToDirect: true }));
          return;
        }
        const err: any = new Error(`Upload server error (${xhr.status}). Please retry.`);
        err.response = { status: xhr.status, data: { error: 'upload_non_json' } };
        reject(err);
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

    if (useRawBinary && payload.file) {
      xhr.send(payload.file);
    } else {
      xhr.send(
        JSON.stringify({
          giftId: payload.giftId,
          filename: payload.filename,
          contentType: payload.contentType,
          kind: payload.kind,
          base64: payload.base64 || '',
        }),
      );
    }
  });
}

async function uploadMedia<T = any>(
  payload: UploadMediaPayload,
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
  try {
    const token = await user.getIdToken();
    try {
      return await sendMediaXhr<T>(url, token, payload, onProgress);
    } catch (firstErr: any) {
      if (firstErr?.response?.status === 401) {
        const freshToken = await user.getIdToken(true);
        return await sendMediaXhr<T>(url, freshToken, payload, onProgress);
      }
      throw firstErr;
    }
  } catch (err: any) {
    if (err?.__fallbackToDirect || (!err?.response && !isHostedRailwayOrigin && !err?.__isTimeout)) {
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
