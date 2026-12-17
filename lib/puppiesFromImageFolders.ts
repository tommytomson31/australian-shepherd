/**
 * Reads puppy data from public/images folder structure.
 * Each subfolder = one puppy. Folder name = "Name Gender Age Price" (e.g. "Kate Female 9 weeks 1000").
 * If a file is named "main" (main.jpg, main.png, etc.) it is used as the profile photo; otherwise the first image is used.
 * These images live in the repo (public/images) so they are never lost.
 */

import fs from 'fs';
import path from 'path';

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm']);
const SKIP_FOLDERS = new Set(['parents and past litters']);
const PUPPY_STATUS_OVERRIDES: Record<string, 'available' | 'reserved' | 'sold'> = {
  kate: 'available',
};

export interface PuppyFromFolder {
  _id: string;
  name: string;
  gender: string;
  age: string;
  price: number;
  status: 'available' | 'reserved' | 'sold';
  mainImage: string;
  images: string[];
}

function isImageFile(filename: string): boolean {
  const ext = path.extname(filename).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext);
}

function isVideoFile(filename: string): boolean {
  const ext = path.extname(filename).toLowerCase();
  return VIDEO_EXTENSIONS.has(ext);
}

/** Parse reserved/sold folder: "Reserved", "Reserved 1", "Sold", "Sold - Name", etc. */
function parseReservedOrSoldFolder(folderName: string): { name: string; status: 'reserved' | 'sold' } | null {
  const lower = folderName.trim().toLowerCase();
  if (lower.startsWith('sold')) {
    return { name: folderName.trim() || 'Sold', status: 'sold' };
  }
  if (lower.startsWith('reserved')) {
    return { name: folderName.trim() || 'Reserved', status: 'reserved' };
  }
  return null;
}

/** Parse folder name like "Kate Female 9 weeks 1000" or "Jake male 9 weeks 800" */
function parseFolderName(folderName: string): { name: string; gender: string; age: string; price: number } | null {
  const parts = folderName.trim().split(/\s+/);
  if (parts.length < 4) return null;
  const price = parseInt(parts[parts.length - 1], 10);
  if (isNaN(price) || price <= 0) return null;
  const genderIdx = parts.findIndex((p) => /^male|female$/i.test(p));
  if (genderIdx === -1) return null;
  const name = parts[0];
  const gender = parts[genderIdx].toLowerCase();
  const age = parts
    .slice(genderIdx + 1, parts.length - 1)
    .join(' ')
    .trim();
  if (!age) return null;
  return { name, gender, age, price };
}

/** Try multiple possible roots so we find public/images in dev and production (e.g. Vercel). */
function getImagesDir(): string | null {
  const candidates = [
    path.join(process.cwd(), 'public', 'images'),
    path.join(process.cwd(), '..', 'public', 'images'),
  ];
  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) return dir;
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Get all puppies from public/images subfolders.
 * Returns [] if the images directory doesn't exist or can't be read (e.g. in edge runtime).
 */
export function getPuppiesFromImageFolders(): PuppyFromFolder[] {
  try {
    const imagesDir = getImagesDir();
    if (!imagesDir) return [];
    const entries = fs.readdirSync(imagesDir, { withFileTypes: true });
    const puppies: PuppyFromFolder[] = [];

    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const folderName = ent.name;
      if (SKIP_FOLDERS.has(folderName.toLowerCase())) continue;

      const folderPath = path.join(imagesDir, folderName);
      const allFiles = fs.readdirSync(folderPath).filter((f) => {
        const full = path.join(folderPath, f);
        return fs.statSync(full).isFile();
      });
      const imageFiles = allFiles.filter(isImageFile);
      const videoFiles = allFiles.filter(isVideoFile).sort();

      if (imageFiles.length === 0) continue;

      const basePath = '/images/' + folderName;
      const imageUrls = imageFiles.map((f) => `${basePath}/${f}`);
      const videoUrls = videoFiles.map((f) => `${basePath}/${f}`);
      const mainFile = imageFiles.find((f) => path.basename(f, path.extname(f)).toLowerCase() === 'main');
      const mainImage = mainFile ? `${basePath}/${mainFile}` : imageUrls[0];
      const allSlideUrls = [...imageUrls, ...videoUrls];

      const reservedOrSold = parseReservedOrSoldFolder(folderName);
      if (reservedOrSold) {
        puppies.push({
          _id: 'folder-' + folderName.replace(/\s+/g, '-').toLowerCase(),
          name: reservedOrSold.name,
          gender: 'female',
          age: '—',
          price: 0,
          status: reservedOrSold.status,
          mainImage,
          images: allSlideUrls,
        });
        continue;
      }

      const parsed = parseFolderName(folderName);
      if (!parsed) continue;

      puppies.push({
        _id: 'folder-' + folderName.replace(/\s+/g, '-').toLowerCase(),
        name: parsed.name,
        gender: parsed.gender,
        age: parsed.age,
        price: parsed.price,
        status: PUPPY_STATUS_OVERRIDES[parsed.name.toLowerCase()] || 'available',
        mainImage,
        images: allSlideUrls,
      });
    }

    return puppies.sort((a, b) => {
      const order = { available: 0, reserved: 1, sold: 2 };
      if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
      return a.name.localeCompare(b.name);
    });
  } catch {
    return [];
  }
}
