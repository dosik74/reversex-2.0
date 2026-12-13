import type { ContentBookmark } from '../types/anime';

const fields = [
  'title', 'contentType', 'contentId', 'releaseYear', 'status', 'userRating',
  'externalRating', 'progress', 'totalItems', 'isFavorite', 'notes', 'genre',
  'posterUrl', 'synopsis', 'createdAt', 'updatedAt',
] as const satisfies readonly (keyof ContentBookmark)[];

function csvCell(value: unknown) {
  const text = String(value ?? '');
  // Prevent spreadsheet formulas in titles, notes and imported metadata.
  const prefix = typeof value === 'string' && /^\s*[=+@-]/.test(text) ? "'" : '';
  return '"' + prefix + text.replace(/"/g, '""') + '"';
}

export function serializeBookmarks(items: ContentBookmark[], format: 'json' | 'csv') {
  if (format === 'json') return JSON.stringify(items, [...fields], 2);
  return '\uFEFF' + [
    fields.join(','),
    ...items.map(item => fields.map(key => csvCell(item[key])).join(',')),
  ].join('\r\n');
}

export function downloadBookmarks(items: ContentBookmark[], format: 'json' | 'csv') {
  const type = format === 'json' ? 'application/json' : 'text/csv;charset=utf-8';
  const file = new Blob([serializeBookmarks(items, format)], { type });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = 'ReverseX-bookmarks-' + new Date().toISOString().slice(0, 10) + '.' + format;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
}
