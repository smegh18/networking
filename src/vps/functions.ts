// Stand-in for 'firebase/functions': callables become POST /fn/<name>.
import { api } from './client';

export const getFunctions = (..._args: unknown[]) => ({});
export const connectFunctionsEmulator = () => {};

export function httpsCallable<Req = unknown, Res = unknown>(_fns: unknown, name: string) {
  return async (data?: Req) => {
    const { json } = await api(`/fn/${encodeURIComponent(name)}`, { method: 'POST', body: { data: data ?? null } }, 'functions/');
    return { data: json.result as Res };
  };
}
