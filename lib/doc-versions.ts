// Point-in-time snapshots of an editable doc (`doc_versions` collection,
// unified-docs spec §1). Written on export, on explicit "Save version", and
// (Phase 3) daily by the collab server. Same defensive 404 handling as the
// rest of the docs stack — the collection may not exist until setup:pb runs.

import type PocketBase from "pocketbase"
import type { JSONContent } from "@tiptap/core"

export interface DocVersion {
  id: string
  docId: string
  caseId: string
  content: JSONContent
  label: string
  createdBy: string
  created: string
}

export async function saveVersion(
  pb: PocketBase,
  { docId, caseId, content, label }: { docId: string; caseId: string; content: JSONContent; label: string }
): Promise<DocVersion> {
  const createdBy = pb.authStore.record?.id ?? ""
  return (await pb.collection("doc_versions").create({
    docId,
    caseId,
    content,
    label,
    createdBy,
  })) as unknown as DocVersion
}

export async function listVersions(pb: PocketBase, docId: string): Promise<DocVersion[]> {
  return (await pb.collection("doc_versions").getFullList({
    filter: pb.filter("docId = {:docId}", { docId }),
    sort: "-created",
  })) as unknown as DocVersion[]
}
