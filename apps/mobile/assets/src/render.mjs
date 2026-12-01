// Renders the app icons and splash from plate.svg with sharp (repo root dependency):
//   node apps/mobile/assets/src/render.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const out = (name) => join(here, "..", name);
const OLIVE = "#4E7A26";
const plate = readFileSync(join(here, "plate.svg"), "utf8");
const inner = plate.slice(plate.indexOf("<defs>"), plate.lastIndexOf("</svg>"));

/** The plate scaled by `scale` around the centre, on an optional background. */
function svg({ scale = 1, background = null, circle = null, mono = false }) {
  const t = `translate(512 512) scale(${scale}) translate(-512 -512)`;
  const bg = background ? `<rect width="1024" height="1024" fill="${background}"/>` : "";
  const disc = circle ? `<circle cx="512" cy="512" r="${circle.r}" fill="${circle.fill}"/>` : "";
  const body = mono
    ? // Monochrome (Android themed icons use alpha only): the plate with the rim and a basil sprig cut out.
      `<mask id="m"><circle cx="512" cy="512" r="330" fill="#fff"/><circle cx="512" cy="512" r="292" fill="none" stroke="#000" stroke-width="16"/>
       <g transform="translate(512 520) scale(2.2) rotate(-20)"><ellipse cx="-30" cy="0" rx="44" ry="20" transform="rotate(-24 -30 0)" fill="#000"/>
       <ellipse cx="30" cy="-4" rx="44" ry="20" transform="rotate(20 30 -4)" fill="#000"/></g></mask>
       <rect width="1024" height="1024" fill="#fff" mask="url(#m)"/>`
    : inner;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${bg}${disc}<g transform="${t}">${body}</g></svg>`,
  );
}

const png = (buf, size, file, { opaque = false } = {}) => {
  const img = sharp(buf).resize(size, size);
  return (opaque ? img.flatten({ background: OLIVE }).removeAlpha() : img).png().toFile(out(file));
};

// iOS / store icon: full bleed olive, no transparency.
await png(svg({ scale: 1.15, background: OLIVE }), 1024, "icon.png", { opaque: true });
// Android adaptive foreground: transparent. The safe zone is a 66 dp circle on the 108 dp canvas
// (61%, ⌀ ≈ 626 px of 1024); the plate (⌀ ≈ 607 px) fits inside, only its soft shadow reaches past it.
await png(svg({ scale: 0.92 }), 1024, "android-icon-foreground.png");
await png(svg({ scale: 0.92, mono: true }), 1024, "android-icon-monochrome.png");
// Splash (white background in app.config): the olive disc with the plate.
await png(svg({ scale: 1.15, circle: { r: 510, fill: OLIVE } }), 1024, "splash-icon.png");
// Web favicon.
await png(svg({ scale: 1.25, background: OLIVE }), 64, "favicon.png");
console.log("rendered icon.png, android-icon-foreground.png, android-icon-monochrome.png, splash-icon.png, favicon.png");
