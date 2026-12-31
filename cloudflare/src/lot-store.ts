/* D1 repository foundation. For trusted server-side use only; deliberately not
 * exported as an HTTP Worker and not wired to the production UI. The caller
 * MUST derive ownerId from a verified server session, not request JSON or URL.
 * D1's SQLite engine does not have Supabase RLS; these scoped SQL statements
 * are the data-plane boundary, with real authentication still a release gate. */

export interface D1Statement {
  bind(...values: (string | number | null)[]): D1Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
}
export interface D1DatabasePort { prepare(sql: string): D1Statement }
export interface LotGeometry { label: string; coordinates: { lat: number; lng: number }[] }
export interface StoredLot {
  id: string;
  revision: number;
  payload: string;
  mutation_id: string;
  updated_at: string;
  deleted_at: string | null;
}
type Result = { status: "saved" | "unchanged"; record: StoredLot } | { status: "conflict" | "not_found" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS = "id, revision, payload, mutation_id, updated_at, deleted_at";
const MAX_COORDINATES = 5000;
const MAX_BYTES = 180000;

function uuid(value: string): void { if (!UUID.test(value)) throw new Error("Invalid stable UUID"); }
function owner(value: string): void { if (typeof value !== "string" || !value.trim() || value.length > 160) throw new Error("Verified owner required"); }
function revision(value: number): void { if (!Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER) throw new Error("Invalid revision"); }
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}
function exactKeys(value: Record<string, unknown>, expected: string[]): boolean {
  return Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
}
/** Store only explicitly allowed geometry fields. Sensitive documents/parties,
 * device GPS records, official status, or user-supplied owner are not accepted. */
export function serializeGeometry(value: unknown): string {
  if (!isRecord(value) || !exactKeys(value, ["label", "coordinates"]) || typeof value.label !== "string" || !value.label.trim() || value.label.length > 160 || !Array.isArray(value.coordinates) || value.coordinates.length < 3 || value.coordinates.length > MAX_COORDINATES) {
    throw new Error("Invalid lot geometry");
  }
  const coordinates = value.coordinates.map(point => {
    if (!isRecord(point) || !exactKeys(point, ["lat", "lng"]) || typeof point.lat !== "number" || typeof point.lng !== "number" || !Number.isFinite(point.lat) || !Number.isFinite(point.lng) || Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) throw new Error("Invalid coordinate");
    return { lat: point.lat, lng: point.lng };
  });
  if (new Set(coordinates.map(p => `${p.lat},${p.lng}`)).size < 3) throw new Error("At least three distinct coordinates are required");
  const json = JSON.stringify({ label: value.label.trim(), coordinates });
  if (new TextEncoder().encode(json).length > MAX_BYTES) throw new Error("Geometry exceeds sync size limit");
  return json;
}

export class LotStore {
  private readonly db: D1DatabasePort;
  private readonly verifiedOwnerId: string;
  constructor(db: D1DatabasePort, verifiedOwnerId: string) {
    owner(verifiedOwnerId);
    this.db = db;
    this.verifiedOwnerId = verifiedOwnerId;
  }

  private async getAny(id: string): Promise<StoredLot | null> {
    uuid(id);
    return this.db.prepare(`SELECT ${FIELDS} FROM lot_snapshots WHERE owner_id = ? AND id = ?`).bind(this.verifiedOwnerId, id).first<StoredLot>();
  }

  async get(id: string): Promise<StoredLot | null> {
    const row = await this.getAny(id);
    return row && !row.deleted_at ? row : null;
  }

  async list(limit = 25): Promise<StoredLot[]> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new Error("Invalid page size");
    return (await this.db.prepare(`SELECT ${FIELDS} FROM lot_snapshots WHERE owner_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC, id LIMIT ?`).bind(this.verifiedOwnerId, limit).all<StoredLot>()).results;
  }

  async create(id: string, mutationId: string, input: unknown): Promise<Result> {
    uuid(id); uuid(mutationId);
    const payload = serializeGeometry(input);
    const created = await this.db.prepare(`INSERT INTO lot_snapshots(owner_id, id, revision, payload, mutation_id) VALUES (?, ?, 1, ?, ?) ON CONFLICT(owner_id,id) DO NOTHING RETURNING ${FIELDS}`).bind(this.verifiedOwnerId, id, payload, mutationId).first<StoredLot>();
    if (created) return { status: "saved", record: created };
    const prior = await this.getAny(id);
    if (prior && prior.revision === 1 && !prior.deleted_at && prior.mutation_id === mutationId && prior.payload === payload) return { status: "unchanged", record: prior };
    return { status: "conflict" };
  }

  async update(id: string, expectedRevision: number, mutationId: string, input: unknown): Promise<Result> {
    uuid(id); uuid(mutationId); revision(expectedRevision);
    const payload = serializeGeometry(input);
    const updated = await this.db.prepare(`UPDATE lot_snapshots SET revision = revision + 1, payload = ?, mutation_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL AND mutation_id <> ? RETURNING ${FIELDS}`).bind(payload, mutationId, this.verifiedOwnerId, id, expectedRevision, mutationId).first<StoredLot>();
    if (updated) return { status: "saved", record: updated };
    const prior = await this.getAny(id);
    if (!prior || prior.deleted_at) return { status: "not_found" };
    if (prior.revision === expectedRevision + 1 && prior.mutation_id === mutationId && prior.payload === payload) return { status: "unchanged", record: prior };
    return { status: "conflict" };
  }

  async delete(id: string, expectedRevision: number, mutationId: string): Promise<Result> {
    uuid(id); uuid(mutationId); revision(expectedRevision);
    const deleted = await this.db.prepare(`UPDATE lot_snapshots SET revision = revision + 1, payload = '{}', mutation_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL AND mutation_id <> ? RETURNING ${FIELDS}`).bind(mutationId, this.verifiedOwnerId, id, expectedRevision, mutationId).first<StoredLot>();
    if (deleted) return { status: "saved", record: deleted };
    const prior = await this.getAny(id);
    if (!prior) return { status: "not_found" };
    if (prior.deleted_at && prior.revision === expectedRevision + 1 && prior.mutation_id === mutationId) return { status: "unchanged", record: prior };
    return { status: "conflict" };
  }
}
