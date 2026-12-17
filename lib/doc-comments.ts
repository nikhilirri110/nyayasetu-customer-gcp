// CRUD for threaded doc comments (`doc_comments`, unified-docs spec §3).
// Anchoring lives in the document itself via the `comment` mark
// (components/editor/comment-mark.ts) carrying the comment id — no separate
// position bookkeeping. `authorName` is denormalized at write time since
// authorId is plain text (no relation to expand).

import type PocketBase from "pocketbase"

export interface DocComment {
  id: string
  docId: string
  caseId: string
  authorId: string
  authorName: string
  body: string
  parentId: string
  resolvedAt: string
  created: string
}

export async function listComments(pb: PocketBase, docId: string): Promise<DocComment[]> {
  return (await pb.collection("doc_comments").getFullList({
    filter: pb.filter("docId = {:docId}", { docId }),
    sort: "created",
  })) as unknown as DocComment[]
}

export async function createComment(
  pb: PocketBase,
  {
    docId,
    caseId,
    body,
    parentId = "",
  }: { docId: string; caseId: string; body: string; parentId?: string }
): Promise<DocComment> {
  const author = pb.authStore.record
  const comment = (await pb.collection("doc_comments").create({
    docId,
    caseId,
    authorId: author?.id ?? "",
    authorName: (author?.name as string) || (author?.email as string) || "Someone",
    body,
    parentId,
  })) as unknown as DocComment
  return comment
}

export async function resolveComment(pb: PocketBase, id: string): Promise<void> {
  await pb.collection("doc_comments").update(id, { resolvedAt: new Date().toISOString() })
}

export async function deleteComment(pb: PocketBase, id: string): Promise<void> {
  await pb.collection("doc_comments").delete(id)
}

/**
 * Best-effort @mention notifications: matches `@First [Last]` fragments in the
 * body against the case's collaborators and writes a `notifications` record
 * per match. Silently a no-op when the collection doesn't exist yet.
 */
export async function notifyMentions(
  pb: PocketBase,
  {
    body,
    docId,
    docTitle,
    caseId,
    collaborators,
  }: {
    body: string
    docId: string
    docTitle: string
    caseId: string
    collaborators: Array<{ id: string; name: string }>
  }
): Promise<void> {
  const selfId = pb.authStore.record?.id
  const lower = body.toLowerCase()
  const mentioned = collaborators.filter((c) => {
    if (!c.name || c.id === selfId) return false
    const first = c.name.split(/\s+/)[0]?.toLowerCase()
    return (
      lower.includes(`@${c.name.toLowerCase()}`) || (first && lower.includes(`@${first}`))
    )
  })
  await Promise.all(
    mentioned.map((c) =>
      pb
        .collection("notifications")
        .create({
          user_id: c.id,
          caseId,
          type: "doc_mention",
          title: `Mentioned in "${docTitle}"`,
          body: body.slice(0, 300),
          link: `/dashboard/${caseId}/docs/${docId}`,
        })
        .catch(() => {})
    )
  )
}
