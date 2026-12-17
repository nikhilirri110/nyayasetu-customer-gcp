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
