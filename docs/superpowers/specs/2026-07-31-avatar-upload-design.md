# Profile Picture Upload — Design

## Problem

Settings > General already displays the user's avatar (read-only, `components/settings-page.tsx:790-793`), sourced from the `avatar` file field on the PocketBase `users` collection and rendered everywhere else in the app (nav sidebar, case participant lists, vault, collaboration dialogs) via `pb.files.getURL(record, record.avatar)`. There is currently no way for a user to set, change, or remove that field from the UI — it can only be set via the PocketBase admin panel.

## Goals

- Let a user change their profile picture from Settings > General.
- Let a user remove their profile picture, reverting to the initials fallback already used everywhere (`AvatarFallback`).
- Keep it consistent with existing patterns in the codebase (file upload idioms, toast feedback, `useUser()` / `refreshUser()` refresh flow).

## Non-goals

- No client-side cropping, zooming, or repositioning. The image is uploaded as-is; existing circular `Avatar` styling (`object-fit`/CSS mask) handles display everywhere.
- No staged/pending state tied to the Save button — this is independent of the Name/Phone form fields on the same tab.
- No changes to the PocketBase schema — the `avatar` field already exists and is not `protected`, so no file-token plumbing (`lib/pb-files.ts`) is needed.

## UI / Interaction

In `components/settings-page.tsx`, the existing read-only avatar block in the General tab becomes interactive:

- Hovering the avatar shows a semi-transparent overlay with a camera/edit icon.
- Clicking opens a small popover menu with:
  - **"Change photo"** — always shown. Triggers a hidden `<input type="file" accept="image/jpeg,image/png,image/webp">` (ref-triggered, same idiom as `components/file-upload.tsx`).
  - **"Remove photo"** — shown only when the user currently has an avatar set.
- While an upload or remove is in flight, the avatar shows a spinner overlay; the trigger is disabled to prevent double-submits.

## Validation, Upload & Remove Logic

New helper module `lib/avatar-upload.ts`, mirroring the existing `lib/chat-attachment-upload.ts` pattern:

- `validateAvatarFile(file: File): string | null` — rejects if `file.type` is not one of `image/jpeg`, `image/png`, `image/webp`, or if `file.size > 5 * 1024 * 1024` (5MB). Returns a human-readable error message, or `null` if valid.
- `uploadAvatar(userId: string, file: File): Promise<RecordModel>` — builds a `FormData` with the file under the `avatar` key and calls `pb.collection('users').update(userId, formData)`.
- `removeAvatar(userId: string): Promise<RecordModel>` — calls `pb.collection('users').update(userId, { avatar: null })`, PocketBase's convention for clearing a file field.

### Change flow (file input `onChange` in `settings-page.tsx`)

1. Validate the selected file with `validateAvatarFile`. On failure: toast error, stop — no upload attempted.
2. Set a local `avatarUploading` state and show a temporary `URL.createObjectURL(file)` preview on the avatar immediately.
3. Call `uploadAvatar(user.id, file)`.
   - On success: call the existing `refreshUser()` (from `useUser()`, `components/user-context.tsx`) to pull the real PocketBase file URL into context, revoke the temporary object URL, clear `avatarUploading`, show a success toast.
   - On failure: revoke the temporary object URL (revert to the previous avatar), clear `avatarUploading`, show an error toast.

### Remove flow ("Remove photo" click)

Same success/failure/refresh/toast shape via `removeAvatar(user.id)`, no local preview step needed since there's no new image to preview.

## Error handling

- Client-side validation (type/size) prevents invalid uploads before any network call — matches `validateAttachments()` in `lib/chat-attachment-upload.ts`.
- Network/PocketBase errors during upload or remove are caught, surfaced via toast (existing toast pattern already used in `saveProfile()`, `components/settings-page.tsx:604-630`), and leave the previously displayed avatar untouched (no partial/broken state).

## Testing

- Manual verification in the browser (per project convention — no automated UI test harness currently covers this settings tab):
  - Upload a valid jpg/png/webp under 5MB — avatar updates in Settings and in the nav sidebar without a page reload.
  - Attempt to upload an oversized file and a disallowed type (e.g. `.gif`, `.pdf`) — both rejected client-side with a toast, no request sent.
  - Remove an existing photo — avatar reverts to initials everywhere the avatar is rendered (nav, settings, case participant lists).
  - "Remove photo" menu item is absent when no avatar is set.
  - Simulate an upload failure (e.g. offline) — error toast shown, previous avatar/state unchanged.
