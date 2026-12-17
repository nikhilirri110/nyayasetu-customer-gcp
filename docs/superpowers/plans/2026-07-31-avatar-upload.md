# Profile Picture Upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user change or remove their profile picture from Settings > General, writing to the existing (already-read-everywhere) `avatar` file field on the PocketBase `users` collection.

**Architecture:** A small standalone helper module (`lib/avatar-upload.ts`) owns validation + PocketBase upload/remove calls, following the exact shape of the existing `lib/chat-attachment-upload.ts`. The Settings page (`components/settings-page.tsx`) gets a new interactive avatar control — hover overlay + dropdown menu ("Change photo" / "Remove photo") over the existing read-only `Avatar` in the General tab — that calls the helper and refreshes user state via the existing `refreshUser()` from `useUser()`.

**Tech Stack:** Next.js (App Router) client component, PocketBase JS SDK (`pb.collection('users').update()`), shadcn/ui (`Avatar`, `DropdownMenu`), `lucide-react` icons, `sonner` toasts, Vitest for the helper module's unit tests.

## Global Constraints

- Max file size: 5MB (`5 * 1024 * 1024` bytes), copied verbatim from the spec's Validation section.
- Accepted MIME types: `image/jpeg`, `image/png`, `image/webp` only.
- No cropping/resizing UI — image uploads as-is (spec Non-goals).
- No staged/pending state tied to the profile Save button — avatar change/remove is independent and immediate (spec Non-goals, UI section).
- No PocketBase schema changes and no file-token plumbing — `users.avatar` is already a public (non-protected) field (spec Non-goals).

---

### Task 1: Avatar upload/validate/remove helper module

**Files:**
- Create: `lib/avatar-upload.ts`
- Test: `__tests__/avatar-upload.test.ts`

**Interfaces:**
- Consumes: `pb` default export from `@/lib/pocketbase` (`pb.collection('users').update(id, data)`).
- Produces (used by Task 2):
  - `MAX_AVATAR_BYTES: number` (= `5 * 1024 * 1024`)
  - `ACCEPTED_AVATAR_TYPES: readonly string[]` (= `['image/jpeg', 'image/png', 'image/webp']`)
  - `validateAvatarFile(file: File): string | null` — returns an error message, or `null` if the file is valid.
  - `uploadAvatar(userId: string, file: File): Promise<Record<string, unknown>>` — returns the updated PocketBase user record.
  - `removeAvatar(userId: string): Promise<Record<string, unknown>>` — returns the updated PocketBase user record.

- [ ] **Step 1: Write the failing tests**

Create `__tests__/avatar-upload.test.ts`:

```typescript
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run __tests__/avatar-upload.test.ts`
Expected: FAIL — `Cannot find module '@/lib/avatar-upload'` (the module doesn't exist yet).

- [ ] **Step 3: Write the implementation**

Create `lib/avatar-upload.ts`:

```typescript
// Profile picture upload/remove — writes to the `avatar` file field on the
// PocketBase `users` collection. That field is not `protected`, so unlike
// vault documents (see lib/pb-files.ts) no file-token plumbing is needed to
// read it back; this module only covers the write side.

import pb from "@/lib/pocketbase"

/** Matches the `documents.file` ceiling used elsewhere in the app (see
 * lib/chat-attachment-upload.ts) scaled down — an avatar has no reason to
 * approach that limit, so we cap it much lower. */
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024

export const ACCEPTED_AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const

/**
 * Reject files the upload would fail on anyway, so the user gets a specific
 * message instead of a generic PocketBase error. Returns an error message,
 * or null if the file is valid.
 */
export function validateAvatarFile(file: File): string | null {
  if (!ACCEPTED_AVATAR_TYPES.includes(file.type as (typeof ACCEPTED_AVATAR_TYPES)[number])) {
    return "Please choose a JPG, PNG, or WebP image."
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return "Image must be 5MB or smaller."
  }
  return null
}

export async function uploadAvatar(userId: string, file: File): Promise<Record<string, unknown>> {
  const formData = new FormData()
  formData.append("avatar", file)
  return pb.collection("users").update(userId, formData)
}

export async function removeAvatar(userId: string): Promise<Record<string, unknown>> {
  return pb.collection("users").update(userId, { avatar: null })
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run __tests__/avatar-upload.test.ts`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit**

```bash
git add lib/avatar-upload.ts __tests__/avatar-upload.test.ts
git commit -m "feat(settings): add avatar upload/validate/remove helper"
```

---

### Task 2: Interactive avatar control in Settings > General

**Files:**
- Modify: `components/settings-page.tsx:1-51` (imports)
- Modify: `components/settings-page.tsx:432-457` (component state)
- Modify: `components/settings-page.tsx:786-798` (General tab avatar block)

**Interfaces:**
- Consumes from Task 1 (`@/lib/avatar-upload`): `validateAvatarFile(file: File): string | null`, `uploadAvatar(userId: string, file: File): Promise<Record<string, unknown>>`, `removeAvatar(userId: string): Promise<Record<string, unknown>>`, `ACCEPTED_AVATAR_TYPES: readonly string[]`.
- Consumes existing: `useUser()` → `{ user, refreshUser }` (`components/user-context.tsx:28,53-59`); `toast` from `sonner`; `Avatar`/`AvatarImage`/`AvatarFallback` from `@/components/ui/avatar`; `DropdownMenu`/`DropdownMenuTrigger`/`DropdownMenuContent`/`DropdownMenuItem` from `@/components/ui/dropdown-menu` (already used with this exact API in `components/nav-user.tsx:20-28,82-99`).
- Produces: no new exports — this is a leaf UI change inside `SettingsPage`.

This task has no automated test — the repo has no React component test harness (no `@testing-library/react`), and the design doc's Testing section calls for manual browser verification for this tab. Verification here is `tsc`/lint (catches type errors) plus a manual check against the acceptance criteria below.

- [ ] **Step 1: Add imports**

In `components/settings-page.tsx`, add `Camera` and `Trash2` to the existing `lucide-react` import block (`:7-26`), so it reads:

```typescript
import {
  Bell,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  CircleDollarSign,
  CreditCard,
  Laptop,
  LogOut,
  Moon,
  Plug,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Trash2,
  UserRound,
  X,
} from "lucide-react"
```

Add a `DropdownMenu` import (new, this file doesn't currently import it) right after the `Badge` import (`:29`):

```typescript
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
```

Add the Task 1 helper import after the `ConnectorsPanel` import (`:51`):

```typescript
import { ACCEPTED_AVATAR_TYPES, removeAvatar, uploadAvatar, validateAvatarFile } from "@/lib/avatar-upload"
```

- [ ] **Step 2: Add component state and a file input ref**

In `SettingsPage()`, right after the existing `savingProfile` state line (`components/settings-page.tsx:441`), add:

```typescript
  const [avatarUploading, setAvatarUploading] = React.useState(false)
  const [avatarPreview, setAvatarPreview] = React.useState<string | null>(null)
  const avatarFileInputRef = React.useRef<HTMLInputElement>(null)
```

- [ ] **Step 3: Add the change/remove handlers**

Right after the existing `saveProfile` function (`components/settings-page.tsx:604-633`), add:

```typescript
  const handleAvatarFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file || !user) return

    const validationError = validateAvatarFile(file)
    if (validationError) {
      toast.error(validationError)
      return
    }

    const objectUrl = URL.createObjectURL(file)
    setAvatarPreview(objectUrl)
    setAvatarUploading(true)
    try {
      const updated = await uploadAvatar(user.id, file)
      if (pb.authStore.record) Object.assign(pb.authStore.record, updated)
      await refreshUser()
      toast.success("Profile photo updated")
    } catch (error: any) {
      toast.error(error?.message || "Could not update profile photo")
    } finally {
      URL.revokeObjectURL(objectUrl)
      setAvatarPreview(null)
      setAvatarUploading(false)
    }
  }

  const handleRemoveAvatar = async () => {
    if (!user) return
    setAvatarUploading(true)
    try {
      const updated = await removeAvatar(user.id)
      if (pb.authStore.record) Object.assign(pb.authStore.record, updated)
      await refreshUser()
      toast.success("Profile photo removed")
    } catch (error: any) {
      toast.error(error?.message || "Could not remove profile photo")
    } finally {
      setAvatarUploading(false)
    }
  }
```

- [ ] **Step 4: Replace the read-only avatar block with the interactive control**

Replace the block at `components/settings-page.tsx:789-798`:

```tsx
                  <Avatar className="h-12 w-12">
                    <AvatarImage src={user?.avatar || ""} alt={user?.name || "User"} />
                    <AvatarFallback>{initials}</AvatarFallback>
                  </Avatar>
```

with:

```tsx
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      disabled={avatarUploading}
                      className="group relative h-12 w-12 shrink-0 rounded-full disabled:cursor-not-allowed"
                    >
                      <Avatar className="h-12 w-12">
                        <AvatarImage src={avatarPreview || user?.avatar || ""} alt={user?.name || "User"} />
                        <AvatarFallback>{initials}</AvatarFallback>
                      </Avatar>
                      <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                        {avatarUploading ? (
                          <RefreshCw className="h-4 w-4 animate-spin text-white" />
                        ) : (
                          <Camera className="h-4 w-4 text-white" />
                        )}
                      </span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuItem onSelect={() => avatarFileInputRef.current?.click()}>
                        <Camera className="h-4 w-4" />
                        Change photo
                      </DropdownMenuItem>
                      {user?.avatar ? (
                        <DropdownMenuItem variant="destructive" onSelect={handleRemoveAvatar}>
                          <Trash2 className="h-4 w-4" />
                          Remove photo
                        </DropdownMenuItem>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <input
                    ref={avatarFileInputRef}
                    type="file"
                    accept={ACCEPTED_AVATAR_TYPES.join(",")}
                    className="hidden"
                    onChange={handleAvatarFileChange}
                  />
```

`RefreshCw` is already imported (`components/settings-page.tsx:18`), reused here for the spinner. `DropdownMenuItem`'s `variant="destructive"` prop is defined in `components/ui/dropdown-menu.tsx:66-70` and styles the item (and its icon) in the destructive color — use it as shown.

- [ ] **Step 5: Type-check and lint**

Run: `npx tsc --noEmit`
Expected: no new errors introduced in `components/settings-page.tsx` or `lib/avatar-upload.ts`.

Run: `npm run lint`
Expected: no new errors introduced in the modified files.

- [ ] **Step 6: Manual browser verification**

Start the dev server (`npm run dev`) and in Settings > General:
1. Hover the avatar — confirm the camera-icon overlay appears.
2. Click it, choose "Change photo", pick a valid jpg/png/webp under 5MB — confirm the avatar updates in both Settings and the nav sidebar (`components/nav-user.tsx`) without a page reload, and a success toast appears.
3. Try an oversized file and a disallowed type (e.g. a `.gif` or `.pdf`) — confirm both are rejected client-side with an error toast and no network request is made (check the Network tab).
4. Click "Remove photo" — confirm the avatar reverts to initials everywhere it renders, and the "Remove photo" menu item itself disappears next time the menu is opened (since `user.avatar` is now empty).
5. Throttle/disable network in devtools, attempt an upload — confirm an error toast appears and the previous avatar remains displayed (no broken image, no stuck spinner).

- [ ] **Step 7: Commit**

```bash
git add components/settings-page.tsx
git commit -m "feat(settings): add profile picture change/remove UI"
```
