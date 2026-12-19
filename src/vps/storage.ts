// Stand-in for 'firebase/storage': files are stored on the server under /files/<path>.
import { BASE, getToken } from './client';

type StorageRef = { fullPath: string; name: string; bucket: string };

export const getStorage = (..._args: unknown[]) => ({});
export function ref(_storage: unknown, path = ''): StorageRef {
  const fullPath = path.split('/').filter(Boolean).join('/');
  return { fullPath, name: fullPath.split('/').pop() || '', bucket: 'vps' };
}
const fileUrl = (r: StorageRef) => `${BASE}/files/${r.fullPath.split('/').map(encodeURIComponent).join('/')}`;

export async function uploadBytes(r: StorageRef, data: Blob, metadata?: { contentType?: string }) {
  const t = getToken();
  const res = await fetch(fileUrl(r), {
    method: 'PUT',
    headers: { 'Content-Type': metadata?.contentType || data.type || 'application/octet-stream', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    body: data,
  });
  if (!res.ok) throw Object.assign(new Error(res.status === 401 ? 'Sign in to upload.' : 'Upload failed.'),
    { code: res.status === 401 ? 'storage/unauthorized' : 'storage/unknown' });
  return { ref: r, metadata: { ...metadata, fullPath: r.fullPath } };
}

/** Same callback shape as Firebase's upload task; no progress events (single request). */
export function uploadBytesResumable(r: StorageRef, data: Blob, metadata?: { contentType?: string }) {
  const snapshot = { ref: r, bytesTransferred: 0, totalBytes: data.size, state: 'running' };
  const p = uploadBytes(r, data, metadata).then((x) => { snapshot.bytesTransferred = data.size; snapshot.state = 'success'; return x; });
  return {
    snapshot,
    on(_event: string, next?: (s: typeof snapshot) => void, error?: (e: Error) => void, complete?: () => void) {
      next?.(snapshot);
      p.then(() => complete?.(), (e) => error?.(e));
      return () => {};
    },
    then: p.then.bind(p),
    catch: p.catch.bind(p),
  };
}

export const getDownloadURL = async (r: StorageRef) => fileUrl(r);
export async function deleteObject(r: StorageRef) {
  const t = getToken();
  await fetch(fileUrl(r), { method: 'DELETE', headers: t ? { Authorization: `Bearer ${t}` } : {} });
}
