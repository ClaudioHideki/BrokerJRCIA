import { describe, expect, it } from 'vitest';
import { validateMedia, validateQrMedia } from '../src/media.js';

const ceiling = 20 * 1024 * 1024;
const file = (size: number, kind: 'image' | 'document' = 'document') => ({
  bytes: new Uint8Array(size),
  mimeType: kind === 'image' ? 'image/png' : 'application/pdf',
  fileName: kind === 'image' ? 'fixture.png' : 'fixture.pdf',
  kind,
});

describe('QR media transport', () => {
  it('accepts 20 MiB and rejects the first byte beyond it', () => {
    expect(() => validateQrMedia(file(ceiling))).not.toThrow();
    expect(() => validateQrMedia(file(ceiling + 1))).toThrow('MEDIA_SIZE_LIMIT');
  });

  it('keeps the Meta document and image ceilings', () => {
    expect(() => validateMedia(file(16 * 1024 * 1024))).not.toThrow();
    expect(() => validateMedia(file(16 * 1024 * 1024 + 1))).toThrow('MEDIA_SIZE_LIMIT');
    expect(() => validateMedia(file(5 * 1024 * 1024 + 1, 'image'))).toThrow('MEDIA_SIZE_LIMIT');
    expect(() => validateQrMedia(file(5 * 1024 * 1024 + 1, 'image'))).not.toThrow();
  });
});
