// Checks everything a visitor sends. The page checks too, but only this counts.
import { randomUUID } from 'node:crypto';
import { unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { isUsPhone, usDigits } from '../shared/phone.mjs';
import { Refusal } from './http.mjs';

export const MAX_PHOTO = 8 * 1024 * 1024;
export const MAX_BODY = MAX_PHOTO + 64 * 1024;

const text = (form, key) => {
  const v = form.get(key);
  // drop control characters except line breaks, and tidy the ends
  return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ').trim() : '';
};

export function contact(form) {
  const name = text(form, 'name').replace(/\s+/g, ' ');
  const phone = text(form, 'phone');
  const errors = {};
  if (!name) errors.name = 'Enter your name.';
  else if (name.length > 80) errors.name = 'Use 80 characters or fewer.';
  if (!isUsPhone(phone)) errors.phone = 'Enter a 10-digit US phone number.';
  if (Object.keys(errors).length) throw new Refusal(422, 'Please check the marked fields.', { errors });
  return { name, phone: `+1${usDigits(phone)}` };
}

export function details(form) {
  const value = text(form, 'details');
  if (value.length > 2000) throw new Refusal(422, 'Please check the marked fields.', { errors: { details: 'Use 2,000 characters or fewer.' } });
  return value;
}

/** Looks at the first bytes; the file name and the type the browser claims are ignored. */
function imageKind(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/**
 * Redraws the photo as a fresh JPEG. That removes location data and anything hidden in the file.
 * Returns the stored file name, or null when no photo was added.
 */
export async function savePhoto(form, uploadDir) {
  const files = form.getAll('photo').filter((f) => typeof f === 'object' && (f.size > 0 || f.name));
  if (!files.length) return null;
  const refuse = (message) => new Refusal(422, 'Please check the photo.', { errors: { photo: message } });
  if (files.length > 1) throw refuse('Add one photo only.');
  if (files[0].size > MAX_PHOTO) throw new Refusal(413, 'Please use a photo under 8 MB.', { errors: { photo: 'Please use a photo under 8 MB.' } });

  const input = Buffer.from(await files[0].arrayBuffer());
  if (!imageKind(input)) throw refuse('Use a JPG, PNG or WebP photo.');
  let output;
  try {
    output = await sharp(input, { limitInputPixels: 60_000_000, failOn: 'error' })
      .rotate()
      .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    throw refuse('This photo is damaged or too large. Try another one.');
  }
  const name = `${randomUUID()}.jpg`;
  await writeFile(join(uploadDir, name), output, { flag: 'wx' });
  return name;
}

export const deletePhoto = (name, uploadDir) => (name ? unlink(join(uploadDir, name)).catch(() => {}) : undefined);
