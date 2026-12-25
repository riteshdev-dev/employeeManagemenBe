import fs from 'fs';
import path from 'path';
import type { Response } from 'express';
import { PHOTOS_DIR } from '../middleware/upload.js';

const ALLOWED_EXT_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp'
};

// Strict filename allowlist: letters, digits, dot, underscore, hyphen, ending with an allowed image extension.
const SAFE_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(jpe?g|png|webp)$/i;

/**
 * Extract a validated basename from a stored photo path (e.g. "/uploads/photos/photo_123.png").
 * Rejects path traversal, null bytes, separators, and non-image extensions.
 */
export function extractSafePhotoFilename(storedPath: unknown): string | null {
  if (typeof storedPath !== 'string') return null;
  const trimmed = storedPath.trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('..') || trimmed.includes('\\')) {
    return null;
  }

  // Only allow bare filenames or paths starting with /uploads/photos/
  let candidate = trimmed;
  if (candidate.startsWith('/uploads/photos/')) {
    candidate = candidate.slice('/uploads/photos/'.length);
  } else if (candidate.includes('/')) {
    return null;
  }

  if (!SAFE_FILENAME_RE.test(candidate)) return null;
  if (path.basename(candidate) !== candidate) return null;
  return candidate;
}

/**
 * Resolve a safe absolute file path inside PHOTOS_DIR, verifying realpath containment
 * to defend against path traversal and symlink escapes.
 */
export function resolveSafePhotoPath(storedPath: unknown): { filePath: string; contentType: string } | null {
  const filename = extractSafePhotoFilename(storedPath);
  if (!filename) return null;

  const ext = path.extname(filename).toLowerCase();
  const contentType = ALLOWED_EXT_MIME[ext];
  if (!contentType) return null;

  const rootResolved = path.resolve(PHOTOS_DIR);
  const candidateResolved = path.resolve(rootResolved, filename);

  // Lexical containment check before touching disk
  const rel = path.relative(rootResolved, candidateResolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.includes(path.sep)) {
    return null;
  }

  if (!fs.existsSync(candidateResolved)) return null;

  // Realpath containment check to prevent symlink escape
  const realRoot = fs.realpathSync(rootResolved);
  const realFile = fs.realpathSync(candidateResolved);
  const realRel = path.relative(realRoot, realFile);
  if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel) || realRel.includes(path.sep)) {
    return null;
  }

  const stat = fs.statSync(realFile);
  if (!stat.isFile()) return null;

  return { filePath: realFile, contentType };
}

/**
 * Stream a validated private photo file with strict security and no-cache headers.
 */
export function sendSafePhoto(res: Response, storedPath: unknown): boolean {
  const resolved = resolveSafePhotoPath(storedPath);
  if (!resolved) return false;

  res.setHeader('Content-Type', resolved.contentType);
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  res.sendFile(resolved.filePath);
  return true;
}
