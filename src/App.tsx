import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, format } from 'date-fns';
import BookingGrid from './components/BookingGrid';
import ImportReviewPanel from './components/ImportReviewPanel';
import MarkupLayer from './components/MarkupLayer';
import PrintView from './components/PrintView';
import SetupWizard from './components/SetupWizard';
import Toolbar from './components/Toolbar';
import ConfigurationPage from './components/ConfigurationPage';
import { BoardRole, Booking, EditorLock, JobEntry, MarkupItem } from './types';
import { newId } from './lib/id';
import {
  ImportResult,
  parseBookingWorkbook,
  savePreviousImport,
  readPreviousImport,
  readBoardCache
} from './lib/bookingImport';
import { BookingChange, compareImports } from './lib/importComparison';
import { mergeMatchedBooking } from './lib/reviewApply';
import { applyTimetargetRows, parseTimetargetWorkbook, TimetargetSkipped } from './lib/timetargetImport';
import { parseJobsText, parseJobsWorkbook, JobsParsed, JobsSkipped } from './lib/jobsImport';
import { buildWeekendNotesDocx, overnightWindow } from './lib/weekendNotes';
import { clearMarkupOfType, countMarkupOfType } from './lib/markup';
import {
  createSharedFile,
  deleteLinkedHandle,
  downloadSharedFile,
  hasFileSystemAccess,
  loadLinkedHandle,
  migrateLinkedKey,
  parseSharedFile,
  pickLinkedFile,
  pickLinkedFileToSave,
  readSharedFileFromHandle,
  readLinkedFile,
  isGzipBytes,
  gzNameFor,
  saveLinkedHandle,
  writeLinkedFile,
  writeSharedFileToHandle,
  LinkedFileHandle,
  StoredFileHandle
} from './lib/sharedFile';
import { parseVenueConfig } from './lib/venueConfig';
import { boardSettings, readConfiguration } from './lib/configuration';
import {
  VenueRegistry, SharedVenueEntry, emptyRegistry, canSeeAllVenues, mergeVenues,
  readRegistryFile, writeRegistryFile, upsertVenue, removeVenueFromRegistry,
  REGISTRY_FORMAT, REGISTRY_VERSION, REGISTRY_FILENAME, REGISTRY_HANDLE_KEY, CAN_SEE_ALL_VENUES_KEY
} from './lib/venueRegistry';
import {
  VenueRecord, VenueId, newVenueId, loadVenues, saveVenues, loadActiveVenueId, saveActiveVenueId,
  markupKey, boardCacheKey, revisionKey, previousImportKey, roleKey, editorSessionKey, fitToWidthKey, venueYamlKey,
  clearVenueStorage, clearAllAppStorage, migrateLegacyVenue,
  safeSetItem, safeRemoveItem, LEGACY_IMPORT_HISTORY_KEY,
  linkedKey, LINKED_BOARD, LINKED_YAML, LINKED_BOOKINGS, LEGACY_LINKED_KEYS,
  WELCOME_DISMISSED_KEY, DISPLAY_NAME_KEY
} from './lib/venueStore';
// The editor lock: only one editor at a time. The lock lives in the
// shared board file and is refreshed every 30s while someone is the
// editor; a lock older than this is stale and can be taken over, so a
// browser that closed without releasing does not lock everyone out.
const EDITOR_LOCK_TTL_MS = 120000;
const EDITOR_LOCK_HEARTBEAT_MS = 30000;
const LINKED_DB_NAME = 'whiteboard-linked-files';
// Wrap a pre-multi-venue single venue into a VenueRecord (keyed per
// venue, nothing carried across), then read the registry + active id.
function startup(): { venues: VenueRecord[]; activeId: VenueId | ''; error: string | null } {
  try {
    // Prune stale `whiteboard-import-history` (app never reads it; frees quota).
    safeRemoveItem(LEGACY_IMPORT_HISTORY_KEY);
    migrateLegacyVenue(text => { try { return parseVenueConfig(text).name; } catch { return 'Venue'; } });
    const venues = loadVenues();
    const activeId = loadActiveVenueId(venues);
    const active = venues.find(v => v.id === activeId);
    if (active) readConfiguration(active.yaml); // validate; throws -> error
    return { venues, activeId, error: null };
  } catch (e) {
    const venues = loadVenues();
    return { venues, activeId: loadActiveVenueId(venues), error: e instanceof Error ? e.message : String(e) };
  }
}
function storedMarkup(id: VenueId): MarkupItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(markupKey(id)) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
function storedBoard(id: VenueId): Booking[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(boardCacheKey(id)) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
function storedRole(id: VenueId): BoardRole {
  try {
    const stored = localStorage.getItem(roleKey(id));
    // The old 'master' role is gone; a stored one falls back to editor.
    if (stored === 'master') return 'editor';
    return stored === 'viewer' || stored === 'editor' ? stored : 'viewer';
  } catch { return 'viewer'; }
}
function storedFitToWidth(id: VenueId): boolean {
  try { return localStorage.getItem(fitToWidthKey(id)) === '1'; } catch { return false; }
}
export default function App() {
  const [initial] = useState(startup);
  // Multi-venue registry. A stable venueId keys all per-venue state;
  // switching venues never crosses streams. Any user, any number.
  const [venues, setVenues] = useState<VenueRecord[]>(initial.venues);
  const [activeVenueId, setActiveVenueId] = useState<VenueId | ''>(initial.activeId);
  const activeVenue = venues.find(v => v.id === activeVenueId) || null;
  const yamlText = activeVenue?.yaml ?? '';
  // True while a venue switch is in flight: persistence + auto-save
  // effects no-op so nothing from one venue is written into another.
  const switchingRef = useRef(false);
  const autoSaveTimerRef = useRef<number | null>(null);
  // Cancellation token: only the latest venue switch applies state.
  const switchTokenRef = useRef(0);
  // Skip the `[activeVenueId]` restore effect once when `switchVenue`
  // already restored incoming itself (avoid restoring twice).
  const skipRestoreRef = useRef<VenueId | '' | null>(null);
  // UI-facing "switching…" state (separate from internal switchingRef shield).
  const [switching, setSwitching] = useState(false);
  // Defensive: a stored venue YAML that no longer validates must not
  // crash the render; show no venue instead (error surfaces separately).
  const venue = useMemo(() => {
    if (!yamlText) return null;
    try { return parseVenueConfig(yamlText); } catch { return null; }
  }, [yamlText]);
  const settings = useMemo(() => {
    if (!yamlText) return null;
    try { return boardSettings(readConfiguration(yamlText)); } catch { return null; }
  }, [yamlText]);
  const roomWidthUnits = useMemo(
    () => venue?.rooms.map(room => settings?.room_width_units[settings.room_types[room.id.trim()] || 'other'] || 1.2),
    [venue, settings]
  );
  const roomTypes = useMemo(
    () => venue?.rooms.map(room => settings?.room_types[room.id.trim()] || 'other'),
    [venue, settings]
  );
  const [role, setRole] = useState<BoardRole>(() => initial.activeId ? storedRole(initial.activeId) : 'viewer');
  // The editor lock, as this browser last saw it. A per-venue session
  // id that survives reloads, so this browser recognises its own lock
  // after a refresh instead of thinking someone else holds it.
  const [editorSessionId, setEditorSessionId] = useState<string>(() => {
    if (!initial.activeId) return newId();
    const key = editorSessionKey(initial.activeId);
    const stored = localStorage.getItem(key);
    if (stored) return stored;
    const id = newId();
    localStorage.setItem(key, id);
    return id;
  });
  const [editorLock, setEditorLock] = useState<EditorLock | null>(null);
  const editorLockRef = useRef<EditorLock | null>(null);
  editorLockRef.current = editorLock;
  const [pendingRole, setPendingRole] = useState<BoardRole | null>(null);
  // Someone else holds a fresh editor lock, and the user asked to
  // switch to editor anyway: this is the override dialog, with the
  // holder's name and when they took the lock.
  const [lockConflict, setLockConflict] = useState<{ name: string; at: number } | null>(null);
  // The name shown on the editor lock, so other devices can see who is
  // editing. It falls back to the old contributor name when present.
  const [displayName, setDisplayName] = useState(() => localStorage.getItem(DISPLAY_NAME_KEY) || localStorage.getItem('whiteboard-contributor-name') || 'Editor');
  const [bookings, setBookings] = useState<Booking[]>(() => initial.activeId ? storedBoard(initial.activeId) : []);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [lastImport, setLastImport] = useState<ImportResult | null>(null);
  const [pendingReview, setPendingReview] = useState<ImportResult | null>(null);
  const [linkHistory, setLinkHistory] = useState<ImportResult[]>([]);
  const [revision, setRevision] = useState<number>(() => initial.activeId ? (Number(localStorage.getItem(revisionKey(initial.activeId))) || 1) : 1);
  const [markup, setMarkup] = useState<MarkupItem[]>(() => initial.activeId ? storedMarkup(initial.activeId) : []);
  const [editingEnabled, setEditingEnabled] = useState(false);
  const [markupMode, setMarkupMode] = useState<'none' | 'text' | 'arrow'>('none');
  // Show hidden bookings on the board (faded, dashed) even while the
  // board is locked, so they can be found and — once unlocked —
  // restored from the inspector. Hidden bookings already show while
  // unlocked; this is the explicit toggle issue #2 asks for.
  const [showHidden, setShowHidden] = useState(false);
  // Fit to width is a per-venue view preference on this machine: a wide
  // venue can fit on the wall display while another keeps its standard
  // unit width and scrolls. It is not venue data, so it stays local.
  const [fitToWidth, setFitToWidth] = useState(() => initial.activeId ? storedFitToWidth(initial.activeId) : false);
  useEffect(() => {
    setFitToWidth(activeVenueId ? storedFitToWidth(activeVenueId) : false);
  }, [activeVenueId]);
  const toggleFitToWidth = () => {
    const next = !fitToWidth;
    setFitToWidth(next);
    if (activeVenueId) {
      try { localStorage.setItem(fitToWidthKey(activeVenueId), next ? '1' : '0'); } catch { /* ignore */ }
    }
  };
  // Paint mode: the editor picks a salesperson in the top bar, then
  // clicks blocks to paint them in that colour. Turning it on picks
  // the first salesperson so it is ready to paint straight away.
  const [paintMode, setPaintMode] = useState(false);
  const [paintSalespersonId, setPaintSalespersonId] = useState('');
  const [paintApplyAll, setPaintApplyAll] = useState(false);
  // Salesperson filter, for viewer and editor alike: when one is
  // picked, every other block dims to 25% opacity.
  const [filterSalespersonId, setFilterSalespersonId] = useState('');
  // The filter's focus window starts at the previous day: only the
  // filtered salesperson's blocks from yesterday onward stay full, and
  // only annotations anchored to one of those blocks stay full. Older
  // blocks and annotations dim too. The cells are "date|roomId" keys.
  const yesterday = format(addDays(new Date(), -1), 'yyyy-MM-dd');
  const highlightedCells = useMemo(() => {
    const cells = new Set<string>();
    if (!filterSalespersonId) return cells;
    for (const b of bookings) {
      if (b.salespersonId !== filterSalespersonId || b.date < yesterday) continue;
      for (const roomId of b.roomIds || [b.roomId]) cells.add(`${b.date}|${roomId}`);
    }
    return cells;
  }, [bookings, filterSalespersonId, yesterday]);
  const togglePaintMode = () => {
    if (!paintMode && !paintSalespersonId && settings?.salespeople?.length) {
      setPaintSalespersonId(settings.salespeople[0].id);
    }
    setPaintMode(!paintMode);
  };
  const [error, setError] = useState<string | null>(initial.error);
  const [configurationOpen, setConfigurationOpen] = useState(false);
  // The first-time setup wizard: creating a venue from its booking
  // file. It opens from the Link files panel, and on first run — when
  // no venue YAML has ever been stored and the welcome has not been
  // dismissed — the welcome offers it instead of the empty board.
  const [setupWizardOpen, setSetupWizardOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(() => !initial.activeId && !localStorage.getItem(WELCOME_DISMISSED_KEY));
  const dismissWelcome = () => {
    localStorage.setItem(WELCOME_DISMISSED_KEY, '1');
    setWelcomeOpen(false);
  };
  // The linked files. The board works from two files that sit in one
  // folder: the bookings export and the venue YAML. The board JSON
  // itself is a third file the editor publishes. Each is a File System
  // Access handle, kept in a ref (handles are not serialisable), with
  // the linked filename in state so the toolbar can show it. The
  // handles last for this page load; linking again after a reload
  // picks the same files.
  const boardHandleRef = useRef<LinkedFileHandle | null>(null);
  const yamlHandleRef = useRef<LinkedFileHandle | null>(null);
  const bookingsHandleRef = useRef<LinkedFileHandle | null>(null);
  // The Today button lives in the Toolbar, but the scroll itself lives
  // in BookingGrid, where the rows are. This ref carries the scroll
  // function up so the button can call it.
  const scrollToTodayRef = useRef<(() => void) | null>(null);
  const [linkedFiles, setLinkedFiles] = useState<{ board: string | null; yaml: string | null; bookings: string | null }>({ board: null, yaml: null, bookings: null });
  const [linkFilesOpen, setLinkFilesOpen] = useState(false);
  // Print view: a paper-friendly board for a chosen date range, built
  // for Print -> Save as PDF. The dialog picks the range (defaulting
  // to the bookings on the board); confirming opens the print view.
  const [printDialogOpen, setPrintDialogOpen] = useState(false);
  // The last TimeTarget import's result, shown as a summary dialog.
  const [timetargetResult, setTimetargetResult] = useState<{ added: number; updated: number; skipped: TimetargetSkipped[] } | null>(null);
  // The sales system's jobs list, kept in the shared board file so
  // every editor sees it and the inspector can offer possible matches.
  const [jobs, setJobs] = useState<JobEntry[]>([]);
  const [jobsImportedAt, setJobsImportedAt] = useState<string | null>(null);
  // The last Jobs import's result, shown as a summary dialog.
  const [jobsResult, setJobsResult] = useState<{ count: number; skipped: JobsSkipped[] } | null>(null);
  const [jobsPasteOpen, setJobsPasteOpen] = useState(false);
  const [jobsPasteText, setJobsPasteText] = useState('');
  const [jobsPasteError, setJobsPasteError] = useState<string | null>(null);
  const [printStart, setPrintStart] = useState('');
  const [printEnd, setPrintEnd] = useState('');
  const [printRange, setPrintRange] = useState<{ start: string; end: string } | null>(null);
  const openPrintDialog = () => {
    const dates = bookings.map(b => b.date).sort();
    const today = format(new Date(), 'yyyy-MM-dd');
    const start = dates[0] || today;
    const last = dates[dates.length - 1] || format(addDays(new Date(), 6), 'yyyy-MM-dd');
    // The printout is one sheet, so the range is at most two weeks.
    const maxEnd = format(addDays(new Date(`${start}T12:00:00`), 13), 'yyyy-MM-dd');
    setPrintStart(start);
    setPrintEnd(last > maxEnd ? maxEnd : last);
    setPrintDialogOpen(true);
  };
  const [saving, setSaving] = useState(false);
  // Restore the linked files from the previous session. Handles are
  // kept in IndexedDB — they cannot go in localStorage, which only
  // holds strings — so the links survive a reload and a new version of
  // the app. A stored handle is only reused when the browser still
  // grants permission for it; otherwise it stays unlinked and the Link
  // files button shows red until it is linked again.
  // Restore this venue's linked files (per-venue IndexedDB keys). On a
  // venue switch the linked-files hook below re-runs for the incoming id.
  const restoreLinkedForVenue = async (id: VenueId, cancelledRef: { current: boolean }) => {
    if (!hasFileSystemAccess() || !id) return;
    // `switchVenue` already restores incoming once; don't restore twice.
    if (switchingRef.current) return;
    if (skipRestoreRef.current === id) { skipRestoreRef.current = null; return; }
    const entries: { kind: string; storeKey: string; ref: React.MutableRefObject<LinkedFileHandle | null>; mode: 'read' | 'readwrite'; field: 'board' | 'yaml' | 'bookings' }[] = [
      { kind: LINKED_BOARD, storeKey: linkedKey(LINKED_BOARD, id), ref: boardHandleRef, mode: 'readwrite', field: 'board' },
      { kind: LINKED_YAML, storeKey: linkedKey(LINKED_YAML, id), ref: yamlHandleRef, mode: 'readwrite', field: 'yaml' },
      { kind: LINKED_BOOKINGS, storeKey: linkedKey(LINKED_BOOKINGS, id), ref: bookingsHandleRef, mode: 'read', field: 'bookings' }
    ];
    // restore the three handles in PARALLEL, not in series
    await Promise.all(entries.map(async ({ storeKey, ref, mode, field }) => {
      try {
        const handle = await loadLinkedHandle(storeKey);
        if (!handle || cancelledRef.current) return;
        const stored = handle as StoredFileHandle;
        const permission = typeof stored.queryPermission === 'function'
          ? await stored.queryPermission({ mode })
          : 'granted';
        if (permission !== 'granted') return;
        ref.current = handle;
        setLinkedFiles(current => ({ ...current, [field]: handle.name }));
      } catch { /* A stored handle that cannot be read stays unlinked. */ }
    }));
    // Re-read THIS venue's shared board so its own jobs list, lock and
    // board are restored; nothing is written back until we've read, so
    // a per-venue jobs list can't be persisted as empty by a reload.
    let boardBookings: Booking[] = [];
    if (boardHandleRef.current && !cancelledRef.current) {
      try {
        const shared = await readSharedFileFromHandle(boardHandleRef.current);
        if (!cancelledRef.current) {
          boardBookings = shared.bookings;
          setBookings(shared.bookings);
          setMarkup(shared.markup || []);
          setRevision(c => Math.max(c, shared.revision));
          setJobs(shared.jobs || []);
          setJobsImportedAt(shared.jobsImportedAt || null);
          setEditorLock(shared.editorLock ?? null);
        }
      } catch { /* board unreadable; keep keyed cache */ }
    }
    // A linked bookings export just works: if the board came up empty,
    // read the export and put its bookings on the board automatically.
    // Nobody should have to find an Import button to see their bookings.
    if (!boardBookings.length && bookingsHandleRef.current && !cancelledRef.current) {
      try {
        const record = venues.find(v => v.id === id);
        const venueConfig = record ? parseVenueConfig(record.yaml) : null;
        if (venueConfig) {
          const previousBookings = readBoardCache(id).length ? readBoardCache(id) : (readPreviousImport(id)?.bookings || []);
          const result = await parseBookingWorkbook(await bookingsHandleRef.current.getFile(), venueConfig, { previousBookings });
          if (!cancelledRef.current && result.bookings.length) {
            setBookings(result.bookings);
            savePreviousImport(id, result.bookings);
            setLastImport(result);
            setRevision(c => c + 1);
            setError(null);
          } else if (!cancelledRef.current) {
            setError(`No bookings could be read from ${bookingsHandleRef.current.name}.`);
          }
        }
      } catch (e) {
        if (!cancelledRef.current) setError(e instanceof Error ? e.message : String(e));
      }
    }
  };
  // One-time migration of legacy global linked handles to per-venue keys.
  const legacyMigratedRef = useRef(false);
  useEffect(() => {
    if (!hasFileSystemAccess() || legacyMigratedRef.current || !activeVenueId) return;
    legacyMigratedRef.current = true;
    (async () => {
      for (const legacy of LEGACY_LINKED_KEYS) {
        const kind = legacy; // 'board' | 'yaml' | 'bookings'
        try { await migrateLinkedKey(kind, linkedKey(kind, activeVenueId)); } catch { /* ignore */ }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVenueId]);
  // Restore linked files on mount and whenever the active venue changes.
  useEffect(() => {
    if (!hasFileSystemAccess()) return;
    const cancelledRef = { current: false };
    (async () => { await restoreLinkedForVenue(activeVenueId, cancelledRef); })();
    return () => { cancelledRef.current = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVenueId]);
  // Per-venue persistence. Writes go to `<base>:<venueId>`; nothing is
  // written across venues, and nothing is written mid-switch.
  useEffect(() => {
    if (switchingRef.current || !activeVenueId) return;
    try { localStorage.setItem(markupKey(activeVenueId), JSON.stringify(markup)); }
    catch { setError('Markup could not be saved in this browser. It remains available until this page is closed.'); }
  }, [markup, activeVenueId]);
  useEffect(() => {
    if (switchingRef.current || !activeVenueId) return;
    localStorage.setItem(roleKey(activeVenueId), role);
  }, [role, activeVenueId]);
  useEffect(() => {
    if (switchingRef.current) return;
    localStorage.setItem(DISPLAY_NAME_KEY, displayName);
  }, [displayName]);
  useEffect(() => {
    if (switchingRef.current || !activeVenueId) return;
    // safeSetItem never throws; surface real cause, don't break app.
    let json: string;
    try { json = JSON.stringify(bookings); } catch { setError('The local board cache could not be saved in this browser.'); return; }
    const ok = safeSetItem(boardCacheKey(activeVenueId), json);
    if (ok) setError(current => current === 'The local board cache could not be saved in this browser.' ? null : current);
    else setError('The local board cache could not be saved in this browser. (Local storage is full or unavailable; the shared board file is the real backup.)');
  }, [bookings, activeVenueId]);
  useEffect(() => {
    // The previous import is what a re-import carries colour, salesperson
    // and other edits from, so it must track the board, not just the last
    // publish. Per-venue keyed; an empty board never wipes it.
    if (switchingRef.current || !activeVenueId) return;
    if (bookings.length) savePreviousImport(activeVenueId, bookings);
  }, [bookings, activeVenueId]);
  useEffect(() => {
    if (switchingRef.current || !activeVenueId) return;
    localStorage.setItem(revisionKey(activeVenueId), String(revision));
  }, [revision, activeVenueId]);
  // Constantly write the board back to its linked file. The editor owns
  // the board file, so only the editor auto-writes it. Debounced, so
  // dragging a colour across several bookings does not write on every
  // keystroke. Markup rides along in the same file, so a note or arrow
  // drawn on one device shows on every device that reads the board.
  // The editor lock rides along too, so every device can see who is
  // editing.
  useEffect(() => {
    // Only the ACTIVE venue's editor writes, only to the ACTIVE venue's
    // own board handle, and never mid-switch. Capture the handle now so
    // a later venue switch cannot redirect this write into another
    // venue's board file.
    if (switchingRef.current) return;
    const handle = boardHandleRef.current;
    // Never auto-write an empty board over the linked file: an empty
    // in-memory board usually means the file has not been read yet,
    // and writing it would wipe everyone's bookings.
    if (!handle || role !== 'editor' || bookings.length === 0) return;
    const timer = window.setTimeout(() => {
      writeSharedFileToHandle(handle, createSharedFile(bookings, revision, markup, editorLock, jobs, jobsImportedAt)).catch(e => {
        setError(e instanceof Error ? e.message : String(e));
      });
    }, 500);
    autoSaveTimerRef.current = timer;
    return () => { window.clearTimeout(timer); if (autoSaveTimerRef.current === timer) autoSaveTimerRef.current = null; };
  }, [bookings, revision, markup, editorLock, role, jobs, jobsImportedAt, activeVenueId]);
  const saveConfiguration = (text: string, renames: Record<string,string> = {}) => {
    readConfiguration(text);
    const parsed = parseVenueConfig(text);
    // Per-venue storage + update this venue's record; no global key.
    if (activeVenueId) {
      localStorage.setItem(venueYamlKey(activeVenueId), text);
      const id = activeVenueId;
      const name = parsed.name;
      const next = venues.map(v => v.id === id ? { ...v, name, yaml: text } : v);
      setVenues(next);
      saveVenues(next);
    }
    // A room renamed in Configuration keeps its bookings and markup:
    // room names are the ids bookings and anchors carry, so follow the
    // rename instead of orphaning them under the old name.
    if (Object.keys(renames).length) {
      const renameId = (id: string) => renames[id] ?? id;
      setBookings(bs => bs.map(b => ({ ...b, roomId: renameId(b.roomId), roomIds: b.roomIds.map(renameId) })));
      setMarkup(ms => ms.map(m => m.type === 'text'
        ? { ...m, roomId: m.roomId ? renameId(m.roomId) : m.roomId }
        : { ...m, roomId1: m.roomId1 ? renameId(m.roomId1) : m.roomId1, roomId2: m.roomId2 ? renameId(m.roomId2) : m.roomId2 }));
    }
    setError(null);
    setConfigurationOpen(false);
    // Write the YAML back to its linked file, so the venue config on
    // disk stays the one the board is using.
    if (yamlHandleRef.current) {
      writeLinkedFile(yamlHandleRef.current, text, 'text/yaml').catch(e => {
        setError(e instanceof Error ? e.message : String(e));
      });
    }
  };
  const handleBookingsLoaded = (result: ImportResult) => {
    setPendingReview(result);
    setLinkHistory([]);
    setError(null);
  };
  // Non-destructive venue switch. NOTHING from one venue is written
  // into another; only transient UI is cleared. Cancel any pending
  // auto-save, swap to the incoming venue's own linked handles, and
  // load ITS keyed state + own jobs list + own editor lock. Nested
  // room_mappings, jobs, etc. all come from the incoming venue; one
  // venue can never resolve through another's config. (Any user, any
  // number of venues.)
  const switchVenue = async (id: VenueId, targetVenue?: VenueRecord) => {
    if (id === activeVenueId) return;
    const target = targetVenue ?? venues.find(v => v.id === id);
    if (!target) return;
    // cancellation token: only the latest switch applies
    const token = ++switchTokenRef.current;
    switchingRef.current = true;
    setSwitching(true);
    // cancel a pending auto-save for the outgoing venue
    if (autoSaveTimerRef.current) { window.clearTimeout(autoSaveTimerRef.current); autoSaveTimerRef.current = null; }
    // suppress the `[activeVenueId]` restore effect for this id; we restore ourselves
    skipRestoreRef.current = id;
    try {
      // capture OUTGOING now (so nothing mutates it after we proceed)
      const outgoing = { boardHandle: boardHandleRef.current, role, bookings, revision, markup, jobs, jobsImportedAt };
      // PARALLEL: release outgoing lock AND restore incoming together
      const restorePromise = (async () => {
        // swap linked handles to the incoming venue's own files
        boardHandleRef.current = null; yamlHandleRef.current = null; bookingsHandleRef.current = null;
        setLinkedFiles({ board: null, yaml: null, bookings: null });
        // load incoming keyed state
        const nextRole = storedRole(id);
        let nextBookings = storedBoard(id);
        let nextMarkup = storedMarkup(id);
        let nextRevision = Number(localStorage.getItem(revisionKey(id))) || 1;
        let nextJobs: JobEntry[] = [];
        let nextJobsImportedAt: string | null = null;
        let nextLock: EditorLock | null = null;
        // restore incoming per-venue linked handles in PARALLEL; don't serialize with outgoing release
        const linked: { yaml?: LinkedFileHandle; bookings?: LinkedFileHandle; board?: LinkedFileHandle } = {};
        if (hasFileSystemAccess()) {
          await Promise.allSettled([
            (async () => { try { const h = await loadLinkedHandle(linkedKey(LINKED_YAML, id)); if (h) linked.yaml = h; } catch { /* unlinked */ } })(),
            (async () => { try { const h = await loadLinkedHandle(linkedKey(LINKED_BOOKINGS, id)); if (h) linked.bookings = h; } catch { /* unlinked */ } })(),
            (async () => { try { const h = await loadLinkedHandle(linkedKey(LINKED_BOARD, id)); if (h) linked.board = h; } catch { /* unlinked */ } })()
          ]);
        }
        if (token !== switchTokenRef.current) return null; // a newer switch superseded us
        if (linked.yaml) { yamlHandleRef.current = linked.yaml; setLinkedFiles(c => ({ ...c, yaml: linked.yaml!.name })); }
        if (linked.bookings) { bookingsHandleRef.current = linked.bookings; setLinkedFiles(c => ({ ...c, bookings: linked.bookings!.name })); }
        if (linked.board) {
          boardHandleRef.current = linked.board; setLinkedFiles(c => ({ ...c, board: linked.board!.name }));
          try {
            const shared = await readSharedFileFromHandle(linked.board);
            if (token !== switchTokenRef.current) return null;
            nextBookings = shared.bookings; nextMarkup = shared.markup || []; nextRevision = shared.revision;
            nextJobs = shared.jobs || []; nextJobsImportedAt = shared.jobsImportedAt || null; nextLock = shared.editorLock ?? null;
          } catch { /* board unreadable; keep keyed cache */ }
        }
        // per-venue editor session id
        let session = localStorage.getItem(editorSessionKey(id));
        if (!session) { session = newId(); localStorage.setItem(editorSessionKey(id), session); }
        return { nextRole, nextBookings, nextMarkup, nextRevision, nextJobs, nextJobsImportedAt, nextLock, session };
      })();
      const releasePromise = (async () => {
        if (outgoing.role === 'editor' && outgoing.boardHandle) {
          try { await writeSharedFileToHandle(outgoing.boardHandle, createSharedFile(outgoing.bookings, outgoing.revision, outgoing.markup, null, outgoing.jobs, outgoing.jobsImportedAt)); } catch { /* ignore */ }
        }
      })();
      const [restored] = await Promise.all([restorePromise, releasePromise]);
      if (token !== switchTokenRef.current) return; // superseded; apply nothing
      if (!restored) return;
      // clear transient UI; never clear any venue's persisted data
      setSelectedBookingId(null); setPendingReview(null); setLinkHistory([]); setLastImport(null);
      setLockConflict(null); setPendingRole(null);
      setPaintMode(false); setPaintSalespersonId(''); setPaintApplyAll(false); setFilterSalespersonId('');
      setMarkupMode('none'); setEditingEnabled(false);
      setEditorSessionId(restored.session);
      setRole(restored.nextRole); setBookings(restored.nextBookings); setMarkup(restored.nextMarkup);
      setRevision(restored.nextRevision); setJobs(restored.nextJobs); setJobsImportedAt(restored.nextJobsImportedAt);
      setEditorLock(restored.nextLock); setActiveVenueId(id); saveActiveVenueId(id); setError(null);
    } finally {
      // only the latest switch re-enables persistence/auto-save
      if (token === switchTokenRef.current) {
        switchingRef.current = false;
        setSwitching(false);
        // let effects flush while still shielded, then re-enable
        window.setTimeout(() => { switchingRef.current = false; }, 0);
      }
    }
  };
  // Create a venue from the setup wizard. A NEW venueId; nothing from
  // the current venue carries over (bookings, markup, revision, jobs,
  // previous-import, lock, linked files are all fresh for the new id).
  // Then import the wizard's file with the new venue.
  const createVenueFromWizard = async (text: string, file: File, dateRange: { start: string; end: string } | null) => {
    readConfiguration(text);
    const venueConfig = parseVenueConfig(text);
    const id = newVenueId();
    const record: VenueRecord = { id, name: venueConfig.name, createdAt: new Date().toISOString(), yaml: text };
    switchingRef.current = true;
    if (autoSaveTimerRef.current) { window.clearTimeout(autoSaveTimerRef.current); autoSaveTimerRef.current = null; }
    // fresh per-venue state; clear any stale keyed leftovers for this id
    clearVenueStorage(id);
    localStorage.setItem(venueYamlKey(id), text);
    localStorage.setItem(revisionKey(id), '1');
    localStorage.removeItem(previousImportKey(id));
    localStorage.removeItem(boardCacheKey(id));
    localStorage.removeItem(markupKey(id));
    const nextVenues = [...venues, record]; setVenues(nextVenues); saveVenues(nextVenues);
    // Phase 2: register in the shared registry (no machine paths) so everyone can discover it
    await addVenueToShared(record, { ...(record.name ? { folder: record.name } : {}) });
    // drop any linked handles inherited from another venue; new venue links its own below
    boardHandleRef.current = null; yamlHandleRef.current = null; bookingsHandleRef.current = null;
    setLinkedFiles({ board: null, yaml: null, bookings: null });
    // jobs list is per venue; never carried over
    setJobs([]); setJobsImportedAt(null); setJobsResult(null);
    setBookings([]); setMarkup([]); setRevision(1);
    setEditorLock(null); setPendingReview(null); setLinkHistory([]); setLastImport(null);
    setSelectedBookingId(null);
    setActiveVenueId(id); saveActiveVenueId(id);
    setError(null); setSetupWizardOpen(false); setWelcomeOpen(false);
    if (hasFileSystemAccess()) {
      try {
        const suggested = `${venueConfig.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'venue'}.yaml`;
        const handle = await pickLinkedFileToSave(suggested, 'Venue YAML', { 'text/yaml': ['.yaml', '.yml'] });
        if (handle) {
          yamlHandleRef.current = handle; setLinkedFiles(c => ({ ...c, yaml: handle.name }));
          await saveLinkedHandle(linkedKey(LINKED_YAML, id), handle); await writeLinkedFile(handle, text, 'text/yaml');
        }
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
      // a new venue gets its own blank board file; never reuses another venue's board
      try {
        const venueSlug = venueConfig.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'venue';
        const handle = await pickLinkedFileToSave(`${venueSlug}-board.json.gz`, 'Whiteboard board', { 'application/gzip': ['.json.gz'] });
        if (handle) {
          boardHandleRef.current = handle; setLinkedFiles(c => ({ ...c, board: handle.name }));
          await saveLinkedHandle(linkedKey(LINKED_BOARD, id), handle); await writeSharedFileToHandle(handle, createSharedFile([], 1, [], null));
        }
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    }
    window.setTimeout(() => { switchingRef.current = false; }, 0);
    try {
      const result = await parseBookingWorkbook(file, venueConfig, { dateRange, previousBookings: [] });
      handleBookingsLoaded(result);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const publish = (approved: Booking[], result: ImportResult | null) => {
    setBookings(approved);
    if (activeVenueId) savePreviousImport(activeVenueId, approved);
    setRevision(current => current + 1);
    if (result) {
      setLastImport(result);
    }
    setPendingReview(null);
    setLinkHistory([]);
  };
  const applyImport = (approved: Booking[]) => publish(approved, pendingReview);
  const linkMatch = (change: BookingChange) => {
    if (!pendingReview || !change.match || !venue) return;
    // Capture the match first: narrowing on change.match is lost inside
    // the map callback below, which is what broke the production build.
    const match = change.match;
    setLinkHistory(current => [...current, pendingReview]);
    const linked = pendingReview.bookings.map(booking => {
      if (booking.id !== change.booking.id) return booking;
      return mergeMatchedBooking(match.previous, booking);
    });
    const comparison = compareImports(
      pendingReview.comparison.changes
        .filter(item => item.previous)
        .map(item => item.previous!),
      linked,
      venue.name
    );
    setPendingReview({ bookings: linked, comparison, source: pendingReview.source });
  };
  const undoLinkMatch = () => {
    // Undo one link at a time: pop the most recent pre-link review.
    const previous = linkHistory[linkHistory.length - 1];
    if (!previous) return;
    setPendingReview(previous);
    setLinkHistory(linkHistory.slice(0, -1));
  };
  const requestRoleChange = (next: BoardRole) => {
    // Roles run on trust — this is an internal tool — but switching to a
    // role that can change the board for everyone should take a deliberate
    // click, not an idle dropdown change.
    const rank: Record<BoardRole, number> = { viewer: 0, editor: 1 };
    if (rank[next] > rank[role]) setPendingRole(next);
    else changeRole(next);
  };
  // Switch role, releasing the editor lock when leaving the editor
  // role so someone else can take it. The lock is cleared on disk too
  // when the board file is linked.
  const changeRole = (next: BoardRole) => {
    if (role === 'editor' && next !== 'editor') {
      setEditorLock(null);
      if (boardHandleRef.current) {
        writeSharedFileToHandle(boardHandleRef.current, createSharedFile(bookings, revision, markup, null, jobs, jobsImportedAt)).catch(() => {});
      }
    }
    setRole(next);
  };
  // Confirm a role switch from the dialog. Switching to editor claims
  // the single-editor lock: the board file is re-read first, and if
  // someone else holds a fresh lock the switch is refused and the
  // holder is named. A stale lock (older than the TTL) can be taken
  // over — it means that browser closed without releasing.
  const confirmRoleChange = async () => {
    if (!pendingRole) return;
    const next = pendingRole;
    setPendingRole(null);
    if (next !== 'editor') { changeRole(next); return; }
    setError(null);
    let lock = editorLockRef.current;
    try {
      if (boardHandleRef.current) lock = (await readSharedFileFromHandle(boardHandleRef.current)).editorLock ?? null;
    } catch { /* fall back to the last lock this browser saw */ }
    if (lock && lock.id !== editorSessionId && Date.now() - lock.at < EDITOR_LOCK_TTL_MS) {
      setLockConflict({ name: lock.name || 'Someone', at: lock.at });
      return;
    }
    const claimed: EditorLock = { name: displayName || 'Editor', id: editorSessionId, at: Date.now() };
    setEditorLock(claimed);
    setRole('editor');
    if (boardHandleRef.current) {
      writeSharedFileToHandle(boardHandleRef.current, createSharedFile(bookings, revision, markup, claimed, jobs, jobsImportedAt)).catch(e => {
        setError(e instanceof Error ? e.message : String(e));
      });
    }
  };
  // Force-take the editor lock when someone else holds it. This is
  // the override for a lock that is fresh but the holder has walked
  // away (or their browser is stuck): it claims the lock for this
  // browser and switches to editor. If the other editor is still
  // actively editing, both browsers can now edit — the other
  // browser's next save will write its own lock back, so only use
  // this when you know the other editor is done.
  const forceTakeover = () => {
    if (!lockConflict) return;
    setLockConflict(null);
    const claimed: EditorLock = { name: displayName || 'Editor', id: editorSessionId, at: Date.now() };
    setEditorLock(claimed);
    setRole('editor');
    if (boardHandleRef.current) {
      writeSharedFileToHandle(boardHandleRef.current, createSharedFile(bookings, revision, markup, claimed, jobs, jobsImportedAt)).catch(e => {
        setError(e instanceof Error ? e.message : String(e));
      });
    }
  };
  // While this browser is the editor, refresh the lock every 30s so
  // other devices keep seeing it as fresh. Updating the lock triggers
  // the board auto-write, which persists it to the linked file.
  useEffect(() => {
    if (role !== 'editor') return;
    const timer = window.setInterval(() => {
      setEditorLock(current => current && current.id === editorSessionId ? { ...current, at: Date.now() } : current);
    }, EDITOR_LOCK_HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [role, editorSessionId]);
  // Only the editor changes bookings, and only the editor's changes are
  // kept: viewers cannot edit, and there is no contributor queue any
  // more — anyone who edits takes the single editor lock instead.
  const handleBookingsChange = (next: Booking[]) => {
    if (role === 'viewer') return;
    setBookings(next);
  };
  // Markup is only editable by non-viewers; gate at the boundary too,
  // not just inside MarkupLayer.
  const handleMarkupChange = (next: MarkupItem[]) => {
    if (role === 'viewer') return;
    setMarkup(next);
  };
  const exportPublishedBoard = () => downloadSharedFile(
    createSharedFile(bookings, revision, markup, editorLock, jobs, jobsImportedAt)
  ).catch(e => setError(e instanceof Error ? e.message : String(e)));
  const importPublishedBoard = async (file: File) => {
    try {
      const shared = await parseSharedFile(await file.arrayBuffer());
      setBookings(shared.bookings);
      setRevision(shared.revision);
      setMarkup(shared.markup || []);
      setEditorLock(shared.editorLock ?? null);
      setJobs(shared.jobs || []);
      setJobsImportedAt(shared.jobsImportedAt || null);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  // Export the venue YAML. This prompts for a location (a save picker)
  // instead of downloading a copy, so it can be saved over the existing
  // YAML file. The picked file is linked, so later config saves write
  // back to it too. In a browser without a save picker it falls back
  // to a download.
  const exportVenueConfig = async () => {
    if (hasFileSystemAccess()) {
      try {
        const handle = await pickLinkedFileToSave(linkedFiles.yaml || 'whiteboard-venue.yaml', 'Venue YAML', { 'text/yaml': ['.yaml', '.yml'] });
        if (!handle) return;
        yamlHandleRef.current = handle;
        setLinkedFiles(current => ({ ...current, yaml: handle.name }));
        if (activeVenueId) await saveLinkedHandle(linkedKey(LINKED_YAML, activeVenueId), handle);
        await writeLinkedFile(handle, yamlText, 'text/yaml');
        setError(null);
        return;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return;
      }
    }
    const blob = new Blob([yamlText], { type: 'text/yaml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'whiteboard-venue.yaml';
    link.click();
    URL.revokeObjectURL(url);
  };
  // Link one of the files the board works from. The bookings export and
  // the venue YAML sit in one folder; linking them lets the app write
  // changes back to the same files instead of downloading new copies.
  // The board JSON is the file the editor publishes. Linking a board
  // file loads that board.
  const linkBoardFile = async () => {
    if (!hasFileSystemAccess()) { setError('This browser cannot link files. Use Chrome or Edge on desktop.'); return; }
    try {
      const handle = await pickLinkedFile({ types: [{ description: 'Whiteboard board', accept: { 'application/gzip': ['.json.gz'], 'application/json': ['.json'] } }] });
      if (!handle) return;
      const shared = await readSharedFileFromHandle(handle);
      // Convert an existing UNCOMPRESSED board `.json` to a NEW `.json.gz`
      // alongside (never rename/overwrite the original; gzip bytes). The
      // app already reads both; converting normalises the linked file to
      // the current `.json.gz` format. The original `.json` is untouched.
      let boardHandle = handle;
      const raw = new Uint8Array(await readLinkedFile(handle));
      const name = handle.name.toLowerCase();
      const uncompressedJson = !isGzipBytes(raw) && name.endsWith('.json') && !name.endsWith('.json.gz');
      if (uncompressedJson) {
        const suggested = gzNameFor(handle.name);
        const created = await pickLinkedFileToSave(suggested, 'Whiteboard board', { 'application/gzip': ['.json.gz'] });
        if (created) {
          await writeSharedFileToHandle(created, shared);
          boardHandle = created;
        }
      }
      boardHandleRef.current = boardHandle;
      setLinkedFiles(current => ({ ...current, board: boardHandle.name }));
      if (activeVenueId) await saveLinkedHandle(linkedKey(LINKED_BOARD, activeVenueId), boardHandle);
      setBookings(shared.bookings);
      setRevision(shared.revision);
      setMarkup(shared.markup || []);
      setEditorLock(shared.editorLock ?? null);
      setJobs(shared.jobs || []);
      setJobsImportedAt(shared.jobsImportedAt || null);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const linkBoardFileAsNew = async () => {
    if (!hasFileSystemAccess()) { setError('This browser cannot link files. Use Chrome or Edge on desktop.'); return; }
    try {
      const handle = await pickLinkedFileToSave(`whiteboard-published-rev${revision}-${new Date().toISOString().slice(0, 10)}.json.gz`, 'Whiteboard board', { 'application/gzip': ['.json.gz'] });
      if (!handle) return;
      boardHandleRef.current = handle;
      setLinkedFiles(current => ({ ...current, board: handle.name }));
      if (activeVenueId) await saveLinkedHandle(linkedKey(LINKED_BOARD, activeVenueId), handle);
      await writeSharedFileToHandle(handle, createSharedFile(bookings, revision, markup, editorLock, jobs, jobsImportedAt));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  // Link an existing venue YAML file. Non-destructive: routes into
  // switch-to-this-venue. If a venue with identical YAML already
  // exists, switch to it; otherwise create a NEW venue (new venueId,
  // empty keyed state) — never blend bookings/markup, never inherit
  // another venue's board handle, never clobber other venue keys.
  // Links the picked file as this venue's `yaml` handle.
  const linkYamlFile = async () => {
    if (!hasFileSystemAccess()) { setError('This browser cannot link files. Use Chrome or Edge on desktop.'); return; }
    try {
      const handle = await pickLinkedFile({ types: [{ description: 'Venue YAML', accept: { 'text/yaml': ['.yaml', '.yml'] } }] });
      if (!handle) return;
      const text = await (await handle.getFile()).text();
      readConfiguration(text); // validate
      const parsed = parseVenueConfig(text);
      const existing = venues.find(v => v.yaml.trim() === text.trim());
      let id: VenueId;
      let sharedRecord: VenueRecord;
      if (existing) {
        id = existing.id;
        sharedRecord = existing;
        await switchVenue(id);
      } else {
        id = newVenueId();
        const record: VenueRecord = { id, name: parsed.name, createdAt: new Date().toISOString(), yaml: text };
        sharedRecord = record;
        switchingRef.current = true;
        if (autoSaveTimerRef.current) { window.clearTimeout(autoSaveTimerRef.current); autoSaveTimerRef.current = null; }
        clearVenueStorage(id);
        localStorage.setItem(venueYamlKey(id), text);
        localStorage.setItem(revisionKey(id), '1');
        localStorage.removeItem(previousImportKey(id));
        localStorage.removeItem(boardCacheKey(id));
        localStorage.removeItem(markupKey(id));
        const nextVenues = [...venues, record]; setVenues(nextVenues); saveVenues(nextVenues);
        // do not inherit another venue's board/bookings handle
        boardHandleRef.current = null; bookingsHandleRef.current = null;
        setLinkedFiles({ board: null, yaml: null, bookings: null });
        setBookings([]); setMarkup([]); setRevision(1);
        setJobs([]); setJobsImportedAt(null); setEditorLock(null);
        setPendingReview(null); setLinkHistory([]); setLastImport(null); setSelectedBookingId(null);
        let session = localStorage.getItem(editorSessionKey(id));
        if (!session) { session = newId(); localStorage.setItem(editorSessionKey(id), session); }
        setEditorSessionId(session);
        setRole(storedRole(id));
        setActiveVenueId(id); saveActiveVenueId(id);
        window.setTimeout(() => { switchingRef.current = false; }, 0);
      }
      // link the picked file as this venue's yaml handle FIRST
      yamlHandleRef.current = handle;
      setLinkedFiles(current => ({ ...current, yaml: handle.name }));
      await saveLinkedHandle(linkedKey(LINKED_YAML, id), handle);
      // then write this venue to the shared registry (creates one if
      // none is linked); portable name only, no machine-specific path;
      // applies whether the venue is new or already known.
      await addVenueToShared(sharedRecord, { yaml: handle.name });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  // Remove THIS venue only (unlinkVenue -> removeVenue). Forget this
  // venue's linked files + per-venue keys + registry entry; don't
  // touch any other venue; files on disk are left untouched. The board
  // handle is dropped first + any pending auto-save cancelled so a
  // trailing save cannot write over an on-disk board.
  const removeVenue = async (id: VenueId) => {
    if (!id) return;
    if (!window.confirm('Remove this venue? Its linked files are forgotten; anything on disk is left untouched. Other venues are not affected.')) return;
    switchingRef.current = true;
    if (autoSaveTimerRef.current) { window.clearTimeout(autoSaveTimerRef.current); autoSaveTimerRef.current = null; }
    const wasActive = id === activeVenueId;
    if (wasActive) { boardHandleRef.current = null; yamlHandleRef.current = null; bookingsHandleRef.current = null; }
    try {
      await deleteLinkedHandle(linkedKey(LINKED_BOARD, id));
      await deleteLinkedHandle(linkedKey(LINKED_YAML, id));
      await deleteLinkedHandle(linkedKey(LINKED_BOOKINGS, id));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    clearVenueStorage(id);
    await removeFromShared(id);
    const remaining = venues.filter(v => v.id !== id);
    setVenues(remaining); saveVenues(remaining);
    if (wasActive) {
      const next = remaining[0]?.id ?? '';
      if (next) { await switchVenue(next); }
      else {
        setActiveVenueId(''); saveActiveVenueId('');
        setBookings([]); setMarkup([]); setJobs([]); setJobsImportedAt(null); setRevision(1);
        setEditorLock(null); setLinkedFiles({ board: null, yaml: null, bookings: null });
        setWelcomeOpen(true);
      }
    }
    setError(null);
    window.setTimeout(() => { switchingRef.current = false; }, 0);
  };
  // Backwards-compatible name used by the Link files panel.
  const unlinkVenue = () => removeVenue(activeVenueId || '');

  // ---- Phase 2: shared venue registry (one main setup file) ----
  // `whiteboard-venues.json` in a globally synced folder lists everyone's
  // venues. No machine-specific paths; per-venue files stay in each
  // venue's own synced folder; actual file resolution is per machine.
  const [sharedRegistry, setSharedRegistry] = useState<VenueRegistry>(emptyRegistry);
  const registryHandleRef = useRef<LinkedFileHandle | null>(null);
  const [localCanSeeAll, setLocalCanSeeAll] = useState(() => {
    try { return localStorage.getItem(CAN_SEE_ALL_VENUES_KEY) === '1'; } catch { return false; }
  });
  // restore the registry handle on mount (global key, not per-venue)
  useEffect(() => {
    if (!hasFileSystemAccess()) return;
    (async () => {
      try {
        const h = await loadLinkedHandle(REGISTRY_HANDLE_KEY);
        if (!h) return;
        registryHandleRef.current = h as LinkedFileHandle;
        const reg = await readRegistryFile(h as LinkedFileHandle);
        setSharedRegistry(reg);
      } catch { /* registry not readable; stay local-only */ }
    })();
  }, []);
  // The trio ("certain users") can see everyone's venues; others see own.
  const canSeeAll = canSeeAllVenues(displayName, sharedRegistry, localCanSeeAll);
  const mergedVenues = mergeVenues(venues, sharedRegistry.venues, canSeeAll);
  const setSeeAllVenues = (on: boolean) => {
    setLocalCanSeeAll(on);
    try { localStorage.setItem(CAN_SEE_ALL_VENUES_KEY, on ? '1' : '0'); } catch { /* ignore */ }
  };
  // Link an EXISTING shared manifest (one main setup file). Tolerate an
  // empty file or wrong format -> start from empty + write back a
  // valid registry; missing `format`/`version` doesn't crash.
  const linkRegistry = async () => {
    if (!hasFileSystemAccess()) { setError('Linking files needs Chrome or Edge on a desktop.'); return; }
    try {
      const handle = await pickLinkedFile({ types: [{ description: 'Venue registry', accept: { 'application/json': ['.json'] } }] });
      if (!handle) return;
      let reg: VenueRegistry;
      try { reg = await readRegistryFile(handle); }
      catch { reg = emptyRegistry(); /* empty/unreadable/wrong-format -> fresh registry */ }
      registryHandleRef.current = handle;
      await saveLinkedHandle(REGISTRY_HANDLE_KEY, handle);
      setSharedRegistry(reg);
      // ensure on-disk file is a valid registry (was empty / wrong format)
      try { await writeRegistryFile(handle, reg); } catch { /* read-only; keep in-memory */ }
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  // CREATE a shared registry when none exists yet. Save-picker location;
  // writes a valid `emptyRegistry()` `whiteboard-venues.json`, links it
  // (`registry` key). Local-only + cancellable; needs write permission.
  const createRegistry = async (): Promise<VenueRegistry | null> => {
    if (!hasFileSystemAccess()) { setError('Linking files needs Chrome or Edge on a desktop.'); return null; }
    try {
      const handle = await pickLinkedFileToSave(REGISTRY_FILENAME, 'Venue registry', { 'application/json': ['.json'] });
      if (!handle) return null;
      const reg = emptyRegistry();
      await writeRegistryFile(handle, reg);
      registryHandleRef.current = handle;
      await saveLinkedHandle(REGISTRY_HANDLE_KEY, handle);
      setSharedRegistry(reg);
      setError(null);
      return reg;
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); return null; }
  };
  // Ensure a shared registry is linked before writing venues to it.
  const ensureSharedRegistry = async (): Promise<VenueRegistry | null> => {
    if (registryHandleRef.current) return sharedRegistry;
    return await createRegistry();
  };
  // Persist the shared manifest (only if linked + browser allows write).
  const persistRegistry = async (reg: VenueRegistry) => {
    setSharedRegistry(reg);
    const handle = registryHandleRef.current;
    if (!handle) return;
    try { await writeRegistryFile(handle, reg); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  // Register a venue in the shared manifest so everyone (the trio) can
  // discover it. Never stores machine-specific absolute paths.
  const addVenueToShared = async (record: VenueRecord, extra?: Partial<SharedVenueEntry>) => {
    const entry: SharedVenueEntry = {
      id: record.id, name: record.name, addedAt: new Date().toISOString(), addedBy: displayName || undefined,
      ...(extra?.folder ? { folder: extra.folder } : {}),
      ...(extra?.yaml ? { yaml: extra.yaml } : {}),
      ...(extra?.board ? { board: extra.board } : {}),
      ...(extra?.bookings ? { bookings: extra.bookings } : {})
    };
    // ensure a shared registry exists + is linked, then write the venue.
    const reg = (await ensureSharedRegistry()) ?? sharedRegistry;
    await persistRegistry(upsertVenue(reg, entry));
  };
  const removeFromShared = async (id: string) => {
    if (!sharedRegistry.venues.some(v => v.id === id)) return;
    await persistRegistry(removeVenueFromRegistry(sharedRegistry, id));
  };
  // Adopt a shared-only venue on this machine: register it locally,
  // restore/link its own files (per machine), then switch to it. No
  // crossing of streams; the shared manifest has no file contents.
  const adoptSharedVenue = async (entry: SharedVenueEntry) => {
    if (venues.some(v => v.id === entry.id)) { await switchVenue(entry.id); return; }
    switchingRef.current = true;
    if (autoSaveTimerRef.current) { window.clearTimeout(autoSaveTimerRef.current); autoSaveTimerRef.current = null; }
    let yaml = '';
    // restore this machine's retained `yaml:<id>` handle if present
    if (hasFileSystemAccess()) {
      try {
        const h = await loadLinkedHandle(linkedKey(LINKED_YAML, entry.id));
        if (h) { yamlHandleRef.current = h; const t = await (await (h as LinkedFileHandle).getFile()).text(); readConfiguration(t); yaml = t; }
      } catch { /* not linked on this machine */ }
    }
    if (!yaml) {
      // link this venue's YAML file on this machine (its synced local copy)
      try {
        const handle = await pickLinkedFile({ types: [{ description: 'Venue YAML', accept: { 'text/yaml': ['.yaml', '.yml'] } }] });
        if (!handle) { switchingRef.current = false; return; }
        const t = await (await handle.getFile()).text(); readConfiguration(t); yaml = t;
        yamlHandleRef.current = handle;
        if (hasFileSystemAccess()) await saveLinkedHandle(linkedKey(LINKED_YAML, entry.id), handle);
      } catch (e) { switchingRef.current = false; setError(e instanceof Error ? e.message : String(e)); return; }
    }
    const parsed = parseVenueConfig(yaml);
    const record: VenueRecord = { id: entry.id, name: entry.name || parsed.name, createdAt: new Date().toISOString(), yaml };
    clearVenueStorage(entry.id);
    localStorage.setItem(venueYamlKey(entry.id), yaml);
    localStorage.setItem(revisionKey(entry.id), '1');
    const nextVenues = [...venues, record]; setVenues(nextVenues); saveVenues(nextVenues);
    // drop any inherited board/bookings handle; restore this venue's own per machine
    boardHandleRef.current = null; bookingsHandleRef.current = null;
    let session = localStorage.getItem(editorSessionKey(entry.id));
    if (!session) { session = newId(); localStorage.setItem(editorSessionKey(entry.id), session); }
    setEditorSessionId(session);
    setBookings([]); setMarkup([]); setRevision(1); setJobs([]); setJobsImportedAt(null); setEditorLock(null);
    setPendingReview(null); setLinkHistory([]); setLastImport(null); setSelectedBookingId(null);
    setRole(storedRole(entry.id));
    await switchVenue(entry.id, record);
  };

  // FULL RESET (local only). Clears this app's own data on THIS
  // browser/machine: every `whiteboard-*` localStorage key (all venues,
  // per-venue keys, registry, legacy, display name, role, session,
  // welcome) + the whole IndexedDB `whiteboard-linked-files` store +
  // in-memory state, back to first run. Confirmed + destructive. Does
  // NOT touch files on disk, shared OneDrive folders, the shared
  // registry, other machines, or other users. Ordering mirrors
  // removeVenue: cancel any pending auto-save + drop handles in memory
  // FIRST so a trailing auto-save can't write empty/partial state over
  // any on-disk board. Never re-triggers auto-save afterwards.
  const fullReset = async () => {
    if (!window.confirm('Full reset? This clears ALL app data in THIS browser for every venue (localStorage + linked-file links + caches). It does NOT delete anything on disk or in shared folders, does not affect other users, and cannot be undone. Continue?')) return;
    switchingRef.current = true;
    if (autoSaveTimerRef.current) { window.clearTimeout(autoSaveTimerRef.current); autoSaveTimerRef.current = null; }
    // drop handles in memory before clearing persisted state
    boardHandleRef.current = null; yamlHandleRef.current = null; bookingsHandleRef.current = null;
    clearAllAppStorage();
    try { await new Promise<void>(resolve => { const req = indexedDB.deleteDatabase(LINKED_DB_NAME); req.onsuccess = () => resolve(); req.onerror = () => resolve(); req.onblocked = () => resolve(); }); } catch { /* ignore */ }
    // also clear any legacy un-namespaced handles, then reset state
    boardHandleRef.current = null; yamlHandleRef.current = null; bookingsHandleRef.current = null;
    registryHandleRef.current = null;
    setSharedRegistry(emptyRegistry()); setLocalCanSeeAll(false);
    setVenues([]); setActiveVenueId(''); saveActiveVenueId('');
    setBookings([]); setMarkup([]); setJobs([]); setJobsImportedAt(null); setRevision(1);
    setEditorLock(null); setPendingReview(null); setLinkHistory([]); setLastImport(null);
    setSelectedBookingId(null); setLockConflict(null); setPendingRole(null);
    setPaintMode(false); setPaintSalespersonId(''); setPaintApplyAll(false); setFilterSalespersonId('');
    setMarkupMode('none'); setEditingEnabled(false); setRole('viewer'); setDisplayName('Editor');
    setLinkedFiles({ board: null, yaml: null, bookings: null });
    setEditorSessionId(newId());
    setTimetargetResult(null); setJobsResult(null); setPrintRange(null); setPrintDialogOpen(false);
    setConfigurationOpen(false); setSetupWizardOpen(false); setLinkFilesOpen(false);
    setError(null); setWelcomeOpen(true); setSaving(false);
    window.setTimeout(() => { switchingRef.current = false; }, 0);
  };
  const linkBookingsFile = async () => {
    if (!hasFileSystemAccess()) { setError('This browser cannot link files. Use Chrome or Edge on desktop.'); return; }
    try {
      // The bookings export can be any file type, so the picker is not
      // filtered to .xls/.xlsx — the reader sniffs the content.
      const handle = await pickLinkedFile();
      if (!handle) return;
      bookingsHandleRef.current = handle;
      setLinkedFiles(current => ({ ...current, bookings: handle.name }));
      if (activeVenueId) await saveLinkedHandle(linkedKey(LINKED_BOOKINGS, activeVenueId), handle);
      setError(null);
      // Linking is enough: read it straight away. An empty board is
      // populated by Refresh's auto-load path; otherwise the import
      // review opens with whatever changed.
      if (!bookings.length) await saveAndRefresh();
      else await importEventsFile();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  // A plain file picker, for browsers without File System Access: the
  // file imports fine, it just is not linked, so Refresh cannot re-read
  // it until it is linked from a desktop browser.
  const pickFileViaInput = (accept: string): Promise<File | null> => new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
  // Import the bookings export (any file type): from the linked file
  // when one is linked, otherwise pick a file first. This is the import
  // that used to live on the top bar; it now lives in the Link files
  // panel.
  const importEventsFile = async () => {
    if (!venue) return;
    try {
      // match against the ACTIVE VENUE's current board / previous snapshot only
      const previousBookings = bookings.length
        ? bookings
        : (activeVenueId ? (readBoardCache(activeVenueId).length ? readBoardCache(activeVenueId) : (readPreviousImport(activeVenueId)?.bookings || [])) : []);
      const handle = bookingsHandleRef.current;
      if (handle) {
        handleBookingsLoaded(await parseBookingWorkbook(await handle.getFile(), venue, { previousBookings }));
      } else if (hasFileSystemAccess()) {
        // The bookings export can be any file type, so the picker is not
        // filtered to .xls/.xlsx — the reader sniffs the content.
        const picked = await pickLinkedFile();
        if (!picked) return;
        bookingsHandleRef.current = picked;
        setLinkedFiles(current => ({ ...current, bookings: picked.name }));
        if (activeVenueId) await saveLinkedHandle(linkedKey(LINKED_BOOKINGS, activeVenueId), picked);
        handleBookingsLoaded(await parseBookingWorkbook(await picked.getFile(), venue, { previousBookings }));
      } else {
        const file = await pickFileViaInput('');
        if (!file) return;
        handleBookingsLoaded(await parseBookingWorkbook(file, venue, { previousBookings }));
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  // Import setup times from TimeTarget (one-off, not a linked file):
  // pick the export, turn each row into a text note on the grid at
  // that time in that room. A row updates the note for its setup
  // instead of duplicating it; a hand-typed note is never touched.
  const importTimetargetTimes = async () => {
    if (!venue) return;
    try {
      const file = await pickFileViaInput('.xls,.xlsx,.xml,.csv');
      if (!file) return;
      const parsed = await parseTimetargetWorkbook(file, venue, bookings);
      const applied = applyTimetargetRows(markup, parsed.rows);
      setMarkup(applied.markup);
      setTimetargetResult({ added: applied.added, updated: applied.updated, skipped: parsed.skipped });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  // Import the sales system's jobs list (one-off, not a linked file):
  // pick the export, keep the list in the shared board file so the
  // inspector can offer possible matches for each booking. Nothing is
  // auto-assigned — the editor picks a job from the list, or types a
  // number in. Re-importing replaces the list.
  const applyJobsImport = (parsed: JobsParsed) => {
    setJobs(parsed.jobs);
    setJobsImportedAt(new Date().toISOString());
    setJobsResult({ count: parsed.jobs.length, skipped: parsed.skipped });
    setJobsPasteOpen(false);
    setJobsPasteText('');
    setJobsPasteError(null);
    setError(null);
  };
  const importJobsFile = async () => {
    try {
      const file = await pickFileViaInput('.xls,.xlsx,.xml,.csv');
      if (!file) return;
      applyJobsImport(await parseJobsWorkbook(file));
    } catch (e) {
      setJobsPasteError(e instanceof Error ? e.message : String(e));
    }
  };
  const importJobsPaste = () => {
    try {
      applyJobsImport(parseJobsText(jobsPasteText));
    } catch (e) {
      setJobsPasteError(e instanceof Error ? e.message : String(e));
    }
  };
  // Drop the jobs list from the board. Job numbers already set on
  // bookings are untouched — only the list of possible matches goes.
  const clearJobs = () => {
    setJobs([]);
    setJobsImportedAt(null);
    setJobsResult(null);
  };
  // Drop all text notation, or all arrows, behind a confirmation gate.
  // The count is in the prompt so the scope is visible before
  // confirming. TimeTarget setup notes are text items too, so they go
  // with the rest — re-import the TimeTarget file to restore them.
  // Arrows are untouched by clearing notes, and notes are untouched by
  // clearing arrows. The auto-save writes the board out after.
  const clearTextNotes = () => {
    if (role === 'viewer') return;
    const notes = markup.filter(m => m.type === 'text');
    if (!notes.length) return;
    const timetarget = notes.filter(m => m.source === 'timetarget').length;
    const extra = timetarget ? ` This includes ${timetarget} TimeTarget setup note${timetarget === 1 ? '' : 's'} — re-import the TimeTarget file to restore ${timetarget === 1 ? 'it' : 'them'}.` : '';
    if (!window.confirm(`Delete all ${notes.length} text note${notes.length === 1 ? '' : 's'} from the board?${extra} This cannot be undone.`)) return;
    setMarkup(ms => clearMarkupOfType(ms, 'text'));
  };
  const clearArrows = () => {
    if (role === 'viewer') return;
    const arrows = markup.filter(m => m.type === 'arrow');
    if (!arrows.length) return;
    if (!window.confirm(`Delete all ${arrows.length} arrow${arrows.length === 1 ? '' : 's'} from the board? This cannot be undone.`)) return;
    setMarkup(ms => clearMarkupOfType(ms, 'arrow'));
  };
  // Weekend notes: a one-off Word download for the overnight crew. No
  // file picker, no linking — the button just spits the file out.
  const exportWeekendNotes = () => {
    if (!venue) return;
    const result = buildWeekendNotesDocx(bookings, markup, venue);
    const blob = new Blob([result.bytes.slice()], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = result.filename;
    link.click();
    URL.revokeObjectURL(url);
  };
  // Refresh only: re-read the linked board file. This is what a viewer
  // does, and what the board does automatically every 30 seconds in
  // viewer mode.
  const refreshBoard = async (): Promise<Booking[] | null> => {
    if (boardHandleRef.current) {
      const shared = await readSharedFileFromHandle(boardHandleRef.current);
      setBookings(shared.bookings);
      // revision is monotonic per venue: a re-read never lowers it
      // (concurrent editors + write-then-read + per-venue keyed revision)
      setRevision(current => Math.max(current, shared.revision));
      setMarkup(shared.markup || []);
      setEditorLock(shared.editorLock ?? null);
      setJobs(shared.jobs || []);
      setJobsImportedAt(shared.jobsImportedAt || null);
      setError(null);
      return shared.bookings;
    }
    setError(null);
    return null;
  };
  // Refresh. Saving is automatic — the board writes itself back to
  // its linked file half a second after the editor changes it — so
  // this button does not need to save. It re-reads the linked files,
  // so the board shows what everyone else has saved since. It still
  // writes out any edit made in the last moment first, so the re-read
  // cannot overwrite a just-made change.
  const saveAndRefresh = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (role !== 'viewer') {
        if (boardHandleRef.current && role === 'editor' && bookings.length > 0) {
          await writeSharedFileToHandle(boardHandleRef.current, createSharedFile(bookings, revision, markup, editorLock, jobs, jobsImportedAt));
        }
        if (yamlHandleRef.current) {
          await writeLinkedFile(yamlHandleRef.current, yamlText, 'text/yaml');
        }
      }
      const refreshed = await refreshBoard();
      // Refresh also re-reads the linked bookings export, as the Link
      // files panel promises. An empty board is populated straight
      // from the export, no Import click and no review. Changes to a
      // board that already has bookings go through the review panel
      // for the editor; no changes means no panel.
      if (venue && bookingsHandleRef.current) {
        const previousBookings = refreshed?.length
          ? refreshed
          : (bookings.length ? bookings : (activeVenueId ? (readBoardCache(activeVenueId).length ? readBoardCache(activeVenueId) : (readPreviousImport(activeVenueId)?.bookings || [])) : []));
        const result = await parseBookingWorkbook(await bookingsHandleRef.current.getFile(), venue, { previousBookings });
        if (!refreshed?.length && !bookings.length && result.bookings.length) {
          setBookings(result.bookings);
          if (activeVenueId) savePreviousImport(activeVenueId, result.bookings);
          setLastImport(result);
          setRevision(c => c + 1);
          setError(null);
        } else if (role === 'editor' && (result.comparison.changes.some(change => change.type !== 'unchanged') || result.rowErrors?.length)) {
          handleBookingsLoaded(result);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  // In viewer mode the board refreshes itself every 30 seconds, so a
  // wall display (or any viewer) stays current without anyone touching
  // it. It only runs while the role is viewer, and it skips a tick
  // while a save is in progress.
  useEffect(() => {
    if (role !== 'viewer') return;
    const timer = setInterval(() => { if (!saving) refreshBoard().catch(e => setError(e instanceof Error ? e.message : String(e))); }, 30000);
    return () => clearInterval(timer);
  }, [role, saving]);
  return (
    <div className={`app${!(linkedFiles.board && linkedFiles.yaml && linkedFiles.bookings) ? ' files-unlinked' : ''}${editingEnabled && role !== 'viewer' ? ' editing' : ''}`}>
      <Toolbar
        venue={venue}
        bookingCount={bookings.length}
        role={role}
        displayName={displayName}
        editingEnabled={editingEnabled}
        markupMode={markupMode}
        showHidden={showHidden}
        fitToWidth={fitToWidth}
        paintMode={paintMode}
        paintSalespersonId={paintSalespersonId}
        paintApplyAll={paintApplyAll}
        salespeople={settings?.salespeople || []}
        filterSalespersonId={filterSalespersonId}
        error={error}
        revision={revision}
        onToggleEditing={() => setEditingEnabled(value => !value)}
        onToggleShowHidden={() => setShowHidden(value => !value)}
        onToggleFitToWidth={toggleFitToWidth}
        onTogglePaintMode={togglePaintMode}
        onPaintSalespersonChange={setPaintSalespersonId}
        onPaintApplyAllChange={setPaintApplyAll}
        onFilterSalespersonChange={setFilterSalespersonId}
        onSetMarkupMode={setMarkupMode}
        onOpenConfiguration={() => {
          setMarkupMode('none');
          setConfigurationOpen(true);
        }}
        onRoleChange={requestRoleChange}
        onDisplayNameChange={setDisplayName}
        onSaveAndRefresh={saveAndRefresh}
        onToday={() => scrollToTodayRef.current?.()}
        saving={saving}
        linkedFiles={linkedFiles}
        editorLockName={editorLock && editorLock.id !== editorSessionId && Date.now() - editorLock.at < EDITOR_LOCK_TTL_MS ? editorLock.name : null}
        onOpenLinkFiles={() => setLinkFilesOpen(true)}
        onOpenPrint={openPrintDialog}
        onImportTimes={importTimetargetTimes}
        onImportJobs={() => { setJobsPasteError(null); setJobsPasteOpen(true); }}
        jobsCount={jobs.length}
        onClearJobs={clearJobs}
        textNoteCount={countMarkupOfType(markup, 'text')}
        arrowCount={countMarkupOfType(markup, 'arrow')}
        onClearTextNotes={clearTextNotes}
        onClearArrows={clearArrows}
        onExportWeekendNotes={exportWeekendNotes}
        weekendNotesTitle={overnightWindow(new Date()).title}
        venues={mergedVenues.map(v => ({ id: v.id, name: v.name }))}
        activeVenueId={activeVenueId || ''}
        onSwitchVenue={(id) => {
          const m = mergedVenues.find(x => x.id === id);
          if (m && !m.own && m.shared) { void adoptSharedVenue(m.shared); }
          else { void switchVenue(id); }
        }}
        onAddVenue={() => setSetupWizardOpen(true)}
        onRemoveVenue={(id) => { void removeVenue(id); }}
        onFullReset={() => { void fullReset(); }}
        switching={switching}
      />
      <main className="board-container">
        <BookingGrid
          venue={venue}
          bookings={bookings}
          jobs={jobs}
          salespeople={settings?.salespeople || []}
          roomBorders={settings?.room_borders || []}
          operableWalls={settings?.operable_walls || []}
          screenBreaks={settings?.screen_breaks || []}
          editingEnabled={editingEnabled && role !== 'viewer'}
          showHidden={showHidden}
          paintMode={paintMode && role !== 'viewer'}
          paintSalespersonId={paintSalespersonId}
          paintApplyAll={paintApplyAll}
          filterSalespersonId={filterSalespersonId}
          randomEventColours={settings?.random_event_colours ?? false}
          selectedBookingId={selectedBookingId}
          onBookingsChange={handleBookingsChange}
          onSelectedBookingChange={setSelectedBookingId}
          roomWidthUnits={roomWidthUnits}
          roomTypes={roomTypes}
          unitWidthPx={settings?.unit_width_px ?? 125}
          fitToWidth={fitToWidth}
          scrollToTodayRef={scrollToTodayRef}
        />
        <MarkupLayer
          markup={markup}
          mode={markupMode}
          selectedBookingId={selectedBookingId}
          editingEnabled={role !== 'viewer'}
          highlightedCells={highlightedCells}
          bookings={bookings}
          venue={venue}
          salespeople={settings?.salespeople || []}
          roomBorders={settings?.room_borders || []}
          operableWalls={settings?.operable_walls || []}
          randomEventColours={settings?.random_event_colours ?? false}
          showHiddenBlocks={(editingEnabled && role !== 'viewer') || showHidden}
          onChange={handleMarkupChange}
          onClearSelectedBooking={() => setSelectedBookingId(null)}
        />
      </main>
      {configurationOpen && (
        <ConfigurationPage
          yamlText={yamlText}
          hasBookings={bookings.length > 0}
          onSave={saveConfiguration}
          onClose={() => setConfigurationOpen(false)}
        />
      )}
      {pendingReview && (
        <ImportReviewPanel
          result={pendingReview}
          hasDuplicate={!!lastImport && lastImport.source.fingerprint === pendingReview.source.fingerprint}
          canUndoLink={linkHistory.length > 0}
          onApply={applyImport}
          onLinkMatch={linkMatch}
          onUndoLink={undoLinkMatch}
          onCancel={() => {
            setPendingReview(null);
            setLinkHistory([]);
          }}
        />
      )}
      {linkFilesOpen && (
        <div className="review-overlay">
          <section className="review-panel" aria-label="Link files">
            <header>
              <h2>Link files</h2>
              <p>The board works from two files in one folder — the bookings export and the venue YAML — plus the board file the editor publishes. Link them here and the app writes changes back to the same files instead of downloading new copies.</p>
              {!hasFileSystemAccess() && <p>This browser cannot link files — linking needs Chrome or Edge on a desktop. You can still import a bookings file here and download the board; link the files from a desktop browser and Refresh will re-read the bookings export.</p>}
            </header>
            <table><thead><tr><th>File</th><th>Linked</th><th></th></tr></thead><tbody>
              <tr><td>Bookings export (.xls)</td><td>{linkedFiles.bookings || 'Not linked'}</td><td><button onClick={linkBookingsFile} disabled={!hasFileSystemAccess()} title={hasFileSystemAccess() ? undefined : 'Linking needs Chrome or Edge on a desktop'}>Link</button> <button onClick={importEventsFile} disabled={!venue}>Import</button></td></tr>
              <tr><td>Venue YAML (.yaml)</td><td>{linkedFiles.yaml || 'Not linked'}</td><td><button onClick={linkYamlFile} disabled={!hasFileSystemAccess()} title={hasFileSystemAccess() ? undefined : 'Linking needs Chrome or Edge on a desktop'}>Link</button> <button onClick={exportVenueConfig} disabled={!venue}>Save as</button> <button onClick={unlinkVenue} disabled={!venue} title="Forget this venue and its linked files, so another venue can be set up. The files on disk are left untouched.">Unlink</button></td></tr>
              <tr><td>Board (.json.gz)</td><td>{linkedFiles.board || 'Not linked'}</td><td><button onClick={linkBoardFile} disabled={!hasFileSystemAccess()} title={hasFileSystemAccess() ? undefined : 'Linking needs Chrome or Edge on a desktop'}>Open</button> <button onClick={linkBoardFileAsNew} disabled={!hasFileSystemAccess()} title={hasFileSystemAccess() ? undefined : 'Linking needs Chrome or Edge on a desktop'}>Save as</button> <button onClick={exportPublishedBoard}>Download</button></td></tr>
            </tbody></table>
            <p>Linking the bookings export lets Refresh re-read it. The board file is written automatically whenever the editor changes the board.</p>
            <p><button onClick={() => { setSetupWizardOpen(true); setLinkFilesOpen(false); }}>Set up a new venue</button></p>
            {/* Phase 2: shared registry (one main setup file in a synced folder) */}
            <hr />
            <p><strong>Shared venues</strong></p>
            <p>One shared setup file lists everyone's venues; each venue's bookings + YAML + board stay in its own synced folder. No machine-specific paths; links are per machine.</p>
            <p>
              <button onClick={() => { void linkRegistry(); }} disabled={!hasFileSystemAccess()} title={hasFileSystemAccess() ? undefined : 'Needs Chrome or Edge on a desktop'}>Link shared registry…</button>
              {' '}<button onClick={() => { void createRegistry(); }} disabled={!hasFileSystemAccess()} title="Create a new shared whiteboard-venues.json (and link it) when none exists yet">Create shared registry…</button>
              {' '}<span>{sharedRegistry.venues.length} shared venue{sharedRegistry.venues.length === 1 ? '' : 's'}</span>
            </p>
            <p>
              <label className="checkbox" title="See everyone's venues, not just your own (trust-based; no backend auth)">
                <input type="checkbox" checked={canSeeAll} disabled={(sharedRegistry.multiVenueAdmins || []).some(a => a.trim().toLowerCase() === (displayName || '').trim().toLowerCase())} onChange={e => setSeeAllVenues(e.target.checked)} />
                See everyone's venues{canSeeAll ? '' : ' (not enabled)'}
              </label>
            </p>
            <p>
              <button
                style={{ backgroundColor: '#c62828', borderColor: '#c62828', color: '#fff' }}
                title="Clear ALL app data in this browser for every venue (localStorage + linked files). Nothing on disk or shared is deleted; other users are not affected. Cannot be undone."
                onClick={() => { void fullReset(); }}
              >Full reset…</button>
            </p>
            <footer>
              <button onClick={() => setLinkFilesOpen(false)}>Done</button>
            </footer>
          </section>
        </div>
      )}
      {welcomeOpen && !setupWizardOpen && (
        <div className="review-overlay">
          <section className="review-panel" aria-label="Welcome">
            <header>
              <h2>Welcome to the whiteboard</h2>
              <p>No venue is set up yet. Set one up from its booking file, or link a venue YAML you already have.</p>
              {!hasFileSystemAccess() && <p>Linking files needs Chrome or Edge on a desktop, so on this browser set up a new venue from its booking file instead.</p>}
            </header>
            <footer>
              <button onClick={dismissWelcome}>Not now</button>
              {hasFileSystemAccess() && <button onClick={linkYamlFile}>Link an existing venue file</button>}
              <button className="primary" onClick={() => setSetupWizardOpen(true)}>Set up a new venue</button>
            </footer>
          </section>
        </div>
      )}
      {setupWizardOpen && (
        <SetupWizard onCreateVenue={createVenueFromWizard} onClose={() => setSetupWizardOpen(false)} />
      )}
      {lockConflict && (
        <div className="review-overlay">
          <section className="review-panel" aria-label="Editor already editing">
            <header>
              <h2>{lockConflict.name} is editing right now</h2>
              <p>
                {lockConflict.name} has held the editor lock since {new Date(lockConflict.at).toLocaleTimeString()}. Only one editor at a time. If you know they have finished (or their browser is stuck), you can take the editor lock over. If they are still editing, taking over will let both of you edit at once.
              </p>
            </header>
            <footer>
              <button onClick={() => setLockConflict(null)}>Cancel</button>
              <button className="primary" onClick={forceTakeover}>Take over anyway</button>
            </footer>
          </section>
        </div>
      )}
      {pendingRole && (
        <div className="review-overlay">
          <section className="review-panel" aria-label="Confirm role change">
            <header>
              <h2>Switch to {pendingRole}?</h2>
              <p>
                The editor can publish changes, change the venue configuration and revert imports. Only one editor at a time: switching claims the editor lock, and if someone else is editing you will be told who.
              </p>
            </header>
            <footer>
              <button onClick={() => setPendingRole(null)}>Cancel</button>
              <button className="primary" onClick={confirmRoleChange}>OK, switch to {pendingRole}</button>
            </footer>
          </section>
        </div>
      )}
      {timetargetResult && (
        <div className="review-overlay">
          <section className="review-panel" aria-label="TimeTarget times imported">
            <header>
              <h2>TimeTarget times imported</h2>
              <p>
                Added {timetargetResult.added} {timetargetResult.added === 1 ? 'note' : 'notes'}
                {timetargetResult.updated ? `, updated ${timetargetResult.updated}` : ''}.
                {timetargetResult.skipped.length ? ` ${timetargetResult.skipped.length} ${timetargetResult.skipped.length === 1 ? 'row was' : 'rows were'} skipped:` : ' Nothing was skipped.'}
              </p>
            </header>
            {timetargetResult.skipped.length > 0 && (
              <ul>
                {timetargetResult.skipped.map(s => <li key={s.row}>Row {s.row}: {s.reason}</li>)}
              </ul>
            )}
            <footer>
              <button className="primary" onClick={() => setTimetargetResult(null)}>Done</button>
            </footer>
          </section>
        </div>
      )}
      {jobsPasteOpen && (
        <div className="review-overlay">
          <section className="review-panel" aria-label="Import jobs">
            <header>
              <h2>Import jobs</h2>
              <p>Copy the rows from the sales system and paste them here, or choose the export file. Re-importing replaces the list; nothing is auto-assigned.</p>
            </header>
            <textarea
              autoFocus
              value={jobsPasteText}
              onChange={e => { setJobsPasteText(e.target.value); setJobsPasteError(null); }}
              placeholder="Paste copied job rows here"
              rows={12}
              style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12 }}
            />
            {jobsPasteError && <p style={{ color: '#b71c1c' }}>{jobsPasteError}</p>}
            <footer>
              <button onClick={() => setJobsPasteOpen(false)}>Cancel</button>
              <button onClick={importJobsFile}>Choose file instead</button>
              <button className="primary" disabled={!jobsPasteText.trim()} onClick={importJobsPaste}>Import pasted jobs</button>
            </footer>
          </section>
        </div>
      )}
      {jobsResult && (
        <div className="review-overlay">
          <section className="review-panel" aria-label="Jobs list imported">
            <header>
              <h2>Jobs list imported</h2>
              <p>
                {jobsResult.count} {jobsResult.count === 1 ? 'job' : 'jobs'} kept in the board — open a booking and the inspector will offer the jobs that could match it.
                {jobsResult.skipped.length ? ` ${jobsResult.skipped.length} ${jobsResult.skipped.length === 1 ? 'row was' : 'rows were'} skipped:` : ' Nothing was skipped.'}
              </p>
            </header>
            {jobsResult.skipped.length > 0 && (
              <ul>
                {jobsResult.skipped.map(s => <li key={s.row}>Row {s.row}: {s.reason}</li>)}
              </ul>
            )}
            <footer>
              <button onClick={() => { clearJobs(); }}>Clear jobs list</button>
              <button className="primary" onClick={() => setJobsResult(null)}>Done</button>
            </footer>
          </section>
        </div>
      )}
      {printDialogOpen && (
        <div className="review-overlay">
          <section className="review-panel" aria-label="Print board">
            <header>
              <h2>Print board</h2>
              <p>
                Export the board for a date range as one landscape sheet: every room across and the whole range down, with your notes and arrows. Block colours print at 50% so the printout does not eat printer ink. Use Print / Save as PDF in the print view to make the PDF. At most two weeks at a time, so the sheet stays readable.
              </p>
            </header>
            <label>From <input type="date" value={printStart} onChange={e => setPrintStart(e.target.value)} /></label>{' '}
            <label>To <input type="date" value={printEnd} max={printStart ? format(addDays(new Date(`${printStart}T12:00:00`), 13), 'yyyy-MM-dd') : undefined} onChange={e => setPrintEnd(e.target.value)} /></label>
            <footer>
              <button onClick={() => setPrintDialogOpen(false)}>Cancel</button>
              <button className="primary" disabled={!printStart || !printEnd || printEnd < printStart} onClick={() => { const maxEnd = format(addDays(new Date(`${printStart}T12:00:00`), 13), 'yyyy-MM-dd'); setPrintRange({ start: printStart, end: printEnd > maxEnd ? maxEnd : printEnd }); setPrintDialogOpen(false); }}>Show print view</button>
            </footer>
          </section>
        </div>
      )}
      {printRange && (
        <PrintView
          venue={venue}
          bookings={bookings}
          salespeople={settings?.salespeople || []}
          roomBorders={settings?.room_borders || []}
          operableWalls={settings?.operable_walls || []}
          randomEventColours={settings?.random_event_colours ?? false}
          markup={markup}
          startDate={printRange.start}
          endDate={printRange.end}
          roomWidthUnits={roomWidthUnits}
          onClose={() => setPrintRange(null)}
        />
      )}
    </div>
  );
}

