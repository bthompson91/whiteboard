import * as XLSX from 'xlsx';
import { addDays, format, parseISO } from 'date-fns';
import { Booking, BookingSnapshot, ImportSource } from '../types';
import { ImportComparison, compareImports } from './importComparison';
import { ParsedVenueConfig, resolveRooms } from './venueConfig';
import { dateValue, timeValue } from './dateTime';
import { previousImportKey, boardCacheKey, PREVIOUS_IMPORT_BASE, BOARD_CACHE_BASE, VenueId } from './venueStore';
// A multi-day event named the way the MCG writes it — "Project Control
// 2026 (1 Day Bump in + 2 Days)" — is one row for the whole span, so
// the board only showed it on the bump-in day. The parenthetical is the
// span: bump-in days + event days. parseMultiDayDays returns the total
// days (1 when the title carries no such span), so the import can make
// one booking per day. Only the explicit "N Day(s) Bump in + M Day(s)"
// form is expanded; a bare "(Day 2)" or "(Bump in)" is a single day.
export function parseMultiDayDays(title: string): number {
  const m = /\((\d+)\s+days?\s+bump\s+in\s*\+\s*(\d+)\s+days?\)/i.exec(title);
  if (!m) return 1;
  return Number(m[1]) + Number(m[2]);
}
export type BoardBooking = Booking & { activity?: string };
// A row that could not be read is skipped and reported, never aborts
// the whole import. `row` is the 1-based data row (rows below the
// header row, counting across sheets); `reason` is the error message.
export interface ImportRowError { row: number; reason: string }
export interface ImportResult {
  bookings: Booking[];
  comparison: ImportComparison;
  source: ImportSource;
  // Rows that were skipped because a value could not be read (an
  // impossible date, an unparseable time, ...). Absent/empty when
  // every readable row imported. Rows that are intentionally not
  // bookings (no title, no known room, no date, disallowed status)
  // are not errors and are not listed.
  rowErrors?: ImportRowError[];
}
import { identityKey, bookingId } from './bookingIdentity';
const text = (v: unknown) => v == null ? '' : String(v).trim();
const hashBytes = (bytes: Uint8Array) => {
  let hash = 5381;
  for (let i = 0; i < bytes.length; i++) hash = ((hash << 5) + hash + bytes[i]) >>> 0;
  return hash.toString(36);
};
// Per-venue re-import snapshot. `venueId` namespaces the key so one
// venue's previous import can never match another venue's bookings.
// (`PREVIOUS_IMPORT_BASE` kept exported for migration/full-reset.)
export const PREVIOUS_IMPORT_KEY = PREVIOUS_IMPORT_BASE;
export function readPreviousImport(venueId: VenueId = ''): BookingSnapshot | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(previousImportKey(venueId)) || 'null');
    if (!parsed || !Array.isArray(parsed.bookings)) return null;
    return { importedAt: typeof parsed.importedAt === 'string' ? parsed.importedAt : '', bookings: parsed.bookings };
  } catch {
    return null;
  }
}
// The live board, saved on every change. A re-import must carry colour,
// salesperson and other edits from the board as it is now, not from the
// snapshot taken at the last publish — otherwise re-importing the exact
// same file after colour-coding loses every colour, because that
// snapshot is stale. Per-venue keyed. Prefer the board cache; fall back
// to the previous import when the board is empty.
export const BOARD_CACHE_KEY = BOARD_CACHE_BASE;
export function readBoardCache(venueId: VenueId = ''): Booking[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(boardCacheKey(venueId)) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
export function savePreviousImport(venueId: VenueId, bookings: Booking[]) {
  try {
    const snapshot: BookingSnapshot = { importedAt: new Date().toISOString(), bookings };
    localStorage.setItem(previousImportKey(venueId), JSON.stringify(snapshot));
  } catch {
    /* The import remains usable even if this browser cannot retain the snapshot. */
  }
}
export async function readWorkbook(file: File): Promise<{ workbook: XLSX.WorkBook; fingerprint: string }> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const fingerprint = hashBytes(bytes);
  const probe = new TextDecoder('windows-1252').decode(bytes.slice(0, 8192));
  if (!/<(?:html|head|table)\b/i.test(probe)) return { workbook: XLSX.read(buffer, { type: 'array', cellDates: false }), fingerprint };
  const declared = /charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(probe)?.[1] || 'utf-8';
  let source: string;
  try { source = new TextDecoder(declared).decode(buffer); } catch { source = new TextDecoder('windows-1252').decode(buffer); }
  const document = new DOMParser().parseFromString(source, 'text/html');
  const workbook = XLSX.utils.book_new();
  Array.from(document.querySelectorAll('table')).filter(t => !t.parentElement?.closest('table')).forEach((table, i) => {
    const rows = Array.from(table.rows).map(row => Array.from(row.cells).map(cell => (cell.textContent || '').replace(/\u00a0/g,' ').trim()));
    if (rows.length) XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), `Table ${i+1}`);
  });
  if (!workbook.SheetNames.length) throw new Error('The export contains no readable HTML tables.');
  return { workbook, fingerprint };
}
// The sheet as plain records, using the venue's header row (1-based)
// for the column names instead of always the first row: some exports
// put a title row first, or group rows above the headers. Rows above
// the header row never become records; rows below it with no header
// name in a column lose that cell. A header name used twice keeps the
// later column's value.
export function sheetRecords(workbook: XLSX.WorkBook, headerRow = 1): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const sheetName of workbook.SheetNames) {
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, defval: '', raw: true });
    if (!aoa.length) continue;
    const headerIndex = Math.min(Math.max(headerRow - 1, 0), aoa.length - 1);
    const headers = aoa[headerIndex].map(h => String(h ?? '').trim());
    for (let i = headerIndex + 1; i < aoa.length; i++) {
      const row: Record<string, unknown> = {};
      aoa[i].forEach((v, j) => { if (headers[j]) row[headers[j]] = v; });
      out.push(row);
    }
  }
  return out;
}
export interface ImportOptions {
  // Only import bookings dated inside this range, inclusive. The
  // setup wizard uses it for a first import; a plain re-import has
  // no range and takes everything, as before.
  dateRange?: { start: string; end: string } | null;
  // The bookings to match against (carry over colour/salesperson/job
  // number and build the change comparison). The caller passes the
  // ACTIVE VENUE's current board / previous-import snapshot. Kept out
  // of global storage here so one venue can never match another; when
  // omitted, nothing is matched. (Per-venue readPreviousImport/
  // readBoardCache helpers remain available for callers.)
  previousBookings?: Booking[];
}
export async function parseBookingWorkbook(file: File, venue: ParsedVenueConfig, options: ImportOptions = {}): Promise<ImportResult> {
  const { workbook, fingerprint } = await readWorkbook(file);
  // Named blocks of the day come from the venue config, not raw YAML
  // pulled from global storage, so per-venue keying can't cross streams.
  const labels: string[] = venue.timelineItems || [];
  const previousBookings = options.previousBookings ?? [];
  const previousByIdentity = new Map<string, Booking>();
  for (const booking of previousBookings) {
    const identity = identityKey(booking as BoardBooking, venue.name);
    if (!previousByIdentity.has(identity)) previousByIdentity.set(identity, booking);
  }
  const rows: BoardBooking[] = [];
  // Rows that cannot be read are skipped and reported here, never
  // aborting the whole import: one impossible date or unparseable time
  // in one cell must not lose every other booking.
  const rowErrors: ImportRowError[] = [];
  const records = sheetRecords(workbook, venue.headerRow);
  records.forEach((row, index) => {
    try {
      const get = (key: string) => row[venue.fields[key]];
      const title = text(get(venue.display.primaryLabel));
      const roomIds = resolveRooms(text(get('room_name')), venue).filter(id => venue.rooms.some(r => r.id === id));
      const status = text(get('booking_status'));
      if (!title || !roomIds.length || !get('event_date')) return;
      if (venue.display.allowedStatuses.length && !venue.display.allowedStatuses.includes(status)) return;
      const activity = text(get(venue.display.secondaryLabel));
      const jobNumber = venue.fields.job_number ? text(get('job_number')) : '';
      const booking: BoardBooking = {
        id: '',
        title,
        activity,
        notes: activity === title ? '' : activity,
        status,
        date: dateValue(get('event_date'), !!workbook.Workbook?.WBProps?.date1904, venue.dateFormat),
        startTime: timeValue(get('start_time')),
        endTime: timeValue(get('end_time')),
        roomId: roomIds[0],
        roomIds
      };
      // A first import can be limited to a date range, so a file that
      // spans years does not make a board four years tall. The range
      // is checked per day below, so a multi-day event that starts
      // before the range still shows its days inside it.
      if (jobNumber) booking.jobNumber = jobNumber;
      // Setup and teardown as columns, not rows: some venues give a
      // bump-in time and a bump-out time per event instead of separate
      // setup/teardown rows. The block spans them, as it does for
      // attached timeline rows. A column that cannot be read as a
      // time leaves the booking without that end instead of failing
      // the whole import. The setup belongs to the first day and the
      // teardown to the last day of a multi-day event, so they are
      // kept apart and attached per day below.
      let setupPart: { label: string; start: string; end: string } | null = null;
      let teardownPart: { label: string; start: string; end: string } | null = null;
      try {
        const setupStart = venue.fields.setup_start ? timeValue(get('setup_start')) : '';
        if (setupStart && setupStart < booking.startTime) setupPart = { label: labels[0] || 'Setup', start: setupStart, end: booking.startTime };
      } catch { /* An unreadable setup time leaves the booking without it. */ }
      try {
        const teardownEnd = venue.fields.teardown_end ? timeValue(get('teardown_end')) : '';
        if (teardownEnd && teardownEnd > booking.endTime) teardownPart = { label: labels[1] || labels[0] || 'Teardown', start: booking.endTime, end: teardownEnd };
      } catch { /* An unreadable teardown time leaves the booking without it. */ }
      // A multi-day event is one row for the whole span, so it gets one
      // booking per day (same title, times and rooms) instead of only
      // showing on the bump-in day. Each day carries over from its own
      // previous booking, so colour, salesperson and job number stay
      // per day.
      const totalDays = parseMultiDayDays(title);
      for (let dayOffset = 0; dayOffset < totalDays; dayOffset++) {
        const dayBooking: BoardBooking = dayOffset === 0 ? booking : { ...booking };
        // The first day keeps the already-validated date; later days
        // are added from it. Never re-parse/reformat a normalised
        // YYYY-MM-DD back into an invalid date.
        dayBooking.date = dayOffset === 0 ? booking.date : format(addDays(parseISO(booking.date), dayOffset), 'yyyy-MM-dd');
        if (options.dateRange && (dayBooking.date < options.dateRange.start || dayBooking.date > options.dateRange.end)) continue;
        const dayTimeline: { label: string; start: string; end: string }[] = [];
        if (dayOffset === 0 && setupPart) dayTimeline.push(setupPart);
        if (dayOffset === totalDays - 1 && teardownPart) dayTimeline.push(teardownPart);
        if (dayTimeline.length) dayBooking.timeline = dayTimeline; else delete dayBooking.timeline;
        dayBooking.id = bookingId(dayBooking, venue.name);
        const existing = previousByIdentity.get(identityKey(dayBooking, venue.name));
        if (existing) {
          // The id is not carried over: it is derived from the booking's
          // own time and activity, so it stays unique per row. Carrying
          // over the previous id would reintroduce the shared id that
          // let one save replace several bookings.
          if (existing.colour) dayBooking.colour = existing.colour;
          if (existing.salespersonId) dayBooking.salespersonId = existing.salespersonId;
          if (existing.unavailable !== undefined) dayBooking.unavailable = existing.unavailable;
          if (existing.hidden !== undefined) dayBooking.hidden = existing.hidden;
          if (existing.hiddenRooms?.length) dayBooking.hiddenRooms = existing.hiddenRooms;
          if (existing.jobNumber) dayBooking.jobNumber = existing.jobNumber;
          if (existing.jobNumbers && Object.keys(existing.jobNumbers).length) dayBooking.jobNumbers = existing.jobNumbers;
          if (existing.timeline?.length) dayBooking.timeline = existing.timeline;
        }
        rows.push(dayBooking);
      }
    } catch (error) {
      // One unreadable row is skipped and reported; it never aborts
      // the rest of the import.
      rowErrors.push({ row: index + 1, reason: error instanceof Error ? error.message : String(error) });
    }
  });
  const key = (b: BoardBooking) => JSON.stringify([b.title, b.date, [...b.roomIds].sort()]);
  const isTimeline = (b: BoardBooking) => labels.some(l => l.toLowerCase() === b.activity?.toLowerCase());
  const result: BoardBooking[] = rows.filter(b => !isTimeline(b));
  for (const b of rows.filter(isTimeline)) {
    const candidates = result.filter(r => key(r) === key(b) && !isTimeline(r));
    if (candidates.length === 1) {
      const target = candidates[0];
      target.timeline = [...(target.timeline || []), { label: b.activity || '', start: b.startTime, end: b.endTime }];
    } else result.push(b);
  }
  if (!result.length) throw new Error('No matching bookings found. Check headers, room mappings and allowed statuses.');
  const comparison = compareImports(previousBookings.length ? previousBookings : null, result, venue.name);
  return {
    bookings: result,
    comparison,
    source: { name: file.name, fingerprint, importedAt: new Date().toISOString() },
    ...(rowErrors.length ? { rowErrors } : {})
  };
}
