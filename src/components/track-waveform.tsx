import { useEffect, useRef, type PointerEvent } from "react";
import { getNativeElement } from "@/lib/native-audio";
import { usePlayer } from "@/lib/player-store";
import { waveformUrlFor } from "@/lib/sc-widget";
import { cn } from "@/lib/utils";
import {
  barsForWidth,
  formatClock,
  loadTrackWaveform,
  seekRatioFromClientX,
  useWaveform,
} from "@/lib/waveform";

const ACCENT = "#d6e24a";
const DIM = "rgba(244, 239, 228, 0.28)";
const BAR_GAP = 1;

type Variant = "dock" | "hero" | "tile";

function liveHead(backend: string, elapsed: number, duration: number) {
  if (backend === "native") {
    const a = getNativeElement();
    if (a && Number.isFinite(a.currentTime)) {
      const dur =
        Number.isFinite(a.duration) && a.duration > 0 ? a.duration : duration;
      return { elapsed: a.currentTime, duration: dur };
    }
  }
  return { elapsed, duration };
}

function drawWave(
  canvas: HTMLCanvasElement,
  samples: Float32Array | null,
  progress: number,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || 1;
  const cssH = canvas.clientHeight || 1;
  const w = Math.round(cssW * dpr);
  const h = Math.round(cssH * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx.clearRect(0, 0, w, h);
  const playX = Math.min(1, Math.max(0, progress)) * w;
  const mid = h / 2;
  const barW = Math.max(1 * dpr, 2 * dpr);
  const gap = BAR_GAP * dpr;
  const count = Math.max(1, Math.floor(w / (barW + gap)));
  const bars = samples && samples.length ? barsForWidth(samples, count) : null;
  const minAmp = 1.5 * dpr;
  const maxAmp = mid * 0.92;

  const paint = (from: number, to: number, color: string) => {
    ctx.fillStyle = color;
    if (bars) {
      for (let i = 0; i < count; i++) {
        const x0 = i * (barW + gap);
        const x1 = x0 + barW;
        if (x1 <= from || x0 >= to) continue;
        const left = Math.max(x0, from);
        const right = Math.min(x1, to);
        const amp = Math.max(minAmp, (bars[i] ?? 0) * maxAmp);
        ctx.fillRect(left, mid - amp, Math.max(dpr, right - left), amp * 2);
      }
    } else {
      const y = mid - Math.max(minAmp, maxAmp * 0.12);
      ctx.fillRect(from, y, Math.max(0, to - from), Math.max(minAmp, maxAmp * 0.24));
    }
  };

  paint(0, w, DIM);
  if (playX > 0) paint(0, playX, ACCENT);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(Math.max(0, playX - dpr), 0, Math.max(dpr, 2 * dpr), h);
}

export function TrackWaveform({
  slug,
  soundId,
  variant = "dock",
  className,
}: {
  slug: string;
  soundId?: string;
  variant?: Variant;
  className?: string;
}) {
  const wave = useWaveform(slug, soundId);
  const playing = usePlayer((s) => s.playing);
  const currentId = usePlayer((s) => s.currentId);
  const backend = usePlayer((s) => s.backend);
  const seek = usePlayer((s) => s.seek);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const elapsedRef = useRef<HTMLSpanElement>(null);
  const totalRef = useRef<HTMLSpanElement>(null);
  const waveRef = useRef(wave);
  waveRef.current = wave;
  const dragging = useRef(false);
  const paintRef = useRef(() => {});

  useEffect(() => {
    void loadTrackWaveform({ slug, soundId }, waveformUrlFor(soundId));
  }, [slug, soundId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;
    let running = true;

    const paint = () => {
      const state = usePlayer.getState();
      const head = liveHead(state.backend, state.elapsed, state.duration);
      const progress = head.duration > 0 ? head.elapsed / head.duration : 0;
      drawWave(canvas, waveRef.current, progress);
      if (elapsedRef.current) elapsedRef.current.textContent = formatClock(head.elapsed);
      if (totalRef.current) totalRef.current.textContent = formatClock(head.duration);
    };
    paintRef.current = paint;

    const tick = () => {
      if (!running) return;
      paint();
      if (playing && !document.hidden) raf = requestAnimationFrame(tick);
    };

    paint();
    if (playing) raf = requestAnimationFrame(tick);
    const ro = new ResizeObserver(() => paint());
    ro.observe(canvas);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [playing, slug, currentId, backend, wave]);

  function ratioFrom(e: Pick<PointerEvent, "clientX">) {
    const canvas = canvasRef.current;
    if (!canvas) return 0;
    const rect = canvas.getBoundingClientRect();
    return seekRatioFromClientX(e.clientX, rect);
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    seek(ratioFrom(e));
    paintRef.current();
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    e.preventDefault();
    seek(ratioFrom(e));
    paintRef.current();
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    dragging.current = false;
    e.stopPropagation();
    seek(ratioFrom(e));
    paintRef.current();
  }

  const compact = variant === "tile";

  return (
    <div
      className={cn("select-none", className)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        dragging.current = false;
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        role="slider"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={100}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            const { elapsed, duration } = usePlayer.getState();
            if (duration > 0) seek(Math.max(0, elapsed / duration - 0.05));
            paintRef.current();
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            const { elapsed, duration } = usePlayer.getState();
            if (duration > 0) seek(Math.min(1, elapsed / duration + 0.05));
            paintRef.current();
          }
        }}
        className={cn(
          "relative w-full touch-none outline-none",
          variant === "dock" && "h-12 sm:h-11",
          variant === "hero" && "h-14 phone-short:h-10",
          compact && "h-9 sm:h-10",
        )}
      >
        <canvas ref={canvasRef} className="block size-full" />
      </div>
      <div
        className={cn(
          "flex items-center justify-between font-medium tracking-[0.16em] text-subtle uppercase",
          compact ? "mt-0.5 text-[0.55rem]" : "mt-1 text-[0.65rem] sm:text-[0.7rem]",
        )}
      >
        <span ref={elapsedRef}>0:00</span>
        <span ref={totalRef}>0:00</span>
      </div>
    </div>
  );
}
