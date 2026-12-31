/** An opt-in create-only GIS snapshot outbox. It does not synchronize or
 * overwrite the local record. A known pending operation survives lost
 * responses/reloads; a server acknowledgment is required to clear it.
 * Browser storage is NOT encrypted or a defense against a shared device. */
import type { PreviewGeometry, PreviewSession } from "./cloudflare-preview-client";

const OWNER = /^cf:[A-Za-z0-9_-]{43}$/;
const SCOPE = /^[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREFIX = "sabahlot:cloudflare-geometry-outbox:v1:";
export type SnapshotOperation = Readonly<{ id: string; mutationId: string; geometry: PreviewGeometry }>;
type StoragePort = Pick<Storage,"getItem"|"setItem"|"removeItem">;
type SessionPort = Pick<PreviewSession,"user"|"scope">;
type Receipt = { status: unknown; record?: unknown };
export type OutboxPort = {
  storage: StoragePort;
  lock: <T>(name: string, action: () => Promise<T>) => Promise<T>;
  session: () => Promise<SessionPort>;
  create: (scope: string, operation: SnapshotOperation) => Promise<Receipt>;
  uuid: () => string;
  /** The visible account/tab still intends this particular operation. */
  active: () => boolean;
};
type SelectedSession = {owner: string; scope: string};
function object(value:unknown):value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value) && Object.getPrototypeOf(value)===Object.prototype;
}
function exact(value:unknown, keys:string[]):value is Record<string,unknown> {
  return object(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
}
function invalid():never { throw new Error("Geometri atau giliran tidak sah. Rekod setempat tidak diubah."); }
function key(owner:string) {
  if(!OWNER.test(owner))throw new Error("Akaun preview tidak sah.");
  return PREFIX+owner;
}
function validUuid(value:unknown):value is string { return typeof value==="string"&&UUID.test(value); }
/** Whitelist lat/lng only. Do not pass a local record or its fields wholesale. */
export function projectSnapshotGeometry(label:unknown, coordinates:unknown):PreviewGeometry {
  if(typeof label!=="string"||!label.trim()||label.trim().length>160||!Array.isArray(coordinates)||coordinates.length<3||coordinates.length>5000)return invalid();
  const points=coordinates.map(point=>{
    if(!object(point)||typeof point.lat!=="number"||typeof point.lng!=="number"||!Number.isFinite(point.lat)||!Number.isFinite(point.lng)||Math.abs(point.lat)>90||Math.abs(point.lng)>180)return invalid();
    return {lat:point.lat,lng:point.lng};
  });
  if(new Set(points.map(p=>p.lat+","+p.lng)).size<3)return invalid();
  const geometry={label:label.trim(),coordinates:points};
  if(new TextEncoder().encode(JSON.stringify(geometry)).length>180000)return invalid();
  return geometry;
}
function cleanStoredGeometry(value:unknown):PreviewGeometry {
  if(!exact(value,["label","coordinates"])||!Array.isArray(value.coordinates)||!value.coordinates.every(p=>exact(p,["lat","lng"])))return invalid();
  return projectSnapshotGeometry(value.label,value.coordinates);
}
export function readPendingSnapshot(storage:StoragePort,owner:string):SnapshotOperation|null {
  const raw=storage.getItem(key(owner));
  if(raw===null)return null;
  if(raw.length>185000)return invalid();
  let value:unknown;
  try {value=JSON.parse(raw)}catch{return invalid()}
  if(!exact(value,["id","mutationId","geometry"])||!validUuid(value.id)||!validUuid(value.mutationId))return invalid();
  return {id:value.id,mutationId:value.mutationId,geometry:cleanStoredGeometry(value.geometry)};
}
function selectedValid(expected:SelectedSession) {
  key(expected.owner);
  if(!SCOPE.test(expected.scope))throw new Error("Sesi preview tidak sah.");
}
async function verifySession(port:OutboxPort,expected:SelectedSession) {
  selectedValid(expected);
  if(!port.active())throw new Error("Tab atau sesi telah berubah. Cuba semula.");
  const current=await port.session();
  if(!port.active()||current.user?.id!==expected.owner||current.scope!==expected.scope)throw new Error("Sesi telah berubah. Log masuk dan cuba semula.");
}
/** Queue only after explicit user action, and only under the verified account. */
export async function enqueueSnapshot(port:OutboxPort,expected:SelectedSession,geometry:PreviewGeometry):Promise<SnapshotOperation> {
  selectedValid(expected);
  const clean=cleanStoredGeometry(geometry);
  return port.lock(key(expected.owner),async()=>{
    await verifySession(port,expected);
    if(readPendingSnapshot(port.storage,expected.owner))throw new Error("Selesaikan snapshot tertunda dahulu.");
    const id=port.uuid(),mutationId=port.uuid();
    if(!validUuid(id)||!validUuid(mutationId)||id===mutationId)return invalid();
    const operation={id,mutationId,geometry:clean};
    // The storage write is before any network mutation. Quota errors fail closed.
    port.storage.setItem(key(expected.owner),JSON.stringify(operation));
    return operation;
  });
}
function assertReceipt(receipt:Receipt,operation:SnapshotOperation) {
  if(!receipt||(receipt.status!=="saved"&&receipt.status!=="unchanged")||!object(receipt.record))throw new Error("Tiada pengesahan snapshot. Giliran disimpan.");
  const r=receipt.record;
  if(r.id!==operation.id||r.mutation_id!==operation.mutationId||r.revision!==1||r.deleted_at!==null||typeof r.payload!=="string")throw new Error("Pengesahan snapshot tidak sepadan. Giliran disimpan.");
  let raw:unknown;
  try{raw=JSON.parse(r.payload)}catch{throw new Error("Pengesahan snapshot tidak sah. Giliran disimpan.")}
  if(JSON.stringify(cleanStoredGeometry(raw))!==JSON.stringify(operation.geometry))throw new Error("Geometri awan tidak sepadan. Giliran disimpan.");
}
export async function sendPendingSnapshot(port:OutboxPort,expected:SelectedSession):Promise<boolean> {
  selectedValid(expected);
  return port.lock(key(expected.owner),async()=>{
    await verifySession(port,expected);
    const operation=readPendingSnapshot(port.storage,expected.owner);
    if(!operation)return false;
    // Server independently verifies cookie-derived identity and exact session scope.
    const receipt=await port.create(expected.scope,operation);
    assertReceipt(receipt,operation);
    // Do not write to another account or clear a changed local operation.
    if(!port.active())throw new Error("Tab berubah selepas permintaan. Cuba semula untuk mengesahkan.");
    const current=readPendingSnapshot(port.storage,expected.owner);
    if(!current||JSON.stringify(current)!==JSON.stringify(operation))throw new Error("Giliran berubah. Semak semula snapshot.");
    port.storage.removeItem(key(expected.owner));
    return true;
  });
}
