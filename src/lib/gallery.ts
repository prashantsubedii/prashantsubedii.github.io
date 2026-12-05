// Lists user photos in public/assets/images for the Gallery page (build time).
// Skips the site's icons, favicons and logo so only real photos appear.
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve('public/assets/images');
const ALLOWED = /\.(jpe?g|png|webp|gif|avif)$/i;
const EXCLUDE = /(favicon|apple-touch-icon|^logo|^site|og-|icon-)/i;

export interface GalleryImage { src: string; name: string; }

export function getGalleryImages(): GalleryImage[] {
  try {
    return fs.readdirSync(DIR)
      .filter((f) => ALLOWED.test(f) && !EXCLUDE.test(f))
      .sort((a, b) => a.localeCompare(b))
      .map((f) => ({
        src: `/assets/images/${f}`,
        name: f.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
      }));
  } catch {
    return [];
  }
}
