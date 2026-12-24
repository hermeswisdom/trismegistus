/**
 * Split a tablet meaning into shareable lyric lines and pick a standout quote.
 * Pure (no DOM) so node --test and the lyric-card UI share the same rules.
 */

export const MAX_LYRIC_CARD_LINES = 4;
export const MIN_LYRIC_LINE_CHARS = 8;
export const PLACEHOLDER_MEANING =
  "The tablet has not yet spoken. Play it. The lyric will.";

export type LyricLine = {
  index: number;
  text: string;
};

export function splitLyricLines(meaning: string | undefined | null): LyricLine[] {
  const raw = String(meaning ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n");
  const lines: LyricLine[] = [];
  for (const part of raw) {
    const text = part.replace(/\s+/g, " ").trim();
    if (!text) continue;
    lines.push({ index: lines.length, text });
  }
  return lines;
}

export function hasShareableLyrics(meaning: string | undefined | null): boolean {
  const lines = splitLyricLines(meaning).filter(
    (line) => line.text.length >= MIN_LYRIC_LINE_CHARS,
  );
  if (lines.length === 0) return false;
  const joined = lines.map((line) => line.text).join(" ").trim();
  if (!joined) return false;
  if (joined === PLACEHOLDER_MEANING) return false;
  return true;
}

export function selectLyricLines(
  lines: readonly LyricLine[],
  indexes: readonly number[],
  max = MAX_LYRIC_CARD_LINES,
): LyricLine[] {
  const unique: number[] = [];
  for (const index of indexes) {
    if (!Number.isInteger(index) || index < 0 || index >= lines.length) continue;
    if (unique.includes(index)) continue;
    unique.push(index);
    if (unique.length >= max) break;
  }
  unique.sort((a, b) => a - b);
  return unique.map((index) => lines[index]!);
}

export function toggleLyricLine(
  selected: readonly number[],
  index: number,
  max = MAX_LYRIC_CARD_LINES,
): number[] {
  if (selected.includes(index)) return selected.filter((i) => i !== index);
  if (selected.length >= max) return [...selected];
  return [...selected, index].sort((a, b) => a - b);
}

export function formatLyricQuote(lines: readonly LyricLine[]): string {
  return lines
    .map((line) => line.text)
    .join("\n")
    .trim();
}

/**
 * A standout quote: prefer a mid-length line that looks like a chorus hook,
 * else the strongest 1–2 consecutive lines in the first half of the verse.
 */
export function pickStandoutLines(
  meaning: string | undefined | null,
  max = 2,
): LyricLine[] {
  const lines = splitLyricLines(meaning).filter(
    (line) => line.text.length >= MIN_LYRIC_LINE_CHARS,
  );
  if (lines.length === 0) return [];
  const cap = Math.min(Math.max(1, max), MAX_LYRIC_CARD_LINES);

  const counts = new Map<string, number>();
  for (const line of lines) {
    const key = line.text.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const chorus = lines.find((line) => (counts.get(line.text.toLowerCase()) ?? 0) >= 2);
  if (chorus) {
    const run = consecutiveFrom(lines, chorus.index, cap);
    if (run.length > 0) return run;
  }

  const scored = lines
    .map((line) => ({
      line,
      score: standoutScore(line.text),
    }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0]?.line;
  if (!best) return lines.slice(0, cap);
  return consecutiveFrom(lines, best.index, cap);
}

function consecutiveFrom(
  lines: readonly LyricLine[],
  startIndex: number,
  count: number,
): LyricLine[] {
  const at = lines.findIndex((line) => line.index === startIndex);
  if (at < 0) return [];
  return lines.slice(at, at + count);
}

function standoutScore(text: string): number {
  const len = text.length;
  let score = 0;
  if (len >= 24 && len <= 90) score += 8;
  else if (len >= 16 && len <= 120) score += 5;
  else score += 1;
  if (/[.!?]$/.test(text)) score += 2;
  if (text.split(" ").length >= 4) score += 2;
  if (/^(oh|yeah|uh|la)\b/i.test(text)) score -= 3;
  return score;
}

export function guestArtistCredit(track: {
  artist?: string | null;
  guest?: boolean;
}): string | undefined {
  const name = track.artist?.replace(/\s+/g, " ").trim();
  if (!name) return undefined;
  if (/^atman(\s+music)?$/i.test(name)) return undefined;
  if (track.guest === false) return undefined;
  return name;
}
