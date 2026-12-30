// Logic tests for the import pipeline — no browser, no test framework.
// Bundles the pure modules with esbuild (already a dependency of vite),
// imports them, and checks matching, review application and date/time
// parsing. Run with `npm test`. Exits non-zero on any failure.
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as XLSX from 'xlsx';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// The bundle lives inside the repo (and is deleted afterwards) so the
// one dependency left external — xlsx, which esbuild cannot bundle
// into node ESM because it uses dynamic require — still resolves
// from the repo's node_modules when the bundle imports it.
const dir = await mkdtemp(join(root, '.test-'));
try {
  await build({
    entryPoints: [
      join(root, 'src/lib/importComparison.ts'),
      join(root, 'src/lib/reviewApply.ts'),
      join(root, 'src/lib/dateTime.ts'),
      join(root, 'src/lib/configuration.ts'),
      join(root, 'src/lib/blocks.ts'),
      join(root, 'src/lib/textFit.ts'),
      join(root, 'src/lib/markupAnchor.ts'),
      join(root, 'src/lib/bookingIdentity.ts'),
      join(root, 'src/lib/sharedFile.ts'),
      join(root, 'src/lib/venueConfig.ts'),
      join(root, 'src/lib/wizard.ts'),
      join(root, 'src/lib/bookingImport.ts'),
      join(root, 'src/lib/timetargetImport.ts'),
      join(root, 'src/lib/jobsImport.ts'),
      join(root, 'src/lib/docx.ts'),
      join(root, 'src/lib/weekendNotes.ts'),
      join(root, 'src/lib/notePlacement.ts'),
      join(root, 'src/lib/markup.ts'),
      join(root, 'src/lib/venueStore.ts'),
      join(root, 'src/lib/venueRegistry.ts')
    ],
    outdir: dir,
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: ['xlsx'],
    logLevel: 'silent'
  });
  const { compareImports } = await import(pathToFileURL(join(dir, 'importComparison.js')).href);
  const { applyReview, changeKey, mergeMatchedBooking, applyJobNumberEdits } = await import(pathToFileURL(join(dir, 'reviewApply.js')).href);
  const { dateValue, timeValue, dayKind } = await import(pathToFileURL(join(dir, 'dateTime.js')).href);
  const { resolveSalesperson, bookingColour, salespersonInitials, UNAVAILABLE_SALESPERSON, isNoAv, boardSettings, readConfiguration, normalizeConfigDoc, writeConfiguration, renameRoomInConfig, roomColumnWidths, screenSegmentBounds } = await import(pathToFileURL(join(dir, 'configuration.js')).href);
  const { createSharedFile, parseSharedFile, serializeSharedFile, isGzipBytes, gzNameFor } = await import(pathToFileURL(join(dir, 'sharedFile.js')).href);
  const { blocksFor, blockJobNumber, blockHasJobNumber, blockSegments, strongBorders, operableWallAfter, likeBookings, relatedBookings, blockCountForBookings, timeFraction, assignLanes, isBlockHidden, setBlockHidden, eventColour, spanInRoom, notesMatch, headerGroups, memberShortName, configTableRows, boardRoomOrder } = await import(pathToFileURL(join(dir, 'blocks.js')).href);
  const { fitFontSize, fitWrappedFontSize, fitBlockTextLayout, wrappedLineCount } = await import(pathToFileURL(join(dir, 'textFit.js')).href);
  const { pointFromAnchor, anchorFromPoint } = await import(pathToFileURL(join(dir, 'markupAnchor.js')).href);
  const { bookingId, identityKey, matchJobNumber } = await import(pathToFileURL(join(dir, 'bookingIdentity.js')).href);
  const { parseVenueConfig, resolveRooms, expandMappingMembers } = await import(pathToFileURL(join(dir, 'venueConfig.js')).href);
  const { detectHeaderRow, headerCandidates, suggestFieldMapping, detectRoomSeparator, splitRoomValue, roomParts, dataRecords, columnValues, countInRange, buildVenueDoc, buildVenueYaml, previewRow } = await import(pathToFileURL(join(dir, 'wizard.js')).href);
  const { sheetRecords, parseMultiDayDays, parseBookingWorkbook } = await import(pathToFileURL(join(dir, 'bookingImport.js')).href);
  const { venueKey, linkedKey, venueYamlKey, boardCacheKey, markupKey, revisionKey, previousImportKey, roleKey, editorSessionKey, fitToWidthKey, VENUE_KEY_BASES } = await import(pathToFileURL(join(dir, 'venueStore.js')).href);
  const { parseRegistry, canSeeAllVenues, mergeVenues, upsertVenue, removeVenueFromRegistry, emptyRegistry, serializeRegistry, REGISTRY_FORMAT, REGISTRY_VERSION, REGISTRY_FILENAME } = await import(pathToFileURL(join(dir, 'venueRegistry.js')).href);
  const { findTimetargetColumns, resolveTimetargetRoom, resolveTimetargetRooms, normalizeTimetargetArea, shortFunctionName, eventMatchesEvent, timetargetNoteKey, timetargetNoteText, parseTimetargetWorkbook, applyTimetargetRows } = await import(pathToFileURL(join(dir, 'timetargetImport.js')).href);
  const { findJobsColumns, jobArea, jobEvent, jobNameScore, salesPersonMatches, jobSalesperson, findJobCandidates, parseJobsWorkbook, parseJobsText, r2OrderFolderUrl } = await import(pathToFileURL(join(dir, 'jobsImport.js')).href);
  const { overnightWindow, headerRangeLabel, headerTableDays, parseHhmm, roomDisplayName, roomGroupName, collectOvernightItems, buildWeekendNotesDocx } = await import(pathToFileURL(join(dir, 'weekendNotes.js')).href);
  const { placeNote, noteOverlapsBlock } = await import(pathToFileURL(join(dir, 'notePlacement.js')).href);
  const { countMarkupOfType, clearMarkupOfType } = await import(pathToFileURL(join(dir, 'markup.js')).href);
  const { buildDocx, zipStore } = await import(pathToFileURL(join(dir, 'docx.js')).href);

  let failures = 0;
  const check = (name, cond, extra = '') => {
    if (cond) console.log(`ok - ${name}`);
    else { failures++; console.log(`FAIL - ${name} ${extra}`); }
  };
  const throws = (name, fn) => {
    try { fn(); check(name, false, '(did not throw)'); }
    catch { check(name, true); }
  };
  const booking = (overrides) => ({
    id: 'booking-1', date: '2026-11-19', roomId: 'Room 1', roomIds: ['Room 1'],
    startTime: '18:00', endTime: '22:00', title: 'Charity Gala', ...overrides
  });

  // --- Tier 1: exact match is unchanged ---
  let result = compareImports([booking()], [booking()], 'Venue');
  check('exact match is unchanged', result.changes[0].type === 'unchanged');

  // --- Tier 2: a single changed field is a strong match ---
  result = compareImports([booking()], [booking({ id: 'booking-9', title: 'Charity Dinner' })], 'Venue');
  check('title-only change matches strong', result.changes[0].match?.classification === 'strong' && result.changes[0].match?.reason === 'Title changed', JSON.stringify(result.changes[0].match));
  result = compareImports([booking()], [booking({ id: 'booking-9', startTime: '19:00', endTime: '23:00' })], 'Venue');
  // The start time is part of the identity now, so a time-only change
  // misses the exact-identity path and is caught by the single-field
  // tier instead: a new booking with a strong "Time changed" match.
  // Accepting it merges onto the previous booking, so the colour and
  // job number carry over.
  check('time-only change is a matched new booking', result.changes[0].type === 'new' && result.changes[0].match?.classification === 'strong' && result.changes[0].match?.reason === 'Time changed', JSON.stringify(result.changes[0]));
  result = compareImports([booking()], [booking({ id: 'booking-9', roomIds: ['Room 2'], roomId: 'Room 2' })], 'Venue');
  check('rooms-only change matches strong', result.changes[0].match?.classification === 'strong' && result.changes[0].match?.reason === 'Rooms changed');

  // --- Tier 2 guard: differing job numbers veto the match ---
  result = compareImports(
    [booking({ jobNumber: '111' })],
    [booking({ id: 'booking-9', title: 'Charity Dinner', jobNumber: '222' })],
    'Venue'
  );
  check('differing job numbers veto the match', !result.changes.find(c => c.type === 'new')?.match);

  // --- Job number is user-edited, never flagged by an import ---
  // A booking that changes only in time (with the same job number on
  // both sides) is a changed booking, but the job number is never
  // listed as a changed field: the import must not remove or
  // overwrite a job number the user set in the inspector. The job
  // number is carried over from the previous booking on import, so a
  // re-import still exact-matches instead of treating the booking as
  // new because the file carries no job number.
  result = compareImports(
    [booking({ jobNumber: '900099' })],
    [booking({ id: 'booking-9', jobNumber: '900099', startTime: '19:00', endTime: '23:00' })],
    'Venue'
  );
  // A re-timed booking is a matched new booking now, and the match
  // carries the job number over on accept — the number is never listed
  // as a changed field.
  check('a re-timed booking keeps its job number through its match', result.changes[0].type === 'new' && result.changes[0].match?.previous.jobNumber === '900099' && !result.changes[0].changedFields.includes('jobNumber'), JSON.stringify(result.changes[0]));

  // --- Tier 2 uniqueness: two one-field candidates fall through to fuzzy ---
  result = compareImports(
    [booking({ id: 'booking-a', title: 'Gala A' }), booking({ id: 'booking-b', title: 'Gala B' })],
    [booking({ id: 'booking-9', title: 'Gala C' })],
    'Venue'
  );
  check('two single-field candidates fall through to fuzzy', !!result.changes.find(c => c.type === 'new')?.match);

  // --- Tier 3: two fields changed still finds a fuzzy match ---
  result = compareImports(
    [booking()],
    [booking({ id: 'booking-9', title: 'Charity Dinner', startTime: '19:00', endTime: '23:00' })],
    'Venue'
  );
  const fuzzy = result.changes.find(c => c.type === 'new')?.match;
  check('title+time change finds a fuzzy match', !!fuzzy && fuzzy.classification !== 'unmatched' && !fuzzy.reason, JSON.stringify(fuzzy));

  // --- Matching weights: display name and date dominate ---
  // Same name and date, two other fields changed, still reaches 80%:
  // name 40 + date 30 carry it even with different rooms and a shifted
  // time, so it is a strong match (checked by default).
  result = compareImports(
    [booking()],
    [booking({ id: 'booking-10', startTime: '19:00', endTime: '23:00', roomId: 'Palladium B', roomIds: ['Palladium B'] })],
    'Venue'
  );
  const sameNameDate = result.changes.find(c => c.type === 'new')?.match;
  check('same name and date reaches 80% despite other changes', !!sameNameDate && sameNameDate.score >= 80 && sameNameDate.classification === 'strong', JSON.stringify(sameNameDate));
  // Same name, time and rooms but a different date cannot reach 80%:
  // the date is worth 30 and gets no credit when it differs, so the
  // match is possible (left unchecked) rather than strong.
  result = compareImports(
    [booking()],
    [booking({ id: 'booking-11', date: '2026-11-21' })],
    'Venue'
  );
  const otherDate = result.changes.find(c => c.type === 'new')?.match;
  check('different date cannot reach 80% even when everything else matches', !!otherDate && otherDate.score < 80 && otherDate.classification === 'possible', JSON.stringify(otherDate));

  // --- Time scale: 00:00-06:00 is 75% height per hour ---
  // The 6 night hours take 4.5 units, the 18 day hours 18 units, 22.5
  // in total, so a night hour is 75% of a day hour and daytime bookings
  // read bigger.
  check('midnight is the top of the day', timeFraction(0) === 0);
  check('06:00 is 4.5/22.5 of the day height', Math.abs(timeFraction(360) - 4.5 / 22.5) < 1e-9, String(timeFraction(360)));
  check('midnight next day is the bottom', timeFraction(1440) === 1);
  // Cell text always fits: sizes are continuous and there is no
  // minimum. A name measured 100 wide at 13px in a 100-wide column
  // fits at 13; the same name in a 50-wide column fits at 6.5, and a
  // very narrow column shrinks it further instead of clipping it.
  check('room name size fits every name in its column', fitFontSize([100, 100], [100, 100]) === 13);
  check('the tightest room decides the size for all', fitFontSize([100, 200], [100, 100]) === 6.5, String(fitFontSize([100, 200], [100, 100])));
  check('room name size never exceeds the maximum', fitFontSize([10], [1000]) === 24);
  check('cell text shrinks below the old minimum instead of clipping', fitFontSize([1000], [10]) === 0.13, String(fitFontSize([1000], [10])));
  check('wrapped text counts whole words only', wrappedLineCount([4, 4, 4], 1, 9) === 2);
  check('one long word shrinks the wrapped font to fit', fitWrappedFontSize([20], 1, 42, 100, 64) <= 2.05, String(fitWrappedFontSize([20], 1, 42, 100, 64)));
  check('wrapped text also fits the cell height', fitWrappedFontSize([4, 4, 4, 4], 1, 20, 12, 64) <= 5, String(fitWrappedFontSize([4, 4, 4, 4], 1, 20, 12, 64)));
  const narrowBlock = fitBlockTextLayout(54, 40, [3, 3, 3], [8, 8, 8, 8], 1, 15, 64);
  check('narrow block facts strip takes at most 45% of the width', narrowBlock.factsWidth <= 52 * 0.45 + 0.01, JSON.stringify(narrowBlock));
  check('narrow block facts and title both shrink to fit', narrowBlock.factsFontSize < 15 && narrowBlock.titleFontSize > 0 && narrowBlock.titleFontSize < 8, JSON.stringify(narrowBlock));
  const shortBlock = fitBlockTextLayout(160, 10, [3, 3], [8, 8], 1, 15, 64);
  check('short block text fits its height instead of hiding', shortBlock.factsFontSize <= 8 / (2 * 1.27) + 0.01 && shortBlock.titleFontSize <= 8, JSON.stringify(shortBlock));
  check('a night hour is 75% of a day hour', Math.abs((timeFraction(60) - timeFraction(0)) - 0.75 * (timeFraction(780) - timeFraction(720))) < 1e-9);
  check('a 3-hour night booking is 75% of a 3-hour daytime booking', Math.abs((timeFraction(180) - timeFraction(0)) - 0.75 * (timeFraction(720) - timeFraction(540))) < 1e-9);

  // --- Disappeared bookings carry their previous record (no render crash) ---
  result = compareImports([booking(), booking({ id: 'booking-2', title: 'Other Event' })], [booking()], 'Venue');
  const disappeared = result.changes.find(c => c.type === 'disappeared');
  check('disappeared change carries previous', disappeared?.previous?.id === 'booking-2');

  // --- Importing a different date range keeps the other days' bookings ---
  // A previous booking on a day the new file does not cover is not gone,
  // so it stays (colour coding and all) instead of being deleted as
  // disappeared. Only a booking on a covered day that is missing is
  // disappeared.
  result = compareImports(
    [
      booking({ id: 'old-1', date: '2026-11-19', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '12:00', endTime: '16:00', colour: '#3366cc', salespersonId: 'sp-1' }),
      booking({ id: 'old-2', date: '2026-11-20', title: 'Dinner', roomId: 'River Room 1', roomIds: ['River Room 1'], startTime: '18:00', endTime: '22:00' })
    ],
    [
      booking({ id: 'new-1', date: '2026-11-20', title: 'Lunch', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '12:00', endTime: '14:00' }),
      booking({ id: 'new-2', date: '2026-11-21', title: 'Party', roomId: 'River Room 2', roomIds: ['River Room 2'], startTime: '19:00', endTime: '23:00' })
    ],
    'Venue'
  );
  check('a booking outside the new file date range is kept, not disappeared', result.changes.find(c => c.booking.id === 'old-1')?.type === 'unchanged', JSON.stringify(result.changes.map(c => [c.type, c.booking.id])));
  check('a booking on a covered day that is missing is still disappeared', result.changes.find(c => c.booking.id === 'old-2')?.type === 'disappeared');
  const keptPublished = applyReview(result.changes, {});
  const keptOld = keptPublished.find(b => b.id === 'old-1');
  check('the kept booking keeps its colour coding', keptOld?.colour === '#3366cc' && keptOld?.salespersonId === 'sp-1', JSON.stringify(keptOld));
  check('the disappeared booking on a covered day is still removed', !keptPublished.some(b => b.id === 'old-2'));

  // --- Review application ---
  const previous = [
    booking({ id: 'booking-1', title: 'Charity Gala', colour: '#ff0000', salespersonId: 'sp-1', unavailable: true, hidden: true, jobNumber: '123', timeline: [{ label: 'Setup', start: '15:00', end: '18:00' }, { label: 'Teardown', start: '23:00', end: '00:00' }] }),
    booking({ id: 'booking-2', title: 'Old Event' })
  ];
  const current = [booking({ id: 'booking-9', title: 'Charity Dinner' })];
  result = compareImports(previous, current, 'Venue');
  const selectAll = Object.fromEntries(result.changes.map(c => [changeKey(c), true]));
  let published = applyReview(result.changes, selectAll);
  const merged = published.find(b => b.id === 'booking-1');
  check('accepting a match merges onto the previous booking', !!merged && merged.title === 'Charity Dinner' && merged.colour === '#ff0000' && merged.hidden === true && merged.jobNumber === '123', JSON.stringify(merged));
  check('accepting a match keeps the salesperson', merged?.salespersonId === 'sp-1');
  check('accepting a match keeps the unavailable flag', merged?.unavailable === true);
  check('accepting a match keeps the setup and teardown times', JSON.stringify(merged?.timeline) === JSON.stringify(previous[0].timeline), JSON.stringify(merged?.timeline));
  // When the new import brings its own setup/teardown, those win.
  const current2 = [booking({ id: 'booking-10', title: 'Charity Dinner', timeline: [{ label: 'Setup', start: '16:00', end: '18:00' }] })];
  const comparison2 = compareImports(previous, current2, 'Crown Melbourne');
  const merged2 = applyReview(comparison2.changes, {})[0];
  check('a new import with its own setup time replaces the old one', JSON.stringify(merged2?.timeline) === JSON.stringify(current2[0].timeline), JSON.stringify(merged2?.timeline));
  check('accepting a match removes the disappeared booking', !published.some(b => b.id === 'booking-2'));
  const keepDisappeared = { ...selectAll, [changeKey(result.changes.find(c => c.type === 'disappeared'))]: false };
  published = applyReview(result.changes, keepDisappeared);
  check('unticking a disappeared booking keeps it', published.some(b => b.id === 'booking-2'));
  const rejectMatch = { ...selectAll, [changeKey(result.changes.find(c => c.type === 'new'))]: false };
  published = applyReview(result.changes, rejectMatch);
  const kept = published.find(b => b.id === 'booking-1');
  check('rejecting a matched new booking keeps the previous one', !!kept && kept.title === 'Charity Gala' && kept.colour === '#ff0000');

  // Changed bookings: rejecting keeps the previous version. The end
  // time is not part of the identity, so an end-time-only change still
  // matches by identity and comes through as changed.
  result = compareImports(
    [booking({ startTime: '18:00', endTime: '22:00' })],
    [booking({ id: 'booking-9', startTime: '18:00', endTime: '23:00' })],
    'Venue'
  );
  const changedKey = changeKey(result.changes.find(c => c.type === 'changed'));
  published = applyReview(result.changes, { [changedKey]: false });
  check('rejecting a changed booking keeps the previous version', published[0].endTime === '22:00');

  // --- Date and time parsing ---
  check('DD/MM/YYYY parses day-first', dateValue('19/11/2026', false, 'DD/MM/YYYY') === '2026-11-19');
  check('Excel serial 45292 parses to 2024-01-01', dateValue(45292, false) === '2024-01-01');
  check('MM/DD/YYYY parses month-first', dateValue('11/19/2026', false, 'MM/DD/YYYY') === '2026-11-19');
  throws('month-first date read as day-first throws', () => dateValue('11/19/2026', false, 'DD/MM/YYYY'));
  throws('impossible ISO month throws', () => dateValue('2026-13-01', false));
  // Phase 0: reject impossible calendar dates (day-in-month + leap year),
  // not just month 1-12/day 1-31, so nothing reaches date-fns as Invalid Date.
  throws('Feb 31 throws', () => dateValue('2026-02-31', false));
  throws('Feb 30 throws', () => dateValue('2026-02-30', false));
  throws('non-leap Feb 29 throws', () => dateValue('2026-02-29', false));
  throws('non-leap Feb 29 day-first throws', () => dateValue('29/02/2026', false, 'DD/MM/YYYY'));
  throws('April 31 throws', () => dateValue('2026-04-31', false));
  throws('ISO day 00 throws', () => dateValue('2026-01-00', false));
  throws('ISO day 32 throws', () => dateValue('2026-01-32', false));
  check('leap-day Feb 29 parses', dateValue('2024-02-29', false) === '2024-02-29');
  check('leap-day Feb 29 day-first parses', dateValue('29/02/2024', false, 'DD/MM/YYYY') === '2024-02-29');
  check('Feb 28 parses', dateValue('2026-02-28', false) === '2026-02-28');
  check('April 30 parses', dateValue('2026-04-30', false) === '2026-04-30');
  check('century non-leap Feb 29 throws', (() => { try { dateValue('1900-02-29', false); return false; } catch { return true; } })());
  check('400-year leap Feb 29 parses', dateValue('2000-02-29', false) === '2000-02-29');
  check('6:30 PM parses to 18:30', timeValue('6:30 PM') === '18:30');
  check('Excel fraction 0.5 parses to 12:00', timeValue(0.5) === '12:00');
  throws('25:99 throws', () => timeValue('25:99'));
  throws('blank time throws', () => timeValue(''));
  throws('whitespace time throws', () => timeValue('   '));

  // --- Salesperson colours ---
  const palette = [{ id: 'sp-1', name: 'Alex', colour: '#3366cc' }];
  check('Unavailable is the grey built-in option', UNAVAILABLE_SALESPERSON.name === 'Unavailable' && UNAVAILABLE_SALESPERSON.colour === '#9aa0a6');

  // --- Room widths: relative units, Small = 1 ---
  // A room type key with a stray space must still match the room, so
  // the units set for that type apply instead of silently falling back
  // to Medium.
  const widthSettings = boardSettings({ whiteboard: { room_types: { 'Palladium A ': 'large', 'River Room 1': 'small' }, room_width_units: { small: 1, other: 1.25, large: 2.5 } } });
  check('room type keys are trimmed so the units apply', widthSettings.room_types['Palladium A'] === 'large' && widthSettings.room_types['River Room 1'] === 'small' && widthSettings.room_width_units.large === 2.5, JSON.stringify(widthSettings.room_types));
  const unitsFor = (settings, room) => settings.room_width_units[settings.room_types[room.trim()] || 'other'];
  check('small is one unit', unitsFor(widthSettings, 'River Room 1') === 1);
  check('medium is a multiplier of small', unitsFor(widthSettings, 'Garden Room 1') === 1.25);
  check('large is a multiplier of small', unitsFor(widthSettings, 'Palladium A') === 2.5);
  check('a room with no type falls back to medium units', unitsFor(boardSettings({ whiteboard: { room_width_units: { small: 1, other: 1.25, large: 2.5 } } }), 'Unknown Room') === 1.25);
  check('default units keep the old proportions', JSON.stringify(boardSettings({ whiteboard: {} }).room_width_units) === JSON.stringify({ small: 1, other: 1.2, large: 1.6 }));
  check('a hand-written small value is normalised to one unit', JSON.stringify(boardSettings({ whiteboard: { room_width_units: { small: 2, other: 3, large: 5 } } }).room_width_units) === JSON.stringify({ small: 1, other: 1.5, large: 2.5 }));
  // Legacy pixel widths convert by proportion: 80/150/800 becomes
  // 1 / 1.875 / 10 units, so an old venue keeps its relative sizes.
  const legacySettings = boardSettings({ whiteboard: { room_width_min: 80, room_width_max: 900, room_widths: { large: 800, small: 80, other: 150 } } });
  check('legacy pixel widths convert to small-relative units', JSON.stringify(legacySettings.room_width_units) === JSON.stringify({ small: 1, other: 1.875, large: 10 }), JSON.stringify(legacySettings.room_width_units));
  check('new units win over legacy pixel widths', boardSettings({ whiteboard: { room_width_units: { small: 1, other: 1.5, large: 2 }, room_widths: { small: 80, other: 150, large: 800 } } }).room_width_units.large === 2);
  const migrated = normalizeConfigDoc({ rooms: { order: ['Room 1'] }, whiteboard: { room_width_min: 80, room_width_max: 900, room_widths: { small: 80, other: 150, large: 800 } } });
  check('saving migrates legacy widths to units and drops pixels', migrated.whiteboard.room_width_units.large === 10 && !('room_widths' in migrated.whiteboard) && !('room_width_min' in migrated.whiteboard) && !('room_width_max' in migrated.whiteboard), JSON.stringify(migrated.whiteboard));
  check('a unit multiplier outside 0.1 to 10 is rejected', (() => { try { readConfiguration(`rooms:\n  order: [Room 1]\nwhiteboard:\n  room_width_units:\n    large: 10.1\n`, false); return false; } catch (e) { return String(e.message || e).includes('0.1 to 10'); } })());
  // Fit to width scales the unit itself: 1 + 1.25 + 2.5 = 4.75 units
  // across 950px gives a 200px unit and exact relative widths. Without
  // fit, the unit never drops below its standard 125px, so the same
  // rooms overflow a 475px board and scroll; spare width does not expand
  // them proportionally to fill a wider board.
  const fitted = roomColumnWidths([1, 1.25, 2.5], 950, true);
  check('fit to width fills the available width exactly', fitted.reduce((sum, w) => sum + w, 0) === 950 && fitted[0] === 200 && fitted[1] === 250 && fitted[2] === 500, JSON.stringify(fitted));
  const shrunk = roomColumnWidths([1, 1.25, 2.5], 475, true);
  check('fit to width scales the unit down', shrunk[0] === 100 && shrunk[1] === 125 && shrunk[2] === 250, JSON.stringify(shrunk));
  const unfitted = roomColumnWidths([1, 1.25, 2.5], 475, false);
  check('without fit the unit keeps its standard width', unfitted[0] === 125 && unfitted[1] === 156.25 && unfitted[2] === 312.5, JSON.stringify(unfitted));
  const expanded = roomColumnWidths([1, 1.25, 2.5], 950, false);
  check('without fit spare width does not expand the unit', expanded[0] === 125 && expanded[1] === 156.25 && expanded[2] === 312.5, JSON.stringify(expanded));
  // Screen breaks split fit-to-width into equal sections: one break
  // halves the room area, two breaks make thirds. Unit ratios hold
  // inside each section, but each section scales independently.
  const oneBreak = roomColumnWidths([1, 1, 2], 900, true, [0]);
  check('one screen break fits each side to half the room area', JSON.stringify(oneBreak) === JSON.stringify([450, 150, 300]), JSON.stringify(oneBreak));
  const twoBreaks = roomColumnWidths([1, 2, 1], 900, true, [0, 1]);
  check('two screen breaks fit each section to a third', JSON.stringify(twoBreaks) === JSON.stringify([300, 300, 300]), JSON.stringify(twoBreaks));
  const ratioBreak = roomColumnWidths([1, 2, 1], 800, true, [1]);
  check('screen break sections keep unit ratios inside the section', Math.abs(ratioBreak[0] - 400 / 3) < 1e-9 && Math.abs(ratioBreak[1] - 800 / 3) < 1e-9 && ratioBreak[2] === 400, JSON.stringify(ratioBreak));
  check('duplicate, last-room and invalid screen breaks are ignored', JSON.stringify(roomColumnWidths([1, 1], 400, true, [0, 0, 1, -1, 1.5])) === JSON.stringify([200, 200]));
  check('a screen break fits its sections even without the fit toggle', JSON.stringify(roomColumnWidths([1, 1], 100, false, [0])) === JSON.stringify([50, 50]));
  check('screen break sections are equal even without the fit toggle', JSON.stringify(roomColumnWidths([1, 2], 400, false, [0])) === JSON.stringify([200, 200]));
  // The date column counts inside the first section, so one break
  // lands exactly halfway across the whole window (the monitor
  // boundary), not halfway across the room area.
  check('one screen break lands halfway across the whole window', JSON.stringify(roomColumnWidths([1, 1], 840, false, [0], 160)) === JSON.stringify([340, 500]));
  const windowThirds = roomColumnWidths([1, 1, 1], 840, false, [0, 1], 160);
  check('two screen breaks land at window thirds including the date column', Math.abs(160 + windowThirds[0] - 1000 / 3) < 1e-9 && Math.abs(windowThirds[1] - 1000 / 3) < 1e-9 && Math.abs(windowThirds[2] - 1000 / 3) < 1e-9, JSON.stringify(windowThirds));
  // The scrollbar strip counts inside the last section: the break
  // still lands halfway across the 1000px window, but the rooms only
  // fill the 814px visible room area, so no sideways scrollbar.
  check('screen break counts the scrollbar in the last section, no sideways overflow', JSON.stringify(roomColumnWidths([1, 1], 814, false, [0], 160, 26)) === JSON.stringify([340, 474]));
  check('fit off uses the configured unit pixel size exactly', JSON.stringify(roomColumnWidths([1, 1.2, 1.6], 5000, false, [], 160, 0, 100)) === JSON.stringify([100, 120, 160]));
  check('editor segment bounds follow the booking segment', JSON.stringify(screenSegmentBounds([340, 474], [0], 0)) === JSON.stringify({ left: 0, right: 500 }) && JSON.stringify(screenSegmentBounds([340, 474], [0], 1)) === JSON.stringify({ left: 500, right: 974 }));

  // --- Markup rides in the shared board file, so it shows on every device ---
  // Markup used to live only in each browser's local storage, so a note
  // or arrow drawn on one device never appeared on another. It now
  // travels in the board file, which the editor auto-writes and every
  // device re-reads on refresh.
  const sampleMarkup = [{ id: 'm1', type: 'text', text: 'Turn here', x: 10, y: 20, w: 120, h: 40, highlight: true }];
  const boardText = JSON.stringify(createSharedFile([], 1, sampleMarkup));
  const parsedBoard = parseSharedFile(boardText);
  check('markup round-trips through the shared board file', parsedBoard.markup.length === 1 && parsedBoard.markup[0].text === 'Turn here' && parsedBoard.markup[0].highlight === true, boardText);
  // Bulk clear: clearing notes keeps the arrows, clearing arrows keeps
  // the notes, and the counts feed the toolbar buttons. TimeTarget
  // setup notes are text items, so they go with the rest of the notes.
  const clearSample = [
    { id: 't1', type: 'text', x: 0, y: 0, text: 'Hand note' },
    { id: 't2', type: 'text', x: 0, y: 0, text: 'SU 09:00', source: 'timetarget' },
    { id: 'a1', type: 'arrow', x1: 0, y1: 0, x2: 10, y2: 10 },
    { id: 'a2', type: 'arrow', x1: 0, y1: 0, x2: 20, y2: 20 }
  ];
  check('clearing notes keeps the arrows', clearMarkupOfType(clearSample, 'text').map(m => m.id).join('|') === 'a1|a2');
  check('clearing arrows keeps the notes', clearMarkupOfType(clearSample, 'arrow').map(m => m.id).join('|') === 't1|t2');
  check('markup counts feed the clear buttons', countMarkupOfType(clearSample, 'text') === 2 && countMarkupOfType(clearSample, 'arrow') === 2 && countMarkupOfType([], 'text') === 0);
  check('a board file written before markup default to no markup', parseSharedFile(JSON.stringify({ format: 'whiteboard-shared-board', version: 1, bookings: [], submissions: [] })).markup.length === 0);
  // The board file is gzipped JSON, not pretty text: serialize it and
  // parse the bytes back, and confirm an old plain .json still reads.
  // A board with no import history at all (the history is gone) must
  // still round-trip, and the gzipped form is far smaller than the text.
  const gzBoard = await serializeSharedFile(createSharedFile([{ id: 'b1', title: 'Gala', date: '2026-11-20', roomId: 'Palladium A', startTime: '18:00', endTime: '23:00' }], 4, sampleMarkup));
  check('the board file serializes to gzip bytes', gzBoard instanceof Uint8Array && gzBoard.length >= 2 && gzBoard[0] === 0x1f && gzBoard[1] === 0x8b, `bytes ${gzBoard.length}`);
  const gzParsed = await parseSharedFile(gzBoard);
  check('a gzipped board file parses back to the same bookings and markup', gzParsed.bookings.length === 1 && gzParsed.bookings[0].title === 'Gala' && gzParsed.markup.length === 1 && gzParsed.markup[0].text === 'Turn here' && gzParsed.revision === 4 && !('history' in gzParsed), JSON.stringify(gzParsed).slice(0, 200));
  const gzJson = JSON.stringify(createSharedFile([{ id: 'b1', title: 'Gala', date: '2026-11-20', roomId: 'Palladium A', startTime: '18:00', endTime: '23:00' }], 4, sampleMarkup));
  check('the gzipped board is smaller than the same JSON as text', gzBoard.length < gzJson.length, `gzip ${gzBoard.length} vs text ${gzJson.length}`);
  check('an old plain .json board file still parses', parseSharedFile(gzJson).bookings.length === 1 && parseSharedFile(gzJson).revision === 4, gzJson.slice(0, 100));
  check('an old plain .json read as bytes still parses', (await parseSharedFile(new TextEncoder().encode(gzJson))).bookings.length === 1, gzJson.slice(0, 100));
  // A board file can carry two notes with the same id (a TimeTarget
  // import that ran before the import deduped by key). Loading it must
  // keep the first copy and drop the rest, or React's keyed
  // reconciliation duplicates the note on every render and the page
  // never settles. Bookings are untouched.
  const dupMarkup = [
    { id: 'dup', type: 'text', text: 'first', x: 0, y: 0 },
    { id: 'other', type: 'text', text: 'other', x: 1, y: 1 },
    { id: 'dup', type: 'text', text: 'second', x: 2, y: 2 }
  ];
  const dupBoard = parseSharedFile(JSON.stringify(createSharedFile([{ id: 'b1' }], 3, dupMarkup)));
  check('loading a board file drops a duplicate markup id, keeping the first', dupBoard.markup.length === 2 && dupBoard.markup[0].text === 'first' && dupBoard.markup[1].text === 'other' && dupBoard.bookings.length === 1 && dupBoard.revision === 3, JSON.stringify(dupBoard.markup));
  // --- The editor lock rides in the board file too, so only one editor ---
  // holds it at a time. A lock round-trips; a board file written before
  // the lock defaults to no lock.
  const lock = { name: 'Alex', id: 'session-1', at: Date.now() };
  const lockedBoard = parseSharedFile(JSON.stringify(createSharedFile([], 1, [], lock)));
  check('the editor lock round-trips through the shared board file', lockedBoard.editorLock?.name === 'Alex' && lockedBoard.editorLock?.id === 'session-1' && typeof lockedBoard.editorLock?.at === 'number', JSON.stringify(lockedBoard.editorLock));
  check('a board file written before the lock defaults to no lock', parseSharedFile(JSON.stringify({ format: 'whiteboard-shared-board', version: 1, bookings: [], submissions: [] })).editorLock === null);
  check('assigned salesperson colour comes from the palette', bookingColour({ salespersonId: 'sp-1', colour: '#ff0000' }, palette) === '#3366cc');
  check('Unavailable resolves to grey', bookingColour({ salespersonId: 'unavailable' }, palette) === '#9aa0a6');
  check('unavailable tick box renders grey', bookingColour({ unavailable: true, salespersonId: 'sp-1' }, palette) === '#9aa0a6');
  check('NO AV is the job number marker', isNoAv('NO AV') && isNoAv('no av') && isNoAv('  NO AV  ') && !isNoAv('12345') && !isNoAv(undefined) && !isNoAv(''));
  check('NO AV renders grey like an unavailable booking', bookingColour({ salespersonId: 'sp-1', jobNumber: 'NO AV' }, palette) === '#9aa0a6');
  check('salesperson colour wins when not unavailable', bookingColour({ unavailable: false, salespersonId: 'sp-1' }, palette) === '#3366cc');
  check('unknown salesperson falls back to the stored colour', bookingColour({ salespersonId: 'sp-gone', colour: '#ff0000' }, palette) === '#ff0000');
  check('no salesperson keeps the stored colour', bookingColour({ colour: '#ff0000' }, palette) === '#ff0000');
  check('resolveSalesperson finds Unavailable by id', resolveSalesperson(palette, 'unavailable')?.name === 'Unavailable');
  check('initials take first and last names', salespersonInitials({ id: 'a', name: 'Alex Lee', colour: '#000000' }) === 'AL');
  check('initials take the first two letters of one name', salespersonInitials({ id: 'a', name: 'Alex', colour: '#000000' }) === 'AL');
  check('initials use the last word for three names', salespersonInitials({ id: 'a', name: 'Mary Jane Smith', colour: '#000000' }) === 'MS');
  check('initials are empty for a blank name', salespersonInitials({ id: 'a', name: '  ', colour: '#000000' }) === '');
  // A short name set in the palette wins over the derived initials, so
  // two people who would otherwise collide can be told apart: Cecilia
  // Cole and Cora Carter would both derive "CC".
  check('a set short name is used as the tag', salespersonInitials({ id: 'a', name: 'M Cole', colour: '#000000', shortName: 'MC' }) === 'MC');
  check('the derived initials are used when no short name is set', salespersonInitials({ id: 'a', name: 'Cora Carter', colour: '#000000' }) === 'CC');

  // --- Block merging: height merges and width merges ---
  const venue = { rooms: [
    { id: 'Palladium A', name: 'Palladium A', order: 0 },
    { id: 'Palladium B', name: 'Palladium B', order: 1 },
    { id: 'River Room 1', name: 'River Room 1', order: 2 },
    { id: 'River Room 2', name: 'River Room 2', order: 3 }
  ] };
  const riverPair = [
    booking({ id: 'a', title: 'River Dinner', roomId: 'River Room 1', roomIds: ['River Room 1'], startTime: '18:00', endTime: '22:00' }),
    booking({ id: 'b', title: 'River Dinner', roomId: 'River Room 2', roomIds: ['River Room 2'], startTime: '18:00', endTime: '22:00' })
  ];
  let blocks = blocksFor(riverPair, venue, [], false, [], ['River Room 1']);
  check('same title in adjacent rooms at the same time merges into one wide block', blocks.length === 1 && blocks[0].rooms.length === 2 && blocks[0].ids.length === 2, JSON.stringify(blocks));
  // A merged block shows the job number even when it is only on a row
  // other than the one that created the block: editing the job number
  // used to leave some blocks showing the old number, because the
  // block's number came from one row and only that row was updated.
  const mergedPair = [
    booking({ id: 'a', title: 'Enchanted Ball', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '09:00', endTime: '18:45', jobNumber: '' }),
    booking({ id: 'b', title: 'Enchanted Ball', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:45', endTime: '00:00', jobNumber: '900099' })
  ];
  blocks = blocksFor(mergedPair, venue, [], false);
  check('a merged block shows a job number carried by a later row', blocks.length === 1 && blocks[0].jobNumber === '900099', JSON.stringify(blocks.map(b => b.jobNumber)));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Enchanted Ball', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '09:00', endTime: '18:45', jobNumber: '900099' }),
    booking({ id: 'b', title: 'Enchanted Ball', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:45', endTime: '00:00', jobNumber: '' })
  ], venue, [], false);
  check('a merged block keeps the first row’s job number when a later row has none', blocks.length === 1 && blocks[0].jobNumber === '900099', JSON.stringify(blocks.map(b => b.jobNumber)));
  blocks = blocksFor([
    booking({ id: 'a', title: 'River Dinner', roomId: 'River Room 1', roomIds: ['River Room 1'], startTime: '18:00', endTime: '20:00' }),
    booking({ id: 'b', title: 'River Dinner', roomId: 'River Room 2', roomIds: ['River Room 2'], startTime: '18:00', endTime: '22:00' })
  ], venue, [], false);
  check('same title in adjacent rooms at different times stays two blocks', blocks.length === 2, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Charity Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '12:00', endTime: '16:00' }),
    booking({ id: 'b', title: 'Charity Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '23:00' })
  ], venue, [], false);
  check('same title in one room at different times merges into one tall block', blocks.length === 1 && blocks[0].start === 12 * 60 && blocks[0].end === 23 * 60, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Charity Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '12:00', endTime: '16:00' }),
    booking({ id: 'b', title: 'charity  gala ', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '23:00' })
  ], venue, [], false);
  check('titles differing only by case or spacing still merge into one tall block', blocks.length === 1 && blocks[0].title === 'Charity Gala', JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'River Dinner', roomId: 'River Room 1', roomIds: ['River Room 1'], startTime: '18:00', endTime: '22:00', timeline: [{ label: 'Setup', start: '15:00', end: '18:00' }] }),
    booking({ id: 'b', title: 'River Dinner', roomId: 'River Room 2', roomIds: ['River Room 2'], startTime: '18:00', endTime: '22:00' })
  ], venue, [], false, [], ['River Room 1']);
  check('a setup in one room does not stop the wide merge', blocks.length === 1 && blocks[0].rooms.length === 2 && blocks[0].start === 15 * 60 && blocks[0].facts.some(f => f.startsWith('Setup')), JSON.stringify(blocks));
  blocks = blocksFor(riverPair, venue, [], false, ['River Room 1'], ['River Room 1']);
  check('a merge never crosses a strong border', blocks.length === 2, JSON.stringify(blocks));
  blocks = blocksFor(riverPair, venue, [], false, ['River Room 2'], ['River Room 1']);
  check('a border elsewhere does not stop the merge', blocks.length === 1 && blocks[0].rooms.length === 2, JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Palladium Party', roomId: 'River Room 1', roomIds: ['River Room 1', 'River Room 2'], startTime: '19:00', endTime: '23:00' })], venue, [], false, ['River Room 1'], ['River Room 1']);
  check('one booking spanning a strong border renders as two blocks', blocks.length === 2, JSON.stringify(blocks));

  // --- Per-room hiding: hiding one block of a booking in several
  // rooms hides that room only, not the whole booking ---
  const multiRoom = booking({ id: 'm', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B', 'River Room 1'], startTime: '19:00', endTime: '23:00', hiddenRooms: ['Palladium B'] });
  blocks = blocksFor([multiRoom], venue, [], false);
  check('hiding one room of a multi-room booking hides that block only', blocks.length === 2 && blocks.every(b => b.rooms[0] !== 1), JSON.stringify(blocks.map(b => b.rooms)));
  blocks = blocksFor([multiRoom], venue, [], true);
  check('a hidden room still renders faded when Show hidden is on', blocks.length === 3 && blocks.filter(b => b.hidden).length === 1, JSON.stringify(blocks.map(b => [b.rooms, b.hidden])));
  blocks = blocksFor([booking({ id: 'h', title: 'Hidden', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00', hidden: true })], venue, [], false);
  check('a booking hidden everywhere renders no blocks', blocks.length === 0);
  check('hiding one block adds only its rooms to hiddenRooms', (() => {
    const b = booking({ id: 'm', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B', 'River Room 1'], startTime: '19:00', endTime: '23:00' });
    const hidden = setBlockHidden(b, ['Palladium B'], true);
    return JSON.stringify(hidden.hiddenRooms) === JSON.stringify(['Palladium B']) && hidden.hidden !== true;
  })());
  check('unhiding one block of a booking hidden everywhere keeps the other rooms hidden', (() => {
    const b = booking({ id: 'm', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B', 'River Room 1'], startTime: '19:00', endTime: '23:00', hidden: true });
    const shown = setBlockHidden(b, ['Palladium B'], false);
    return shown.hidden === false && JSON.stringify(shown.hiddenRooms) === JSON.stringify(['Palladium A', 'River Room 1']);
  })());
  check('a block counts as hidden only when every one of its rooms is hidden', isBlockHidden(booking({ id: 'm', title: 'x', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '19:00', endTime: '23:00', hiddenRooms: ['Palladium A'] }), ['Palladium A', 'Palladium B']) === false && isBlockHidden(booking({ id: 'm', title: 'x', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '19:00', endTime: '23:00', hiddenRooms: ['Palladium A', 'Palladium B'] }), ['Palladium A', 'Palladium B']) === true);
  check('a matched re-import carries the per-room hiding over', (() => {
    const previous = booking({ id: 'p', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '19:00', endTime: '23:00', hiddenRooms: ['Palladium B'] });
    const next = booking({ id: 'n', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '19:00', endTime: '23:00' });
    const merged = mergeMatchedBooking(previous, next);
    return JSON.stringify(merged.hiddenRooms) === JSON.stringify(['Palladium B']) && merged.id === 'p';
  })());

  // --- Random colours per event ---
  check('an event colour is stable and a hex colour', eventColour('MCG Dinner') === eventColour('MCG Dinner') && /^#[0-9a-f]{6}$/.test(eventColour('MCG Dinner')));
  check('an event colour ignores case and spacing', eventColour('MCG  Dinner') === eventColour('mcg dinner'));
  check('different events get different colours', eventColour('MCG Dinner') !== eventColour('Charity Gala') && eventColour('MCG Dinner') !== eventColour('River Dinner') && eventColour('Charity Gala') !== eventColour('River Dinner'));
  const eventPair = [
    booking({ id: 'a', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00', salespersonId: 'sp-1' }),
    booking({ id: 'b', title: 'MCG Dinner', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '19:00', endTime: '23:00' })
  ];
  const people = [{ id: 'sp-1', name: 'Alex Lee', colour: '#d32f2f' }];
  blocks = blocksFor(eventPair, venue, people, false, [], [], true);
  check('random colours give every block of one event the same colour', blocks.length === 2 && blocks[0].colour === blocks[1].colour && blocks[0].colour === eventColour('MCG Dinner'), JSON.stringify(blocks.map(b => b.colour)));
  check('random colours set the salesperson colour aside but keep the assignment', blocks[0].salespersonColour === undefined && blocks[0].salespersonId === 'sp-1' && blocks[0].initials === 'AL', JSON.stringify(blocks[0]));
  blocks = blocksFor(eventPair, venue, people, false);
  check('with random colours off the salesperson colour applies', blocks[0].colour === '#d32f2f', JSON.stringify(blocks.map(b => b.colour)));
  blocks = blocksFor([booking({ id: 'u', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00', unavailable: true })], venue, [], false, [], [], true);
  check('an unavailable booking stays grey with random colours on', blocks.length === 1 && blocks[0].colour === '#9aa0a6', JSON.stringify(blocks.map(b => b.colour)));
  check('random event colours are read from the venue settings', boardSettings(readConfiguration(`rooms:\n  order: [Room 1]\nwhiteboard:\n  random_event_colours: true\n`, false)).random_event_colours === true);
  check('a non-boolean random event colours is rejected', (() => { try { readConfiguration(`rooms:\n  order: [Room 1]\nwhiteboard:\n  random_event_colours: 5\n`, false); return false; } catch { return true; } })());

  // --- Per-room job numbers ---
  check('the event identity ignores the job number, so a number set in the inspector does not hide the booking on re-import', identityKey(booking({ id: 'a', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00' }), 'MCG') === identityKey(booking({ id: 'b', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00', jobNumber: '900099' }), 'MCG'));
  // The identity is per session: a daytime session and a dinner session
  // of the same event in the same rooms are different bookings, so a
  // job number or NO AV on one cannot leak onto the other on re-import.
  // The real Crown board has this: "2026 Carji Greeves Medal" on
  // 2026-10-01 in the full Palladium has a Setup (09:00), a Dinner
  // (18:45), a Children session (18:46) and a Teardown (23:30).
  const daytime = booking({ id: 'd', title: '2026 Tax Institute', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '09:00', endTime: '17:00', activity: 'Conference' });
  const dinner = booking({ id: 'e', title: '2026 Tax Institute', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '18:30', endTime: '23:00', activity: 'Dinner' });
  check('daytime and dinner sessions of one event are different identities', identityKey(daytime, 'MCG') !== identityKey(dinner, 'MCG'));
  check('the same session re-timed keeps its identity only through fuzzy matching, not the exact identity', identityKey(daytime, 'MCG') !== identityKey(booking({ ...daytime, startTime: '09:30', endTime: '17:30' }), 'MCG'));
  check('a session that runs long is the same identity (end time is not in it)', identityKey(dinner, 'MCG') === identityKey(booking({ ...dinner, endTime: '23:30' }), 'MCG'));
  check('the booking id still folds the job number in', bookingId(booking({ id: 'a', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00' }), 'MCG') !== bookingId(booking({ id: 'b', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00', jobNumber: '900099' }), 'MCG'));
  const numbered = booking({ id: 'n', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '19:00', endTime: '23:00', jobNumber: '900099', jobNumbers: { 'Palladium B': 'NO AV' } });
  check('a block shows its own room number, or the booking number', blockJobNumber(numbered, ['Palladium A']) === '900099' && blockJobNumber(numbered, ['Palladium B']) === 'NO AV');
  check('a wide block shows the booking number when its rooms disagree', blockJobNumber(numbered, ['Palladium A', 'Palladium B']) === '900099');
  check('a wide block shows the shared number when its rooms agree', blockJobNumber(booking({ id: 'w', title: 'X', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '19:00', endTime: '23:00', jobNumbers: { 'Palladium A': 'NO AV', 'Palladium B': 'NO AV' } }), ['Palladium A', 'Palladium B']) === 'NO AV');
  blocks = blocksFor([numbered], venue, [], false);
  check('each room of one booking shows its own job number', blocks.length === 2 && blocks.find(b => b.rooms[0] === 0).jobNumber === '900099' && blocks.find(b => b.rooms[0] === 1).jobNumber === 'NO AV', JSON.stringify(blocks.map(b => [b.rooms, b.jobNumber, b.unavailable])));
  check('NO AV is per room too: only that room renders grey', blocks.find(b => b.rooms[0] === 1).unavailable === true && blocks.find(b => b.rooms[0] === 0).unavailable === false, JSON.stringify(blocks.map(b => [b.rooms, b.unavailable])));
  blocks = blocksFor([numbered], venue, [], false, [], ['Palladium A']);
  check('a wide block across operable walls shows the one booking number', blocks.length === 1 && blocks[0].jobNumber === '900099' && blocks[0].unavailable === false, JSON.stringify(blocks.map(b => [b.rooms, b.jobNumber, b.unavailable])));
  blocks = blocksFor([booking({ id: 'd', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '19:00', endTime: '23:00', jobNumbers: { 'Palladium A': '111', 'Palladium B': '222' } })], venue, [], false);
  check('two rooms can carry two different job numbers', blocks.length === 2 && blocks.find(b => b.rooms[0] === 0).jobNumber === '111' && blocks.find(b => b.rooms[0] === 1).jobNumber === '222', JSON.stringify(blocks.map(b => [b.rooms, b.jobNumber])));
  check('a matched re-import carries the per-room job numbers over', (() => {
    const previous = booking({ id: 'p', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '19:00', endTime: '23:00', jobNumber: '900099', jobNumbers: { 'Palladium B': 'NO AV' } });
    const next = booking({ id: 'n', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '19:00', endTime: '23:00' });
    const merged = mergeMatchedBooking(previous, next);
    return merged.jobNumber === '900099' && JSON.stringify(merged.jobNumbers) === JSON.stringify({ 'Palladium B': 'NO AV' });
  })());

  // --- Related bookings list + per-room veto ---
  check('related bookings are the same title, without the one being edited, in date order', (() => {
    const list = relatedBookings([
      booking({ id: 'a', title: 'MCG Dinner', date: '2026-11-23', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00' }),
      booking({ id: 'b', title: 'MCG Dinner', date: '2026-11-21', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00' }),
      booking({ id: 'c', title: 'Charity Gala', date: '2026-11-21', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00' })
    ], 'MCG Dinner', 'b');
    return list.length === 1 && list[0].id === 'a';
  })());
  check('related bookings sort by date', (() => {
    const list = relatedBookings([
      booking({ id: 'a', title: 'MCG Dinner', date: '2026-11-23', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00' }),
      booking({ id: 'b', title: 'MCG Dinner', date: '2026-11-21', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00' })
    ], 'MCG Dinner', 'none');
    return list.length === 2 && list[0].id === 'b' && list[1].id === 'a';
  })());
  check('a related job-number edit sets the number and clears per-room numbers', (() => {
    const edited = applyJobNumberEdits([booking({ id: 'r', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00', jobNumbers: { 'Palladium A': 'NO AV' } })], { r: '000900099' });
    return edited[0].jobNumber === '900099' && edited[0].jobNumbers === undefined;
  })());
  check('a related edit never touches the block being edited', (() => {
    const edited = applyJobNumberEdits([booking({ id: 'r', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00' })], { r: '900099' }, new Set(['r']));
    return edited[0].jobNumber === undefined;
  })());
  check('an empty related edit clears the number', (() => {
    const edited = applyJobNumberEdits([booking({ id: 'r', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00', jobNumber: '900099' })], { r: '' });
    return edited[0].jobNumber === undefined;
  })());
  check('the match number is the booking number, else the first per-room number', matchJobNumber(booking({ id: 'a', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00', jobNumber: '900099', jobNumbers: { 'Palladium A': '111' } })) === '900099' && matchJobNumber(booking({ id: 'b', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '19:00', endTime: '23:00', jobNumbers: { 'Palladium B': '222', 'Palladium A': '111' } })) === '111' && matchJobNumber(booking({ id: 'c', title: 'MCG Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '19:00', endTime: '23:00' })) === '');
  result = compareImports(
    [booking({ jobNumbers: { 'Palladium A': '111' } })],
    [booking({ id: 'booking-9', title: 'Charity Dinner', jobNumbers: { 'Palladium A': '222' } })],
    'Venue'
  );
  check('differing per-room job numbers veto the match too', !result.changes.find(c => c.type === 'new')?.match);

  // --- TimeTarget setup-time import ---
  const ttVenue = parseVenueConfig(`site:\n  name: Crown Melbourne\nrooms:\n  order: [Garden Room 3, Crown Aviary, Evergreen, River Room 2, River Room 1, M8, M15, M9]\n  room_aliases:\n    'M9': ['M Nine']\n  timetarget_areas:\n    'Garden Room 3': 'Crown Melbourne - Garden Room 3'\n    'Crown Aviary': 'Crown Melbourne - Crown Aviary'\n    'Evergreen': 'Crown Melbourne - Evergreen'\n    'River Room 2': 'Crown Melbourne - River Room 2'\n    'River Room 1': 'Crown Melbourne - River Room 1'\n    'M8': 'Crown Melbourne - M8'\n    'M15': 'Crown Melbourne - M15'\n    'M9': 'Crown Melbourne - M9'\n`);
  check('TimeTarget columns are found case-insensitively, event optional', (() => {
    const cols = findTimetargetColumns(['date', 'START TIME', 'Function', 'AREA', 'event name']);
    return cols.date === 'date' && cols.startTime === 'START TIME' && cols.function === 'Function' && cols.area === 'AREA' && cols.event === 'event name';
  })());
  throws('TimeTarget import refuses a file without the Area column', () => findTimetargetColumns(['Date', 'Start Time', 'Function', 'Event']));
  check('a TimeTarget area resolves through timetarget_areas, a room name, and an alias', resolveTimetargetRoom('Crown Melbourne - Garden Room 3', ttVenue) === 'Garden Room 3' && resolveTimetargetRoom('M9', ttVenue) === 'M9' && resolveTimetargetRoom('M Nine', ttVenue) === 'M9' && resolveTimetargetRoom('Nowhere', ttVenue) === null);
  check('an event name matches a board title loosely, one containing the other', eventMatchesEvent('Sample Gala Dinner 2026', 'Sample Gala Dinner') && eventMatchesEvent('Gala', 'Annual Gala Dinner') && !eventMatchesEvent('Gala', 'Dinner') && !eventMatchesEvent('', 'Dinner'));
  check('an event with a job/area prefix and cut short still matches its title', eventMatchesEvent('999999 - Sample | Test Staff Christmas Lunch 2026', 'Test Staff Christmas Lunch 2026') && eventMatchesEvent('999999 - sample | test staff christmas lunch 2', 'Test Staff Christmas Lunch 2026') && !eventMatchesEvent('999999 - sample | test staff christmas lunch 2', 'Sample College Valedictory Dinner 2026'));
  const ttBookings = [
    booking({ id: 'b-gala', title: 'Sample Gala Dinner', date: '2026-10-01', roomId: 'Garden Room 3', roomIds: ['Garden Room 3'], startTime: '17:00', endTime: '23:00' }),
    booking({ id: 'b-supplier', title: 'Test Supplier Awards 2026', date: '2026-10-02', roomId: 'Crown Aviary', roomIds: ['Crown Aviary'], startTime: '11:00', endTime: '15:00' }),
    booking({ id: 'b-birthday', title: 'Sample 18th Birthday & Graduation', date: '2026-10-03', roomId: 'Evergreen', roomIds: ['Evergreen'], startTime: '18:30', endTime: '23:30' }),
    booking({ id: 'b-medal', title: 'Sample Medal Night 2026', date: '2026-10-04', roomId: 'River Room 2', roomIds: ['River Room 2'], startTime: '15:00', endTime: '23:00' }),
    booking({ id: 'b-awards', title: 'Test Awards Night 2026', date: '2026-10-05', roomId: 'River Room 1', roomIds: ['River Room 1'], startTime: '18:00', endTime: '23:00' }),
    booking({ id: 'b-finance', title: 'Sample Finance Day', date: '2026-10-06', roomId: 'M8', roomIds: ['M8'], startTime: '08:45', endTime: '17:00' }),
    booking({ id: 'b-conf-1', title: 'Sample Industry Conference', date: '2026-10-01', roomId: 'M9', roomIds: ['M9'], startTime: '15:00', endTime: '22:00' }),
    booking({ id: 'b-conf-2', title: 'Sample Industry Conference', date: '2026-10-01', roomId: 'M9', roomIds: ['M9'], startTime: '22:00', endTime: '07:00' })
  ];
  const ttFile = new File([readFileSync(join(root, 'test-data', 'timetarget-sample.xlsx'))], 'timetarget-sample.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const ttParsed = await parseTimetargetWorkbook(ttFile, ttVenue, ttBookings);
  check('the sample TimeTarget file parses to 10 rows with 1 skipped (the ghost area)', ttParsed.rows.length === 10 && ttParsed.skipped.length === 1 && ttParsed.skipped[0].reason.includes('Imaginary Room'), JSON.stringify(ttParsed.skipped));
  check('a fuzzy event name still finds its booking, and the two sessions find theirs', (() => {
    const gala = ttParsed.rows.find(r => r.roomId === 'Garden Room 3');
    const conf1 = ttParsed.rows.find(r => r.roomId === 'M9' && r.startTime === '13:00');
    const conf2 = ttParsed.rows.find(r => r.roomId === 'M9' && r.startTime === '20:00');
    return gala?.bookingId === 'b-gala' && conf1?.bookingId === 'b-conf-1' && conf2?.bookingId === 'b-conf-2';
  })());
  check('a setup with no event name still imports, with no booking attached', (() => {
    const blank = ttParsed.rows.find(r => r.roomId === 'M15');
    return blank && blank.event === '' && blank.bookingId === undefined && blank.startTime === '04:00';
  })());
  let ttApplied = applyTimetargetRows([], ttParsed.rows);
  check('the sample import adds 10 TimeTarget notes, each marked with its key', ttApplied.added === 10 && ttApplied.updated === 0 && ttApplied.markup.every(m => m.type === 'text' && m.source === 'timetarget' && m.timetargetKey) && ttApplied.markup.filter(m => m.text === 'SU 15:00').length === 1, JSON.stringify(ttApplied.markup.map(m => m.text)));
  check('the two sessions of one event get two notes, at their own times', (() => {
    const notes = ttApplied.markup.filter(m => m.type === 'text' && m.roomId === 'M9');
    return notes.length === 2 && notes.some(m => m.text === 'SU 13:00') && notes.some(m => m.text === 'SU 20:00');
  })());
  ttApplied = applyTimetargetRows(ttApplied.markup, ttParsed.rows);
  check('re-importing the same file updates the notes instead of duplicating them', ttApplied.added === 0 && ttApplied.updated === 10 && ttApplied.markup.length === 10);
  check('a big import applies in place without duplicating or losing notes', (() => {
    // A large TimeTarget file used to hang the page: applying it
    // rescanned the whole board for every row. 2,000 rows over the
    // sample rooms, applied twice, must land once each and update in
    // place the second time. Each row carries its own booking, so no
    // two rows share a setup key — the fallback that merges a tweaked
    // event name only fires when exactly one note shares the setup.
    // The last row has a setup key no other row shares, so a tweaked
    // event name on it still updates it in place.
    const bigRows = [];
    for (let i = 0; i < 2000; i++) {
      const room = ['Garden Room 3', 'M9', 'River Room 1'][i % 3];
      const day = 1 + (i % 28);
      bigRows.push({ date: `2026-10-${String(day).padStart(2, '0')}`, startMinutes: 420 + (i % 600), startTime: '07:00', function: i % 2 ? 'Set Up' : 'Pack Down', area: `Crown Melbourne - ${room}`, event: `Event ${i}`, roomId: room, bookingId: `b-${i}` });
    }
    bigRows.push({ date: '2026-12-25', startMinutes: 420, startTime: '07:00', function: 'Set Up', area: 'Crown Melbourne - Garden Room 3', event: 'Unique Event', roomId: 'Garden Room 3', bookingId: 'b-unique' });
    const first = applyTimetargetRows([], bigRows);
    if (first.added !== 2001 || first.markup.length !== 2001) return false;
    const second = applyTimetargetRows(first.markup, bigRows);
    if (second.added !== 0 || second.updated !== 2001 || second.markup.length !== 2001) return false;
    const tweaked = bigRows.map((r, i) => (i === bigRows.length - 1 ? { ...r, event: 'Renamed Event' } : r));
    const third = applyTimetargetRows(second.markup, tweaked);
    return third.added === 0 && third.updated === 2001 && third.markup.length === 2001 && third.markup[third.markup.length - 1].timetargetKey.includes('renamed event');
  })());
  check('a changed setup time moves its note instead of adding one', (() => {
    const moved = ttParsed.rows.map(r => (r.roomId === 'Garden Room 3' ? { ...r, startTime: '16:00', startMinutes: 960 } : r));
    const again = applyTimetargetRows(ttApplied.markup, moved);
    const note = again.markup.find(m => m.type === 'text' && m.roomId === 'Garden Room 3');
    return again.added === 0 && again.updated === 10 && note?.text === 'SU 16:00' && note?.id === ttApplied.markup.find(m => m.type === 'text' && m.roomId === 'Garden Room 3')?.id;
  })());
  check('a hand-typed note at the same place is never touched by the import', (() => {
    const manual = { id: 'manual-1', type: 'text', x: 0, y: 0, text: 'Setup 06:30 — crew call 06:00', date: '2026-10-01', roomId: 'Garden Room 3', fx: 0.5, fy: 0.5 };
    const again = applyTimetargetRows([manual, ...ttApplied.markup], ttParsed.rows);
    return again.markup.find(m => m.id === 'manual-1')?.text === 'Setup 06:30 — crew call 06:00' && again.markup.length === 11;
  })());
  // --- Combined rooms have their own TimeTarget area ---
  // A combined room's area is set in the Combined rooms section of
  // Configuration and expands to the combination's rooms, so a
  // "Palladium" row lands on the merged block instead of being skipped.
  const ttCombinedVenue = parseVenueConfig(`site:\n  name: Test Venue\nrooms:\n  order: ['Palladium A', 'Palladium B', 'Room C']\n  room_mappings:\n    Palladium: ['Palladium A', 'Palladium B']\n  timetarget_areas:\n    Palladium: Crown Melbourne - Palladium\n    Palladium A: Crown Melbourne - Palladium A\n`);
  check('a combined room area resolves to the combination rooms', JSON.stringify(resolveTimetargetRooms('Crown Melbourne - Palladium', ttCombinedVenue)) === JSON.stringify(['Palladium A', 'Palladium B']) && JSON.stringify(resolveTimetargetRooms('Crown Melbourne - Palladium A', ttCombinedVenue)) === JSON.stringify(['Palladium A']) && resolveTimetargetRoom('Crown Melbourne - Palladium', ttCombinedVenue) === 'Palladium A' && resolveTimetargetRooms('Crown Melbourne - Nowhere', ttCombinedVenue).length === 0, JSON.stringify(resolveTimetargetRooms('Crown Melbourne - Palladium', ttCombinedVenue)));
  // A doubled letter is a spelling slip, not a different area: the
  // export writes "CROWN PAL AB" while the venue writes "Palladium",
  // so "PALL" and "PAL" must match either way round.
  check('a doubled letter does not break a TimeTarget area match', normalizeTimetargetArea('CROWN PALL AB') === normalizeTimetargetArea('CROWN PAL AB') && normalizeTimetargetArea('Crown PALLADIUM') === normalizeTimetargetArea('Crown PALADIUM') && normalizeTimetargetArea('CROWN PAL A') === normalizeTimetargetArea('CROWN PALL A'));
  const ttPalVenue = parseVenueConfig(`site:\n  name: Test Venue\nrooms:\n  order: ['Palladium A', 'Palladium B']\n  room_mappings:\n    Palladium A & B: ['Palladium A', 'Palladium B']\n  timetarget_areas:\n    Palladium A & B: CROWN PALL AB\n`);
  check('a combo area resolves even when the export spells it PAL and the venue PALL', JSON.stringify(resolveTimetargetRooms('CROWN PAL AB', ttPalVenue)) === JSON.stringify(['Palladium A', 'Palladium B']));
  // A room can belong to more than one combined room: Palladium C1 is
  // in Palladium C1 & C2, Palladium C and Palladium, and each
  // combination's own area resolves to its own rooms.
  const ttMultiVenue = parseVenueConfig(`site:\n  name: Test Venue\nrooms:\n  order: ['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3']\n  room_mappings:\n    Palladium: ['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3']\n    Palladium C: ['Palladium C1', 'Palladium C2', 'Palladium C3']\n    Palladium C1 & C2: ['Palladium C1', 'Palladium C2']\n  timetarget_areas:\n    Palladium: CROWN PALLADIUM\n    Palladium C: CROWN PAL C\n    Palladium C1 & C2: CROWN PAL C1-2\n`);
  check('a room in several combined rooms resolves through each combination', JSON.stringify(resolveTimetargetRooms('CROWN PALLADIUM', ttMultiVenue)) === JSON.stringify(['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3']) && JSON.stringify(resolveTimetargetRooms('CROWN PAL C', ttMultiVenue)) === JSON.stringify(['Palladium C1', 'Palladium C2', 'Palladium C3']) && JSON.stringify(resolveTimetargetRooms('CROWN PAL C1-2', ttMultiVenue)) === JSON.stringify(['Palladium C1', 'Palladium C2']));
  // --- Nested combined rooms ---
  // A mapping may contain another combined room: at Crown, Palladium C
  // (C1, C2, C3) is a member of Palladium, so Palladium expands through
  // it; at West Inn, West Inn 3 is West Inn 1 and West Inn 2, while West
  // Inn 4 is a standalone room down the corridor and is never part of
  // West Inn 3. Expansion is recursive, deduplicated, and stops at a
  // cycle instead of looping.
  const nestedVenue = parseVenueConfig(`site:\n  name: Test Venue\nrooms:\n  order: ['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3']\n  room_mappings:\n    Palladium: ['Palladium A', 'Palladium B', 'Palladium C']\n    Palladium C: ['Palladium C1', 'Palladium C2', 'Palladium C3']\n    Palladium C1 & C2: ['Palladium C1', 'Palladium C2']\n`);
  check('a nested mapping expands through its combined rooms to base rooms', JSON.stringify(expandMappingMembers(nestedVenue.mappings, 'Palladium')) === JSON.stringify(['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3']) && JSON.stringify(expandMappingMembers(nestedVenue.mappings, 'Palladium C')) === JSON.stringify(['Palladium C1', 'Palladium C2', 'Palladium C3']) && JSON.stringify(expandMappingMembers(nestedVenue.mappings, 'Palladium A')) === JSON.stringify(['Palladium A']));
  check('a booking in a nested combined room resolves to its base rooms', JSON.stringify(resolveRooms('Palladium', nestedVenue)) === JSON.stringify(['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3']) && JSON.stringify(resolveRooms('Palladium C', nestedVenue)) === JSON.stringify(['Palladium C1', 'Palladium C2', 'Palladium C3']));
  check('a nested mapping still claims its base rooms in the header', (() => {
    const hgNested = headerGroups(['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3'], nestedVenue.mappings);
    return hgNested.groups.length === 1 && hgNested.groups[0].name === 'Palladium' && hgNested.groups[0].members.join(',') === '0,1,2,3,4';
  })());
  check('a full nested booking is still called by its combined name', roomDisplayName(nestedVenue, ['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3']) === 'Palladium' && roomGroupName(nestedVenue, 'Palladium C1') === 'Palladium');
  const westInnVenue = parseVenueConfig(`site:\n  name: West Inn\nrooms:\n  order: ['West Inn 1', 'West Inn 2', 'West Inn 4']\n  room_mappings:\n    West Inn 3: ['West Inn 1', 'West Inn 2']\n`);
  check('West Inn 3 is West Inn 1 and 2, and West Inn 4 stays separate', JSON.stringify(resolveRooms('West Inn 3', westInnVenue)) === JSON.stringify(['West Inn 1', 'West Inn 2']) && JSON.stringify(resolveRooms('West Inn 4', westInnVenue)) === JSON.stringify(['West Inn 4']) && roomDisplayName(westInnVenue, ['West Inn 1', 'West Inn 2']) === 'West Inn 3');
  check('a mapping that contains itself stops instead of looping', JSON.stringify(expandMappingMembers({ A: ['A', 'C'], C: ['C1'] }, 'A')) === JSON.stringify(['C1']) && JSON.stringify(expandMappingMembers({ A: ['B', 'C'], B: ['A'], C: ['C1'] }, 'A')) === JSON.stringify(['C1']));
  // Operable walls are derived from the mappings, so a nested mapping
  // must still derive the walls between its nested members: Palladium
  // lists "Palladium C", but the walls between C1, C2 and C3 still come
  // from it. Dissimilar room names work the same way — "Dalesford
  // Ballarat" is just a mapping of two rooms joined by an operable wall,
  // and the wall between them is derived whether or not the names match.
  check('nested mappings still derive the walls between their nested members', JSON.stringify(boardSettings({ rooms: { order: ['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3'], room_mappings: { Palladium: ['Palladium A', 'Palladium B', 'Palladium C'], 'Palladium C': ['Palladium C1', 'Palladium C2', 'Palladium C3'] } }, whiteboard: {} }).operable_walls) === JSON.stringify(['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2']) && JSON.stringify(boardSettings({ rooms: { order: ['Dalesford room', 'Ballarat room', 'Other room'], room_mappings: { 'Dalesford Ballarat': ['Dalesford room', 'Ballarat room'] } }, whiteboard: {} }).operable_walls) === JSON.stringify(['Dalesford room']));
  // --- Short function names ---
  check('a setup is SU and a pack-down is PD, whatever the venue called it', shortFunctionName('Set Up') === 'SU' && shortFunctionName('Setup') === 'SU' && shortFunctionName('Bump In') === 'SU' && shortFunctionName('Pack Down') === 'PD' && shortFunctionName('Teardown') === 'PD' && shortFunctionName('Bump Out') === 'PD' && shortFunctionName('AV Check') === 'AV Check', JSON.stringify([shortFunctionName('Set Up'), shortFunctionName('Pack Down')]));
  check('the import writes the short function into the note', timetargetNoteText({ function: 'Set Up', startTime: '06:30' }) === 'SU 06:30' && timetargetNoteText({ function: 'Pack Down', startTime: '23:00' }) === 'PD 23:00', timetargetNoteText({ function: 'Set Up', startTime: '06:30' }));
  // --- Jobs import: the sales system's list, offered in the inspector ---
  // A job is a candidate when its event name overlaps the booking title
  // and its dates cover the booking (a day either side); the
  // salesperson breaks ties between jobs with the same name score.
  check('a job description splits into area and event at the last bar', jobArea('Pall | Zenith and Apex Retired Staff Christmas Lunch 2026') === 'Pall' && jobEvent('Pall | Zenith and Apex Retired Staff Christmas Lunch 2026') === 'Zenith and Apex Retired Staff Christmas Lunch 2026' && jobArea('900001 - Pall | Zenith Lunch') === '900001 - Pall' && jobEvent('900001 - Pall | Zenith Lunch') === 'Zenith Lunch' && jobEvent('No Bar Event') === 'No Bar Event' && jobArea('No Bar Event') === '');
  check('the jobs columns are found case-insensitively, and a missing Order Id is refused', (() => {
    const cols = findJobsColumns(['order id', 'DESCRIPTION', 'Sales Person', 'start date', 'END DATE']);
    return cols.orderId === 'order id' && cols.description === 'DESCRIPTION' && cols.salesPerson === 'Sales Person' && cols.startDate === 'start date' && cols.endDate === 'END DATE';
  })());
  throws('Jobs import refuses a file without the Order Id column', () => findJobsColumns(['Description', 'Sales Person', 'Start Date', 'End Date']));
  check('the name score is 1 for an exact match and 0 when nothing overlaps', jobNameScore('Zenith and Apex Retired Staff Christmas Lunch 2026', 'Zenith and Apex Retired Staff Christmas Lunch 2026') === 1 && jobNameScore('Acme.Care Conference 2026', 'Acme Care Conference 2026') === 1 && jobNameScore('Alex Morgan-Smith & Sam Jones Wedding', "Alex & Sam's Wedding") > 0.5 && jobNameScore('Beta Health Dinner 2026', 'Sample Storage - North/Beta') === 0.5 && jobNameScore('Sample Christmas Trivia', 'Sample Conference Centre Carpet Upgrade') === 0.5 && jobNameScore('Sample Valedictory', 'Beta Australia Dinner') === 0, JSON.stringify([jobNameScore('Alex Morgan-Smith & Sam Jones Wedding', "Alex & Sam's Wedding"), jobNameScore('Beta Health Dinner 2026', 'Sample Storage - North/Beta')]));
  check('a salesperson matches by full name, by initial, or by last name only — but a contradicting initial does not match', salesPersonMatches('Cora Carter', 'Cora Carter') && salesPersonMatches('C. Carter', 'Cora Carter') && salesPersonMatches('Carter', 'Cora Carter') && salesPersonMatches('cora carter', 'Cora Carter') && !salesPersonMatches('M Cole', 'Cecilia Cole') && !salesPersonMatches('Cora Carter', 'Cecilia Cole') && !salesPersonMatches('', 'Cora Carter') && !salesPersonMatches('Cora Carter', ''));
  check('a job resolves to its board salesperson by name, and to nothing when the palette does not have them', (() => {
    const palette = [{ id: 'sp-cora', name: 'Cora Carter', colour: '#e67e22' }, { id: 'sp-cecilia', name: 'Cecilia Cole', colour: '#2980b9' }];
    const job = (salesPerson) => ({ orderId: '1', description: 'X | Y', area: 'X', event: 'Y', salesPerson, company: '', startDate: '2026-11-24', endDate: '2026-11-24' });
    return jobSalesperson(job('Cecilia Cole'), palette)?.id === 'sp-cecilia'
      && jobSalesperson(job('C. Cole'), palette)?.id === 'sp-cecilia'
      && jobSalesperson(job('Sam Reed'), palette) === undefined
      && jobSalesperson(job(''), palette) === undefined
      && jobSalesperson(job('M Cole'), palette) === undefined;
  })());
  check('a block with a real job number has one, and a block with none or NO AV does not', (() => {
    const blk = (jobNumber) => ({ jobNumber });
    return blockHasJobNumber(blk('900001')) === true
      && blockHasJobNumber(blk(undefined)) === false
      && blockHasJobNumber(blk('')) === false
      && blockHasJobNumber(blk('NO AV')) === false;
  })());
  const jobsSerial = (iso) => Math.round((new Date(`${iso}T00:00:00Z`).getTime() - Date.UTC(1899, 11, 30)) / 86400000);
  const jobsWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(jobsWb, XLSX.utils.aoa_to_sheet([
    ['Order Id', 'Status', 'Type', 'Description', 'Company', 'Sales Person', 'Amount', '', 'Site', 'Start Date', 'End Date'],
    [900001, 'Open', 'Reservation', 'Pall | Zenith and Apex Retired Staff Christmas Lunch 2026', 'Zenith', 'Cora Carter', 100, '', 'Crown', jobsSerial('2026-11-24'), jobsSerial('2026-11-24')],
    [900002, 'Open', 'Reservation', 'Prom 1 & 2 | Acme.Care Conference 2026', 'Acme Care', 'Dana Kim', 100, '', 'Crown', jobsSerial('2026-11-23'), jobsSerial('2026-11-24')],
    [900003, 'Open', 'Reservation', 'M1&2 | Acme.Care Conference', 'Acme Care', 'Cora Carter', 100, '', 'Crown', jobsSerial('2026-11-23'), jobsSerial('2026-11-24')],
    [900004, 'Open', 'Reservation', 'PAL | Beta Health Dinner 2026', 'Beta Health', 'Riley Morgan', 100, '', 'Crown', jobsSerial('2026-11-28'), jobsSerial('2026-11-28')],
    ['', 'Open', 'Reservation', 'No Order Id Event', 'X', 'Cora Carter', 100, '', 'Crown', jobsSerial('2026-11-25'), jobsSerial('2026-11-25')],
    [999999, 'Open', 'Reservation', 'ZZZ Unknown Event', 'Z', 'Nobody', 100, '', 'Crown', jobsSerial('2026-12-01'), jobsSerial('2026-12-01')]
  ]), 'Jobs');
  const jobsFile = new File([XLSX.write(jobsWb, { type: 'buffer', bookType: 'xlsx' })], 'jobs_list.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const jobsParsed = await parseJobsWorkbook(jobsFile);
  check('the jobs file parses to 5 jobs with 1 skipped (the row with no Order Id)', jobsParsed.jobs.length === 5 && jobsParsed.skipped.length === 1 && jobsParsed.skipped[0].reason.includes('Order Id'), JSON.stringify(jobsParsed.skipped));
  check('a parsed job carries its area, event, salesperson and ISO dates', (() => {
    const acme = jobsParsed.jobs.find(j => j.orderId === '900001');
    return acme?.area === 'Pall' && acme?.event === 'Zenith and Apex Retired Staff Christmas Lunch 2026' && acme?.salesPerson === 'Cora Carter' && acme?.startDate === '2026-11-24' && acme?.endDate === '2026-11-24';
  })(), JSON.stringify(jobsParsed.jobs.map(j => [j.orderId, j.area, j.event, j.startDate])));
  const jobsList = jobsParsed.jobs;
  check('R2 order folder URL pads the order id to 12 digits', r2OrderFolderUrl('900001') === 'https://psavaus.sharepoint.com/sites/APACR2OrderFolders/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FAPACR2OrderFolders%2FShared%20Documents%2FR2%20Production%20Order%20Folder%2FOpen%20Orders%2F000000900001' && r2OrderFolderUrl('NO AV') === null);
  const pastedJobs = parseJobsText('false\t000000900001\tReservation\tOpen\tHZN | Sample Wedding\t100\tSample Company\tSample Contact\t27-02-2027 19:00\t28-02-2027 00:00\tCora Carter');
  check('pasted job rows parse like the headerless export', pastedJobs.jobs.length === 1 && pastedJobs.jobs[0].orderId === '900001' && pastedJobs.jobs[0].salesPerson === 'Cora Carter', JSON.stringify(pastedJobs));
  // Headerless sales-system export: fixed columns, padded Order Id,
  // DD-MM-YYYY HH:mm dates. It must parse without hand-added headers.
  const positionalWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(positionalWb, XLSX.utils.aoa_to_sheet([
    [false, '000000900001', 'Reservation', 'Open', 'HZN | Sample Wedding', 100, 'Sample Company', 'Sample Contact', '27-02-2027 19:00', '28-02-2027 00:00', 'Cora Carter'],
    [false, '000000900002', 'Quote', 'Open', 'PAL | Sample Dinner', 200, 'Other Company', 'Other Contact', '01-03-2027 18:00', '01-03-2027 22:00', 'Dana Kim']
  ]), 'Jobs');
  const positionalParsed = await parseJobsWorkbook(new File([XLSX.write(positionalWb, { type: 'buffer', bookType: 'xlsx' })], 'jobs.xlsx'));
  check('headerless positional jobs export parses with unpadded ids and datetime dates',
    positionalParsed.jobs.length === 2
    && positionalParsed.jobs[0].orderId === '900001'
    && positionalParsed.jobs[0].area === 'HZN'
    && positionalParsed.jobs[0].event === 'Sample Wedding'
    && positionalParsed.jobs[0].company === 'Sample Company'
    && positionalParsed.jobs[0].salesPerson === 'Cora Carter'
    && positionalParsed.jobs[0].startDate === '2027-02-27'
    && positionalParsed.jobs[0].endDate === '2027-02-28',
    JSON.stringify(positionalParsed));
  check('a booking with one clear job gets exactly that job', (() => {
    const c = findJobCandidates(jobsList, booking({ title: 'Zenith and Apex Retired Staff Christmas Lunch 2026', date: '2026-11-24' }));
    return c.length === 1 && c[0].job.orderId === '900001' && c[0].score === 1 && c[0].dateOffset === 0;
  })(), JSON.stringify(findJobCandidates(jobsList, booking({ title: 'Zenith and Apex Retired Staff Christmas Lunch 2026', date: '2026-11-24' })).map(c => c.job.orderId)));
  check('a multi-job event offers all its jobs, and the booking salesperson sorts first', (() => {
    const withSp = findJobCandidates(jobsList, booking({ title: 'Acme Care Conference 2026', date: '2026-11-23' }), 'Cora Carter');
    const withoutSp = findJobCandidates(jobsList, booking({ title: 'Acme Care Conference 2026', date: '2026-11-23' }));
    return withSp.length === 2 && withSp[0].job.orderId === '900003' && withSp[0].salesPersonMatch === true && withSp[1].job.orderId === '900002' && withoutSp.length === 2 && withoutSp[0].job.orderId === '900002';
  })(), JSON.stringify(findJobCandidates(jobsList, booking({ title: 'Acme Care Conference 2026', date: '2026-11-23' }), 'Cora Carter').map(c => [c.job.orderId, c.salesPersonMatch])));
  check('a job dated a day out still shows, marked a day out — two days out does not', (() => {
    const dayOut = findJobCandidates(jobsList, booking({ title: 'Beta Health Dinner 2026', date: '2026-11-29' }));
    const twoOut = findJobCandidates(jobsList, booking({ title: 'Beta Health Dinner 2026', date: '2026-11-30' }));
    return dayOut.length === 1 && dayOut[0].job.orderId === '900004' && dayOut[0].dateOffset === 1 && twoOut.length === 0;
  })(), JSON.stringify(findJobCandidates(jobsList, booking({ title: 'Beta Health Dinner 2026', date: '2026-11-29' })).map(c => [c.job.orderId, c.dateOffset])));
  check('the real event outranks a weak one-word match for the same job', (() => {
    const real = findJobCandidates(jobsList, booking({ title: 'Beta Health Dinner 2026', date: '2026-11-28' }));
    const weak = findJobCandidates(jobsList, booking({ title: 'Sample Storage - North/Beta', date: '2026-11-28' }));
    return real.length === 1 && real[0].nameScore === 1 && weak.length === 1 && weak[0].nameScore === 0.5;
  })(), JSON.stringify(findJobCandidates(jobsList, booking({ title: 'Sample Storage - North/Beta', date: '2026-11-28' })).map(c => c.nameScore)));
  check('a booking nothing matches gets no candidates', findJobCandidates(jobsList, booking({ title: 'Sample Valedictory Dinner', date: '2026-11-25' })).length === 0);
  check('the jobs list survives a board file round-trip, and an old file without one loads empty', await (async () => {
    const file = createSharedFile([booking({ id: 'b1', title: 'Zenith and Apex Retired Staff Christmas Lunch 2026', date: '2026-11-24' })], 10, [], null, jobsList, '2026-11-23T00:00:00.000Z');
    const back = await parseSharedFile(await serializeSharedFile(file));
    const old = await parseSharedFile(JSON.stringify({ format: 'whiteboard-shared-board', version: 1, revision: 1, exportedAt: '2026-11-20T00:00:00.000Z', bookings: [], markup: [], editorLock: null }));
    return back.jobs?.length === 5 && back.jobsImportedAt === '2026-11-23T00:00:00.000Z' && (old.jobs || []).length === 0;
  })());
  // --- The after-hours contact is a venue setting ---
  const cfgContact = parseVenueConfig(`site:\n  name: Test Venue\n  after_hours_contact: 0400 111 222\nrooms:\n  order: ['Room A']\n`);
  check('the after-hours contact comes from the venue, defaulting to the Crown number', cfgContact.afterHoursContact === '0400 111 222' && parseVenueConfig(`site:\n  name: Test Venue\nrooms:\n  order: ['Room A']\n`).afterHoursContact === '0400 123 456', cfgContact.afterHoursContact);
  check('the after-hours contact and a combined room area survive a config round-trip', (() => {
    const doc = readConfiguration(`site:\n  name: Test Venue\n  after_hours_contact: 0400 111 222\nrooms:\n  order: ['Palladium A', 'Palladium B']\n  room_mappings:\n    Palladium: ['Palladium A', 'Palladium B']\n  timetarget_areas:\n    Palladium: Crown Melbourne - Palladium\n`);
    const round = readConfiguration(writeConfiguration(normalizeConfigDoc(structuredClone(doc))));
    return round.site.after_hours_contact === '0400 111 222' && round.rooms.timetarget_areas.Palladium === 'Crown Melbourne - Palladium' && parseVenueConfig(writeConfiguration(round)).afterHoursContact === '0400 111 222';
  })());
  // --- A block that runs past midnight is one segment per day ---
  check('a block past midnight splits into a segment per day', (() => {
    const segs = blockSegments({ date: '2026-10-02', title: 'Late', ids: ['x'], rooms: [0], start: 1380, end: 1500, mainStart: 1380, mainEnd: 1500, facts: [], mergeRoom: true });
    return segs.length === 2 && segs[0].date === '2026-10-02' && segs[0].start === 1380 && segs[0].end === 1440 && !segs[0].continuation && segs[1].date === '2026-10-03' && segs[1].start === 0 && segs[1].end === 60 && segs[1].continuation;
  })());
  check('a block inside one day is a single segment', (() => {
    const segs = blockSegments({ date: '2026-10-02', title: 'Day', ids: ['x'], rooms: [0], start: 1080, end: 1320, mainStart: 1080, mainEnd: 1320, facts: [], mergeRoom: true });
    return segs.length === 1 && segs[0].date === '2026-10-02' && segs[0].start === 1080 && segs[0].end === 1320 && !segs[0].continuation;
  })());
  // --- Note placement: centred above the block, never on it ---
  const noteBlock = { date: '2026-10-02', title: 'Dinner', ids: ['b1'], rooms: [0], start: 1110, end: 1380, mainStart: 1110, mainEnd: 1380, facts: [], mergeRoom: true };
  const noteSpan = { top: 100, bottom: 200, left: 160, right: 360, block: noteBlock };
  check('a note clear of its block stays at its anchor, centred on the block', (() => {
    const p = placeNote({ x: 200, y: 50 }, 29, [noteSpan], 'b1');
    return p.x === 260 && p.y === 50 && p.squeezed === false;
  })(), JSON.stringify(placeNote({ x: 200, y: 50 }, 29, [noteSpan], 'b1')));
  check('a note that would overlap its block moves just above it', (() => {
    const p = placeNote({ x: 200, y: 80 }, 29, [noteSpan], 'b1');
    return p.x === 260 && p.y === 69 && p.squeezed === false;
  })(), JSON.stringify(placeNote({ x: 200, y: 80 }, 29, [noteSpan], 'b1')));
  check('a note that would overlap the block above too centres between them and squeezes', (() => {
    const above = { top: 0, bottom: 75, left: 160, right: 360, block: { ...noteBlock, ids: ['b0'], title: 'Earlier' } };
    const p = placeNote({ x: 200, y: 80 }, 29, [above, noteSpan], 'b1');
    return p.x === 260 && p.y === 73 && p.squeezed === true;
  })(), JSON.stringify(placeNote({ x: 200, y: 80 }, 29, [{ top: 0, bottom: 75, left: 160, right: 360, block: { ...noteBlock, ids: ['b0'], title: 'Earlier' } }, noteSpan], 'b1')));
  check('a note below its block is left alone', (() => {
    const p = placeNote({ x: 200, y: 210 }, 29, [noteSpan], 'b1');
    return p.x === 260 && p.y === 210 && p.squeezed === false;
  })(), JSON.stringify(placeNote({ x: 200, y: 210 }, 29, [noteSpan], 'b1')));
  check('a note with no block keeps its anchor, centred on it', (() => {
    const p = placeNote({ x: 300, y: 50 }, 29, []);
    return p.x === 300 && p.y === 50 && p.squeezed === false;
  })(), JSON.stringify(placeNote({ x: 300, y: 50 }, 29, [])));
  // An imported TimeTarget note sticks to its block: it always sits
  // directly above the block it belongs to, centred on the merged
  // block's full width, even when its anchor is clear of the block (a
  // 07:00 setup for an 18:30 event). The setup time is in the note's
  // text, so the note is a label for the block, not a marker at the
  // setup time. But it only sticks when it has an own block: a note
  // whose event is not on the board (no match) stays at its room and
  // time instead of landing above some unrelated block. A hand-typed
  // note keeps the old behaviour and stays at its anchor.
  check('an imported note sticks directly above its block even when clear of it', (() => {
    const p = placeNote({ x: 200, y: 50 }, 29, [noteSpan], 'b1', true);
    return p.x === 260 && p.y === 69 && p.squeezed === false && p.stuck === true;
  })(), JSON.stringify(placeNote({ x: 200, y: 50 }, 29, [noteSpan], 'b1', true)));
  check('an imported note with no block on the board stays at its room and time', (() => {
    const p = placeNote({ x: 200, y: 50 }, 29, [noteSpan], 'b9', true);
    return p.x === 200 && p.y === 50 && p.squeezed === false && p.stuck === false;
  })(), JSON.stringify(placeNote({ x: 200, y: 50 }, 29, [noteSpan], 'b9', true)));
  check('an imported note with no block on the board is highlighted when it overlaps a block', (() => {
    const p = placeNote({ x: 200, y: 120 }, 29, [noteSpan], 'b9', true);
    return p.x === 200 && p.y === 120 && p.squeezed === true && p.stuck === false;
  })(), JSON.stringify(placeNote({ x: 200, y: 120 }, 29, [noteSpan], 'b9', true)));
  check('an imported note squeezed above its block is highlighted', (() => {
    const above = { top: 0, bottom: 75, left: 160, right: 360, block: { ...noteBlock, ids: ['b0'], title: 'Earlier' } };
    const p = placeNote({ x: 200, y: 50 }, 29, [above, noteSpan], 'b1', true);
    return p.x === 260 && p.y === 73 && p.squeezed === true && p.stuck === true;
  })(), JSON.stringify(placeNote({ x: 200, y: 50 }, 29, [{ top: 0, bottom: 75, left: 160, right: 360, block: { ...noteBlock, ids: ['b0'], title: 'Earlier' } }, noteSpan], 'b1', true)));
  check('a hand-typed note clear of its block still stays at its anchor', (() => {
    const p = placeNote({ x: 200, y: 50 }, 29, [noteSpan], 'b1', false);
    return p.x === 260 && p.y === 50 && p.squeezed === false && p.stuck === false;
  })(), JSON.stringify(placeNote({ x: 200, y: 50 }, 29, [noteSpan], 'b1', false)));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Palladium Party', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B'], startTime: '19:00', endTime: '23:00' })
  ], venue, [], false, [], ['Palladium A']);
  check('one booking spanning two rooms renders as one wide block', blocks.length === 1 && blocks[0].rooms.length === 2, JSON.stringify(blocks));
  // --- Operable walls gate every merge across rooms ---
  // Merging is only allowed across a wall that is operable: the wall
  // after the room above it must be ticked in Configuration. A fixed
  // wall stops both the automatic merge and a manual merge group, and
  // a width merge needs the titles to match exactly — there is no
  // fuzzy matching across rooms.
  blocks = blocksFor(riverPair, venue, [], false);
  check('a wide merge does not happen without an operable wall', blocks.length === 2, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'River Dinner', roomId: 'River Room 1', roomIds: ['River Room 1'], startTime: '18:00', endTime: '22:00' }),
    booking({ id: 'b', title: 'river  dinner', roomId: 'River Room 2', roomIds: ['River Room 2'], startTime: '18:00', endTime: '22:00' })
  ], venue, [], false, [], ['River Room 1']);
  check('titles differing only by case or spacing do not merge across rooms', blocks.length === 2, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '22:00', mergeGroup: 'g1' }),
    booking({ id: 'b', title: 'Dinner', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '19:00', endTime: '23:00', mergeGroup: 'g1' })
  ], venue, [], false);
  check('a manual merge does not cross a fixed wall', blocks.length === 2, JSON.stringify(blocks));
  check('operable walls are read from the YAML whiteboard section', JSON.stringify(boardSettings({ whiteboard: { operable_walls: ['Palladium A', 'River Room 1'] } }).operable_walls) === JSON.stringify(['Palladium A', 'River Room 1']));
  check('operable walls default to none', boardSettings({ whiteboard: {} }).operable_walls.length === 0);
  check('screen breaks are read, trimmed and de-duplicated', JSON.stringify(boardSettings({ whiteboard: { screen_breaks: [' Palladium C3 ', 'Palladium C3', 'River Room 3'] } }).screen_breaks) === JSON.stringify(['Palladium C3', 'River Room 3']));
  check('screen breaks default to none', boardSettings({ whiteboard: {} }).screen_breaks.length === 0);
  check('a non-list screen breaks value is rejected', (() => { try { readConfiguration(`rooms:\n  order: [Room 1]\nwhiteboard:\n  screen_breaks: Room 1\n`, false); return false; } catch (e) { return String(e.message || e).includes('Screen breaks must be a list'); } })());
  // When no walls are set at all, the walls between the rooms of each
  // combined room are operable — a combination only exists because
  // those rooms can be opened into one space. An explicit list, even
  // an empty one, always wins over the derivation.
  check('operable walls are derived from combined rooms when none are set', JSON.stringify(boardSettings({ rooms: { order: ['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'River Room 1', 'River Room 2'], room_mappings: { Palladium: ['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2'], 'River Room': ['River Room 1', 'River Room 2'] } }, whiteboard: {} }).operable_walls) === JSON.stringify(['Palladium A', 'Palladium B', 'Palladium C1', 'River Room 1']));
  check('an explicit empty operable walls list is treated as unset, so it derives', JSON.stringify(boardSettings({ rooms: { order: ['Palladium A', 'Palladium B'], room_mappings: { Palladium: ['Palladium A', 'Palladium B'] } }, whiteboard: { operable_walls: [] } }).operable_walls) === JSON.stringify(['Palladium A']));
  check('an explicit operable walls list wins over the derivation', JSON.stringify(boardSettings({ rooms: { order: ['Palladium A', 'Palladium B'], room_mappings: { Palladium: ['Palladium A', 'Palladium B'] } }, whiteboard: { operable_walls: ['Palladium B'] } }).operable_walls) === JSON.stringify(['Palladium B']));
  check('a combination naming rooms that are not next to each other derives no wall', boardSettings({ rooms: { order: ['Palladium A', 'Palladium B', 'Palladium C1'], room_mappings: { Odd: ['Palladium A', 'Palladium C1'] } }, whiteboard: {} }).operable_walls.length === 0);
  check('a combination naming a room that is not on the board derives nothing', boardSettings({ rooms: { order: ['Palladium A', 'Palladium B'], room_mappings: { Ghost: ['Palladium A', 'No Such Room'] } }, whiteboard: {} }).operable_walls.length === 0);
  check('a non-list operable walls value is rejected', (() => { try { readConfiguration(`rooms:\n  order: [Room 1]\nwhiteboard:\n  operable_walls: Room 1\n`, false); return false; } catch (e) { return String(e.message || e).includes('Operable walls must be a list'); } })());
  check('operable wall matching ignores case and whitespace', operableWallAfter(['Palladium A', 'Palladium B'], [' palladium a '])[0] === true && operableWallAfter(['Palladium A', 'Palladium B'], [' palladium a '])[1] === false);
  // The original planner's output settings are dead: the board never
  // reads them and the Configuration page no longer shows them, so a
  // YAML that still carries them is stripped, not kept or rejected.
  check('an output section is stripped when a config is read', !('output' in readConfiguration(`rooms:\n  order: [Room 1]\noutput:\n  filename_prefix: Room_Planner\n  title: Crown Melbourne Room Planner\n  worksheet_name: Room Planner\n  show_timeline_panel: true\n`, false)));
  check('a malformed output section does not fail reading', (() => { try { return !('output' in readConfiguration(`rooms:\n  order: [Room 1]\noutput: not a mapping\n`, false)); } catch { return false; } })());
  check('normalizeConfigDoc strips an output section', !('output' in normalizeConfigDoc({ rooms: { order: ['Room 1'] }, output: { title: 'x' } })));
  check('a saved config no longer contains output', !writeConfiguration(normalizeConfigDoc(readConfiguration(`rooms:\n  order: [Room 1]\noutput:\n  title: x\n`, false))).includes('output'));
  // TimeTarget area names: one per room, stored under rooms.
  check('a TimeTarget area name is read from the YAML', readConfiguration(`rooms:\n  order: [Room 1]\n  timetarget_areas:\n    Room 1: Crown - Level 1\n`, false).rooms.timetarget_areas['Room 1'] === 'Crown - Level 1');
  check('a non-text TimeTarget area name is rejected', (() => { try { readConfiguration(`rooms:\n  order: [Room 1]\n  timetarget_areas:\n    Room 1: 42\n`, false); return false; } catch (e) { return String(e.message || e).includes('timetarget_areas'); } })());
  check('normalizeConfigDoc trims TimeTarget area names', (() => { const d = normalizeConfigDoc({ rooms: { order: ['Room 1'], timetarget_areas: { ' Room 1 ': ' Area A ', 'Room 2': '  ' } } }); return d.rooms.timetarget_areas['Room 1'] === 'Area A' && !('Room 2' in d.rooms.timetarget_areas); })());
  // Renaming a room renames it everywhere the config references it.
  check('a room rename moves every config reference', (() => {
    const d = { rooms: { order: ['Room 1', 'Room 2'], exclude: ['Room 1'], room_aliases: { 'Room 1': ['R1'] }, timetarget_areas: { 'Room 1': 'Area A' }, room_mappings: { Combined: ['Room 1', 'Room 2'], 'Room 1': ['Room 2'] } }, whiteboard: { room_types: { 'Room 1': 'large' }, room_borders: ['Room 1'], operable_walls: ['Room 1'], screen_breaks: ['Room 1'] } };
    if (!renameRoomInConfig(d, 'Room 1', 'Room One')) return false;
    return JSON.stringify(d.rooms.order) === JSON.stringify(['Room One', 'Room 2'])
      && JSON.stringify(d.rooms.exclude) === JSON.stringify(['Room One'])
      && JSON.stringify(d.rooms.room_aliases) === JSON.stringify({ 'Room One': ['R1'] })
      && JSON.stringify(d.rooms.timetarget_areas) === JSON.stringify({ 'Room One': 'Area A' })
      && JSON.stringify(d.rooms.room_mappings) === JSON.stringify({ Combined: ['Room One', 'Room 2'], 'Room One': ['Room 2'] })
      && JSON.stringify(d.whiteboard.room_types) === JSON.stringify({ 'Room One': 'large' })
      && JSON.stringify(d.whiteboard.room_borders) === JSON.stringify(['Room One'])
      && JSON.stringify(d.whiteboard.operable_walls) === JSON.stringify(['Room One'])
      && JSON.stringify(d.whiteboard.screen_breaks) === JSON.stringify(['Room One']);
  })());
  check('a room rename to an existing name is refused', !renameRoomInConfig({ rooms: { order: ['Room 1', 'Room 2'] } }, 'Room 1', 'Room 2'));
  check('a room rename to a blank name is refused', !renameRoomInConfig({ rooms: { order: ['Room 1'] } }, 'Room 1', '   '));
  // Combined-room mappings survive a save round-trip intact.
  check('room_mappings survive a save round-trip', (() => {
    const back = readConfiguration(writeConfiguration(normalizeConfigDoc(readConfiguration(`rooms:\n  order: [Room 1, Room 2]\n  room_mappings:\n    Combined:\n      - Room 1\n      - Room 2\n`, false))));
    return JSON.stringify(back.rooms.room_mappings) === JSON.stringify({ Combined: ['Room 1', 'Room 2'] });
  })());
  // Time slots are dead like output: stripped, not kept or rejected.
  check('time_slots are stripped when a config is read', !('time_slots' in readConfiguration(`rooms:\n  order: [Room 1]\ntime_slots:\n  - label: "0000-0559"\n    start: "00:00"\n    end: "05:59"\n`, false)));
  check('a malformed time_slots value does not fail reading', (() => { try { return !('time_slots' in readConfiguration(`rooms:\n  order: [Room 1]\ntime_slots: not a list\n`, false)); } catch { return false; } })());
  check('normalizeConfigDoc strips time_slots', !('time_slots' in normalizeConfigDoc({ rooms: { order: ['Room 1'] }, time_slots: [{ label: 'x', start: '00:00', end: '01:00' }] })));
  check('a saved config no longer contains time_slots', !writeConfiguration(normalizeConfigDoc(readConfiguration(`rooms:\n  order: [Room 1]\ntime_slots:\n  - label: x\n    start: "00:00"\n    end: "01:00"\n`, false))).includes('time_slots'));
  // --- Setup wizard: header detection, column suggestions, rooms ---
  const mcgAoa = [
    ['NMD Current Events', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['', '', '', 'Status', 'Event ID', 'Bump In', 'Start Time', 'Description', 'Type', 'Booked Spaces', 'Attendance', 'End Date', 'End Time', 'Bump Out', 'Salesperson', 'Coordinator', 'Special Notes for the Event', 'Revenue', 'Open Balance'],
    ['Grand Total - Count: 609'],
    ['', 'Monday, November 9, 2026 - Count: 5'],
    ['', '', '', 'Firm/Definite (30)', 147174, 46335.270833333336, 0.29166666666666674, 'Enterprise Leadership Forum', 'Conference (CNF)', '', 50, 46335, 0.7083333333333333, 46335.75, 'Santimano, Agneeta', 'Wild, Emma', '', 0, 0],
    ['', '', '', 'Firm/Definite (30)', 148884, 46335.3125, 0.35416666666666674, 'MCC Internal Meeting', 'Meeting (MTG)', 'Chadwick Room', 10, 46335, 0.41666666666666674, 46335.458333333336, 'Anderson, Ruby', 'Barbir, Danielle', '', 40.73, 0]
  ];
  const crownHeaders = ['Start Date', 'Start Time 24 Hour', 'End Time 24 Hour', 'Booking Event: Name', 'Function Room', 'Booking: Booking Post As', 'Booking: Status'];
  check('the header row is detected past a title row', detectHeaderRow(mcgAoa) === 2);
  check('the header row is the first row when there is no title row', detectHeaderRow([crownHeaders, ['09/11/2026', '07:00', '17:00', 'Setup', 'Palladium', 'Gala', 'Definite']]) === 1);
  check('header candidates include the real header row', headerCandidates(mcgAoa).some(c => c.row === 2));
  const mcgMapping = suggestFieldMapping(['', '', '', 'Status', 'Event ID', 'Bump In', 'Start Time', 'Description', 'Type', 'Booked Spaces', 'Attendance', 'End Date', 'End Time', 'Bump Out', 'Salesperson', 'Coordinator', 'Special Notes for the Event', 'Revenue', 'Open Balance'].filter(Boolean));
  check('the MCG columns are suggested correctly', mcgMapping.booking_name === 'Description' && mcgMapping.activity_name === 'Type' && mcgMapping.event_date === 'Bump In' && mcgMapping.start_time === 'Start Time' && mcgMapping.end_time === 'End Time' && mcgMapping.room_name === 'Booked Spaces' && mcgMapping.booking_status === 'Status' && mcgMapping.setup_start === 'Bump In' && mcgMapping.teardown_end === 'Bump Out');
  // Salespeople are always assigned by hand: the people named in a
  // venue's file are the hotel's salespeople, not Encore's, so the
  // wizard never suggests a salesperson column.
  check('no salesperson column is suggested', !('salesperson' in mcgMapping));
  const crownMapping = suggestFieldMapping(crownHeaders);
  check('the Crown columns are suggested correctly', crownMapping.booking_name === 'Booking: Booking Post As' && crownMapping.activity_name === 'Booking Event: Name' && crownMapping.event_date === 'Start Date' && crownMapping.start_time === 'Start Time 24 Hour' && crownMapping.end_time === 'End Time 24 Hour' && crownMapping.room_name === 'Function Room' && crownMapping.booking_status === 'Booking: Status');
  check("a ';' room separator is detected", detectRoomSeparator(['Room A;  Room B']) === ';');
  check('no room separator is detected for single rooms', detectRoomSeparator(['Room A']) === '');
  check('a room value splits on its separator', JSON.stringify(splitRoomValue('Members Dining Room;  Percy Beames Bar', ';')) === JSON.stringify(['Members Dining Room', 'Percy Beames Bar']));
  check('an empty room value splits to nothing', splitRoomValue('', ';').length === 0);
  check('room parts are counted most-used first', (() => {
    const parts = roomParts([{ room: 'A; B' }, { room: 'A' }, { room: 'B' }, { room: 'C' }], 'room', ';');
    return parts[0].name === 'A' && parts[0].count === 2 && parts[1].name === 'B' && parts[1].count === 2 && parts[2].name === 'C';
  })());
  const mcgVenue = parseVenueConfig(`site:\n  name: MCG\nfile_input:\n  header_row: 2\n  room_separator: ';'\nfields:\n  booking_name: Description\n  event_date: Bump In\n  start_time: Start Time\n  end_time: End Time\n  room_name: Booked Spaces\nrooms:\n  order: [Chadwick Room, Long Room, Unassigned]\n  unassigned_room: Unassigned\n`);
  check('a multi-room cell resolves to every room', JSON.stringify(resolveRooms('Chadwick Room;  Long Room', mcgVenue)) === JSON.stringify(['Chadwick Room', 'Long Room']));
  check('an empty room resolves to the unassigned room', JSON.stringify(resolveRooms('', mcgVenue)) === JSON.stringify(['Unassigned']));
  check('a header row of 0 is rejected', (() => { try { readConfiguration(`rooms:\n  order: [Room 1]\nfile_input:\n  header_row: 0\n`, false); return false; } catch { return true; } })());
  check('a header row and room separator survive a config round-trip', (() => {
    const back = readConfiguration(`rooms:\n  order: [Room 1]\nfile_input:\n  header_row: 2\n  room_separator: ';'\n`, false);
    const yaml = writeConfiguration(normalizeConfigDoc(JSON.parse(JSON.stringify(back))));
    const again = readConfiguration(yaml);
    return back.file_input?.header_row === 2 && back.file_input?.room_separator === ';' && again.file_input?.header_row === 2 && again.file_input?.room_separator === ';';
  })());
  check('a non-text room separator is rejected', (() => { try { readConfiguration(`rooms:\n  order: [Room 1]\nfile_input:\n  room_separator: 5\n`, false); return false; } catch { return true; } })());
  const mcgWorkbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(mcgWorkbook, XLSX.utils.aoa_to_sheet(mcgAoa), 'Sheet1');
  check('records use the venue header row', (() => {
    // Rows below the header include the total and day-group rows; the
    // import skips those for having no title. The data rows are last.
    const records = sheetRecords(mcgWorkbook, 2);
    return records.length === 4 && records[2]['Description'] === 'Enterprise Leadership Forum' && records[2]['Bump In'] === 46335.270833333336 && records[3]['Booked Spaces'] === 'Chadwick Room';
  })());
  check('records from row 1 treat the title row as the header', (() => {
    const records = sheetRecords(mcgWorkbook, 1);
    return records.length === 5 && records[0]['NMD Current Events'] === '';
  })());
  check('only rows with a title count as events', (() => {
    const records = sheetRecords(mcgWorkbook, 2);
    const data = dataRecords(records, 'Description');
    return data.length === 2 && data[0]['Description'] === 'Enterprise Leadership Forum';
  })());
  check('a preview row reads the mapped values', (() => {
    const records = sheetRecords(mcgWorkbook, 2);
    const p = previewRow(records[3], mcgMapping, 'DD/MM/YYYY', ';');
    return p.title === 'MCC Internal Meeting' && p.date === '2026-11-09' && p.start === '08:30' && p.end === '10:00' && p.rooms === 'Chadwick Room' && p.error === '';
  })());
  check('a preview row with no room reports it', (() => {
    const records = sheetRecords(mcgWorkbook, 2);
    return previewRow(records[2], mcgMapping, 'DD/MM/YYYY', ';').error === 'No room';
  })());
  check('events are counted inside a date range', (() => {
    const records = sheetRecords(mcgWorkbook, 2);
    return countInRange(records, 'Bump In', 'DD/MM/YYYY', { start: '2026-11-09', end: '2026-11-09' }) === 2
      && countInRange(records, 'Bump In', 'DD/MM/YYYY', { start: '2026-11-10', end: '2026-11-10' }) === 0;
  })());
  check('the wizard YAML round-trips with the MCG choices', (() => {
    const yamlText = buildVenueYaml({
      venueName: 'MCG',
      headerRow: 2,
      roomSeparator: ';',
      mapping: mcgMapping,
      dateFormat: 'DD/MM/YYYY',
      rooms: ['Chadwick Room', 'Long Room'],
      excludedRooms: ['OB Van Compound'],
      unassignedRoom: true,
      allowedStatuses: ['Firm/Definite (30)', 'On Hold (25)'],
      setupLabel: 'Bump In',
      teardownLabel: 'Bump Out'
    });
    const back = readConfiguration(yamlText);
    return back.site.name === 'MCG'
      && back.file_input.header_row === 2
      && back.file_input.room_separator === ';'
      && back.fields.booking_name === 'Description'
      && back.fields.setup_start === 'Bump In'
      && back.fields.teardown_end === 'Bump Out'
      && !('salesperson' in back.fields)
      && back.rooms.order.includes('Unassigned')
      && back.rooms.unassigned_room === 'Unassigned'
      && back.rooms.exclude.includes('OB Van Compound')
      && JSON.stringify(back.timeline_items) === JSON.stringify(['Bump In', 'Bump Out'])
      && back.whiteboard.salespeople.length === 0;
  })());
  check('wizard Other rooms go to the end of the order and under OTHER', (() => {
    const yamlText = buildVenueYaml({
      venueName: 'MCG',
      headerRow: 2,
      roomSeparator: ';',
      mapping: mcgMapping,
      dateFormat: 'DD/MM/YYYY',
      rooms: ['Chadwick Room', 'Long Room'],
      otherRooms: ['Store Room', 'Plant Room'],
      excludedRooms: ['OB Van Compound'],
      unassignedRoom: false,
      allowedStatuses: [],
      setupLabel: 'Setup',
      teardownLabel: 'Teardown'
    });
    const back = readConfiguration(yamlText);
    return JSON.stringify(back.rooms.order) === JSON.stringify(['Chadwick Room', 'Long Room', 'Store Room', 'Plant Room'])
      && JSON.stringify(back.rooms.room_mappings.OTHER) === JSON.stringify(['Store Room', 'Plant Room'])
      && back.rooms.exclude.includes('OB Van Compound');
  })());
  blocks = blocksFor([booking({ id: 'a', title: 'Hidden Event', roomId: 'Palladium A', roomIds: ['Palladium A'], hidden: true })], venue, [], false);
  check('hidden bookings are skipped when the board is locked', blocks.length === 0);
  blocks = blocksFor([booking({ id: 'a', title: 'Hidden Event', roomId: 'Palladium A', roomIds: ['Palladium A'], hidden: true })], venue, [], true);
  check('hidden bookings still render in unlock mode', blocks.length === 1 && blocks[0].hidden === true);

  // --- Overlapping blocks share the room side-by-side ---
  // The Dec 1 AICC/Gala case is back-to-back (end == start), so it
  // does not overlap and fills the full width. Two blocks that really
  // do overlap in the same room get different lanes and split the width.
  blocks = blocksFor([
    booking({ id: 'a', title: 'AICC', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '10:30', endTime: '15:00' }),
    booking({ id: 'b', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '15:00', endTime: '21:00' })
  ], venue, [], false);
  check('back-to-back blocks do not split', blocks.length === 2 && blocks.every(b => b.laneCount === undefined), JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Nufarm SLT', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '08:00', endTime: '13:30' }),
    booking({ id: 'b', title: 'Finsure PD Day', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '12:00', endTime: '12:30' })
  ], venue, [], false);
  check('two overlapping blocks in one room split the width', blocks.length === 2 && blocks[0].lane === 0 && blocks[0].laneCount === 2 && blocks[1].lane === 1 && blocks[1].laneCount === 2, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'First', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '09:00', endTime: '10:00' }),
    booking({ id: 'b', title: 'Second', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '09:30', endTime: '10:30' }),
    booking({ id: 'c', title: 'Third', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '09:45', endTime: '11:00' })
  ], venue, [], false);
  check('three overlapping blocks take three lanes', blocks.length === 3 && blocks.map(b => b.lane).join(',') === '0,1,2' && blocks.every(b => b.laneCount === 3), JSON.stringify(blocks));
  // A pair that only ever overlaps one other block takes half the
  // width, even when a different pair in the same room needs three lanes.
  blocks = blocksFor([
    booking({ id: 'a', title: 'Morning A', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '09:00', endTime: '10:00' }),
    booking({ id: 'b', title: 'Morning B', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '09:30', endTime: '10:30' }),
    booking({ id: 'c', title: 'Afternoon A', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '14:00', endTime: '15:00' }),
    booking({ id: 'd', title: 'Afternoon B', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '14:15', endTime: '15:15' }),
    booking({ id: 'e', title: 'Afternoon C', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '14:30', endTime: '15:30' })
  ], venue, [], false);
  check('a pair keeps half the width when another group needs three lanes', blocks.length === 5 && blocks[0].laneCount === 2 && blocks[1].laneCount === 2 && blocks[2].laneCount === 3 && blocks[3].laneCount === 3 && blocks[4].laneCount === 3, JSON.stringify(blocks));
  // Overlapping blocks in different rooms do not split each other.
  blocks = blocksFor([
    booking({ id: 'a', title: 'Room A Event', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '09:00', endTime: '12:00' }),
    booking({ id: 'b', title: 'Room B Event', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '09:00', endTime: '12:00' })
  ], venue, [], false);
  check('overlapping blocks in different rooms do not split', blocks.length === 2 && blocks.every(b => b.laneCount === undefined), JSON.stringify(blocks));
  // A setup listed on one room must not push a merged block into a lane
  // in a room where it does not overlap anything. The Sample FC case: the
  // B booking has no timeline (19:00-22:30) while the River booking
  // carries Setup 15:00-18:30, so the merged block's union span
  // (15:00-00:30) overlaps Test Finance (16:00-18:30) in B — but in
  // B the event is only there 19:00-22:30, after Test Finance leaves,
  // so it keeps the full width. The per-room spans say so; the union
  // span does not. (Rooms are the test venue's B, River 1, River 2 with
  // both walls operable, standing in for Palladium B, C1, C2, C3.)
  blocks = blocksFor([
    booking({ id: 'a', title: 'Sample FC', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '19:00', endTime: '22:30' }),
    booking({ id: 'b', title: 'Sample FC', roomId: 'River Room 1', roomIds: ['River Room 1', 'River Room 2'], startTime: '19:00', endTime: '22:30', timeline: [{ label: 'Setup', start: '15:00', end: '18:30' }, { label: 'Teardown', start: '22:30', end: '00:30' }] }),
    booking({ id: 'c', title: 'Test Finance', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '16:00', endTime: '18:30' })
  ], venue, [], false, [], ['Palladium B', 'River Room 1']);
  const sampleFc = blocks.find(b => b.title === 'Sample FC');
  check('a setup on one room does not lane a merged block in another room', blocks.length === 2 && sampleFc && sampleFc.rooms.length === 3 && sampleFc.laneCount === undefined
    && spanInRoom(sampleFc, 1).start === 1140 && spanInRoom(sampleFc, 1).end === 1350
    && spanInRoom(sampleFc, 2).start === 900 && spanInRoom(sampleFc, 2).end === 1470, JSON.stringify(blocks.map(b => ({ title: b.title, rooms: b.rooms, start: b.start, end: b.end, lane: b.lane, laneCount: b.laneCount, roomSpans: b.roomSpans }))));
  // ... and a real overlap in the same room still splits the width.
  blocks = blocksFor([
    booking({ id: 'a', title: 'Sample FC', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '19:00', endTime: '22:30' }),
    booking({ id: 'b', title: 'Sample FC', roomId: 'River Room 1', roomIds: ['River Room 1', 'River Room 2'], startTime: '19:00', endTime: '22:30', timeline: [{ label: 'Setup', start: '15:00', end: '18:30' }] }),
    booking({ id: 'c', title: 'Test Finance', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '18:00', endTime: '20:00' })
  ], venue, [], false, [], ['Palladium B', 'River Room 1']);
  const sampleFc2 = blocks.find(b => b.title === 'Sample FC');
  check('a real overlap with the merged block in its own room still splits', blocks.length === 2 && sampleFc2 && sampleFc2.laneCount === 2, JSON.stringify(blocks.map(b => ({ title: b.title, lane: b.lane, laneCount: b.laneCount }))));
  // --- Notes gate the width merge ---
  // Two bookings with the same title and times but different Notes are
  // different things and must not merge across rooms. The Sample FC B
  // booking ("ABC - increase numbers") must not merge into the C
  // booking ("Dinner") just because the title and times match. The
  // three rooms of the one C booking (same Notes) still merge.
  check('notes match when equal or when one side has none', notesMatch('Dinner', 'Dinner') && notesMatch('Dinner', '') && notesMatch('', 'Dinner') && notesMatch(undefined, 'Dinner') && !notesMatch('Dinner', 'ABC - increase numbers') && !notesMatch('ABC - increase numbers', 'Dinner'));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Sample FC', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '19:00', endTime: '22:30', notes: 'ABC - increase numbers' }),
    booking({ id: 'b', title: 'Sample FC', roomId: 'River Room 1', roomIds: ['River Room 1', 'River Room 2'], startTime: '19:00', endTime: '22:30', notes: 'Dinner', timeline: [{ label: 'Setup', start: '15:00', end: '18:30' }] })
  ], venue, [], false, [], ['Palladium B', 'River Room 1']);
  const sampleB = blocks.find(b => b.title === 'Sample FC' && b.rooms.length === 1);
  const sampleR = blocks.find(b => b.title === 'Sample FC' && b.rooms.length === 2);
  check('bookings with different Notes do not merge across rooms', blocks.length === 2 && sampleB && sampleB.notes === 'ABC - increase numbers' && sampleR && sampleR.notes === 'Dinner' && sampleR.rooms.length === 2, JSON.stringify(blocks.map(b => ({ title: b.title, rooms: b.rooms, notes: b.notes }))));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Sample FC', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '19:00', endTime: '22:30', notes: 'Dinner' }),
    booking({ id: 'b', title: 'Sample FC', roomId: 'River Room 1', roomIds: ['River Room 1', 'River Room 2'], startTime: '19:00', endTime: '22:30', notes: 'Dinner' })
  ], venue, [], false, [], ['Palladium B', 'River Room 1']);
  check('bookings with the same Notes still merge across rooms', blocks.length === 1 && blocks[0].rooms.length === 3 && blocks[0].notes === 'Dinner', JSON.stringify(blocks.map(b => ({ title: b.title, rooms: b.rooms, notes: b.notes }))));
  // The Notes gate only applies to single-booking blocks. A block
  // height-merged from many sessions carries only its first session's
  // Note, which does not describe the block, so it must not block a
  // merge: the Test Finance day is many sessions with many different
  // Notes in each room, and its A and B blocks still merge.
  blocks = blocksFor([
    booking({ id: 'a1', title: 'Test Finance', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '06:00', endTime: '09:30', notes: 'Setup' }),
    booking({ id: 'a2', title: 'Test Finance', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '09:00', endTime: '16:00', notes: 'Plenary' }),
    booking({ id: 'a3', title: 'Test Finance', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '16:00', endTime: '18:30', notes: 'Teardown' }),
    booking({ id: 'b1', title: 'Test Finance', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '06:00', endTime: '08:30', notes: 'Setup Exhibition' }),
    booking({ id: 'b2', title: 'Test Finance', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '08:00', endTime: '14:30', notes: 'Coffee cart' }),
    booking({ id: 'b3', title: 'Test Finance', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '16:00', endTime: '18:30', notes: 'Teardown Exhibition' })
  ], venue, [], false, [], ['Palladium A']);
  check('height-merged blocks still merge across rooms despite different Notes', blocks.length === 1 && blocks[0].rooms.length === 2 && blocks[0].ids.length === 6, JSON.stringify(blocks.map(b => ({ title: b.title, rooms: b.rooms, ids: b.ids, notes: b.notes }))));

  // --- Block colour rule: whole block unless unavailable ---
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], salespersonId: 'sp-1' })], venue, palette, false);
  check('available booking block is not unavailable', blocks.length === 1 && blocks[0].unavailable === false && blocks[0].colour === '#3366cc', JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], unavailable: true, salespersonId: 'sp-1' })], venue, palette, false);
  check('unavailable booking block is flagged unavailable and grey', blocks.length === 1 && blocks[0].unavailable === true && blocks[0].colour === '#9aa0a6', JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], salespersonId: 'unavailable' })], venue, palette, false);
  check('legacy unavailable salesperson still flags the block', blocks.length === 1 && blocks[0].unavailable === true && blocks[0].colour === '#9aa0a6', JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], salespersonId: 'sp-1', jobNumber: '900099' })], venue, palette, false);
  check('block carries the salesperson initials', blocks.length === 1 && blocks[0].initials === 'AL' && blocks[0].jobNumber === '900099', JSON.stringify(blocks));
  // The salesperson filter dims every block that is not that person's:
  // it reads the salesperson id off the block, so a block must carry
  // the id of the booking that sets its colour.
  blocks = blocksFor([
    booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], salespersonId: 'sp-1' }),
    booking({ id: 'b', title: 'Lunch', roomId: 'Palladium A', roomIds: ['Palladium A'], salespersonId: 'sp-2' }),
    booking({ id: 'c', title: 'Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'] })
  ], venue, palette, false);
  check('blocks carry their salesperson id for the filter', blocks.length === 3 && blocks[0].salespersonId === 'sp-1' && blocks[1].salespersonId === 'sp-2' && blocks[2].salespersonId === undefined, JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], unavailable: true, salespersonId: 'sp-1' })], venue, palette, false);
  check('unavailable block has no initials tag', blocks.length === 1 && blocks[0].initials === undefined, JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'] })], venue, palette, false);
  check('block without a salesperson has no initials tag', blocks.length === 1 && blocks[0].initials === undefined, JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], unavailable: true, salespersonId: 'sp-1' })], venue, palette, false);
  check('unavailable block keeps its salesperson colour for the strip', blocks.length === 1 && blocks[0].salespersonColour === '#3366cc' && blocks[0].colour === '#9aa0a6', JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], unavailable: true })], venue, palette, false);
  check('unavailable block without a salesperson has no strip colour', blocks.length === 1 && blocks[0].salespersonColour === undefined, JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], unavailable: true, salespersonId: 'unavailable' })], venue, palette, false);
  check('legacy unavailable is not a real salesperson for the strip', blocks.length === 1 && blocks[0].salespersonColour === undefined, JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], salespersonId: 'sp-1', jobNumber: 'NO AV' })], venue, palette, false);
  check('NO AV keeps the salesperson colour for the strip and the initials', blocks.length === 1 && blocks[0].unavailable === true && blocks[0].colour === '#9aa0a6' && blocks[0].salespersonColour === '#3366cc' && blocks[0].initials === 'AL' && blocks[0].jobNumber === 'NO AV', JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], jobNumber: 'NO AV' })], venue, palette, false);
  check('NO AV without a salesperson is unavailable with no strip colour', blocks.length === 1 && blocks[0].unavailable === true && blocks[0].salespersonColour === undefined && blocks[0].initials === undefined, JSON.stringify(blocks));

  // --- Hard times: blocks render at their exact times, no snap ---
  // Start and end times are hard on the board. The 2-hour snap used to
  // round them, which expanded back-to-back blocks into each other.
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:30', endTime: '22:12' })], venue, [], false);
  check('block renders at its exact times, not snapped', blocks.length === 1 && blocks[0].start === 18 * 60 + 30 && blocks[0].end === 22 * 60 + 12, JSON.stringify(blocks));
  check('exact times are kept for display', blocks[0].mainStart === 18 * 60 + 30 && blocks[0].mainEnd === 22 * 60 + 12, JSON.stringify(blocks));
  blocks = blocksFor([booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '12:30', endTime: '13:00' })], venue, [], false);
  check('a short block keeps its exact short span', blocks.length === 1 && blocks[0].start === 12 * 60 + 30 && blocks[0].end === 13 * 60, JSON.stringify(blocks));
  // 1 Dec, Garden Rooms: the AICC (span 10:30-15:00, rooms Garden 2+3)
  // and the Gala (span 15:00-21:00, rooms Garden 1+2) meet at 15:00 in
  // Garden Room 2. They must not overlap: the AICC ends where the
  // Gala starts.
  const gardenVenue = { rooms: [
    { id: 'Garden Room 1', name: 'Garden Room 1', order: 0 },
    { id: 'Garden Room 2', name: 'Garden Room 2', order: 1 },
    { id: 'Garden Room 3', name: 'Garden Room 3', order: 2 }
  ] };
  const aicc = booking({ id: 'aicc-lunch', title: 'AICC Boardroom Lunch with Anthony Miller, CEO of Westpac', roomId: 'Garden Room 2', roomIds: ['Garden Room 2', 'Garden Room 3'], startTime: '12:15', endTime: '14:00', timeline: [{ label: 'Setup', start: '10:30', end: '12:15' }, { label: 'Teardown', start: '14:00', end: '15:00' }] });
  const gala = booking({ id: 'gala-vip', title: '2026 Crown Australian Open Welcome Gala', roomId: 'Garden Room 1', roomIds: ['Garden Room 1', 'Garden Room 2'], startTime: '18:00', endTime: '19:00', timeline: [{ label: 'Setup', start: '15:00', end: '18:00' }, { label: 'Teardown', start: '19:00', end: '21:00' }] });
  blocks = blocksFor([aicc, gala], gardenVenue, [], false, [], ['Garden Room 1', 'Garden Room 2']);
  const aiccBlock = blocks.find(b => b.title.includes('AICC'));
  const galaBlock = blocks.find(b => b.title.includes('Gala'));
  check('back-to-back blocks in a shared room do not overlap', !!aiccBlock && !!galaBlock && aiccBlock.end <= galaBlock.start && aiccBlock.end === 15 * 60 && galaBlock.start === 15 * 60, JSON.stringify(blocks.map(b => [b.title.slice(0, 10), b.start, b.end])));

  // --- date bar: past days grey, today yellow with red text, future green ---
  check('dayKind calls a past day past', dayKind('2026-11-19', '2026-11-20') === 'past');
  check('dayKind calls today today', dayKind('2026-11-20', '2026-11-20') === 'today');
  check('dayKind calls a future day future', dayKind('2026-11-21', '2026-11-20') === 'future');

  // --- Strong borders: placed after named rooms, not around groups ---
  const borders = strongBorders(['Palladium A', 'Palladium B', 'Palladium C1', 'River Room 1', 'River Room 2'], ['Palladium C1', 'River Room 2']);
  check('strong border after each named room only', borders[2] === true && borders[4] === true && borders[0] === false && borders[1] === false && borders[3] === false, JSON.stringify(borders));
  check('no borders means no strong vertical borders', strongBorders(['Palladium A', 'Palladium B'], []).every(v => !v));
  check('border matching ignores case and whitespace', strongBorders(['Palladium A', 'Palladium B'], [' palladium a '])[0] === true);

  // --- Blocks keep their original size: nothing cuts a span short ---
  // A merged block keeps its full height even when another booking sits
  // in the gap between its parts (that gap booking used to cut the
  // whole merged block and delete its later part), and overlapping
  // bookings keep their own spans rather than being cut to fit.
  blocks = blocksFor([
    booking({ id: 'a', title: 'Lunch', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '12:00', endTime: '16:00', timeline: [{ label: 'Teardown', start: '16:00', end: '18:00' }] }),
    booking({ id: 'b', title: 'Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '22:00', timeline: [{ label: 'Setup', start: '16:00', end: '18:00' }] })
  ], venue, [], false);
  check('a later setup no longer cuts the earlier teardown short', blocks.length === 2 && blocks.find(b => b.title === 'Lunch')?.end === 18 * 60 && blocks.find(b => b.title === 'Dinner')?.start === 16 * 60, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Lunch', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '12:00', endTime: '15:00', timeline: [{ label: 'Teardown', start: '15:00', end: '17:00' }] }),
    booking({ id: 'b', title: 'Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '22:00', timeline: [{ label: 'Setup', start: '15:30', end: '18:00' }] })
  ], venue, [], false);
  check('a 15:30 setup no longer cuts a 17:00 teardown', blocks.find(b => b.title === 'Lunch')?.end === 17 * 60 && blocks.find(b => b.title === 'Dinner')?.start === 15 * 60 + 30, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '12:00', endTime: '16:00' }),
    booking({ id: 'b', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '23:00' }),
    booking({ id: 'c', title: 'Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '15:00', endTime: '17:00' })
  ], venue, [], false);
  check('a merged block keeps its full height with a booking in the gap', blocks.find(b => b.title === 'Gala')?.start === 12 * 60 && blocks.find(b => b.title === 'Gala')?.end === 23 * 60 && blocks.find(b => b.title === 'Gala')?.ids.length === 2, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Late Night', roomId: 'Palladium A', roomIds: ['Palladium A'], date: '2026-11-19', startTime: '22:00', endTime: '02:00' }),
    booking({ id: 'b', title: 'Early Morning', roomId: 'Palladium A', roomIds: ['Palladium A'], date: '2026-11-20', startTime: '00:00', endTime: '04:00' })
  ], venue, [], false);
  check('a block running past midnight keeps its span', blocks.find(b => b.title === 'Late Night')?.end === 26 * 60, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Lunch', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '12:00', endTime: '14:00' }),
    booking({ id: 'b', title: 'Dinner', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '22:00' })
  ], venue, [], false);
  check('bookings that do not overlap are left alone', blocks.length === 2 && blocks.find(b => b.title === 'Lunch')?.end === 14 * 60, JSON.stringify(blocks));

  // --- Manual merge/unmerge: a booking opts out of merging by time or room ---
  blocks = blocksFor([
    booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '12:00', endTime: '16:00', mergeTime: false }),
    booking({ id: 'b', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '23:00' })
  ], venue, [], false);
  check('a booking that opted out of merging by time stays separate', blocks.length === 2 && blocks.filter(b => b.title === 'Gala').length === 2, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Dinner', roomId: 'River Room 1', roomIds: ['River Room 1'], startTime: '18:00', endTime: '22:00', mergeRoom: false }),
    booking({ id: 'b', title: 'Dinner', roomId: 'River Room 2', roomIds: ['River Room 2'], startTime: '18:00', endTime: '22:00' })
  ], venue, [], false);
  check('a booking that opted out of merging by room stays separate', blocks.length === 2 && blocks.filter(b => b.title === 'Dinner').length === 2 && blocks.every(b => b.rooms.length === 1), JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '12:00', endTime: '16:00' }),
    booking({ id: 'b', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '23:00' })
  ], venue, [], false);
  check('merging by time still happens by default', blocks.length === 1 && blocks[0].ids.length === 2, JSON.stringify(blocks));

  // --- Like bookings: the exact same title, any room or day ---
  check('like bookings are the exact same title in any room or day', likeBookings([
    booking({ id: 'a', title: 'Gala', salespersonId: 'sp-1' }),
    booking({ id: 'b', title: 'Gala', roomId: 'River Room 1', roomIds: ['River Room 1'], date: '2026-11-20', salespersonId: 'sp-2' }),
    booking({ id: 'c', title: 'Gala', salespersonId: 'sp-1' }),
    booking({ id: 'd', title: 'Dinner', salespersonId: 'sp-2' })
  ], 'Gala', 'a', 'sp-1').map(b => b.id).join(',') === 'b');
  check('like bookings need the exact title, not just a loose match', likeBookings([booking({ id: 'b', title: 'gala' })], 'Gala', 'a', 'sp-1').length === 0);

  // --- Paint mode: the same rule, composed the way paintBlock does it ---
  // Painting a block paints its own rows; with "Apply to all" it also
  // paints the same job in other rooms (the like bookings), and a
  // booking with a different title is never touched.
  const paintList = [
    booking({ id: 'p1', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'] }),
    booking({ id: 'p2', title: 'Gala', roomId: 'Palladium B', roomIds: ['Palladium B'] }),
    booking({ id: 'p3', title: 'Lunch', roomId: 'Palladium A', roomIds: ['Palladium A'] })
  ];
  const paintOne = (applyAll) => {
    const blockIds = new Set(['p1']);
    const like = applyAll ? likeBookings(paintList, 'Gala', 'p1', 'sp-1').filter(l => !blockIds.has(l.id)) : [];
    const ids = new Set([...blockIds, ...like.map(l => l.id)]);
    return paintList.map(b => ids.has(b.id) ? { ...b, salespersonId: 'sp-1', colour: '#ff0000' } : b);
  };
  const paintedAll = paintOne(true);
  check('painting with Apply to all paints the same job in other rooms', paintedAll[0].salespersonId === 'sp-1' && paintedAll[1].salespersonId === 'sp-1' && paintedAll[2].salespersonId === undefined);
  const paintedOne = paintOne(false);
  check('painting without Apply to all paints only the clicked block', paintedOne[0].salespersonId === 'sp-1' && paintedOne[1].salespersonId === undefined && paintedOne[2].salespersonId === undefined);

  // --- Markup anchors: a note is stored against its day and room ---
  const anchorLayout = {
    dates: ['2026-11-19', '2026-11-20'],
    rowTops: [40, 160],
    dayHeight: 120,
    roomIds: ['A', 'B'],
    roomLefts: [160, 310],
    roomWidths: [150, 150]
  };
  const anchor = anchorFromPoint(anchorLayout, 200, 100);
  check('a board point anchors to its day and room', anchor?.date === '2026-11-19' && anchor?.roomId === 'A' && Math.abs(anchor.fx - 40 / 150) < 0.01 && anchor.fy === 0.5, JSON.stringify(anchor));
  const roundTrip = anchor ? pointFromAnchor(anchorLayout, anchor) : null;
  check('an anchor renders back at the same point', roundTrip?.x === 200 && roundTrip?.y === 100, JSON.stringify(roundTrip));
  check('a point in the date column has no anchor', anchorFromPoint(anchorLayout, 100, 100) === null);
  check('a point past the last row has no anchor', anchorFromPoint(anchorLayout, 200, 300) === null);
  check('an anchor for a day that is not shown resolves to nothing', pointFromAnchor(anchorLayout, { date: '2026-11-21', roomId: 'A', fx: 0.5, fy: 0.5 }) === null);
  check('an anchor for a room that is not shown resolves to nothing', pointFromAnchor(anchorLayout, { date: '2026-11-19', roomId: 'C', fx: 0.5, fy: 0.5 }) === null);
  // --- Dragging an imported note must start from where it renders ---
  // An imported note stores 0,0 and renders from its anchor, so a drag
  // that starts from the stored position teleports it to the top-left
  // corner and clears its anchor — the note vanishes. A drag from its
  // rendered position keeps it in the same cell.
  const importedNote = { date: '2026-11-19', roomId: 'A', fx: 0.5, fy: 0.5 };
  const rendered = pointFromAnchor(anchorLayout, importedNote);
  check('dragging an imported note from its stored 0,0 loses its anchor', rendered?.x === 235 && rendered?.y === 100 && anchorFromPoint(anchorLayout, 0 + 1, 0 + 0) === null, JSON.stringify(rendered));
  check('dragging it from where it renders keeps it in the same cell', (() => {
    const a = rendered ? anchorFromPoint(anchorLayout, rendered.x + 1, rendered.y + 0) : null;
    return a?.date === '2026-11-19' && a?.roomId === 'A';
  })(), JSON.stringify(rendered));

  // --- Booking ids are unique per row, not per event ---
  // A Setup, a Dinner and a Crew Meals for one event in the same rooms
  // share the event identity, but they are different bookings: if they
  // share one id, saving one in the inspector replaces all of them and
  // the setup vanishes from the block.
  const enchanted = (overrides) => ({ id: 'x', date: '2026-11-20', roomId: 'Palladium A', roomIds: ['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3'], startTime: '18:00', endTime: '22:00', title: 'The 2026 Enchanted Ball', activity: 'Dinner', ...overrides });
  check('rows for one event get different ids', new Set([
    bookingId(enchanted({ activity: 'Setup', startTime: '09:00', endTime: '18:45' }), 'Crown Melbourne'),
    bookingId(enchanted({ activity: 'Dinner', startTime: '18:45', endTime: '00:00' }), 'Crown Melbourne'),
    bookingId(enchanted({ activity: 'Crew Meals - Encore AV Desk', startTime: '20:45', endTime: '21:15' }), 'Crown Melbourne')
  ]).size === 3);
  check('the same row gets the same id', bookingId(enchanted({ activity: 'Dinner', startTime: '18:45', endTime: '00:00' }), 'Crown Melbourne') === bookingId(enchanted({ activity: 'Dinner', startTime: '18:45', endTime: '00:00' }), 'Crown Melbourne'));

  // --- Manual merge (merge group) joins across rooms ---
  // Two bookings in rooms next to each other that share a merge group
  // render as one wide block even when their titles, times or a strong
  // border would stop the automatic merge. Without the group they stay
  // separate, and a group never joins rooms that are not next to each
  // other.
  blocks = blocksFor([
    booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '22:00', mergeGroup: 'g1' }),
    booking({ id: 'b', title: 'Dinner', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '19:00', endTime: '23:00', mergeGroup: 'g1' })
  ], venue, [], false, [], ['Palladium A']);
  check('bookings sharing a merge group render as one wide block', blocks.length === 1 && blocks[0].rooms.length === 2, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '22:00' }),
    booking({ id: 'b', title: 'Dinner', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '19:00', endTime: '23:00' })
  ], venue, [], false);
  check('without a merge group, different titles and times stay separate', blocks.length === 2, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '22:00', mergeGroup: 'g1' }),
    booking({ id: 'b', title: 'Dinner', roomId: 'Palladium B', roomIds: ['Palladium B'], startTime: '19:00', endTime: '23:00', mergeGroup: 'g1' })
  ], venue, [], false, ['Palladium A'], ['Palladium A']);
  check('a manual merge does not cross a strong border', blocks.length === 2, JSON.stringify(blocks));
  blocks = blocksFor([
    booking({ id: 'a', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '22:00', mergeGroup: 'g1' }),
    booking({ id: 'b', title: 'Dinner', roomId: 'River Room 1', roomIds: ['River Room 1'], startTime: '19:00', endTime: '23:00', mergeGroup: 'g1' })
  ], venue, [], false);
  check('a merge group does not join rooms that are not next to each other', blocks.length === 2, JSON.stringify(blocks));

  // --- Apply-to-all counts merged blocks as one ---
  // A Setup, a Dinner and a Crew Meals for one event render as one
  // block, so the apply-to-all prompt counts them as one booking, not
  // three. Bookings in separate blocks count separately.
  const galaRows = [
    booking({ id: 's', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '09:00', endTime: '18:00' }),
    booking({ id: 'd', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '18:00', endTime: '22:00' }),
    booking({ id: 'c', title: 'Gala', roomId: 'Palladium A', roomIds: ['Palladium A'], startTime: '20:00', endTime: '21:00' })
  ];
  const galaBlocks = blocksFor(galaRows, venue, [], false);
  check('bookings merged into one block count as one', blockCountForBookings(galaBlocks, galaRows) === 1, JSON.stringify(galaBlocks));
  const mixed = [
    ...galaRows,
    booking({ id: 'x', title: 'Other', roomId: 'River Room 1', roomIds: ['River Room 1'], startTime: '18:00', endTime: '22:00' })
  ];
  const mixedBlocks = blocksFor(mixed, venue, [], false);
  check('bookings in separate blocks count separately', blockCountForBookings(mixedBlocks, mixed) === 2, JSON.stringify(mixedBlocks));

  // --- TimeTarget notes carry their time for the weekend notes ---
  const carjiNote = ttApplied.markup.find(m => m.type === 'text' && m.roomId === 'Garden Room 3');
  check('a TimeTarget note carries its setup time', carjiNote?.time === '15:00', JSON.stringify(carjiNote));

  // --- Weekend / overnight notes ---
  const wnVenue = parseVenueConfig(`site:\n  name: Test Venue\nrooms:\n  order: ['Room A', 'Room B', 'Room C']\n`);
  const wnFri = overnightWindow(new Date(2026, 9, 2, 10, 0));
  check('a Friday opens the weekend window, Friday to 7am Monday', wnFri.kind === 'weekend' && wnFri.start.getDay() === 5 && wnFri.start.getDate() === 2 && wnFri.start.getHours() === 0 && wnFri.end.getDay() === 1 && wnFri.end.getDate() === 5 && wnFri.end.getHours() === 7 && wnFri.title === 'Weekend Notes' && wnFri.rangeLabel === 'Friday Oct 2 - Sunday Oct 4' && wnFri.filename.startsWith('Weekend Notes ') && wnFri.filename.endsWith('.docx') && JSON.stringify(wnFri.fullDays) === JSON.stringify(['2026-10-02', '2026-10-03', '2026-10-04']), JSON.stringify(wnFri));
  const wnSat = overnightWindow(new Date(2026, 9, 3, 10, 0));
  const wnSun = overnightWindow(new Date(2026, 9, 4, 10, 0));
  check('Saturday and Sunday open the same weekend window', wnSat.start.getTime() === wnFri.start.getTime() && wnSat.end.getTime() === wnFri.end.getTime() && wnSun.start.getTime() === wnFri.start.getTime() && wnSun.end.getTime() === wnFri.end.getTime(), JSON.stringify([wnSat, wnSun]));
  const wnMon = overnightWindow(new Date(2026, 9, 5, 10, 0));
  check('a Monday opens that night plus all of Tuesday, 5pm to 11:59pm Tuesday', wnMon.kind === 'weeknight' && wnMon.start.getDay() === 1 && wnMon.start.getDate() === 5 && wnMon.start.getHours() === 17 && wnMon.end.getDay() === 2 && wnMon.end.getDate() === 6 && wnMon.end.getHours() === 23 && wnMon.end.getMinutes() === 59 && wnMon.title === 'Overnight Notes' && wnMon.rangeLabel === 'Monday Oct 5 - Tuesday Oct 6' && JSON.stringify(wnMon.fullDays) === JSON.stringify(['2026-10-06']), JSON.stringify(wnMon));
  check('parseHhmm reads 24-hour times and rejects the rest', parseHhmm('06:30') === 390 && parseHhmm('23:59') === 1439 && parseHhmm('24:00') === null && parseHhmm('6.30') === null);
  const wnBookings = [
    booking({ id: 'b-setup-in', title: 'Setup In', date: '2026-10-02', roomId: 'Room A', roomIds: ['Room A'], timeline: [{ label: 'Setup', start: '15:00', end: '22:00' }] }),
    booking({ id: 'b-setup-out', title: 'Setup Out', date: '2026-10-02', roomId: 'Room A', roomIds: ['Room A'], timeline: [{ label: 'Setup', start: '09:00', end: '15:00' }] }),
    booking({ id: 'b-sat-early', title: 'Sat Early', date: '2026-10-03', roomId: 'Room B', roomIds: ['Room B'], timeline: [{ label: 'Setup', start: '06:00', end: '09:00' }] }),
    booking({ id: 'b-sun', title: 'Sun Setup', date: '2026-10-04', roomId: 'Room A', roomIds: ['Room A'], timeline: [{ label: 'Setup', start: '10:00', end: '12:00' }] }),
    booking({ id: 'b-mon-late', title: 'Mon Late', date: '2026-10-05', roomId: 'Room A', roomIds: ['Room A'], timeline: [{ label: 'Setup', start: '08:00', end: '10:00' }] }),
    booking({ id: 'b-teardown', title: 'Teardown', date: '2026-10-02', roomId: 'Room B', roomIds: ['Room B'], timeline: [{ label: 'Teardown', start: '23:00', end: '01:00' }] }),
    booking({ id: 'b-multi', title: 'Multi Room', date: '2026-10-02', roomId: 'Room A', roomIds: ['Room A', 'Room B'], timeline: [{ label: 'Setup', start: '18:00', end: '20:00' }] }),
    booking({ id: 'b-note', title: 'Noted Setup', date: '2026-10-02', roomId: 'Room A', roomIds: ['Room A'], timeline: [{ label: 'Setup', start: '09:00', end: '18:45' }] }),
    booking({ id: 'b-twin-1', title: 'Twin Event', date: '2026-10-02', roomId: 'Room A', roomIds: ['Room A'], timeline: [{ label: 'Setup', start: '19:00', end: '22:00' }] }),
    booking({ id: 'b-twin-2', title: 'Twin Event', date: '2026-10-02', roomId: 'Room A', roomIds: ['Room A'], timeline: [{ label: 'Teardown', start: '23:30', end: '00:30' }] })
  ];
  const wnMarkup = [
    { id: 'n-1', type: 'text', x: 0, y: 0, text: 'Set Up 18:30', time: '18:30', bookingId: 'b-note', date: '2026-10-02', roomId: 'Room A', fx: 0.5, fy: 0.5, source: 'timetarget', timetargetKey: '2026-10-02|Room A|set up||b-note' },
    { id: 'n-2', type: 'text', x: 0, y: 0, text: 'Pack Down 05:00', time: '05:00', date: '2026-10-03', roomId: 'Room C', fx: 0.5, fy: 0.5, source: 'timetarget', timetargetKey: '2026-10-03|Room C|pack down||' },
    { id: 'n-3', type: 'text', x: 0, y: 0, text: 'Set Up 08:00', time: '08:00', date: '2026-10-05', roomId: 'Room A', fx: 0.5, fy: 0.5, source: 'timetarget', timetargetKey: '2026-10-05|Room A|set up||' },
    { id: 'n-4', type: 'text', x: 0, y: 0, text: 'Pack Down 23:00', time: '23:00', bookingId: 'b-note', date: '2026-10-02', roomId: 'Room A', fx: 0.5, fy: 0.5, source: 'timetarget', timetargetKey: '2026-10-02|Room A|pack down||b-note' },
    { id: 'n-5', type: 'text', x: 0, y: 0, text: 'Set Up 18:00', time: '18:00', bookingId: 'b-multi', date: '2026-10-02', roomId: 'Room A', fx: 0.5, fy: 0.5, source: 'timetarget', timetargetKey: '2026-10-02|Room A|set up||b-multi' },
    { id: 'n-6', type: 'text', x: 0, y: 0, text: 'Set Up 18:00', time: '18:00', bookingId: 'b-multi', date: '2026-10-02', roomId: 'Room B', fx: 0.5, fy: 0.5, source: 'timetarget', timetargetKey: '2026-10-02|Room B|set up||b-multi' },
    { id: 'n-7', type: 'text', x: 0, y: 0, text: 'Set Up 06:00', time: '06:00', bookingId: 'b-sat-early', date: '2026-10-03', roomId: 'Room B', fx: 0.5, fy: 0.5, source: 'timetarget', timetargetKey: '2026-10-03|Room B|set up||b-sat-early' },
    { id: 'n-8', type: 'text', x: 0, y: 0, text: 'Set Up 10:00', time: '10:00', bookingId: 'b-sun', date: '2026-10-04', roomId: 'Room A', fx: 0.5, fy: 0.5, source: 'timetarget', timetargetKey: '2026-10-04|Room A|set up||b-sun' },
    { id: 'n-9', type: 'text', x: 0, y: 0, text: 'Set Up 19:00', time: '19:00', bookingId: 'b-twin-1', date: '2026-10-02', roomId: 'Room A', fx: 0.5, fy: 0.5, source: 'timetarget', timetargetKey: '2026-10-02|Room A|set up||b-twin-1' },
    { id: 'n-10', type: 'text', x: 0, y: 0, text: 'Pack Down 23:30', time: '23:30', bookingId: 'b-twin-2', date: '2026-10-02', roomId: 'Room A', fx: 0.5, fy: 0.5, source: 'timetarget', timetargetKey: '2026-10-02|Room A|pack down||b-twin-2' }
  ];
  const wnMapVenue = parseVenueConfig(`site:\n  name: Test Venue\nrooms:\n  order: ['Room A', 'Room B', 'Room C', 'Room D']\n  room_mappings:\n    Palladium: ['Room A', 'Room B']\n`);
  check('a merged block prints under its combined name, and a long list shortens', roomDisplayName(wnMapVenue, ['Room A', 'Room B']) === 'Palladium' && roomDisplayName(wnMapVenue, ['Room A']) === 'Room A' && roomDisplayName(wnMapVenue, ['Room B', 'Room C']) === 'Room B, Room C' && roomDisplayName(wnMapVenue, ['Room A', 'Room B', 'Room C', 'Room D']) === 'Room A + 3 more', JSON.stringify([roomDisplayName(wnMapVenue, ['Room A', 'Room B']), roomDisplayName(wnMapVenue, ['Room A', 'Room B', 'Room C', 'Room D'])]));
  const wnItems = collectOvernightItems(wnBookings, wnMarkup, wnVenue, wnFri);
  check('all events in the window are listed, with no hotel times', wnItems.length === 9 && wnItems.some(i => i.title === 'Setup In') && wnItems.some(i => i.title === 'Setup Out') && wnItems.some(i => i.title === 'Teardown') && !wnItems.some(i => i.title === 'Mon Late'), JSON.stringify(wnItems.map(i => `${i.roomId} ${i.date} ${i.title}`)));
  check('items print by room, then by day, then chronologically', JSON.stringify(wnItems.map(i => i.title)) === JSON.stringify(['Setup Out', 'Setup In', 'Multi Room', 'Noted Setup', 'Twin Event', 'Sun Setup', 'Teardown', 'Sat Early', '']), JSON.stringify(wnItems.map(i => `${i.date} ${i.roomId} ${i.title}`)));
  check('a multi-room setup is listed once, under its rooms', wnItems.filter(i => i.title === 'Multi Room').length === 1 && wnItems.find(i => i.title === 'Multi Room')?.roomName === 'Room A, Room B', JSON.stringify(wnItems.filter(i => i.title === 'Multi Room')));
  check('a booking with no purple note is listed with its function, not a hotel time', JSON.stringify(wnItems.find(i => i.title === 'Setup In')?.timeLines) === JSON.stringify(['SU']) && JSON.stringify(wnItems.find(i => i.title === 'Teardown')?.timeLines) === JSON.stringify(['PD']), JSON.stringify(wnItems.filter(i => ['Setup In', 'Teardown'].includes(i.title))));
  const wnNoted = wnItems.find(i => i.title === 'Noted Setup');
  check('a setup and its pack-down are one entry, with the purple times only', JSON.stringify(wnNoted?.timeLines) === JSON.stringify(['Set Up 18:30', 'Pack Down 23:00']) && wnNoted?.functionLabel === 'SU', JSON.stringify(wnNoted));
  const wnTwin = wnItems.find(i => i.title === 'Twin Event');
  check('the setup and pack-down of one event on two bookings are one entry', wnItems.filter(i => i.title === 'Twin Event').length === 1 && JSON.stringify(wnTwin?.timeLines) === JSON.stringify(['Set Up 19:00', 'Pack Down 23:30']), JSON.stringify(wnTwin));
  const wnMulti = wnItems.find(i => i.title === 'Multi Room');
  check('the same purple time in two rooms of one block is one line', JSON.stringify(wnMulti?.timeLines) === JSON.stringify(['Set Up 18:00']), JSON.stringify(wnMulti));
  const wnNoteOnly = wnItems.find(i => i.roomId === 'Room C');
  check('a purple note with no booking is a setup on its own', wnNoteOnly?.title === '' && JSON.stringify(wnNoteOnly?.timeLines) === JSON.stringify(['Pack Down 05:00']) && wnNoteOnly?.functionLabel === 'PD', JSON.stringify(wnNoteOnly));
  // An orphaned purple note — imported before its TimeTarget row
  // matched a booking, so it carries no bookingId and its key's event
  // has a job prefix and is cut short — is matched back to its booking
  // by date, room and event, so it exports with the title and the
  // combined room instead of as a nameless setup in one room.
  const wnOrphanBookings = [
    booking({ id: 'b-xmas', title: 'Christmas Lunch 2026', date: '2026-10-06', roomId: 'Room A', roomIds: ['Room A', 'Room B'], timeline: [{ label: 'Bump In', start: '08:00', end: '11:45' }] }),
  ];
  const wnOrphanMarkup = [
    { id: 'n-orphan', type: 'text', x: 0, y: 0, text: 'SU 06:30', time: '06:30', date: '2026-10-06', roomId: 'Room A', fx: 0.5, fy: 0.5, source: 'timetarget', timetargetKey: '2026-10-06|Room A|set up|900001 - pall | christmas lunch 2|' },
  ];
  const wnOrphanItems = collectOvernightItems(wnOrphanBookings, wnOrphanMarkup, wnMapVenue, wnMon);
  check('an orphaned purple note is matched back to its booking by date, room and event', wnOrphanItems.length === 1 && wnOrphanItems[0].title === 'Christmas Lunch 2026' && wnOrphanItems[0].roomName === 'Palladium' && JSON.stringify(wnOrphanItems[0].timeLines) === JSON.stringify(['SU 06:30']) && wnOrphanItems[0].bookingId === 'b-xmas', JSON.stringify(wnOrphanItems));
  // A booking on a full day with no timeline entries and no purple
  // notes is still listed — the notes list ALL the events for the
  // next day, not just the ones with work recorded — with no time
  // lines, so the crew writes the times in. A booking on the
  // window's start day with no work is not listed.
  const wnNoWorkBookings = [
    booking({ id: 'b-nowork', title: 'No Work Event', date: '2026-10-06', roomId: 'Room A', roomIds: ['Room A'] }),
    booking({ id: 'b-nowork-mon', title: 'Monday No Work', date: '2026-10-05', roomId: 'Room A', roomIds: ['Room A'] }),
  ];
  const wnNoWorkItems = collectOvernightItems(wnNoWorkBookings, [], wnMapVenue, wnMon);
  check('a full-day event with no work recorded is listed with no time lines, a start-day event with no work is not', wnNoWorkItems.length === 1 && wnNoWorkItems[0].title === 'No Work Event' && wnNoWorkItems[0].timeLines.length === 0, JSON.stringify(wnNoWorkItems));
  check('a room section is headed by its combined name, however many of its rooms an event uses', roomGroupName(wnMapVenue, 'Room A') === 'Palladium' && roomGroupName(wnMapVenue, 'Room B') === 'Palladium' && roomGroupName(wnMapVenue, 'Room C') === 'Room C', JSON.stringify([roomGroupName(wnMapVenue, 'Room A'), roomGroupName(wnMapVenue, 'Room B'), roomGroupName(wnMapVenue, 'Room C')]));
  // --- The .docx writer ---
  const dx = buildDocx({
    title: 'Test & <Doc>',
    header: [{ runs: [{ text: 'Test & <Doc>' }], align: 'center', bold: true, size: 48 }],
    footer: [{ runs: [{ text: 'Page ' }, { field: 'PAGE' }, { text: ' of ' }, { field: 'NUMPAGES' }], align: 'center', bold: true, size: 24 }],
    body: [
      { type: 'paragraph', paragraph: { runs: [{ text: 'A & B <C>' }], size: 28 } },
      {
        type: 'table',
        table: {
          widths: [4508, 4508],
          rows: [[{ paragraphs: [{ runs: [{ text: 'One' }], align: 'center', bold: true, size: 28 }], width: 4508 }, { paragraphs: [{ runs: [{ text: 'Two' }], align: 'center', bold: true, size: 28 }], width: 4508 }]],
        },
      },
    ],
  });
  const dxText = new TextDecoder().decode(dx);
  check('the writer makes a zip of stored XML parts', dx[0] === 0x50 && dx[1] === 0x4b && dx[2] === 0x03 && dx[3] === 0x04 && dxText.includes('[Content_Types].xml') && dxText.includes('word/document.xml') && dxText.includes('word/styles.xml') && dxText.includes('word/header1.xml') && dxText.includes('word/footer1.xml') && dxText.includes('word/fontTable.xml'), dxText.slice(0, 200));
  check('the writer escapes XML and keeps the Calibri/A4 shape', dxText.includes('A &amp; B &lt;C&gt;') && dxText.includes('Test &amp; &lt;Doc&gt;') && dxText.includes('w:ascii="Calibri"') && dxText.includes('w:pgSz w:w="11906" w:h="16838"') && dxText.includes('TableGrid') && dxText.includes(' PAGE ') && dxText.includes(' NUMPAGES '), dxText.slice(0, 400));
  const zipNames = bytes => {
    const names = [];
    let offset = 0;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
      const nameLen = view.getUint16(offset + 26, true);
      const extraLen = view.getUint16(offset + 28, true);
      const size = view.getUint32(offset + 18, true);
      names.push(new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLen)));
      offset += 30 + nameLen + extraLen + size;
    }
    return { names, offset };
  };
  const dxParts = zipNames(dx);
  check('the zip local headers list every part in order', JSON.stringify(dxParts.names) === JSON.stringify(['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml', 'word/fontTable.xml', 'word/header1.xml', 'word/footer1.xml', 'docProps/core.xml', 'docProps/app.xml']), JSON.stringify(dxParts.names));
  const dxEocd = dx.length - 22;
  check('the end of central directory sits at the end and counts the parts', dx[dxEocd] === 0x50 && dx[dxEocd + 1] === 0x4b && dx[dxEocd + 2] === 0x05 && dx[dxEocd + 3] === 0x06 && new DataView(dx.buffer, dx.byteOffset + dxEocd, 22).getUint16(10, true) === 10, `eocd at ${dxEocd} of ${dx.length}`);

  check('the header uses the compact range, as the samples do', headerRangeLabel(wnFri) === 'Fri, 2 Oct - Sun, 4 Oct' && headerRangeLabel(wnMon) === 'Mon, 5 Oct - Tue, 6 Oct', JSON.stringify([headerRangeLabel(wnFri), headerRangeLabel(wnMon)]));
  // The duty-manager table is a weekend thing: the weekend window names
  // Saturday and Sunday in it, a weeknight names the two days its window
  // spans — but only the weekend export prints it.
  check('the header table names Saturday and Sunday for a weekend, the window days for a weeknight', headerTableDays(wnFri).map(d => d.getDay()).join(',') === '6,0' && headerTableDays(wnMon).map(d => d.getDate()).join(',') === '5,6', JSON.stringify([headerTableDays(wnFri), headerTableDays(wnMon)]));
  const wnResult = buildWeekendNotesDocx(wnBookings, wnMarkup, wnVenue, new Date(2026, 9, 2, 10, 0));
  const wnText = new TextDecoder().decode(wnResult.bytes);
  const wnBullets = wnText.split('<w:t xml:space="preserve">- </w:t>').length - 1;
  check('the DOCX follows the samples: Calibri, header title, duty-manager table, room sections, date — title headings, dash bullets, no hotel times', wnResult.items === 9 && wnResult.days === 3 && wnResult.filename.endsWith('.docx') && wnResult.bytes[0] === 0x50 && wnResult.bytes[1] === 0x4b && wnText.includes('Weekend Notes Fri, 2 Oct - Sun, 4 Oct') && wnText.includes('Weekend Notes Friday Oct 2 - Sunday Oct 4') && wnText.includes('Duty Manager') && wnText.includes('After Hours Contact: 0400 123 456') && wnText.includes('Saturday') && wnText.includes('Sunday') && wnText.lastIndexOf('>Saturday</w:t>') < wnText.lastIndexOf('>Sunday</w:t>') && wnText.indexOf('>Room A</w:t>') < wnText.indexOf('>Room B</w:t>') && wnText.indexOf('>Room B</w:t>') < wnText.indexOf('>Room C</w:t>') && wnText.includes('Fri, 2 Oct — Setup In') && wnText.includes('Fri, 2 Oct — Setup Out') && wnText.includes('Fri, 2 Oct — Multi Room') && wnText.includes('Fri, 2 Oct — Noted Setup') && wnText.includes('Fri, 2 Oct — Twin Event') && wnText.includes('Fri, 2 Oct — Teardown') && wnText.includes('Sat, 3 Oct — Sat Early') && wnText.includes('Sat, 3 Oct — PD') && wnText.includes('Sun, 4 Oct — Sun Setup') && wnText.includes('Set Up 18:00') && wnText.includes('Set Up 18:30') && wnText.includes('Pack Down 23:00') && wnText.includes('Set Up 19:00') && wnText.includes('Pack Down 23:30') && wnText.includes('Set Up 06:00') && wnText.includes('Pack Down 05:00') && wnText.includes('Set Up 10:00') && wnText.includes('>SU</w:t>') && wnText.includes('>PD</w:t>') && !wnText.includes('Setup 09:00') && !wnText.includes('Setup 15:00') && !wnText.includes('Setup 19:00') && !wnText.includes('Teardown 23:00') && !wnText.includes('Setup In/Room A') && wnText.includes(' PAGE ') && wnText.includes(' NUMPAGES ') && wnBullets === 27, `bullets ${wnBullets}`);
  // A weeknight's overnight notes have no duty-manager table — the body
  // starts straight at the room sections — but the footer still names the
  // After Hours Contact.
  const wnOvernight = buildWeekendNotesDocx(wnBookings, wnMarkup, wnVenue, new Date(2026, 9, 5, 10, 0));
  const wnOvernightText = new TextDecoder().decode(wnOvernight.bytes);
  check('an overnight DOCX has no duty-manager table, but keeps the After Hours Contact footer', wnOvernight.window.kind === 'weeknight' && wnOvernight.filename.startsWith('Overnight Notes ') && !wnOvernightText.includes('Duty Manager') && wnOvernightText.includes('After Hours Contact: 0400 123 456'), wnOvernight.filename);
  const wnEmpty = buildWeekendNotesDocx([], [], wnVenue, new Date(2026, 9, 2, 10, 0));
  const wnEmptyText = new TextDecoder().decode(wnEmpty.bytes);
  check('an empty window still produces a file that says so', wnEmpty.items === 0 && wnEmptyText.includes('No setups in this window.') && wnEmptyText.includes('After Hours Contact: 0400 123 456'), '');
  // The two-row board header: a combined room spans its member columns
  // on the top row with the members underneath; a room in no combined
  // room spans both rows. A mapping that names one room, or rooms that
  // are not on the board, makes no group.
  const hg = headerGroups(['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3', 'River Room 1', 'River Room 2'], { Palladium: ['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3'], 'River Room 1 & 2': ['River Room 1', 'River Room 2'], Single: ['Palladium A'], Missing: ['No Such Room', 'Also Missing'] });
  check('header groups span their member columns', hg.groups.length === 2 && hg.groups[0].name === 'Palladium' && hg.groups[0].start === 0 && hg.groups[0].end === 4 && hg.groups[0].members.join(',') === '0,1,2,3,4' && hg.groups[1].name === 'River Room 1 & 2' && hg.groups[1].start === 5 && hg.groups[1].end === 6 && hg.memberOf.join(',') === '0,0,0,0,0,1,1', JSON.stringify(hg));
  check('member short names drop the combined name', memberShortName('Palladium', 'Palladium C1') === 'C1' && memberShortName('Olympic Room', 'Olympic Room A') === 'A' && memberShortName('Olympic Room', 'Olympic Room') === 'Olympic Room' && memberShortName('Palladium', 'River Room 1') === 'River Room 1' && memberShortName('Jim Stynes Grill', 'Jim Stynes A') === 'A' && memberShortName('Dalesford Ballarat', 'Dalesford room') === 'Dalesford room' && memberShortName('Dalesford Ballarat', 'Ballarat room') === 'Ballarat room');
  // The board display order: a combined room's members sit together and
  // alphabetically, and the combined name itself gets no column when it
  // is also a room. The group sits where its combined name sits in the
  // config order — the MCG config lists the combined names early and
  // their members interleaved late, which used to push every group to
  // the end of the board and the headers piled up.
  const mcgOrder = boardRoomOrder(
    ['Members Dining Room', 'Olympic Room', 'Jim Stynes Grill', 'Dillbabiik Room', 'Long Room', 'Committee Room', 'Hans Ebeling Room', 'HCA Harrison Room', 'Jack Ryder Room', 'Lindsay Hassett Room', 'Keith Miller Room', 'Legends Room', 'AFL Dining Room', 'Change Room 1', 'Change Room 2', 'Australian Sports Museum', 'Corporate Suite 3-79-81', 'Jim Stynes B', 'Olympic Room A', 'Olympic Room B', 'Jim Stynes A', 'HCA Harrison Room B', 'Jack Ryder Room A', 'HCA Harrison Room A', 'Jack Ryder Room B', 'Legends Room B', 'Jack Ryder Room C', 'Legends Room A', 'Unassigned'],
    { OTHER: ['Betty Cuthbert Lounge', 'Unassigned'], 'Olympic Room': ['Olympic Room A', 'Olympic Room B'], 'Jim Stynes Grill': ['Jim Stynes A', 'Jim Stynes B'], 'HCA Harrison Room': ['HCA Harrison Room A', 'HCA Harrison Room B'], 'Jack Ryder Room': ['Jack Ryder Room A', 'Jack Ryder Room B', 'Jack Ryder Room C'], 'Legends Room': ['Legends Room A', 'Legends Room B'] });
  check('board order groups MCG members together, alphabetical, no duplicate combined names', mcgOrder.join('|') === ['Members Dining Room', 'Olympic Room A', 'Olympic Room B', 'Jim Stynes A', 'Jim Stynes B', 'Dillbabiik Room', 'Long Room', 'Committee Room', 'Hans Ebeling Room', 'HCA Harrison Room A', 'HCA Harrison Room B', 'Jack Ryder Room A', 'Jack Ryder Room B', 'Jack Ryder Room C', 'Lindsay Hassett Room', 'Keith Miller Room', 'Legends Room A', 'Legends Room B', 'AFL Dining Room', 'Change Room 1', 'Change Room 2', 'Australian Sports Museum', 'Corporate Suite 3-79-81', 'Unassigned'].join('|'), mcgOrder.join('|'));
  check('board order keeps a lone combined-name member standalone', boardRoomOrder(['Room A', 'Room B', 'Unassigned'], { OTHER: ['Unassigned'] }).join('|') === 'Room A|Room B|Unassigned');
  // A subset mapping (Promenade 1 & 2) is for resolving an export row to
  // rooms, not for the header: it must not make a second, overlapping
  // group when its members are already in the full room. The full room
  // wins even if the YAML lists a subset first.
  const crownHg = headerGroups(['Promenade 1', 'Promenade 2', 'Promenade 3', 'Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3'], { 'Promenade 1 & 2': ['Promenade 1', 'Promenade 2'], Promenade: ['Promenade 1', 'Promenade 2', 'Promenade 3'], 'Palladium B & C': ['Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3'], Palladium: ['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3'], 'Palladium C': ['Palladium C1', 'Palladium C2', 'Palladium C3'] });
  check('subset mappings make no header group', crownHg.groups.length === 2 && crownHg.groups.map((g) => g.name).join('|') === 'Promenade|Palladium' && crownHg.groups[0].start === 0 && crownHg.groups[0].end === 2 && crownHg.groups[1].start === 3 && crownHg.groups[1].end === 7, JSON.stringify(crownHg.groups));
  check('subset mappings do not split the board order', boardRoomOrder(['Promenade 1', 'Promenade 2', 'Promenade 3', 'Other'], { 'Promenade 1 & 2': ['Promenade 1', 'Promenade 2'], Promenade: ['Promenade 1', 'Promenade 2', 'Promenade 3'] }).join('|') === 'Promenade 1|Promenade 2|Promenade 3|Other');
  // A multi-day event named "(N Day Bump in + M Days)" spans N+M days;
  // anything else is a single day.
  check('multi-day title parses bump-in plus event days', parseMultiDayDays('Project Control 2026 (1 Day Bump in + 2 Days)') === 3 && parseMultiDayDays('Expo (2 Days Bump in + 3 Days)') === 5 && parseMultiDayDays('Project Control 2026 (Day 2)') === 1 && parseMultiDayDays('Project Control 2026 (Bump in)') === 1 && parseMultiDayDays('Gala Dinner') === 1);
  // The Configuration rooms table groups combined rooms: a parent room
  // row followed by its member rows, a group header row when the
  // combined name is not a room, and members only as children (never
  // duplicated as top-level rows). A room in two groups goes under the
  // first.
  const ctr = configTableRows(['Members Dining Room', 'Olympic Room', 'Olympic Room A', 'Olympic Room B', 'Jim Stynes Grill', 'Jim Stynes A', 'Jim Stynes B', 'Long Room'], { 'Olympic Room': ['Olympic Room A', 'Olympic Room B'], 'Jim Stynes Grill': ['Jim Stynes A', 'Jim Stynes B'] });
  check('config table groups a parent room with its members', ctr.map(r => `${r.kind}:${r.name}`).join('|') === 'room:Members Dining Room|room:Olympic Room|child:Olympic Room A|child:Olympic Room B|room:Jim Stynes Grill|child:Jim Stynes A|child:Jim Stynes B|room:Long Room', JSON.stringify(ctr));
  const ctr2 = configTableRows(['Palladium A', 'Palladium B', 'Palladium C1', 'River Room 1'], { Palladium: ['Palladium A', 'Palladium B', 'Palladium C1'] });
  check('config table renders a group header when the combined name is not a room', ctr2.map(r => `${r.kind}:${r.name}`).join('|') === 'group:Palladium|child:Palladium A|child:Palladium B|child:Palladium C1|room:River Room 1', JSON.stringify(ctr2));
  // A subset combined room (Palladium A & B) still gets a group row, so
  // it has somewhere to put its TimeTarget area name ("CROWN PALL AB").
  // Its members are already shown under the full room, so the row is a
  // header only — no children are rendered twice.
  const ctr3 = configTableRows(['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3', 'River Room 1'], { Palladium: ['Palladium A', 'Palladium B', 'Palladium C1', 'Palladium C2', 'Palladium C3'], 'Palladium A & B': ['Palladium A', 'Palladium B'], 'Palladium C': ['Palladium C1', 'Palladium C2', 'Palladium C3'] });
  check('config table renders a group row for subset combined rooms', ctr3.map(r => `${r.kind}:${r.name}`).join('|') === 'group:Palladium|child:Palladium A|child:Palladium B|child:Palladium C1|child:Palladium C2|child:Palladium C3|room:River Room 1|group:Palladium A & B|group:Palladium C', JSON.stringify(ctr3));

  // Phase 0: one unreadable row is skipped + reported, never aborts the
  // whole import; an impossible date or blank time in one row keeps the rest.
  {
    const testVenue = {
      name: 'Test', rooms: [{ id: 'Room 1', name: 'Room 1', order: 0 }],
      fields: { booking_name: 'Title', activity_name: 'Activity', event_date: 'Date', start_time: 'Start', end_time: 'End', room_name: 'Room', booking_status: 'Status' },
      dateFormat: 'YYYY-MM-DD', headerRow: 1, roomSeparator: '', unassignedRoom: '',
      display: { primaryLabel: 'booking_name', secondaryLabel: 'activity_name', suppressSecondaryWhenEqual: true, allowedStatuses: [] },
      excludedRooms: [], aliases: {}, mappings: {}, timetargetAreas: {}, afterHoursContact: ''
    };
    const aoa = [
      ['Title', 'Activity', 'Date', 'Start', 'End', 'Room', 'Status'],
      ['Good Event', 'x', '2026-01-10', '10:00', '11:00', 'Room 1', ''],
      ['Impossible Date', 'x', '2026-02-31', '10:00', '11:00', 'Room 1', ''],
      ['Blank End', 'x', '2026-01-11', '10:00', '', 'Room 1', ''],
      ['Bad Time', 'x', '2026-01-12', 'nope', '11:00', 'Room 1', '']
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1');
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const file = new File([bytes], 'test.xlsx');
    const result = await parseBookingWorkbook(file, testVenue);
    check('one bad row does not abort import', result.bookings.length === 1 && result.bookings[0].title === 'Good Event', JSON.stringify(result.bookings));
    check('unreadable rows are reported, not silently dropped', (result.rowErrors || []).length === 3, JSON.stringify(result.rowErrors));
    check('row errors carry row number + reason', (result.rowErrors || []).every(e => typeof e.row === 'number' && typeof e.reason === 'string'));
  }

  // Phase 1: per-venue keying. All state is namespaced by a stable
  // venueId (not name, not path); switching venues can't cross streams.
  check('venueKey namespaces base by id', venueKey('whiteboard-markup', 'v1') === 'whiteboard-markup:v1');
  check('two venues get distinct keys', venueKey('whiteboard-board-cache', 'a') !== venueKey('whiteboard-board-cache', 'b'));
  check('per-venue keys cover all bases', VENUE_KEY_BASES.every(b => typeof venueKey(b, 'x') === 'string' && venueKey(b, 'x').endsWith(':x')));
  check('venueYamlKey per venue', venueYamlKey('v1') === 'whiteboard-venue-yaml:v1');
  check('boardCacheKey per venue', boardCacheKey('v1') === 'whiteboard-board-cache:v1');
  check('markupKey per venue', markupKey('v1') === 'whiteboard-markup:v1');
  check('revisionKey per venue', revisionKey('v1') === 'whiteboard-board-revision:v1');
  check('previousImportKey per venue', previousImportKey('v1') === 'whiteboard-previous-import:v1');
  check('roleKey per venue', roleKey('v1') === 'whiteboard-role:v1');
  check('editorSessionKey per venue', editorSessionKey('v1') === 'whiteboard-editor-session:v1');
  check('fitToWidthKey per venue', fitToWidthKey('v1') === 'whiteboard-fit-to-width:v1');
  check('linkedKey namespaces handle kind by id', linkedKey('board', 'v1') === 'board:v1' && linkedKey('yaml', 'v1') === 'yaml:v1' && linkedKey('bookings', 'v1') === 'bookings:v1');
  check('linkedKey separates venues', linkedKey('board', 'a') !== linkedKey('board', 'b'));
  // parsed venue carries timeline_items; no global-storage read
  check('timeline_items parsed onto venue', JSON.stringify(parseVenueConfig('rooms:\n  order: [Room 1]\ntimeline_items: [Bump In, Bump Out]\n').timelineItems) === JSON.stringify(['Bump In', 'Bump Out']));
  check('timelineItems defaults empty', JSON.stringify(parseVenueConfig('rooms:\n  order: [Room 1]\n').timelineItems) === '[]');
  // nested room_mappings are per venue (not shared across venues)
  const venueA = parseVenueConfig('rooms:\n  order: [Palladium, Palladium C1, Palladium C2, Palladium C3]\n  room_mappings:\n    Palladium: [Palladium C1, Palladium C2, Palladium C3]\n');
  const venueB = parseVenueConfig('rooms:\n  order: [West Inn 1, West Inn 2, West Inn 3]\n  room_mappings:\n    West Inn 3: [West Inn 1, West Inn 2]\n');
  check('nested mapping resolves within its own venue', JSON.stringify(resolveRooms('Palladium', venueA)) === JSON.stringify(['Palladium C1', 'Palladium C2', 'Palladium C3']));
  check('a venue cannot resolve through another venue mapping', JSON.stringify(resolveRooms('West Inn 3', venueA)) === JSON.stringify([]) && JSON.stringify(resolveRooms('Palladium', venueB)) === JSON.stringify([]));

  // Phase 2: shared venue registry. One main setup file; identity +
  // portable relative names only (no machine-specific absolute paths);
  // certain users can see everyone's venues; nothing crosses venues.
  {
    const reg = parseRegistry(JSON.stringify({
      format: 'whiteboard-venues', version: 1,
      venues: [
        { id: 'v1', name: 'Crown Melbourne', folder: 'CrownMelb', yaml: 'crown_melb.yaml', board: 'crown-board.json.gz', addedBy: 'me' },
        { id: 'v1', name: 'dup id dropped' },
        { id: 'v2', name: 'MCG', folder: 'C:\\Users\\x\\OneDrive\\MCG', yaml: 'C:\\a\\b\\mcg.yaml', board: '/abs/path/board.json.gz' },
        { id: '', name: 'no id dropped' },
        { id: 'v3', name: '' }
      ],
      multiVenueAdmins: ['me', 'manager', 'parallel-manager']
    }));
    check('registry format + version', reg.format === REGISTRY_FORMAT && reg.version === REGISTRY_VERSION && REGISTRY_FORMAT === 'whiteboard-venues' && REGISTRY_VERSION === 1);
    check('duplicate id + missing id + empty name dropped', reg.venues.length === 2 && reg.venues.map(v => v.id).join(',') === 'v1,v2');
    check('stable id preserved', reg.venues[0].id === 'v1');
    check('portable relative folder kept', reg.venues[0].folder === 'CrownMelb');
    check('no machine-specific absolute paths in shared manifest', !JSON.stringify(reg).includes('C:\\\\') && !JSON.stringify(reg).includes('OneDrive') && reg.venues[1].folder === 'MCG');
    check('filenames reduced to base name', reg.venues[1].yaml === 'mcg.yaml' && reg.venues[1].board === 'board.json.gz');
    check('multiVenueAdmins trio', JSON.stringify(reg.multiVenueAdmins) === JSON.stringify(['me', 'manager', 'parallel-manager']));
    let threw = false; try { parseRegistry(JSON.stringify({ format: 'nope', venues: [] })); } catch { threw = true; }
    check('wrong registry format rejected', threw);
  }
  check('emptyRegistry shape', emptyRegistry().format === REGISTRY_FORMAT && emptyRegistry().version === REGISTRY_VERSION && emptyRegistry().venues.length === 0);
  // Creatable shared registry: a fresh valid `whiteboard-venues.json`.
  check('REGISTRY_FILENAME', REGISTRY_FILENAME === 'whiteboard-venues.json');
  check('empty registry serializes + re-parses', (() => { const r = parseRegistry(serializeRegistry(emptyRegistry())); return r.format === REGISTRY_FORMAT && r.version === REGISTRY_VERSION && r.venues.length === 0; })());
  // canSeeAllVenues: certain users only; trust-based
  check('trio member sees everyone', canSeeAllVenues('manager', { ...emptyRegistry(), multiVenueAdmins: ['me', 'manager', 'parallel-manager'] }, false) === true);
  check('name match case-insensitive', canSeeAllVenues('  Manager ', { ...emptyRegistry(), multiVenueAdmins: ['manager'] }, false) === true);
  check('ordinary user does not see everyone', canSeeAllVenues('someone', { ...emptyRegistry(), multiVenueAdmins: ['me', 'manager'] }, false) === false);
  check('local flag enables see-all', canSeeAllVenues('someone', emptyRegistry(), true) === true);
  // merge own + shared; own wins; shared-only included only when canSeeAll
  {
    const local = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
    const shared = [{ id: 'a', name: 'A-shared' }, { id: 'c', name: 'C' }];
    const seen = mergeVenues(local, shared, true);
    check('see-all merges shared-only venues', seen.length === 3 && seen.some(v => v.id === 'c' && !v.own));
    check('own venue wins over shared on id', seen.find(v => v.id === 'a')?.own === true);
    check('shared-only excluded when not see-all', mergeVenues(local, shared, false).length === 2);
    check('shared-only not adopted into own keyed state', mergeVenues(local, shared, true).find(v => v.id === 'c')?.own === false);
  }
  // upsert / remove on registry
  {
    const r0 = emptyRegistry();
    const r1 = upsertVenue(r0, { id: 'x', name: 'X', yaml: 'x.yaml' });
    const r2 = upsertVenue(r1, { id: 'x', name: 'X2' });
    check('upsert inserts + replaces', r1.venues.length === 1 && r2.venues.length === 1 && r2.venues[0].name === 'X2');
    check('remove from registry', removeVenueFromRegistry(r2, 'x').venues.length === 0);
  }

  // Phase 3: hardening + coverage.
  // id-less previous can't slip into fuzzy matching / disappeared.
  {
    const cur = booking({ id: 'new1', title: 'Charity Gala', date: '2026-11-19', startTime: '18:00', endTime: '22:00', roomIds: ['Room 1'], roomId: 'Room 1' });
    const idless = { ...booking({ id: '', title: 'Charity Gala', date: '2026-11-19', startTime: '18:00', endTime: '22:00', roomIds: ['Room 1'], roomId: 'Room 1' }) };
    const cmp = compareImports([idless], [cur], 'Test');
    check('id-less previous not disappeared', cmp.summary.disappeared === 0);
  }
  // applyReview data-loss guards (reviewed import).
  {
    const prev = booking({ id: 'p1', title: 'Old', startTime: '18:00', endTime: '22:00' });
    const next = booking({ id: 'n1', title: 'New', startTime: '19:00', endTime: '23:00' });
    const match = { previous: prev, score: 90, classification: 'strong' };
    // rejecting a matched new booking keeps previous
    const rejected = applyReview([{ type: 'new', booking: next, changedFields: [], match }], { [changeKey({ type: 'new', booking: next, changedFields: [], match })]: false });
    check('rejecting matched new keeps previous', rejected.length === 1 && rejected[0].id === 'p1');
    // accepting matched new merges + keeps previous id + carries over
    const accepted = applyReview([{ type: 'new', booking: next, changedFields: [], match }], {});
    check('accepting matched new merges keeps id + carry', accepted.length === 1 && accepted[0].id === 'p1' && accepted[0].title === 'New' && accepted[0].startTime === '19:00');
    // disappeared only removed when applied; unticked keeps
    const dis = { type: 'disappeared', booking: prev, previous: prev, changedFields: [] };
    check('disappeared removed when applied', applyReview([dis], {}).length === 0);
    check('disappeared kept when unticked', applyReview([dis], { [changeKey(dis)]: false }).length === 1);
    // changed unticked keeps previous
    const chg = { type: 'changed', booking: next, previous: prev, changedFields: ['title'] };
    check('changed unticked keeps previous', applyReview([chg], { [changeKey(chg)]: false })[0].id === 'p1');
  }
  // shared board file: editor lock + jobs round-trip, malformed jobs dropped.
  {
    const board = createSharedFile([], 3, [], { name: 'Me', id: 's', at: 123 }, [{ orderId: 'J1', description: 'Area|Event', area: 'Area', event: 'Event', salesPerson: '', company: '', startDate: '2026-01-01', endDate: '2026-01-02' }, { orderId: '', description: 'x', area: '', event: '', salesPerson: '', company: '', startDate: '', endDate: '' }], '2026-01-01T00:00:00Z');
    const back = parseSharedFile(JSON.stringify(board));
    check('editor lock round-trips', back.editorLock && back.editorLock.name === 'Me' && back.editorLock.id === 's');
    check('jobs round-trip + malformed dropped', (back.jobs || []).length === 1 && back.jobsImportedAt === '2026-01-01T00:00:00Z');
    check('empty jobs list omitted', !('jobs' in createSharedFile([], 1, [], null, [], null)));
    check('revision preserved', back.revision === 3);
  }

  // Per-venue board `.json` -> `.json.gz`. Reads BOTH old uncompressed
  // `.json` and gzipped `.json.gz`; conversion writes gzipped `.json.gz`
  // to a NEW file alongside (original `.json` untouched; not renamed).
  {
    const board = createSharedFile([], 1, [], null);
    const jsonText = JSON.stringify(board);
    // old plain `.json` reads
    check('uncompressed board .json reads', parseSharedFile(jsonText).format === 'whiteboard-shared-board');
    // gzipped `.json.gz` reads
    const gz = await serializeSharedFile(board);
    check('serializeSharedFile emits gzip bytes', isGzipBytes(gz));
    const back = await parseSharedFile(gz);
    check('gzipped board .json.gz reads', back.format === 'whiteboard-shared-board');
    // round-trip gzip detects magic; plain bytes not gzip
    check('isGzipBytes true for gzip', isGzipBytes(gz) === true);
    check('isGzipBytes false for plain json', isGzipBytes(new TextEncoder().encode(jsonText)) === false);
    // name conversion `.json` -> `.json.gz`, original name not required
    check('gzNameFor strips .json -> .json.gz', gzNameFor('crown-board.json') === 'crown-board.json.gz');
    check('gzNameFor keeps base, not double-gz', gzNameFor('x.json.gz') === 'x.json.gz');
    check('gzNameFor default', gzNameFor('.json') === 'board.json.gz' || gzNameFor('') === 'board.json.gz');
  }

  console.log(failures === 0 ? 'all checks passed' : `${failures} check(s) failed`);
  process.exitCode = failures === 0 ? 0 : 1;
} finally {
  await rm(dir, { recursive: true, force: true });
}
