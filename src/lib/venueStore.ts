// Per-venue persistence. Everything a venue owns is namespaced by a
// stable `venueId` (crypto.randomUUID, NOT the display name and NOT
// any file path) so switching venues never carries one venue's state
// into another ("crossing the streams"). Shared-file links live in
// IndexedDB per venue too (see sharedFile.ts). The venue registry
// itself and a few per-user prefs are global.
import type { BookingSnapshot } from '../types';
import { newId } from './id';

export const VENUES_KEY = 'whiteboard-venues';
export const ACTIVE_VENUE_KEY = 'whiteboard-active-venue';

// A stable venue id. Not derived from name (names change/collide) or
// from any local file path (paths differ per machine). Robust in
// insecure contexts (no crypto.randomUUID) via newId().
export type VenueId = string;
export const newVenueId = (): VenueId => newId();

export interface VenueRecord {
  id: VenueId;
  name: string;            // display name; from venue YAML site.name; NOT the key
  createdAt: string;       // ISO
  yaml: string;            // raw venue YAML
  canSeeAllVenues?: boolean; // Phase-2 capability; trust-based, default false
}

// Per-venue localStorage key names. The base name is kept so migration
// can copy a legacy global key into `<base>:<id>`.
export const VENUE_YAML_BASE = 'whiteboard-venue-yaml';
export const BOARD_CACHE_BASE = 'whiteboard-board-cache';
export const MARKUP_BASE = 'whiteboard-markup';
export const REVISION_BASE = 'whiteboard-board-revision';
export const PREVIOUS_IMPORT_BASE = 'whiteboard-previous-import';
export const ROLE_BASE = 'whiteboard-role';
export const EDITOR_SESSION_BASE = 'whiteboard-editor-session';
export const FIT_TO_WIDTH_BASE = 'whiteboard-fit-to-width';

export const venueKey = (base: string, id: VenueId): string => `${base}:${id}`;

export const venueYamlKey = (id: VenueId): string => venueKey(VENUE_YAML_BASE, id);
export const boardCacheKey = (id: VenueId): string => venueKey(BOARD_CACHE_BASE, id);
export const markupKey = (id: VenueId): string => venueKey(MARKUP_BASE, id);
export const revisionKey = (id: VenueId): string => venueKey(REVISION_BASE, id);
export const previousImportKey = (id: VenueId): string => venueKey(PREVIOUS_IMPORT_BASE, id);
export const roleKey = (id: VenueId): string => venueKey(ROLE_BASE, id);
export const editorSessionKey = (id: VenueId): string => venueKey(EDITOR_SESSION_BASE, id);
export const fitToWidthKey = (id: VenueId): string => venueKey(FIT_TO_WIDTH_BASE, id);

// Global (per user / per machine, not per venue).
export const DISPLAY_NAME_KEY = 'whiteboard-display-name';
export const WELCOME_DISMISSED_KEY = 'whiteboard-welcome-dismissed';

// All per-venue localStorage bases, for clearing one venue on removal.
export const VENUE_KEY_BASES = [
  VENUE_YAML_BASE, BOARD_CACHE_BASE, MARKUP_BASE, REVISION_BASE,
  PREVIOUS_IMPORT_BASE, ROLE_BASE, EDITOR_SESSION_BASE, FIT_TO_WIDTH_BASE
] as const;

// Linked-file handle keys in IndexedDB, namespaced per venue.
export const LINKED_BOARD = 'board';
export const LINKED_YAML = 'yaml';
export const LINKED_BOOKINGS = 'bookings';
export const linkedKey = (kind: string, id: VenueId): string => `${kind}:${id}`;

export function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch { return fallback; }
}

export function loadVenues(): VenueRecord[] {
  const list = readJSON<VenueRecord[]>(VENUES_KEY, []);
  return Array.isArray(list) ? list.filter(v => v && typeof v.id === 'string' && typeof v.yaml === 'string') : [];
}
export function saveVenues(venues: VenueRecord[]): void {
  try { localStorage.setItem(VENUES_KEY, JSON.stringify(venues)); } catch { /* storage full/unavailable */ }
}
export function loadActiveVenueId(venues: VenueRecord[]): VenueId | '' {
  try {
    const id = localStorage.getItem(ACTIVE_VENUE_KEY) || '';
    return id && venues.some(v => v.id === id) ? id : (venues[0]?.id ?? '');
  } catch { return venues[0]?.id ?? ''; }
}
export function saveActiveVenueId(id: VenueId | ''): void {
  try { if (id) localStorage.setItem(ACTIVE_VENUE_KEY, id); else localStorage.removeItem(ACTIVE_VENUE_KEY); } catch { /* ignore */ }
}

// Remove every per-venue key for one venue (does not touch disk files
// or other venues).
export function clearVenueStorage(id: VenueId): void {
  try {
    for (const base of VENUE_KEY_BASES) localStorage.removeItem(venueKey(base, id));
  } catch { /* ignore */ }
}

// Copy a legacy global key into `<base>:<id>` when the target is empty.
function migrateKey(base: string, id: VenueId): void {
  try {
    const legacy = localStorage.getItem(base);
    if (legacy != null && localStorage.getItem(venueKey(base, id)) == null) {
      localStorage.setItem(venueKey(base, id), legacy);
    }
  } catch { /* ignore */ }
}

export const LEGACY_VENUE_YAML_KEY = 'whiteboard-venue-yaml';
export const LEGACY_MARKUP_KEY = 'whiteboard-markup';
export const LEGACY_BOARD_CACHE_KEY = 'whiteboard-board-cache';
export const LEGACY_REVISION_KEY = 'whiteboard-board-revision';
export const LEGACY_PREVIOUS_IMPORT_KEY = 'whiteboard-previous-import';
export const LEGACY_ROLE_KEY = 'whiteboard-role';
export const LEGACY_EDITOR_SESSION_KEY = 'whiteboard-editor-session';
// Legacy global linked-file IndexedDB keys (no `:<id>` suffix).
export const LEGACY_LINKED_KEYS = [LINKED_BOARD, LINKED_YAML, LINKED_BOOKINGS] as const;

// Wrap a pre-multi-venue single venue into a VenueRecord. Returns null
// when there is no legacy venue to migrate. Does NOT delete legacy
// keys (safe rollback); leaves them in place.
export function migrateLegacyVenue(venueNameOf: (yaml: string) => string): VenueRecord | null {
  try {
    if (loadVenues().length) return null; // already multi-venue
    const yaml = localStorage.getItem(LEGACY_VENUE_YAML_KEY) || '';
    if (!yaml.trim()) return null;
    const id = newVenueId();
    const record: VenueRecord = { id, name: venueNameOf(yaml) || 'Venue', createdAt: new Date().toISOString(), yaml };
    saveVenues([record]);
    saveActiveVenueId(id);
    // copy per-venue state from legacy globals to per-venue keys
    localStorage.setItem(venueYamlKey(id), yaml);
    migrateKey(BOARD_CACHE_BASE, id);
    migrateKey(MARKUP_BASE, id);
    migrateKey(REVISION_BASE, id);
    migrateKey(PREVIOUS_IMPORT_BASE, id);
    migrateKey(ROLE_BASE, id);
    migrateKey(EDITOR_SESSION_BASE, id);
    // role legacy 'master' -> 'editor' handled at read time.
    return record;
  } catch { return null; }
}

// Snapshot type re-export for callers.
export type { BookingSnapshot };

// Full reset (local only): remove every app-owned key (`whiteboard-*`,
// including all per-venue keys + registry + legacy) from localStorage.
// Does NOT touch files on disk or shared folders, other machines, or
// other users. IndexedDB `whiteboard-linked-files` is dropped by the
// caller. Non-app keys on this origin are left alone.
export const APP_KEY_PREFIX = 'whiteboard-';
// Legacy key from an old version; app never reads it. `sharedFile`
// drops `history` on load. Pruned to reclaim quota (can be ~2MB).
export const LEGACY_IMPORT_HISTORY_KEY = 'whiteboard-import-history';
// Safe localStorage write: never throw (QuotaExceededError /
// SecurityError / unavailable). Returns whether it was stored.
export function safeSetItem(key: string, value: string): boolean {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}
// Remove a stale key, ignoring failures.
export function safeRemoveItem(key: string): void {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}
export function clearAllAppStorage(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(APP_KEY_PREFIX)) keys.push(k);
    }
    for (const k of keys) localStorage.removeItem(k);
  } catch { /* ignore */ }
}
