type Entry = { uid: string; itemId: string; dbRowId?: string };

// The profile keeps ordering and legacy custom entries, while the catalogue
// writes to top_list_items. persistCategory omits dbRowId but retains the uid.
export function orderedGames<T extends Entry>(saved: T[], live: T[]): T[] {
  const current = new Map(live.map(item => [String(item.itemId), item]));
  const ordered = new Map<string,T>();
  for (const entry of saved) {
    const id = String(entry.itemId);
    const match = current.get(id);
    if (match) {
      if ((!entry.dbRowId || entry.dbRowId === match.dbRowId) &&
          (!entry.uid?.startsWith("db:") || entry.uid === match.uid)) ordered.set(id, match);
    } else if (!entry.dbRowId && !entry.uid?.startsWith("db:")) {
      ordered.set(id, entry);
    }
  }
  for (const [id, item] of current) ordered.set(id,item);
  return [...ordered.values()].slice(0,50);
}
