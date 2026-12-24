import { useEffect, useRef, useState } from "react";
import { Download, Share2, X } from "lucide-react";
import {
  LYRIC_CARD_BRAND,
  LYRIC_CARD_PALETTE as C,
  LYRIC_CARD_PRESETS,
  LYRIC_CARD_PRESET_IDS,
  LYRIC_CARD_SITE,
  fitLyricQuote,
  lyricCardFilename,
  lyricCardLayout,
  lyricCardShareMode,
  lyricCardShareText,
  type LyricCardPresetId,
} from "@/lib/lyric-card";
import { selectedLyricLines, useLyricCard } from "@/lib/lyric-card-store";
import { formatLyricQuote, guestArtistCredit } from "@/lib/lyric-lines";
import { getTrack } from "@/lib/rooms";
import { clipboardShareText, shareTabletUrl } from "@/lib/share";
import { cn } from "@/lib/utils";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("cover"));
    img.src = src;
  });
}

function wrapCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = word;
    if (lines.length >= maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && lines[maxLines - 1]) {
    let last = lines[maxLines - 1]!;
    while (ctx.measureText(`${last}…`).width > maxWidth && last.length > 4) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[maxLines - 1] = last.endsWith("…") ? last : `${last}…`;
  }
  return lines.slice(0, maxLines);
}

async function drawLyricCard(
  canvas: HTMLCanvasElement,
  opts: {
    preset: LyricCardPresetId;
    quoteLines: string[];
    title: string;
    artist?: string;
    coverSrc: string;
  },
) {
  const layout = lyricCardLayout(opts.preset, { hasArtist: Boolean(opts.artist) });
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, layout.width, layout.height);
  const glow = ctx.createRadialGradient(
    layout.width * 0.5,
    layout.height * 0.18,
    20,
    layout.width * 0.5,
    layout.height * 0.2,
    layout.width * 0.7,
  );
  glow.addColorStop(0, C.glow);
  glow.addColorStop(1, "rgba(9,8,14,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, layout.width, layout.height);

  try {
    const cover = await loadImage(opts.coverSrc);
    ctx.save();
    ctx.beginPath();
    ctx.rect(layout.cover.x, layout.cover.y, layout.cover.w, layout.cover.h);
    ctx.clip();
    const scale = Math.max(layout.cover.w / cover.width, layout.cover.h / cover.height);
    const dw = cover.width * scale;
    const dh = cover.height * scale;
    ctx.drawImage(
      cover,
      layout.cover.x + (layout.cover.w - dw) / 2,
      layout.cover.y + (layout.cover.h - dh) / 2,
      dw,
      dh,
    );
    ctx.restore();
  } catch {
    ctx.fillStyle = C.elevated;
    ctx.fillRect(layout.cover.x, layout.cover.y, layout.cover.w, layout.cover.h);
  }
  ctx.strokeStyle = C.accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(layout.cover.x + 1.5, layout.cover.y + 1.5, layout.cover.w - 3, layout.cover.h - 3);

  ctx.fillStyle = C.accent;
  ctx.fillRect(layout.accentBar.x, layout.accentBar.y, layout.accentBar.w, layout.accentBar.h);

  const fitted = fitLyricQuote(opts.quoteLines, layout);
  ctx.fillStyle = C.fg;
  ctx.font = `700 ${fitted.fontSize}px Syne, ui-sans-serif, system-ui, sans-serif`;
  ctx.textBaseline = "top";
  const maxLines = Math.max(1, Math.floor(layout.quote.h / fitted.lineHeight));
  const wrapped = fitted.wrapped.flatMap((line) =>
    wrapCanvas(ctx, line, layout.quote.w, maxLines),
  );
  wrapped.slice(0, maxLines).forEach((line, i) => {
    ctx.fillText(line, layout.quote.x, layout.quote.y + i * fitted.lineHeight, layout.quote.w);
  });

  ctx.fillStyle = C.fg;
  ctx.font = `600 ${layout.titleFontSize}px Outfit, ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(opts.title, layout.title.x, layout.title.y, layout.title.w);
  if (opts.artist && layout.artist) {
    ctx.fillStyle = C.accent;
    ctx.font = `500 ${layout.artistFontSize}px Outfit, ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(opts.artist, layout.artist.x, layout.artist.y, layout.artist.w);
  }

  try {
    const mark = await loadImage("/brand/mark-192.png");
    const markSize = Math.round(layout.brand.h * 1.15);
    ctx.drawImage(mark, layout.brand.x, layout.brand.y - 2, markSize, markSize);
    ctx.fillStyle = C.muted;
    ctx.font = `500 ${layout.brandFontSize}px Outfit, ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(
      `${LYRIC_CARD_SITE}  ·  ${LYRIC_CARD_BRAND}`,
      layout.brand.x + markSize + 12,
      layout.brand.y + 4,
      layout.brand.w - markSize - 12,
    );
  } catch {
    ctx.fillStyle = C.accent;
    ctx.font = `500 ${layout.brandFontSize}px Outfit, ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(LYRIC_CARD_BRAND, layout.brand.x, layout.brand.y, layout.brand.w);
  }
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("png"));
    }, "image/png");
  });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const field = document.createElement("textarea");
      field.value = text;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      const ok = document.execCommand("copy");
      field.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function LyricCardSheet() {
  const trackId = useLyricCard((s) => s.trackId);
  const selected = useLyricCard((s) => s.selected);
  const preset = useLyricCard((s) => s.preset);
  const open = useLyricCard((s) => s.open);
  const close = useLyricCard((s) => s.close);
  const setPreset = useLyricCard((s) => s.setPreset);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const track = trackId ? getTrack(trackId) : undefined;
  const lines = selectedLyricLines(trackId, selected);
  const quote = formatLyricQuote(lines);
  const artist = track ? guestArtistCredit(track) : undefined;

  useEffect(() => {
    if (!open || !track || !quote || !canvasRef.current) return;
    const canvas = canvasRef.current;
    let cancelled = false;
    setBusy(true);
    void drawLyricCard(canvas, {
      preset,
      quoteLines: quote.split("\n"),
      title: track.title,
      artist,
      coverSrc: track.image,
    }).finally(() => {
      if (!cancelled) setBusy(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, track, quote, preset, artist]);

  if (!open || !track) return null;

  const filename = lyricCardFilename({ title: track.title, preset });
  const shareUrl =
    typeof window !== "undefined"
      ? shareTabletUrl(track.slug, window.location.origin)
      : shareTabletUrl(track.slug);
  const share = lyricCardShareText({ title: track.title, artist, url: shareUrl });

  async function onDownload() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = await canvasToBlob(canvas);
    downloadBlob(blob, filename);
  }

  async function onShare() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = await canvasToBlob(canvas);
    const file = new File([blob], filename, { type: "image/png" });
    const mode = lyricCardShareMode(navigator, file);
    if (mode === "files") {
      try {
        await navigator.share({ files: [file], title: share.title, text: share.text, url: shareUrl });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    downloadBlob(blob, filename);
    const ok = await copyText(clipboardShareText({ title: share.title, text: share.text, url: shareUrl }));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  }

  return (
    <div className="fixed inset-0 z-[60]">
      <button type="button" aria-label="Close lyric card" onClick={close} className="absolute inset-0 bg-bg/80" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lyric-card-title"
        className="absolute inset-x-0 bottom-0 max-h-[92vh] overflow-y-auto border-t border-border bg-surface px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-5 sm:px-8"
      >
        <div className="mx-auto max-w-xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs tracking-[0.28em] text-accent uppercase">Lyric card</p>
              <h2 id="lyric-card-title" className="mt-2 font-display text-2xl text-fg">
                {track.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="flex size-11 shrink-0 items-center justify-center text-muted hover:text-fg"
            >
              <X className="size-5" />
            </button>
          </div>

          <div className="mt-6 flex flex-wrap gap-2">
            {LYRIC_CARD_PRESET_IDS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={preset === id}
                onClick={() => setPreset(id)}
                className={cn(
                  "inline-flex h-10 items-center px-3 text-[0.65rem] font-medium tracking-[0.18em] uppercase",
                  preset === id ? "bg-accent text-bg" : "bg-elevated text-fg",
                )}
              >
                {LYRIC_CARD_PRESETS[id].label}
              </button>
            ))}
          </div>

          <div className="mt-6 overflow-hidden border border-border bg-bg">
            <canvas
              ref={canvasRef}
              className="mx-auto block h-auto max-h-[52vh] w-full object-contain"
              style={{ aspectRatio: `${LYRIC_CARD_PRESETS[preset].width} / ${LYRIC_CARD_PRESETS[preset].height}` }}
            />
          </div>

          <div className="mt-6 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void onDownload()}
              disabled={busy}
              className="inline-flex h-12 items-center gap-2 bg-accent px-6 text-xs font-medium tracking-[0.2em] text-bg uppercase disabled:opacity-60"
            >
              <Download className="size-3.5" />
              Download PNG
            </button>
            <button
              type="button"
              onClick={() => void onShare()}
              disabled={busy}
              className="inline-flex h-12 items-center gap-2 bg-elevated px-6 text-xs font-medium tracking-[0.2em] text-fg uppercase disabled:opacity-60"
            >
              <Share2 className="size-3.5" />
              {copied ? "Copied link" : "Share"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
