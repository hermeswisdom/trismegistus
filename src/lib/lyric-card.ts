/**
 * Lyric-card layout: presets, wrap, and box geometry for the dark/gold PNG.
 * Drawing happens in the client (Canvas); this file is pure so node --test
 * can check aspect ratios and quote fitting without a canvas.
 */

export const LYRIC_CARD_BRAND = "atmanmusic.app";
export const LYRIC_CARD_SITE = "Atman Music";

export const LYRIC_CARD_PALETTE = {
  bg: "#09080e",
  fg: "#f4efe4",
  muted: "#a39b8c",
  accent: "#d6e24a",
  elevated: "#1e1b28",
  glow: "rgba(214, 226, 74, 0.22)",
} as const;

export const LYRIC_CARD_PRESETS = {
  story: {
    id: "story",
    label: "Story / TikTok",
    ratio: "9:16",
    width: 1080,
    height: 1920,
  },
  square: {
    id: "square",
    label: "Square / WhatsApp / Feed",
    ratio: "1:1",
    width: 1080,
    height: 1080,
  },
  wide: {
    id: "wide",
    label: "Wide / X",
    ratio: "16:9",
    width: 1200,
    height: 675,
  },
} as const;

export type LyricCardPresetId = keyof typeof LYRIC_CARD_PRESETS;
export type LyricCardPreset = (typeof LYRIC_CARD_PRESETS)[LyricCardPresetId];

export const LYRIC_CARD_PRESET_IDS = Object.keys(
  LYRIC_CARD_PRESETS,
) as LyricCardPresetId[];

export function isLyricCardPresetId(value: unknown): value is LyricCardPresetId {
  return typeof value === "string" && value in LYRIC_CARD_PRESETS;
}

export type Box = { x: number; y: number; w: number; h: number };

export type LyricCardLayout = {
  preset: LyricCardPreset;
  width: number;
  height: number;
  padding: number;
  cover: Box;
  quote: Box;
  title: Box;
  artist: Box | null;
  brand: Box;
  accentBar: Box;
  quoteFontSize: number;
  quoteLineHeight: number;
  titleFontSize: number;
  artistFontSize: number;
  brandFontSize: number;
};

export function lyricCardAspect(preset: LyricCardPreset): number {
  return preset.width / preset.height;
}

export function lyricCardLayout(
  presetId: LyricCardPresetId,
  opts: { hasArtist?: boolean } = {},
): LyricCardLayout {
  const preset = LYRIC_CARD_PRESETS[presetId];
  const { width, height } = preset;
  const padding = Math.round(Math.min(width, height) * (presetId === "wide" ? 0.055 : 0.07));
  const hasArtist = Boolean(opts.hasArtist);

  if (presetId === "wide") {
    const coverSize = height - padding * 2;
    const cover: Box = { x: padding, y: padding, w: coverSize, h: coverSize };
    const textX = cover.x + cover.w + padding;
    const textW = width - textX - padding;
    const brandH = 28;
    const titleH = hasArtist ? 72 : 56;
    const quote: Box = {
      x: textX,
      y: padding + 8,
      w: textW,
      h: height - padding * 2 - titleH - brandH - 24,
    };
    return {
      preset,
      width,
      height,
      padding,
      cover,
      quote,
      title: {
        x: textX,
        y: quote.y + quote.h + 8,
        w: textW,
        h: hasArtist ? 40 : 56,
      },
      artist: hasArtist
        ? { x: textX, y: quote.y + quote.h + 46, w: textW, h: 24 }
        : null,
      brand: { x: textX, y: height - padding - brandH, w: textW, h: brandH },
      accentBar: { x: textX, y: padding, w: 8, h: 64 },
      quoteFontSize: 34,
      quoteLineHeight: 42,
      titleFontSize: 28,
      artistFontSize: 16,
      brandFontSize: 16,
    };
  }

  const coverSize =
    presetId === "story"
      ? Math.round(width * 0.42)
      : Math.round(width * 0.36);
  const cover: Box = {
    x: padding,
    y: padding,
    w: coverSize,
    h: coverSize,
  };
  const brandH = presetId === "story" ? 36 : 28;
  const titleBlock = hasArtist ? 88 : 64;
  const quote: Box = {
    x: padding,
    y: cover.y + cover.h + Math.round(padding * 0.85),
    w: width - padding * 2,
    h: 0,
  };
  quote.h = height - quote.y - padding - titleBlock - brandH - 16;
  const titleY = quote.y + quote.h + 12;
  return {
    preset,
    width,
    height,
    padding,
    cover,
    quote,
    title: { x: padding, y: titleY, w: width - padding * 2, h: hasArtist ? 44 : 56 },
    artist: hasArtist
      ? { x: padding, y: titleY + 46, w: width - padding * 2, h: 28 }
      : null,
    brand: {
      x: padding,
      y: height - padding - brandH,
      w: width - padding * 2,
      h: brandH,
    },
    accentBar: { x: padding, y: cover.y + cover.h + Math.round(padding * 0.35), w: 72, h: 6 },
    quoteFontSize: presetId === "story" ? 54 : 42,
    quoteLineHeight: presetId === "story" ? 66 : 52,
    titleFontSize: presetId === "story" ? 32 : 28,
    artistFontSize: 18,
    brandFontSize: presetId === "story" ? 18 : 16,
  };
}

/** Greedy wrap by character budget (Canvas measureText is a later pass). */
export function wrapLyricText(
  text: string,
  maxCharsPerLine: number,
  maxLines: number,
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const budget = Math.max(8, maxCharsPerLine);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= budget) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    if (word.length > budget) {
      let rest = word;
      while (rest.length > budget && lines.length < maxLines) {
        lines.push(rest.slice(0, budget));
        rest = rest.slice(budget);
      }
      current = rest;
    } else {
      current = word;
    }
    if (lines.length >= maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length > maxLines) return lines.slice(0, maxLines);
  const last = lines[lines.length - 1];
  if (last && lines.length === maxLines) {
    const leftover = words.join(" ").slice(lines.slice(0, -1).join(" ").length).trim();
    if (leftover.length > last.length + 1 && last.length >= 8) {
      lines[lines.length - 1] = `${last.replace(/[….]?$/, "").trimEnd()}…`;
    }
  }
  return lines;
}

export function quoteCharBudget(layout: LyricCardLayout): {
  maxCharsPerLine: number;
  maxLines: number;
} {
  const avg = layout.quoteFontSize * 0.52;
  const maxCharsPerLine = Math.max(12, Math.floor(layout.quote.w / avg));
  const maxLines = Math.max(1, Math.floor(layout.quote.h / layout.quoteLineHeight));
  return { maxCharsPerLine, maxLines };
}

export function fitLyricQuote(
  lines: readonly string[],
  layout: LyricCardLayout,
): { wrapped: string[]; fontSize: number; lineHeight: number } {
  const joined = lines.map((line) => line.trim()).filter(Boolean);
  let fontSize = layout.quoteFontSize;
  let lineHeight = layout.quoteLineHeight;
  for (let step = 0; step < 6; step += 1) {
    const budget = {
      maxCharsPerLine: Math.max(12, Math.floor(layout.quote.w / (fontSize * 0.52))),
      maxLines: Math.max(1, Math.floor(layout.quote.h / lineHeight)),
    };
    const wrapped = joined.flatMap((line) =>
      wrapLyricText(line, budget.maxCharsPerLine, budget.maxLines),
    );
    if (wrapped.length <= budget.maxLines) {
      return { wrapped: wrapped.slice(0, budget.maxLines), fontSize, lineHeight };
    }
    fontSize = Math.max(22, Math.round(fontSize * 0.88));
    lineHeight = Math.round(fontSize * 1.22);
  }
  const budget = quoteCharBudget({ ...layout, quoteFontSize: fontSize, quoteLineHeight: lineHeight });
  const wrapped = wrapLyricText(joined.join(" "), budget.maxCharsPerLine, budget.maxLines);
  return { wrapped, fontSize, lineHeight };
}

export function lyricCardFilename(input: {
  title: string;
  preset: LyricCardPresetId;
}): string {
  const slug = input.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "tablet";
  return `atman-${slug}-${input.preset}.png`;
}

export function lyricCardShareText(input: {
  title: string;
  artist?: string;
  url: string;
}): { title: string; text: string } {
  const who = input.artist ? `${input.title} — ${input.artist}` : input.title;
  return {
    title: `${who} — ${LYRIC_CARD_SITE}`,
    text: `${who} on Atman Music. ${input.url}`,
  };
}

export type ShareCapability = {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
};

/** Files when the UA can share a PNG; otherwise download + copy the track link. */
export function lyricCardShareMode(
  nav: ShareCapability | null | undefined,
  file: File | null,
): "files" | "link" | "download" {
  if (!nav || typeof nav.share !== "function") return file ? "download" : "link";
  if (file && typeof nav.canShare === "function") {
    try {
      if (nav.canShare({ files: [file] })) return "files";
    } catch {
      /* Safari can throw on canShare(files) */
    }
  }
  return "link";
}
