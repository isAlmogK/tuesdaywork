import { DocEditor } from "@/docs/doc-editor";
import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { orNotFound } from "@/server/load";

export default async function DocPage({ params }: { params: Promise<{ docId: string }> }) {
  const { docId } = await params;
  const caller = await requireCaller();
  const [doc, { files }] = await Promise.all([
    orNotFound(call(caller, "docs.get", { docId })),
    orNotFound(call(caller, "files.list", { docId })),
  ]);
  return <DocEditor key={doc.id} initial={doc} files={files} />;
}
