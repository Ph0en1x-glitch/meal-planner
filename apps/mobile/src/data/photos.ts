import { SUPABASE_URL } from "../lib/supabase";

/** Public recipe photo URL (transparent WebP; thumb 320², full 768²), or null for no photo. */
export function photoUrl(photoPath: string | null, size: "thumb" | "full"): string | null {
  if (!photoPath) return null;
  return `${SUPABASE_URL}/storage/v1/object/public/recipe-photos/${size}/${encodeURIComponent(photoPath)}`;
}
