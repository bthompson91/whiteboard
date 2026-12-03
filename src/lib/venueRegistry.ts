// Phase 2 — shared venue registry. A single "main setup file" (the
// shared manifest `whiteboard-venues.json`) in a globally synced
// folder lists EVERYONE's venues, so a permitted set of users
// ("certain users" — here a trio) can see every venue, not just their
// own. There is no backend: sharing is shared FILES in a synced folder
// + per-machine browser handles.
//
// The manifest carries venue IDENTITY + PORTABLE RELATIVE NAMES ONLY —
// never a machine-specific absolute path (paths differ per system;
// shortcuts/synced-copy folders resolve to different local roots).
// Actual file resolution is per machine (IndexedDB handles keyed by
// `kind:<venueId>`), so different local paths + synced shortcuts are
// fine. Editing a venue still requires that venue's own per-venue
// single-editor lock; seeing everyone's venues is read across venues.
import {
  LinkedFileHandle, readLinkedFile, writeLinkedFile
} from './sharedFile';

export const REGISTRY_FORMAT = 'whiteboard-venues';
export const REGISTRY_VERSION = 1;
export const REGISTRY_FILENAME = 'whiteboard-venues.json';
// Global (not per-venue) IndexedDB key for the manifest handle.
export const REGISTRY_HANDLE_KEY = 'registry';
// Per-user trust-based capability key (no real auth in a static app).
export const CAN_SEE_ALL_VENUES_KEY = 'whiteboard-can-see-all-venues';

// One shared venue. `id` is stable across machines (NOT path-derived).
// `folder`/`yaml`/`board`/`bookings` are PORTABLE relative names within
// that venue's own folder, not absolute paths. No machine-specific
// data. Per-venue contents live in each venue's own synced folder.
export interface SharedVenueEntry {
  id: string;
  name: string;
  folder?: string;      // relative subfolder name for this venue, not an absolute root
  yaml?: string;        // venue YAML filename
  board?: string;       // shared board JSON(.gz) filename
  bookings?: string;    // bookings-export filename
  addedBy?: string;
  addedAt?: string;     // ISO
  canSeeAllVenues?: boolean;
}

export interface VenueRegistry {
  format: typeof REGISTRY_FORMAT;
  version: number;
  venues: SharedVenueEntry[];
  // The trio (or any names) allowed to see EVERYONE's venues, not just
  // their own. TRUST-BASED advisory — not a security boundary without
  // a backend. Matched against the local display name.
  multiVenueAdmins?: string[];
}

export const emptyRegistry = (): VenueRegistry => ({ format: REGISTRY_FORMAT, version: REGISTRY_VERSION, venues: [] });

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length ? v : undefined);

// Validate + normalise a parsed manifest. Throws on the wrong format.
// Drops any machine-specific absolute paths a hand-edited file might
// contain (keeps only portable relative names). Never trusts contents.
export function parseRegistry(text: string): VenueRegistry {
  const data = JSON.parse(text) as unknown;
  if (!isObj(data) || data.format !== REGISTRY_FORMAT) throw new Error('This file is not a Whiteboard venue registry.');
  const rawVenues = Array.isArray(data.venues) ? data.venues : [];
  const venues: SharedVenueEntry[] = [];
  const seen = new Set<string>();
  for (const raw of rawVenues) {
    if (!isObj(raw)) continue;
    const id = str(raw.id);
    const name = str(raw.name);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    venues.push({
      id, name,
      ...(str(raw.folder) ? { folder: portableName(str(raw.folder)!) } : {}),
      ...(str(raw.yaml) ? { yaml: baseName(str(raw.yaml)!) } : {}),
      ...(str(raw.board) ? { board: baseName(str(raw.board)!) } : {}),
      ...(str(raw.bookings) ? { bookings: baseName(str(raw.bookings)!) } : {}),
      ...(str(raw.addedBy) ? { addedBy: str(raw.addedBy) } : {}),
      ...(str(raw.addedAt) ? { addedAt: str(raw.addedAt) } : {}),
      ...(raw.canSeeAllVenues === true ? { canSeeAllVenues: true } : {})
    });
  }
  const admins = Array.isArray(data.multiVenueAdmins) ? data.multiVenueAdmins.filter((x): x is string => typeof x === 'string') : [];
  return { format: REGISTRY_FORMAT, version: REGISTRY_VERSION, venues, ...(admins.length ? { multiVenueAdmins: admins } : {}) };
}

// Strip any absolute path / drive / scheme: keep only a relative name.
function baseName(p: string): string {
  const cleaned = p.replace(/\\/g, '/');
  const parts = cleaned.split('/').filter(Boolean);
  return parts[parts.length - 1] || p;
}
function portableName(p: string): string {
  // a relative subfolder name only; drop machine-specific absolute
  // roots (drive letter, leading '/', '~') and '..' escapes.
  const cleaned = p.replace(/\\/g, '/');
  if (/^[a-zA-Z]:\//.test(cleaned) || cleaned.startsWith('/') || cleaned.startsWith('~')) return baseName(cleaned);
  return cleaned.split('/').filter(seg => seg && seg !== '.' && seg !== '..').join('/');
}

export function serializeRegistry(reg: VenueRegistry): string {
  return JSON.stringify(reg, null, 2);
}

// Is this user allowed to see EVERYONE's venues (not just their own)?
// Trust-based; no real auth. Checks registry admins + per-user flag +
// localStorage override.
export function canSeeAllVenues(userName: string, reg: VenueRegistry | null, localFlag = false): boolean {
  if (localFlag) return true;
  const name = userName.trim().toLowerCase();
  if (name && (reg?.multiVenueAdmins || []).some(a => a.trim().toLowerCase() === name)) return true;
  return false;
}

// Merge own local venues + shared registry venues. Own (with local
// keyed state) wins on id collision; shared-only entries are surfaced
// for discovery. `canSeeAll` gates whether shared-only venues are
// included. Nothing is written; this is read-only discovery.
export function mergeVenues(
  local: { id: string; name: string }[],
  shared: SharedVenueEntry[],
  canSeeAll: boolean
): { id: string; name: string; shared?: SharedVenueEntry; own: boolean }[] {
  const localIds = new Set(local.map(v => v.id));
  const out: { id: string; name: string; shared?: SharedVenueEntry; own: boolean }[] =
    local.map(v => ({ id: v.id, name: v.name, own: true, ...(shared.find(s => s.id === v.id) ? { shared: shared.find(s => s.id === v.id)! } : {}) }));
  if (!canSeeAll) return out;
  for (const s of shared) {
    if (localIds.has(s.id)) continue;
    out.push({ id: s.id, name: s.name, shared: s, own: false });
  }
  return out;
}

export async function readRegistryFile(handle: LinkedFileHandle): Promise<VenueRegistry> {
  const bytes = await readLinkedFile(handle);
  const text = new TextDecoder().decode(bytes);
  return parseRegistry(text);
}

export async function writeRegistryFile(handle: LinkedFileHandle, reg: VenueRegistry): Promise<void> {
  await writeLinkedFile(handle, serializeRegistry(reg), 'application/json');
}

// Insert/update one venue in a registry (no-op shape). Returns a new
// registry; caller persists it (only if writable + permitted).
export function upsertVenue(reg: VenueRegistry, entry: SharedVenueEntry): VenueRegistry {
  const rest = reg.venues.filter(v => v.id !== entry.id);
  return { ...reg, venues: [...rest, entry] };
}
export function removeVenueFromRegistry(reg: VenueRegistry, id: string): VenueRegistry {
  return { ...reg, venues: reg.venues.filter(v => v.id !== id) };
}
