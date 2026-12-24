import { registerExtraTracks, type Track } from "@/lib/rooms";

/** Hydrate approved guest tablets into the live catalogue (does not mutate TRACKS). */
export function GuestCatalogSync({ guests }: { guests: Track[] }) {
  registerExtraTracks(guests);
  return null;
}
