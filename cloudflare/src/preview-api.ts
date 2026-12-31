import { LotStore } from "./lot-store";
import { previewConfig, verifiedSession, startAuth, finishAuth, logout, jsonResponse, type PreviewEnv } from "./preview-auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 185000;
class RequestFailure extends Error { constructor(readonly status: number, readonly code: string) { super(code); } }
function record(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype; }
function exact(value: unknown, keys: string[]): value is Record<string, unknown> { return record(value) && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value,k)); }
async function readJson(request: Request): Promise<unknown> {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new RequestFailure(415, "content_type");
  const announced = request.headers.get("Content-Length");
  if (announced !== null && (!/^\d+$/.test(announced) || Number(announced) > MAX_BODY_BYTES)) throw new RequestFailure(413,"body_too_large");
  if (!request.body) throw new RequestFailure(400,"invalid_body");
  const reader = request.body.getReader(); const chunks: Uint8Array[] = []; let bytes=0;
  try { while (true) { const part=await reader.read(); if (part.done) break; bytes+=part.value.byteLength; if(bytes>MAX_BODY_BYTES){await reader.cancel();throw new RequestFailure(413,"body_too_large");} chunks.push(part.value); } }
  finally { reader.releaseLock(); }
  const full=new Uint8Array(bytes); let offset=0; for(const part of chunks){full.set(part,offset);offset+=part.length;}
  try { return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(full)); } catch { throw new RequestFailure(400,"invalid_body"); }
}
const error=(status:number,code:string)=>jsonResponse(status,{error:code});
const isUuid=(v:unknown):v is string=>typeof v==="string"&&UUID.test(v);
const isRev=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;

/** Cloudflare Pages Function handler. Every write requires exact origin and
 * authenticated/allowlisted server session. Routes never receive owner IDs. */
export async function handlePreviewApi(request: Request, env: PreviewEnv, transport: typeof fetch = fetch): Promise<Response> {
  const config=previewConfig(env,request); if(!config) return error(503,"preview_disabled");
  const url=new URL(request.url), path=url.pathname.replace(/\/$/,""), method=request.method;
  // All mutations and login start must originate from this exact site.
  if(!["GET","HEAD"].includes(method) && (request.headers.get("Origin")!==config.origin || request.headers.get("Sec-Fetch-Site")==="cross-site")) return error(403,"origin_forbidden");
  if(method==="OPTIONS"||method==="HEAD") return error(405,"method_not_allowed");
  try {
    if(path==="/api/v1/session"&&method==="GET") {const session=await verifiedSession(request,config);return jsonResponse(200,{user:session?{id:session.owner}:null,scope:session?.scope??null,turnstileSiteKey:config.siteKey});}
    if(path==="/api/v1/auth/start"&&method==="POST") {const input=await readJson(request);if(!exact(input,["turnstileToken"])||typeof input.turnstileToken!=="string")return error(400,"invalid_body");return await startAuth(config,input.turnstileToken,transport);}
    if(path==="/api/v1/auth/callback"&&method==="GET")return await finishAuth(request,config,transport);
    if(path==="/api/v1/auth/logout"&&method==="POST") {
      const session=await verifiedSession(request,config);
      if(session&&request.headers.get("X-Sabahlot-Session-Scope")!==session.scope)return error(409,"session_changed");
      return await logout(request,config);
    }
    const session=await verifiedSession(request,config); if(!session)return error(401,"authentication_required");
    // This scope is not an authentication credential; it prevents stale tabs
    // from reading or writing under a different session after account switching.
    if(request.headers.get("X-Sabahlot-Session-Scope")!==session.scope)return error(409,"session_changed");
    const store=new LotStore(config.db,session.owner);
    if(path==="/api/v1/lots") {
      if(method==="GET") {const limit=url.searchParams.get("limit"); if(limit!==null&&(!/^\d{1,2}$/.test(limit)||Number(limit)<1||Number(limit)>50))return error(400,"invalid_limit");return jsonResponse(200,{records:await store.list(limit===null?25:Number(limit))});}
      if(method==="POST") {const input=await readJson(request);if(!exact(input,["id","mutationId","geometry"])||!isUuid(input.id)||!isUuid(input.mutationId))return error(400,"invalid_body");let result;try{result=await store.create(input.id,input.mutationId,input.geometry);}catch(e){if(e instanceof Error&&/^(Invalid lot geometry|Invalid coordinate|At least three distinct coordinates are required|Geometry exceeds sync size limit)$/.test(e.message))return error(400,"invalid_geometry");throw e;}return jsonResponse(result.status==="saved"?201:result.status==="unchanged"?200:409,result);}
      return error(405,"method_not_allowed");
    }
    const match=/^\/api\/v1\/lots\/([^/]+)$/.exec(path);if(!match)return error(404,"not_found");const id=match[1];if(!isUuid(id))return error(400,"invalid_id");
    if(method==="GET"){const lot=await store.get(id);return lot?jsonResponse(200,{record:lot}):error(404,"not_found");}
    if(method!=="PUT"&&method!=="DELETE")return error(405,"method_not_allowed");
    const input=await readJson(request);if(!exact(input,method==="PUT"?["expectedRevision","mutationId","geometry"]:["expectedRevision","mutationId"])||!isRev(input.expectedRevision)||!isUuid(input.mutationId))return error(400,"invalid_body");
    let result;try{result=method==="PUT"?await store.update(id,input.expectedRevision,input.mutationId,input.geometry):await store.delete(id,input.expectedRevision,input.mutationId);}catch(e){if(e instanceof Error&&/^(Invalid lot geometry|Invalid coordinate|At least three distinct coordinates are required|Geometry exceeds sync size limit)$/.test(e.message))return error(400,"invalid_geometry");throw e;}
    return jsonResponse(result.status==="not_found"?404:result.status==="conflict"?409:200,result);
  } catch (e) { if(e instanceof RequestFailure)return error(e.status,e.code);return error(503,"service_unavailable"); }
}
