import yaml from 'js-yaml';
import { expandMappingMembers, parseVenueConfig } from './venueConfig';

export type RoomType = 'large' | 'small' | 'other';
export interface Salesperson { id:string; name:string; colour:string; shortName?:string }
// Built-in grey option for the booking inspector: a booking that is not
// available to sell, shown in grey rather than a salesperson's colour.
export const UNAVAILABLE_SALESPERSON: Salesperson = { id: 'unavailable', name: 'Unavailable', colour: '#9aa0a6' };
// The two-letter tag shown on a block next to the job number. It is the
// salesperson's short name when one is set (so two people who would
// otherwise derive the same initials can be told apart — Cecilia Cole
// and Cora Carter would both be "CC"), and otherwise the first
// letters of the first and last names ("Alex Lee" -> "AL"), or the
// first two letters when there is only one name ("Alex" -> "AL").
export function salespersonInitials(person: Salesperson): string {
  const short = person.shortName?.trim();
  if (short) return short.toUpperCase();
  const words = person.name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}
export function resolveSalesperson(salespeople: Salesperson[], salespersonId?: string): Salesperson | undefined {
  if (!salespersonId) return undefined;
  if (salespersonId === UNAVAILABLE_SALESPERSON.id) return UNAVAILABLE_SALESPERSON;
  return salespeople.find(person => person.id === salespersonId);
}
// Readable text on a coloured background (white on dark colours, dark
// on light ones). Used for the coloured options in the salesperson
// dropdowns, in the inspector and in the top-bar paint picker.
export function readableText(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum < 140 ? '#ffffff' : '#18202a';
}
// The colour a booking block shows: its salesperson's current palette
// colour when one is assigned (so recolouring the palette recolours the
// block), otherwise the colour stored on the booking itself.
// A booking whose job number is the marker "NO AV" (no audio-visual):
// it is displayed with NO AV as its job number and renders like an
// unavailable booking with a salesperson (salesperson colour on the
// left strip, grey body).
export function isNoAv(jobNumber?: string): boolean {
  return jobNumber?.trim().toUpperCase() === 'NO AV';
}
export function bookingColour(booking: { colour?: string; salespersonId?: string; unavailable?: boolean; jobNumber?: string }, salespeople: Salesperson[]): string | undefined {
  // Unavailable is its own tick box now, not a salesperson: it always
  // renders grey, whichever salesperson the booking belongs to. A booking
  // whose salespersonId is still the legacy 'unavailable' resolves grey
  // through resolveSalesperson below. A NO AV booking renders grey too.
  if (booking.unavailable || isNoAv(booking.jobNumber)) return UNAVAILABLE_SALESPERSON.colour;
  return resolveSalesperson(salespeople, booking.salespersonId)?.colour ?? booking.colour;
}
export interface BoardSettings { room_types:Record<string,RoomType>; room_width_units:Record<RoomType,number>; unit_width_px:number; salespeople:Salesperson[]; room_borders:string[]; operable_walls:string[]; screen_breaks:string[]; random_event_colours:boolean }
// Room widths are relative units, not pixels: Small is always 1 unit,
// Medium and Large are multipliers of Small. The pixel size of one unit
// is only a rendering choice: a standard width when the board is not
// fitted, or whatever makes the total units fill the screen when it is.
export const DEFAULT_ROOM_WIDTH_UNITS:Record<RoomType,number>={small:1,other:1.2,large:1.6};
export const ROOM_UNIT_WIDTH_PX=125;
const LEGACY_ROOM_WIDTHS:Record<RoomType,number>={small:125,other:150,large:200};
const validUnit=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const roundUnit=(n:number):number=>Math.round(n*10000)/10000;
export function roomWidthUnits(w:any):Record<RoomType,number> {
  if(w&&typeof w==='object'&&!Array.isArray(w)&&w.room_width_units&&typeof w.room_width_units==='object'&&!Array.isArray(w.room_width_units)){
    const units=w.room_width_units;
    const small=validUnit(units.small)?units.small:1;
    return {
      small:1,
      other:validUnit(units.other)?roundUnit(units.other/small):DEFAULT_ROOM_WIDTH_UNITS.other,
      large:validUnit(units.large)?roundUnit(units.large/small):DEFAULT_ROOM_WIDTH_UNITS.large
    };
  }
  // Legacy configs stored pixel widths. Keep their proportions by
  // dividing Medium and Large by the old Small width.
  const legacy={...LEGACY_ROOM_WIDTHS,...(w?.room_widths||{})};
  const small=validUnit(legacy.small)?legacy.small:LEGACY_ROOM_WIDTHS.small;
  return {
    small:1,
    other:validUnit(legacy.other)?roundUnit(legacy.other/small):DEFAULT_ROOM_WIDTH_UNITS.other,
    large:validUnit(legacy.large)?roundUnit(legacy.large/small):DEFAULT_ROOM_WIDTH_UNITS.large
  };
}
export function unitWidthPx(w:any):number {
  if(validUnit(w?.unit_width_px))return Math.min(600,Math.max(20,w.unit_width_px));
  // Legacy pixel configs: the old Small width was one unit.
  if(validUnit(w?.room_widths?.small))return Math.min(600,Math.max(20,w.room_widths.small));
  return ROOM_UNIT_WIDTH_PX;
}
export function roomColumnWidths(units:number[],availableWidth:number,fitToWidth:boolean,screenBreakAfter:number[]=[],leadingWidth=0,trailingWidth=0,standardUnitWidth=ROOM_UNIT_WIDTH_PX):number[] {
  const safe=units.map(unit=>validUnit(unit)?unit:DEFAULT_ROOM_WIDTH_UNITS.other);
  if(!safe.length)return [];
  // A screen break splits the board into sections. Each section gets
  // an equal share of the whole board width: one break halves the
  // window, two breaks make thirds, and so on. The fixed date column
  // counts inside the first section, so a break lands on the physical
  // boundary between monitors instead of one date-column past it. The
  // trailing strip (vertical scrollbar plus window chrome) counts
  // inside the last section, so the break still lands on the monitor
  // boundary but the board itself never overflows sideways.
  // Inside a section, Small/Medium/Large keep their unit ratios, but
  // each section has its own unit size, so a section with fewer units
  // renders its rooms wider.
  const breaks=[...new Set(screenBreakAfter.filter(i=>Number.isInteger(i)&&i>=0&&i<safe.length-1))].sort((a,b)=>a-b);
  const sections:number[][]=[];
  let start=0;
  for(const end of [...breaks,safe.length-1]){
    sections.push(safe.slice(start,end+1));
    start=end+1;
  }
  const boardWidth=availableWidth+Math.max(0,leadingWidth)+Math.max(0,trailingWidth);
  const sectionShare=boardWidth>0?boardWidth/sections.length:0;
  return sections.flatMap((section,index)=>{
    const roomShare=Math.max(0,sectionShare-(index===0?Math.max(0,leadingWidth):0)-(index===sections.length-1?Math.max(0,trailingWidth):0));
    const total=section.reduce((sum,unit)=>sum+unit,0);
    const fitted=roomShare>0?roomShare/total:standardUnitWidth;
    // Fit to width scales the unit down as well as up, so every
    // section exactly fills its equal share. A screen break means
    // "fit either side", so sections fit even when the toolbar Fit
    // to width toggle is off. Without a break and without fit, one
    // unit is exactly its configured pixel size and the board scrolls
    // sideways if it needs to.
    const unitWidth=(fitToWidth||breaks.length>0)?fitted:standardUnitWidth;
    return section.map(unit=>unit*unitWidth);
  });
}
export type ConfigDocument = Record<string, any>;
const object = (v:any):boolean => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v:any):boolean => Array.isArray(v) && v.every(x=>typeof x==='string');
export function readConfiguration(text:string, strict=true):ConfigDocument {
  const d=yaml.load(text) as ConfigDocument;
  if(!object(d)||!object(d.rooms)||!strings(d.rooms.order)||!d.rooms.order.length)throw new Error('YAML must contain a non-empty rooms.order list.');
  const names=d.rooms.order as string[];
  if(names.some(n=>!n.trim())||new Set(names.map(n=>n.trim().toLowerCase())).size!==names.length)throw new Error('Room names must be non-empty and unique.');
  if(d.site!==undefined&&(!object(d.site)||typeof d.site.name!=='string'||(d.site.after_hours_contact!==undefined&&typeof d.site.after_hours_contact!=='string')))throw new Error('site.name and site.after_hours_contact must be text.');
  if(d.fields!==undefined&&(!object(d.fields)||!Object.values(d.fields).every(v=>typeof v==='string')))throw new Error('fields must map names to text column headers.');
  if(strict&&d.fields!==undefined&&Object.values(d.fields).some(v=>!(v as string).trim()))throw new Error('Field mappings must name a column header; leave a mapping out instead of blank.');
  if(d.file_input!==undefined&&(!object(d.file_input)||(d.file_input.format!==undefined&&typeof d.file_input.format!=='string')||(d.file_input.has_header!==undefined&&typeof d.file_input.has_header!=='boolean')))throw new Error('file_input must map format to text and has_header to true/false.');
  if(d.file_input?.date_format!==undefined&&!['DD/MM/YYYY','MM/DD/YYYY','YYYY-MM-DD'].includes(String(d.file_input.date_format)))throw new Error('file_input.date_format must be DD/MM/YYYY, MM/DD/YYYY or YYYY-MM-DD.');
  // The header row, 1-based: some exports put a title row first, or
  // group rows above the headers (MCG's headers are on row 2).
  if(d.file_input?.header_row!==undefined&&(!Number.isInteger(d.file_input.header_row)||d.file_input.header_row<1))throw new Error('file_input.header_row must be a whole number from 1.');
  // How one cell can name several rooms, e.g. ';' for "Room A;  Room B".
  if(d.file_input?.room_separator!==undefined&&typeof d.file_input.room_separator!=='string')throw new Error('file_input.room_separator must be text.');
  // Named blocks of the day for the original planner output. Dead like
  // `output`: the board never reads them, and the Configuration page no
  // longer shows them. Drop the key when a config is read, so a YAML
  // that still carries it stops carrying it on the next save instead of
  // erroring on it.
  if ('time_slots' in d) delete d.time_slots;
  // The original planner's output settings (filename prefix, title,
  // worksheet name, timeline panel) are dead: the board never reads
  // them, and the Configuration page no longer shows them. Drop the
  // key when a config is read, so a YAML that still carries it stops
  // carrying it on the next save instead of erroring on it.
  if ('output' in d) delete d.output;
  if(d.rooms.exclude!==undefined&&!strings(d.rooms.exclude))throw new Error('rooms.exclude must be a list of room names.');
  // The room events with no room at all go to, when the venue sets one.
  if(d.rooms.unassigned_room!==undefined&&typeof d.rooms.unassigned_room!=='string')throw new Error('rooms.unassigned_room must be text.');
  for(const key of ['room_aliases','room_mappings'])if(d.rooms[key]!==undefined&&(!object(d.rooms[key])||!Object.values(d.rooms[key]).every(strings)))throw new Error(`rooms.${key} must map names to lists of names.`);
  // TimeTarget area name per room: the rostering area the room belongs
  // to, for the TimeTarget import. One area name per room, plain text.
  if(d.rooms.timetarget_areas!==undefined&&(!object(d.rooms.timetarget_areas)||!Object.values(d.rooms.timetarget_areas).every(v=>typeof v==='string')))throw new Error('rooms.timetarget_areas must map room names to TimeTarget area names.');
  if(d.timeline_items!==undefined&&!strings(d.timeline_items))throw new Error('timeline_items must be a text list.');
  if(d.display!==undefined&&!object(d.display))throw new Error('display must be a mapping.');
  if(d.display?.allowed_statuses!==undefined&&!strings(d.display.allowed_statuses))throw new Error('display.allowed_statuses must be a text list.');
  if(d.whiteboard!==undefined&&!object(d.whiteboard))throw new Error('whiteboard must be a mapping.');
  const w=d.whiteboard||{};
  if(w.room_types!==undefined&&(!object(w.room_types)||!Object.values(w.room_types).every(t=>['large','small','other'].includes(String(t)))))throw new Error('Room types must be large, small or other.');
  if(w.room_width_units!==undefined&&!object(w.room_width_units))throw new Error('Room width units must be a mapping.');
  for(const t of ['large','small','other']){const n=w.room_width_units?.[t];if(n!==undefined&&(typeof n!=='number'||!Number.isFinite(n)||n<0.1||n>10))throw new Error('Room width units must be numbers from 0.1 to 10. Small is 1 unit; Medium and Large are multipliers of Small.');}
  if(w.unit_width_px!==undefined&&(typeof w.unit_width_px!=='number'||!Number.isFinite(w.unit_width_px)||w.unit_width_px<20||w.unit_width_px>600))throw new Error('One unit width must be a number from 20 to 600 pixels.');
  if(w.random_event_colours!==undefined&&typeof w.random_event_colours!=='boolean')throw new Error('Random event colours must be true or false.');
  // Legacy pixel widths are still read so an old YAML keeps its room
  // proportions; boardSettings converts them to units and the next save
  // writes units instead. Their old settable limits are validated here
  // only so a corrupt legacy value is caught rather than converted.
  if(w.room_widths!==undefined&&!object(w.room_widths))throw new Error('Room widths must be a mapping.');
  const widthMin=typeof w.room_width_min==='number'?w.room_width_min:125;
  const widthMax=typeof w.room_width_max==='number'?w.room_width_max:600;
  if(w.room_width_min!==undefined&&(typeof w.room_width_min!=='number'||!Number.isFinite(w.room_width_min)||w.room_width_min<1||w.room_width_min>2000))throw new Error('The minimum room width must be a number from 1 to 2000 pixels.');
  if(w.room_width_max!==undefined&&(typeof w.room_width_max!=='number'||!Number.isFinite(w.room_width_max)||w.room_width_max<1||w.room_width_max>5000))throw new Error('The maximum room width must be a number from 1 to 5000 pixels.');
  if(widthMax<widthMin)throw new Error('The maximum room width must not be less than the minimum.');
  for(const t of ['large','small','other']){const n=w.room_widths?.[t];if(n!==undefined&&(typeof n!=='number'||!Number.isFinite(n)||n<widthMin||n>widthMax))throw new Error(`Room widths must be numbers from ${widthMin} to ${widthMax} pixels.`);}
  if(w.salespeople!==undefined){
    if(!Array.isArray(w.salespeople))throw new Error('Salespeople must be a list.');
    const ids=new Set<string>();
    for(const p of w.salespeople){if(!object(p)||typeof p.id!=='string'||!p.id||ids.has(p.id)||typeof p.name!=='string'||(strict&&!p.name.trim())||typeof p.colour!=='string'||!/^#[0-9a-f]{6}$/i.test(p.colour)||(p.shortName!==undefined&&typeof p.shortName!=='string'))throw new Error('Each salesperson needs a unique ID, a name and a six-digit hex colour.');ids.add(p.id);}
  }
  if(w.room_borders!==undefined){
    if(!Array.isArray(w.room_borders)||!w.room_borders.every((r:unknown)=>typeof r==='string'))throw new Error('Room borders must be a list of room names.');
  }
  // Operable walls: the rooms after which the wall to the next room can
  // be opened, so bookings may merge across them. A wall that is not
  // listed here is fixed, and no merge crosses it. Stored as room
  // names, mirroring room_borders.
  if(w.operable_walls!==undefined){
    if(!Array.isArray(w.operable_walls)||!w.operable_walls.every((r:unknown)=>typeof r==='string'))throw new Error('Operable walls must be a list of room names.');
  }
  // Screen breaks: the rooms after which fit-to-width starts a new
  // equal-width section. Stored as room names, mirroring room_borders.
  if(w.screen_breaks!==undefined){
    if(!Array.isArray(w.screen_breaks)||!w.screen_breaks.every((r:unknown)=>typeof r==='string'))throw new Error('Screen breaks must be a list of room names.');
  }
  parseVenueConfig(text);
  return d;
}
export function boardSettings(d:ConfigDocument):BoardSettings {
  const w=d.whiteboard||{};
  // Room type keys are room names; trim them so a stray space in the
  // YAML cannot silently make a room fall back to Medium and ignore
  // the width set for its type.
  const room_types:Record<string,RoomType>={};
  for(const [k,v] of Object.entries((w.room_types||{}) as Record<string,RoomType>)) {
    const key=k.trim();
    if(key)room_types[key]=v;
  }
  // Operable walls: when the venue has not set any, the walls between
  // the rooms of each combined room are operable — a combination only
  // exists because those rooms can be opened into one space, so a
  // combined booking renders as one wide block without the venue
  // having to tick every wall by hand. An explicit non-empty list
  // wins: unticking a wall in Configuration writes it back and the
  // derivation stops applying. An explicit EMPTY list is treated as
  // unset, not as "no walls": before the derivation existed, any
  // config save wrote operable_walls: [] into the YAML (that was all
  // boardSettings returned), and that stale empty list would block
  // every merge even though nobody chose to remove a wall. Only walls
  // between rooms that sit next to each other in the board order
  // count; a combination naming rooms that are not adjacent, or a room
  // that is not on the board, contributes nothing.
  let operable_walls:string[];
  if(Array.isArray(w.operable_walls)&&w.operable_walls.length>0){
    operable_walls=[...w.operable_walls];
  }else{
    const order=((d.rooms?.order||[]) as string[]).map(r=>typeof r==='string'?r.trim():'').filter(Boolean);
    const index=new Map(order.map((name,i)=>[name.toLowerCase(),i]));
    const derived=new Set<number>();
    const mappings=(d.rooms?.room_mappings||{}) as Record<string,unknown>;
    for(const [name, rooms] of Object.entries(mappings)){
      if(!Array.isArray(rooms))continue;
      // A mapping may nest, so expand it to base rooms first: a
      // "Palladium" that lists "Palladium C" still derives the walls
      // between C1, C2 and C3, and a "Dalesford Ballarat" that lists two
      // dissimilar rooms still derives the wall between them. Only
      // walls between rooms that sit next to each other in the board
      // order count.
      const expanded=expandMappingMembers(mappings as Record<string, string[]>, name);
      const idxs=expanded.map(r=>typeof r==='string'?index.get(r.trim().toLowerCase()):undefined).filter((i):i is number=>i!==undefined);
      idxs.sort((a,b)=>a-b);
      for(let i=0;i+1<idxs.length;i++)if(idxs[i+1]===idxs[i]+1)derived.add(idxs[i]);
    }
    operable_walls=[...derived].sort((a,b)=>a-b).map(i=>order[i]);
  }
  return {room_types,room_width_units:roomWidthUnits(w),unit_width_px:unitWidthPx(w),salespeople:(w.salespeople||[]).map((p:Salesperson)=>({...p})),room_borders:[...(w.room_borders||[])],operable_walls,screen_breaks:[...new Set(((w.screen_breaks||[]) as unknown[]).map(r=>typeof r==='string'?r.trim():'').filter(r=>!!r))],random_event_colours:w.random_event_colours===true};
}
export function writeConfiguration(d:ConfigDocument):string { return yaml.dump(d,{noRefs:true,lineWidth:120,sortKeys:false}); }
// Tidy a configuration document before saving: trim stray whitespace
// (export files and hand-edited YAML both carry trailing spaces, e.g.
// "Promenade " as a mapping key) so lookups stop depending on it.
export function normalizeConfigDoc(d:ConfigDocument):ConfigDocument {
  // The original planner's output settings are dead (see
  // readConfiguration); drop the key when the configuration is next saved.
  if ('output' in d) delete d.output;
  // Time slots are dead too (see readConfiguration).
  if ('time_slots' in d) delete d.time_slots;
  const trimList = (v: unknown) => Array.isArray(v) ? v.map(x => typeof x === 'string' ? x.trim() : x).filter(x => typeof x === 'string' && x) : v;
  if (d.site && typeof d.site.name === 'string') d.site.name = d.site.name.trim();
  // The after-hours contact for the overnight notes: blank falls back
  // to the Crown on-call number, so drop it rather than saving an empty
  // value that would read as no contact at all.
  if (d.site && typeof d.site.after_hours_contact === 'string') {
    d.site.after_hours_contact = d.site.after_hours_contact.trim();
    if (!d.site.after_hours_contact) delete d.site.after_hours_contact;
  }
  if (object(d.fields)) for (const k of Object.keys(d.fields)) { const v = d.fields[k]; if (typeof v === 'string') d.fields[k] = v.trim(); }
  if (object(d.file_input)) {
    if (typeof d.file_input.room_separator === 'string') d.file_input.room_separator = d.file_input.room_separator.trim();
  }
  if (object(d.rooms)) {
    if (typeof d.rooms.unassigned_room === 'string') d.rooms.unassigned_room = d.rooms.unassigned_room.trim();
    if (Array.isArray(d.rooms.order)) d.rooms.order = [...new Set((d.rooms.order as unknown[]).map(s => typeof s === 'string' ? s.trim() : s).filter((s): s is string => typeof s === 'string' && !!s))];
    if (Array.isArray(d.rooms.exclude)) d.rooms.exclude = trimList(d.rooms.exclude);
    if (object(d.rooms.timetarget_areas)) {
      const next: Record<string,string> = {};
      for (const [k,v] of Object.entries(d.rooms.timetarget_areas as Record<string, unknown>)) {
        const nk = k.trim();
        if (!nk) continue;
        const nv = typeof v === 'string' ? v.trim() : '';
        if (nv) next[nk] = nv;
      }
      d.rooms.timetarget_areas = next;
    }
    for (const key of ['room_aliases','room_mappings']) if (object(d.rooms[key])) {
      const next: Record<string,string[]> = {};
      for (const [k,v] of Object.entries(d.rooms[key] as Record<string, unknown>)) {
        const nk = k.trim();
        if (!nk) continue;
        next[nk] = Array.isArray(v) ? (v as unknown[]).map(s => typeof s === 'string' ? s.trim() : s).filter((s): s is string => typeof s === 'string' && !!s) : [];
      }
      d.rooms[key] = next;
    }
  }
  if (Array.isArray(d.timeline_items)) d.timeline_items = trimList(d.timeline_items);
  if (object(d.whiteboard)) {
    // Room widths are units now. Convert any legacy pixel widths to
    // Small-relative multipliers and drop the pixel keys on save.
    d.whiteboard.room_width_units=roomWidthUnits(d.whiteboard);
    d.whiteboard.unit_width_px=unitWidthPx(d.whiteboard);
    delete d.whiteboard.room_widths;
    delete d.whiteboard.room_width_min;
    delete d.whiteboard.room_width_max;
    // room_groups was replaced by a plain list of rooms to put a strong
    // border after; drop the dead key when the configuration is next saved.
    if ('room_groups' in d.whiteboard) delete d.whiteboard.room_groups;
    if (Array.isArray(d.whiteboard.room_borders)) d.whiteboard.room_borders = trimList(d.whiteboard.room_borders);
    if (Array.isArray(d.whiteboard.operable_walls)) d.whiteboard.operable_walls = trimList(d.whiteboard.operable_walls);
    if (Array.isArray(d.whiteboard.screen_breaks)) d.whiteboard.screen_breaks = [...new Set(trimList(d.whiteboard.screen_breaks) as string[])];
  }
  if (object(d.display) && Array.isArray(d.display.allowed_statuses)) d.display.allowed_statuses = trimList(d.display.allowed_statuses);
  return d;
}
// Rename a room everywhere the configuration references it by name:
// the room order, the room-type keys, the strong-border and
// operable-wall lists, the alias and TimeTarget-area keys, the
// combined-room keys and values, and the exclude list. Returns false
// when the new name is blank, unchanged, or already taken by another
// room, so the caller can leave the draft alone. It does not touch
// bookings or markup — the caller follows the rename there, since room
// names are the ids bookings and anchors carry.
export function renameRoomInConfig(d: ConfigDocument, oldName: string, nextName: string): boolean {
  const old = oldName.trim();
  const next = nextName.trim();
  if (!old || !next || old.toLowerCase() === next.toLowerCase()) return false;
  const order = d.rooms?.order as unknown;
  if (!Array.isArray(order)) return false;
  if (!order.some(r => typeof r === 'string' && r.trim().toLowerCase() === old.toLowerCase())) return false;
  if (order.some(r => typeof r === 'string' && r.trim().toLowerCase() === next.toLowerCase())) return false;
  const same = (v: unknown) => typeof v === 'string' && v.trim().toLowerCase() === old.toLowerCase();
  const renameList = (list: unknown) => Array.isArray(list) ? list.map(x => same(x) ? next : x) : list;
  const renameKey = (map: unknown) => {
    if (!object(map)) return map;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(map as Record<string, unknown>)) out[same(k) ? next : k] = v;
    return out;
  };
  d.rooms.order = (order as unknown[]).map(r => same(r) ? next : r);
  if (Array.isArray(d.rooms.exclude)) d.rooms.exclude = renameList(d.rooms.exclude);
  if (object(d.rooms.room_aliases)) d.rooms.room_aliases = renameKey(d.rooms.room_aliases);
  if (object(d.rooms.timetarget_areas)) d.rooms.timetarget_areas = renameKey(d.rooms.timetarget_areas);
  if (object(d.rooms.room_mappings)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(d.rooms.room_mappings as Record<string, unknown>)) out[same(k) ? next : k] = renameList(v);
    d.rooms.room_mappings = out;
  }
  if (object(d.whiteboard)) {
    if (object(d.whiteboard.room_types)) d.whiteboard.room_types = renameKey(d.whiteboard.room_types);
    if (Array.isArray(d.whiteboard.room_borders)) d.whiteboard.room_borders = renameList(d.whiteboard.room_borders);
    if (Array.isArray(d.whiteboard.operable_walls)) d.whiteboard.operable_walls = renameList(d.whiteboard.operable_walls);
    if (Array.isArray(d.whiteboard.screen_breaks)) d.whiteboard.screen_breaks = renameList(d.whiteboard.screen_breaks);
  }
  return true;
}
export const starterConfiguration=writeConfiguration({site:{name:'New venue'},fields:{booking_name:'Booking: Booking Post As',activity_name:'Booking Event: Name',event_date:'Start Date',start_time:'Start Time 24 Hour',end_time:'End Time 24 Hour',room_name:'Function Room',booking_status:'Booking: Status'},display:{primary_label:'booking_name',secondary_label:'activity_name',allowed_statuses:['Definite']},rooms:{order:['Room 1'],exclude:[],room_aliases:{},room_mappings:{}},timeline_items:['Setup','Teardown'],whiteboard:{room_types:{'Room 1':'other'},room_width_units:{small:1,other:1.2,large:1.6},unit_width_px:125,salespeople:[],room_borders:[],operable_walls:[],screen_breaks:[]}});

// Pixel bounds of the screen-break segment containing a room. The
// leading date column belongs to the first segment. The booking
// editor centres itself inside these bounds so it never straddles a
// monitor seam.
export function screenSegmentBounds(widths:number[],screenBreakAfter:number[],roomIndex:number,leadingWidth=160):{left:number,right:number} {
  const breaks=[...new Set(screenBreakAfter.filter(i=>Number.isInteger(i)&&i>=0&&i<widths.length-1))].sort((a,b)=>a-b);
  const start=[...breaks].reverse().find(i=>i<roomIndex);
  const startRoom=start===undefined?0:start+1;
  const endRoom=breaks.find(i=>i>=roomIndex)??widths.length-1;
  const left=startRoom===0?0:leadingWidth+widths.slice(0,startRoom).reduce((sum,width)=>sum+width,0);
  const right=leadingWidth+widths.slice(0,endRoom+1).reduce((sum,width)=>sum+width,0);
  return {left,right};
}
