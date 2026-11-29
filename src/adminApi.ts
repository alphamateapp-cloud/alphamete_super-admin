import { auth } from './adminFirebase';
const API_BASE = (import.meta.env.VITE_RAILWAY_API_URL || '').replace(/\/+$/, '');
async function request(method: string, path: string, body?: unknown) {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in with an authorized Alpha Mate administrator account.');
  const token = await user.getIdToken();
  const response = await fetch(`${API_BASE}${path.startsWith('/') ? path : `/${path}`}`, {
    method, headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body === undefined ? {} : {'Content-Type':'application/json'}) },
    ...(body === undefined ? {} : {body: JSON.stringify(body)})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { const error: any = new Error(data?.message || data?.error || `API request failed (${response.status})`); error.response={status:response.status,data,headers:response.headers}; throw error; }
  return {data,status:response.status,headers:response.headers};
}
export const api = {
 get: (path:string) => request('GET',path),
 post: (path:string,body?:unknown) => request('POST',path,body ?? {}),
 put: (path:string,body?:unknown) => request('PUT',path,body ?? {}),
 delete: (path:string) => request('DELETE',path)
};
