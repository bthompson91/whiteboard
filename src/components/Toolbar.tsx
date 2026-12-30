import { BoardRole } from '../types';
import { ParsedVenueConfig } from '../lib/venueConfig';
import { readableText, Salesperson } from '../lib/configuration';
interface Props {
  venue: ParsedVenueConfig | null;
  bookingCount: number;
  role: BoardRole;
  displayName: string;
  editingEnabled: boolean;
  markupMode: 'none' | 'text' | 'arrow';
  showHidden: boolean;
  // Fit every room column into the board width by scaling the room
  // width unit down or up; ratios between Small/Medium/Large stay put.
  fitToWidth: boolean;
  // Paint mode: the editor picks a salesperson, then clicks blocks to
  // paint them in that colour. paintApplyAll also paints the same job
  // in other rooms (the inspector's "Apply to all").
  paintMode: boolean;
  paintSalespersonId: string;
  paintApplyAll: boolean;
  salespeople: Salesperson[];
  // Salesperson filter, for viewer and editor alike: when one is
  // picked, every other block dims to 25% opacity.
  filterSalespersonId: string;
  error: string | null;
  revision: number;
  saving: boolean;
  linkedFiles: { board: string | null; yaml: string | null; bookings: string | null };
  editorLockName: string | null;
  onToggleEditing: () => void;
  onToggleShowHidden: () => void;
  onToggleFitToWidth: () => void;
  onTogglePaintMode: () => void;
  onPaintSalespersonChange: (salespersonId: string) => void;
  onPaintApplyAllChange: (applyAll: boolean) => void;
  onFilterSalespersonChange: (salespersonId: string) => void;
  onSetMarkupMode: (mode: 'none' | 'text' | 'arrow') => void;
  onOpenConfiguration: () => void;
  onRoleChange: (role: BoardRole) => void;
  onDisplayNameChange: (name: string) => void;
  onSaveAndRefresh: () => void;
  onToday: () => void;
  onOpenLinkFiles: () => void;
  onOpenPrint: () => void;
  onImportTimes: () => void;
  onImportJobs: () => void;
  jobsCount: number;
  onClearJobs: () => void;
  // Markup counts, for the bulk-clear buttons: shown only when there
  // is something of that kind to delete.
  textNoteCount: number;
  arrowCount: number;
  onClearTextNotes: () => void;
  onClearArrows: () => void;
  onExportWeekendNotes: () => void;
  // The notes button reads "Overnight Notes" Monday to Thursday and
  // "Weekend Notes" Friday to Sunday, so it names what it will generate.
  weekendNotesTitle: string;
  // Multi-venue: any user, any number of venues. A dropdown to switch
  // between saved venues, add a new one, remove the current one.
  venues: { id: string; name: string }[];
  activeVenueId: string;
  onSwitchVenue: (id: string) => void;
  onAddVenue: () => void;
  onRemoveVenue: (id: string) => void;
  onFullReset: () => void;
  // A venue switch is in progress (async file restore); disable + signal.
  switching?: boolean;
}
export default function Toolbar({
  venue, bookingCount, role, displayName, editingEnabled, markupMode, showHidden, fitToWidth, paintMode, paintSalespersonId, paintApplyAll, salespeople, filterSalespersonId, error, revision,
  saving, linkedFiles, editorLockName,
  onToggleEditing, onToggleShowHidden, onToggleFitToWidth, onTogglePaintMode, onPaintSalespersonChange, onPaintApplyAllChange, onFilterSalespersonChange, onSetMarkupMode, onOpenConfiguration,
  onRoleChange, onDisplayNameChange, onSaveAndRefresh, onToday, onOpenLinkFiles, onOpenPrint, onImportTimes, onImportJobs, jobsCount, onClearJobs, textNoteCount, arrowCount, onClearTextNotes, onClearArrows, onExportWeekendNotes, weekendNotesTitle,
  venues, activeVenueId, onSwitchVenue, onAddVenue, onRemoveVenue, onFullReset, switching
}: Props) {
  return (
    <header className="toolbar">
      <strong>{venue?.name || 'Venue Booking Whiteboard'}</strong>
      {/* Venue dropdown: switch between multiple venues (non-destructive).
          Disabled + busy while async switching restores files. */}
      <select
        value={activeVenueId}
        onChange={event => onSwitchVenue(event.target.value)}
        aria-label="Venue"
        aria-busy={!!switching}
        disabled={!!switching}
        title={switching ? 'Switching…' : 'Switch venue'}
      >
        {venues.length === 0 && <option value="">No venue</option>}
        {venues.map(v => <option key={v.id} value={v.id}>{v.name || 'Untitled venue'}</option>)}
      </select>
      {switching && <span role="status" aria-live="polite">Switching…</span>}
      <button onClick={onAddVenue} title="Set up a new venue" disabled={!!switching}>+ Venue</button>
      {activeVenueId && <button onClick={() => onRemoveVenue(activeVenueId)} title="Remove this venue (other venues and files on disk are untouched)" disabled={!!switching}>Remove venue</button>}
      <select value={role} onChange={event => onRoleChange(event.target.value as BoardRole)} aria-label="User role">
        <option value="viewer">Viewer</option>
        <option value="editor">Editor</option>
      </select>
      {role === 'editor' && (
        <input
          value={displayName}
          onChange={event => onDisplayNameChange(event.target.value)}
          placeholder="Your name"
          aria-label="Your name"
          title="Shown to everyone else while you hold the editor lock"
        />
      )}
      {editorLockName && <span title="Only one editor at a time">✏️ {editorLockName} is editing</span>}
      {role === 'editor' && (
        <button onClick={onOpenConfiguration} title="Configuration">⚙️</button>
      )}
      {role === 'editor' && (
        <button onClick={onImportTimes} title="Import setup times from TimeTarget (one-off): a Date, Start Time, Function, Area, Event spreadsheet. Each row becomes a text note on the grid at that time in that room.">⏱️ Times</button>
      )}
      {role === 'editor' && (
        <button onClick={onImportJobs} title={jobsCount ? `Import the sales system's jobs list (one-off): an Order Id, Description, Sales Person, Start Date, End Date spreadsheet. The list is kept in the board file, and the inspector offers the jobs that could match each booking. ${jobsCount} jobs loaded — importing again replaces the list.` : 'Import the sales system\'s jobs list (one-off): an Order Id, Description, Sales Person, Start Date, End Date spreadsheet. The list is kept in the board file, and the inspector offers the jobs that could match each booking.'}>📋 Jobs{jobsCount ? ` (${jobsCount})` : ''}</button>
      )}
      {role === 'editor' && jobsCount > 0 && (
        <button onClick={onClearJobs} title="Drop the jobs list from the board. Job numbers already set on bookings are untouched — only the list of possible matches goes.">Clear jobs</button>
      )}
      <button onClick={onSaveAndRefresh} disabled={saving} title="Re-read the linked files, so the board shows what everyone else has saved. Any edit made in the last moment is written out first, so the refresh cannot lose it.">
        {saving ? 'Refreshing…' : '🔄 Refresh'}
      </button>
      <button onClick={onToday} title="Snap to today">📅 Today</button>
      <button className={fitToWidth ? 'active' : ''} aria-pressed={fitToWidth} onClick={onToggleFitToWidth} title="Fit all room columns to the board width. Small, Medium and Large keep their relative unit sizes; the unit itself scales down or up. Screen breaks split the rooms into equal-width sections that each fit their share.">↔ Fit to width</button>
      <button onClick={onOpenPrint} title="Export the board for a date range as a printout (Save as PDF)">🖨️ Print</button>
      <button onClick={onExportWeekendNotes} title={`Download the ${weekendNotesTitle.toLowerCase()} for this window as a Word document: every setup and pack-down from 5pm today to 7am tomorrow, or 5pm Friday to 7am Monday on a weekend, by room then chronologically, with the setup time from the purple TimeTarget note when there is one`}>📄 {weekendNotesTitle}</button>
      <select value={filterSalespersonId} onChange={event => onFilterSalespersonChange(event.target.value)} aria-label="Filter by salesperson" title="Show one salesperson's blocks at full strength; everyone else's dims to 25%">
        <option value="">All salespeople</option>
        {salespeople.map(person => <option key={person.id} value={person.id} style={{ backgroundColor: person.colour, color: readableText(person.colour) }}>{person.name}</option>)}
      </select>
      {/* Always shown: file linking is how the board reads and writes
          its files, so the button must never silently vanish — in a
          browser without File System Access the panel says so and
          offers what still works instead. */}
      <button
        onClick={onOpenLinkFiles}
        title="Link the bookings export, venue YAML and board file"
        // Red while any file is unlinked, so it is obvious at a glance
        // that the board is not yet reading and writing its files.
        style={!(linkedFiles.board && linkedFiles.yaml && linkedFiles.bookings) ? { backgroundColor: '#c62828', borderColor: '#c62828', color: '#fff' } : undefined}
      >
        🔗 Link files{linkedFiles.board ? ` (${linkedFiles.board})` : ''}
      </button>
      <span>{`${bookingCount} bookings · rev ${revision}`}</span>
      {role !== 'viewer' && (
        <button onClick={onToggleEditing} title={editingEnabled ? 'Lock bookings' : 'Unlock bookings'}>
          {editingEnabled ? '🔓' : '🔒'}
        </button>
      )}
      {role !== 'viewer' && (
        <button className={showHidden ? 'active' : ''} onClick={onToggleShowHidden} title="Show hidden bookings on the board (faded, dashed) so they can be found and restored">
          {showHidden ? '👁️ Show hidden' : '🙈 Hidden off'}
        </button>
      )}
      {role !== 'viewer' && (
        <button className={paintMode ? 'active' : ''} onClick={onTogglePaintMode} title="Paint blocks in a salesperson's colour — pick a salesperson, then click a block">
          🎨
        </button>
      )}
      {role !== 'viewer' && paintMode && (
        <>
          <select value={paintSalespersonId} onChange={event => onPaintSalespersonChange(event.target.value)} title="Salesperson to paint with">
            <option value="">No salesperson</option>
            {salespeople.map(person => <option key={person.id} value={person.id} style={{ backgroundColor: person.colour, color: readableText(person.colour) }}>{person.name}</option>)}
          </select>
          <label className="checkbox" title="Also paint the same job in other rooms"><input type="checkbox" checked={paintApplyAll} onChange={event => onPaintApplyAllChange(event.target.checked)} />Apply to all</label>
        </>
      )}
      {role !== 'viewer' && (
        <>
          <button className={markupMode === 'text' ? 'active' : ''} onClick={() => onSetMarkupMode(markupMode === 'none' ? 'text' : 'none')} title="Text note">📝</button>
          <button className={markupMode === 'arrow' ? 'active' : ''} onClick={() => onSetMarkupMode(markupMode === 'none' ? 'arrow' : 'none')} title="Arrow">➡️</button>
          {textNoteCount > 0 && (
            <button onClick={onClearTextNotes} title={`Delete all ${textNoteCount} text note${textNoteCount === 1 ? '' : 's'} from the board (asks first)`}>🗑️ Notes</button>
          )}
          {arrowCount > 0 && (
            <button onClick={onClearArrows} title={`Delete all ${arrowCount} arrow${arrowCount === 1 ? '' : 's'} from the board (asks first)`}>🗑️ Arrows</button>
          )}
        </>
      )}
      {error && <div className="error" role="alert">{error}</div>}
    </header>
  );
}
