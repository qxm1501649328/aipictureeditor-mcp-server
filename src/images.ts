import { constants } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';

const limit = 10 * 1024 * 1024;
const inputs = z
  .object({
    image_paths: z.array(z.string().min(1)).default([]),
    image_urls: z.array(z.string().min(1)).default([]),
  })
  .passthrough();
const https = z.url({ protocol: /^https$/ });
export function isLocalPath(value: string) {
  return (
    /^file:/i.test(value) ||
    /^[a-z]:[\\/]/i.test(value) ||
    !/^[a-z][a-z0-9+.-]*:/i.test(value)
  );
}
async function localImage(value: string) {
  const path = /^file:/i.test(value)
    ? fileURLToPath(value)
    : value.startsWith('~/')
      ? join(homedir(), value.slice(2))
      : value;
  if (/^[\\/]{2}/.test(path))
    throw new Error('Network paths are not supported.');
  if (!(await stat(path)).isFile())
    throw new Error('Select a regular image file.');
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || !info.size || info.size > limit)
      throw new Error('Choose a nonempty image up to 10 MB.');
    const bytes = new Uint8Array(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        offset,
        bytes.length - offset,
        null
      );
      if (!bytesRead) throw new Error('The image changed while reading it.');
      offset += bytesRead;
    }
    const type = await fileTypeFromBuffer(bytes);
    if (
      !type ||
      ![
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/gif',
        'image/heic',
        'image/heif',
      ].includes(type.mime)
    )
      throw new Error(
        'Unsupported image. Use JPEG, PNG, WebP, GIF, HEIC or HEIF.'
      );
    return new File([bytes], basename(path), { type: type.mime });
  } finally {
    await file.close();
  }
}
export async function prepareEdit(args: unknown, endpoint: URL, key: string) {
  const { image_paths, image_urls, ...rest } = inputs.parse(args);
  const values = [...image_urls, ...image_paths];
  if (
    !values.length ||
    values.length > 16 ||
    image_paths.some((path) => !isLocalPath(path))
  )
    throw new Error('Provide 1–16 local images or HTTPS URLs.');
  const urls: string[] = [];
  for (const value of values) {
    if (!isLocalPath(value)) {
      urls.push(https.parse(value));
      continue;
    }
    const data = new FormData();
    data.set('file', await localImage(value));
    const response = await fetch(new URL('/api/mcp/upload', endpoint), {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      redirect: 'error',
      body: data,
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok)
      throw new Error(
        `Image upload failed (HTTP ${response.status}). Check your key, access and image format.`
      );
    urls.push(z.object({ url: https }).parse(await response.json()).url);
  }
  return { ...rest, image_urls: urls };
}
