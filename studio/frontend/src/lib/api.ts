import type { MixState, Peaks, SavedMix, Status, Track, TrackSummary } from "./types";

export class ApiError extends Error {}

type ClerkGlobal = { session?: { getToken: () => Promise<string | null> } | null };

/** The Clerk session token of the signed-in user. Pages that call the API are
 *  only rendered once Clerk is loaded and signed in (RequireAuth), so the
 *  session is there; the `__session` cookie is the fallback. */
async function token(): Promise<string | null> {
  const clerk = (globalThis as unknown as { Clerk?: ClerkGlobal }).Clerk;
  try { return (await clerk?.session?.getToken()) ?? null; } catch { return null; }
}

/** fetch() with the user's session token. */
export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const t = await token();
  const headers = new Headers(init.headers);
  if (t) headers.set("Authorization", `Bearer ${t}`);
  return fetch(path, { ...init, headers });
}

async function call(path: string, init?: RequestInit): Promise<Response> {
  const r = await authFetch(path, init);
  if (!r.ok) {
    let msg = `${r.status}`;
    try { msg = (await r.json()).detail || msg; } catch {}
    throw new ApiError(r.status === 401 ? `session expirée, reconnecte-toi (${msg})` : msg);
  }
  return r;
}
const json = <T,>(path: string, init?: RequestInit) => call(path, init).then((r) => r.json() as Promise<T>);
const tid = (id: string) => encodeURIComponent(id);

export const api = {
  me: () => json<{ user_id: string; tracks: number }>("/api/me"),
  status: () => json<Status>("/api/status"),
  tracks: () => json<TrackSummary[]>("/api/tracks"),
  track: (id: string) => json<Track>(`/api/tracks/${tid(id)}`),
  peaks: (id: string) => json<Peaks>(`/api/tracks/${tid(id)}/peaks`),
  remove: (id: string) => call(`/api/tracks/${tid(id)}`, { method: "DELETE" }),
  retry: (id: string) => call(`/api/tracks/${tid(id)}/retry`, { method: "POST" }),
  cover: (id: string) => call(`/api/tracks/${tid(id)}/cover`).then((r) => r.blob()),
  setCover: (id: string, image: Blob) => json<TrackSummary>(`/api/tracks/${tid(id)}/cover`, { method: "PUT", body: image }),
  removeCover: (id: string) => json<TrackSummary>(`/api/tracks/${tid(id)}/cover`, { method: "DELETE" }),
  mixes: (id: string) => json<Record<string, SavedMix>>(`/api/tracks/${tid(id)}/mixes`),
  saveMix: (id: string, name: string, state: MixState) =>
    json<Record<string, SavedMix>>(`/api/tracks/${tid(id)}/mixes/${encodeURIComponent(name)}`, {
      method: "PUT", body: JSON.stringify(state), headers: { "Content-Type": "application/json" },
    }),
  deleteMix: (id: string, name: string) =>
    json<Record<string, SavedMix>>(`/api/tracks/${tid(id)}/mixes/${encodeURIComponent(name)}`, { method: "DELETE" }),
  render: (id: string, body: object) =>
    call(`/api/tracks/${tid(id)}/render`, {
      method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
    }),
};

/** Upload with progress (fetch cannot report upload progress). */
export async function upload(file: File, onProgress: (f: number) => void): Promise<TrackSummary> {
  const t = await token();
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append("file", file);
    const x = new XMLHttpRequest();
    x.open("POST", "/api/tracks");
    if (t) x.setRequestHeader("Authorization", `Bearer ${t}`);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => {
      if (x.status < 300) resolve(JSON.parse(x.responseText));
      else {
        let d: string = String(x.status);
        try { d = JSON.parse(x.responseText).detail; } catch {}
        reject(new ApiError(d));
      }
    };
    x.onerror = () => reject(new ApiError("réseau"));
    x.send(fd);
  });
}
