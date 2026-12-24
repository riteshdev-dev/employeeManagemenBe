export const ATTENDANCE_TIMEZONE = 'Asia/Kolkata';

const istFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: ATTENDANCE_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
});

export interface IstDateParts {
  date: string;   // YYYY-MM-DD in Asia/Kolkata
  time: string;   // HH:MM:SS in Asia/Kolkata
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/**
 * Convert a JS Date (UTC instant) into calendar date and wall-clock time in Asia/Kolkata (IST).
 * Independent of the Node.js server or database OS timezone.
 */
export function getIstDateParts(date: Date = new Date()): IstDateParts {
  const parts = istFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  // Intl can return "24" for midnight in some environments; normalize to 00.
  const rawHour = Number(map.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute);
  const second = Number(map.second);

  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${year}-${pad(month)}-${pad(day)}`,
    time: `${pad(hour)}:${pad(minute)}:${pad(second)}`,
    year,
    month,
    day,
    hour,
    minute,
    second
  };
}

export function getIstDateString(date: Date = new Date()): string {
  return getIstDateParts(date).date;
}

export function getIstTimeString(date: Date = new Date()): string {
  return getIstDateParts(date).time;
}

/**
 * Format duration in seconds into HH:MM:SS (e.g. 08:15:42).
 */
export function formatDurationHMS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

/**
 * Parse a date string (YYYY-MM-DD) and IST time string (HH:MM or HH:MM:SS) into a UTC Date.
 */
export function parseIstDateTimeToDate(dateStr?: string | null, timeStr?: string | null): Date | null {
  if (!dateStr || !timeStr) return null;
  const cleanDate = String(dateStr).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return null;
  const timeMatch = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!timeMatch) return null;
  const hh = timeMatch[1].padStart(2, '0');
  const mm = timeMatch[2].padStart(2, '0');
  const ss = (timeMatch[3] || '00').padStart(2, '0');
  const parsed = new Date(`${cleanDate}T${hh}:${mm}:${ss}+05:30`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Resolve a Date from a TIMESTAMPTZ column value (string or Date) or fallback to legacy IST date+time columns.
 */
export function resolveAttendanceTimestamp(
  timestampVal: unknown,
  dateStr?: string | null,
  timeStr?: string | null
): Date | null {
  if (timestampVal instanceof Date && !Number.isNaN(timestampVal.getTime())) {
    return timestampVal;
  }
  if (typeof timestampVal === 'string' && timestampVal.trim()) {
    const d = new Date(timestampVal);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return parseIstDateTimeToDate(dateStr, timeStr);
}

/**
 * Enrich a raw attendance database row with UTC ISO timestamps, exact duration in seconds,
 * HH:MM:SS formatted working duration, active status, and server time for drift-free live timers.
 */
export function enrichAttendanceRecord(record: any, now: Date = new Date()): any {
  const checkInDate = resolveAttendanceTimestamp(record.check_in_at, record.date, record.check_in);
  const checkOutDate = resolveAttendanceTimestamp(record.check_out_at, record.date, record.check_out);
  const isActive = Boolean(record.check_in && !record.check_out);

  let workingSeconds = 0;
  if (record.working_seconds !== null && record.working_seconds !== undefined && !isActive) {
    workingSeconds = Math.max(0, Math.floor(Number(record.working_seconds)));
  } else if (checkInDate && checkOutDate) {
    workingSeconds = Math.max(0, Math.floor((checkOutDate.getTime() - checkInDate.getTime()) / 1000));
  } else if (checkInDate && isActive) {
    workingSeconds = Math.max(0, Math.floor((now.getTime() - checkInDate.getTime()) / 1000));
  } else if (record.working_hours !== null && record.working_hours !== undefined) {
    workingSeconds = Math.max(0, Math.round(Number(record.working_hours) * 3600));
  }

  return {
    ...record,
    check_in_at: checkInDate ? checkInDate.toISOString() : null,
    check_out_at: checkOutDate ? checkOutDate.toISOString() : null,
    working_seconds: workingSeconds,
    formatted_working_hours: record.check_in ? formatDurationHMS(workingSeconds) : '00:00:00',
    is_active: isActive,
    is_completed: Boolean(record.check_in && record.check_out),
    timezone: ATTENDANCE_TIMEZONE,
    server_time: now.toISOString(),
    today_ist: getIstDateString(now)
  };
}
