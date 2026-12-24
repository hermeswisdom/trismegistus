/**
 * Local-dev media paths for guest submissions. Production uses private Blob
 * under the same pathname (submissions/<uuid>.…). Never masters/ or streams/.
 */
import path from "node:path";
import { validateSubmissionBlobPathname } from "./submissions.ts";

export const LOCAL_MEDIA_ROOT = ".data";

export function resolveLocalMediaPath(
  pathname: string,
  root = LOCAL_MEDIA_ROOT,
): string | null {
  const check = validateSubmissionBlobPathname(pathname);
  if (!check.ok) return null;
  const base = path.resolve(root, "submissions");
  const resolved = path.resolve(root, pathname);
  const prefix = base.endsWith(path.sep) ? base : base + path.sep;
  if (resolved !== base && !resolved.startsWith(prefix)) return null;
  return resolved;
}

export function contentTypeForPathname(pathname: string): string {
  if (pathname.endsWith(".wav")) return "audio/wav";
  if (pathname.endsWith(".mp3")) return "audio/mpeg";
  if (pathname.endsWith(".png")) return "image/png";
  if (pathname.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

export function submissionFilePaths(row: {
  audioPathname: string;
  coverPathname: string | null;
}): string[] {
  return [row.audioPathname, row.coverPathname].filter((p): p is string => Boolean(p));
}
