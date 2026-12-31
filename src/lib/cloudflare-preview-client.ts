/** Isolated Cloudflare account interface. No cached identity, token persistence,
 * password, Supabase request, or implicit migration of local account records. */
export type PreviewSession = { user: { id: string } | null; scope: string | null; turnstileSiteKey: string };
export type PreviewLot = { id: string; revision: number; payload: string; mutation_id: string; updated_at: string; deleted_at: string | null };
export type PreviewGeometry = { label: string; coordinates: { lat: number; lng: number }[] };
async function call<T>(path: string, options: { method?: string; body?: unknown; scope?: string; signal?: AbortSignal } = {}): Promise<T> {
  const headers = new Headers();
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.scope) headers.set("X-Sabahlot-Session-Scope", options.scope);
  const response = await fetch("/api/v1/" + path, { method: options.method ?? "GET", credentials: "same-origin", cache: "no-store", redirect: "error", headers, signal: options.signal, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
  if (!response.ok) throw new Error(response.status === 409 ? "Session or record changed. Refresh before continuing." : response.status === 401 ? "Session expired. Sign in again." : "Cloudflare preview unavailable or request rejected.");
  return await response.json() as T;
}
export async function readPreviewSession(signal?: AbortSignal): Promise<PreviewSession> {
  const profile = await call<PreviewSession>("session", {signal});
  if (typeof profile.turnstileSiteKey !== "string" || (profile.user !== null && (!/^cf:[A-Za-z0-9_-]{43}$/.test(profile.user?.id) || typeof profile.scope !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(profile.scope))) || (profile.user === null && profile.scope !== null)) throw new Error("Invalid session");
  return profile;
}
export async function startPreviewLogin(turnstileToken: string): Promise<void> {
  const result = await call<{authorizationUrl:string}>("auth/start",{method:"POST",body:{turnstileToken}});
  const url = new URL(result.authorizationUrl);
  if (url.origin !== "https://accounts.google.com" || url.pathname !== "/o/oauth2/v2/auth" || url.username || url.password) throw new Error("Unexpected authorization destination");
  window.location.assign(url.toString());
}
export async function endPreviewLogin(scope:string): Promise<void> { await call("auth/logout",{method:"POST",scope}); }
export async function listPreviewLots(scope:string,signal?:AbortSignal):Promise<PreviewLot[]> { return (await call<{records:PreviewLot[]}>("lots?limit=50",{scope,signal})).records; }
export async function createPreviewLot(scope:string,id:string,mutationId:string,geometry:PreviewGeometry):Promise<void> { await call("lots",{method:"POST",scope,body:{id,mutationId,geometry}}); }
export async function updatePreviewLot(scope:string,id:string,expectedRevision:number,mutationId:string,geometry:PreviewGeometry):Promise<void> { await call("lots/"+encodeURIComponent(id),{method:"PUT",scope,body:{expectedRevision,mutationId,geometry}}); }
export async function deletePreviewLot(scope:string,id:string,expectedRevision:number,mutationId:string):Promise<void> { await call("lots/"+encodeURIComponent(id),{method:"DELETE",scope,body:{expectedRevision,mutationId}}); }

/** Receipt used by the explicit persistent geometry snapshot outbox. */
export async function createPreviewLotReceipt(scope:string,id:string,mutationId:string,geometry:PreviewGeometry):Promise<{status:unknown;record?:unknown}> { return await call("lots",{method:"POST",scope,body:{id,mutationId,geometry}}); }
