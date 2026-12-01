import { join } from "node:path";
import { readFileSync } from "node:fs";
import { ROOT } from "./supabase.mjs";

export const PHOTOS_DIR = join(ROOT, "content/photos");
export const CACHE_DIR = join(ROOT, ".photos-cache");
export const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
