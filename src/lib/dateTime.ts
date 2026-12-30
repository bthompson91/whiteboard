// Date and time parsing for venue export files. Kept dependency-free so
// it can be tested in plain node without pulling in the xlsx library.
const text = (v: unknown) => v == null ? '' : String(v).trim();

// Excel serial dates count days from 1899-12-30 (the 1900 system; the
// epoch absorbs Excel's imaginary 1900-02-29), or from 1904-01-01.
const excelSerialToDate = (serial: number, date1904: boolean): Date => {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(epoch + Math.floor(serial) * 86400000);
};

// How many days a month has. `month` is 1-12. February has 29 in a
// leap year (every 4th year, except every 100th unless every 400th).
const daysInMonth = (year: number, month: number): number => {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
};

// Reject impossible calendar dates (month 1-12 AND day within the
// month, including leap years), so an invalid date throws here instead
// of passing through as an Invalid Date downstream where it crashes
// the grid or date-fns reformatting with no error boundary.
const assertRealDate = (year: number, month: number, day: number, raw: string): void => {
  if (month < 1 || month > 12 || day < 1 || !Number.isInteger(day) || day > daysInMonth(year, month)) {
    throw new Error(`Unrecognised booking date: ${raw}`);
  }
};

// Past, today or future, for the date bar: past days are grey, today is
// yellow with red text, future days are green, like the Encore sheet.
// Dates are yyyy-MM-dd, so a plain string comparison is the date order.
export function dayKind(date: string, today: string): 'past' | 'today' | 'future' {
  return date < today ? 'past' : date > today ? 'future' : 'today';
}

export function dateValue(v: unknown, date1904: boolean, format = 'DD/MM/YYYY'): string {
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')}`;
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(text(v))) {
    const d = excelSerialToDate(Number(v), date1904);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
  }
  const s = text(v);
  // Reject impossible dates instead of passing an Invalid Date downstream,
  // where it crashes the grid with no error boundary.
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    assertRealDate(year, month, day, s);
    return s.slice(0,10);
  }
  const m = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(s);
  if (m) {
    // The venue YAML declares the date order; day-first is the default.
    // Reading a month-first file as day-first silently turned 11/19/2026
    // into month 19, so the order is explicit, never guessed.
    const year = Number(m[3]);
    const day = Number(format === 'MM/DD/YYYY' ? m[2] : m[1]);
    const month = Number(format === 'MM/DD/YYYY' ? m[1] : m[2]);
    assertRealDate(year, month, day, s);
    return `${m[3]}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  }
  throw new Error(`Unrecognised booking date: ${s}`);
}

export function timeValue(v: unknown): string {
  if (v instanceof Date) return `${String(v.getHours()).padStart(2,'0')}:${String(v.getMinutes()).padStart(2,'0')}`;
  if (typeof v === 'number') {
    let n = Math.round((v % 1) * 1440);
    if (n >= 1440) n = 0;
    return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
  }
  const s = text(v);
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(s);
  if (!m) throw new Error(`Unrecognised booking time: ${s}`);
  let h = Number(m[1]);
  if (m[3]) h = h % 12 + (m[3].toUpperCase() === 'PM' ? 12 : 0);
  if (h < 0 || h > 23 || Number(m[2]) > 59) throw new Error(`Unrecognised booking time: ${s}`);
  return `${String(h).padStart(2,'0')}:${m[2]}`;
}
