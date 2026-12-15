export type Cue = { at: number; text: string };

// A positive LRC offset advances the text. Keep silent cues to end a line
// during an instrumental break, including after the last verse.
export function parseLrc(raw: string): Cue[] {
  const shift =
    Number(raw.match(/\[offset:\s*([+-]?\d+)\s*\]/i)?.[1] ?? 0) / 1000;
  const cues: Cue[] = [];
  for (const row of raw.split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d+):([0-5]?\d)(?:[.:,](\d+))?\]/g)];
    const text = row
      .slice((stamps.at(-1)?.index ?? 0) + (stamps.at(-1)?.[0].length ?? 0))
      .replace(/<\d+:\d+(?:\.\d+)?>/g, "")
      .trim();
    for (const m of stamps) {
      cues.push({
        at: +m[1] * 60 + +m[2] + Number("0." + (m[3] || "0")) - shift,
        text,
      });
    }
  }
  const result: Cue[] = [];
  for (const cue of cues.sort((a, b) => a.at - b.at)) {
    const last = result.at(-1);
    if (last?.at !== cue.at) result.push(cue);
    else if (cue.text && cue.text !== last.text)
      last.text = [last.text, cue.text].filter(Boolean).join("\n");
  }
  return result;
}

export function activeLine(cues: Cue[], seconds: number) {
  let lo = 0,
    hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].at <= seconds + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export function lrcFile(cues: Cue[], shift: number) {
  return cues
    .flatMap(({ at, text }) => {
      const cs = Math.max(0, Math.round((at - shift) * 100));
      const stamp = [
        Math.floor(cs / 6000),
        Math.floor(cs / 100) % 60,
        cs % 100,
      ].map((n) => String(n).padStart(2, "0"));
      return text
        .split("\n")
        .map(
          (row) => "[" + stamp[0] + ":" + stamp[1] + "." + stamp[2] + "]" + row,
        );
    })
    .join("\n");
}
