// Helpers for the YouTube-style social layer on watch pages:
// timecodes (12:34 / 1:02:03) and @username mentions in comments.

/** First timecode in the text (m:ss or h:mm:ss) converted to seconds. */
export function parseTimecodeToSeconds(text: string): number | null {
  const match = /\b(?:(\d+):)?([0-5]?\d):([0-5]\d)\b/.exec(text);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const total = hours * 3600 + minutes * 60 + seconds;
  return Number.isFinite(total) && total >= 0 ? total : null;
}

/** 754 -> "12:34", 3723 -> "1:02:03". */
export function formatTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`;
  return `${minutes}:${ss}`;
}

/** Unique lower-cased @mentions found in the text, without the "@". */
export function extractMentions(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/@([\p{L}\p{N}_][\p{L}\p{N}_.-]*)/gu)) {
    const name = match[1].replace(/[.-]+$/, '').toLowerCase();
    if (name) found.add(name);
  }
  return [...found];
}

/** Compact count for buttons: 999 -> "999", 1250 -> "1,2 тыс." */
export function formatCount(value: number): string {
  const safe = Math.max(0, Math.floor(value || 0));
  if (safe < 1000) return String(safe);
  if (safe < 10_000) return `${(safe / 1000).toFixed(1).replace('.', ',').replace(',0', '')} тыс.`;
  if (safe < 1_000_000) return `${Math.round(safe / 1000)} тыс.`;
  return `${(safe / 1_000_000).toFixed(1).replace('.', ',').replace(',0', '')} млн`;
}
