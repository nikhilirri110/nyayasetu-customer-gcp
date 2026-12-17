import { describe, it, expect, vi, beforeEach } from 'vitest';

const update = vi.fn();

vi.mock('@/lib/pocketbase', () => ({
  default: {
    collection: () => ({ update }),
  },
}));

const {
  validateAvatarFile,
  uploadAvatar,
  removeAvatar,
  MAX_AVATAR_BYTES,
  ACCEPTED_AVATAR_TYPES,
} = await import('@/lib/avatar-upload');

/** A File of an exact byte length and MIME type, without allocating meaningful content. */
function fileOf(name: string, bytes: number, type: string): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

beforeEach(() => {
  update.mockReset();
});

describe('validateAvatarFile', () => {
  it('accepts a normal jpeg', () => {
    expect(validateAvatarFile(fileOf('photo.jpg', 1024, 'image/jpeg'))).toBeNull();
  });

  it('accepts png and webp', () => {
    expect(validateAvatarFile(fileOf('photo.png', 1024, 'image/png'))).toBeNull();
    expect(validateAvatarFile(fileOf('photo.webp', 1024, 'image/webp'))).toBeNull();
  });

  it('accepts a file exactly at the size limit', () => {
    expect(validateAvatarFile(fileOf('exact.jpg', MAX_AVATAR_BYTES, 'image/jpeg'))).toBeNull();
  });

  it('rejects a file over the 5MB limit with a readable reason', () => {
    const reason = validateAvatarFile(fileOf('huge.jpg', MAX_AVATAR_BYTES + 1, 'image/jpeg'));
    expect(reason).toContain('5');
    expect(reason).toMatch(/mb/i);
  });

  it('rejects a disallowed file type', () => {
    const reason = validateAvatarFile(fileOf('doc.pdf', 1024, 'application/pdf'));
    expect(reason).toMatch(/jpg|jpeg|png|webp/i);
  });

  it('exposes the accepted types list used to build the file input accept attribute', () => {
    expect(ACCEPTED_AVATAR_TYPES).toEqual(['image/jpeg', 'image/png', 'image/webp']);
  });
});

describe('uploadAvatar', () => {
  it('sends the file under the avatar FormData key and returns the updated record', async () => {
    let captured: FormData | null = null;
    update.mockImplementation(async (id: string, form: FormData) => {
      captured = form;
      return { id, avatar: 'photo.jpg' };
    });

    const file = fileOf('photo.jpg', 100, 'image/jpeg');
    const result = await uploadAvatar('user123', file);

    expect(update).toHaveBeenCalledWith('user123', expect.any(FormData));
    expect(captured!.get('avatar')).toBeInstanceOf(File);
    expect((captured!.get('avatar') as File).name).toBe('photo.jpg');
    expect(result).toEqual({ id: 'user123', avatar: 'photo.jpg' });
  });

  it('propagates PocketBase errors to the caller', async () => {
    update.mockRejectedValue(new Error('network down'));
    await expect(uploadAvatar('user123', fileOf('a.jpg', 10, 'image/jpeg'))).rejects.toThrow('network down');
  });
});

describe('removeAvatar', () => {
  it('clears the avatar field via a plain object update', async () => {
    update.mockResolvedValue({ id: 'user123', avatar: '' });
    const result = await removeAvatar('user123');
    expect(update).toHaveBeenCalledWith('user123', { avatar: null });
    expect(result).toEqual({ id: 'user123', avatar: '' });
  });

  it('propagates PocketBase errors to the caller', async () => {
    update.mockRejectedValue(new Error('network down'));
    await expect(removeAvatar('user123')).rejects.toThrow('network down');
  });
});
