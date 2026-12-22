import { loadDocs } from "@/app/lib/docs-store";
import { DocsHome } from "./DocsHome";

export const dynamic = "force-dynamic";

export default function DocsIndexPage() {
  const docs = loadDocs();
  return <DocsHome initialDocs={docs} />;
}
