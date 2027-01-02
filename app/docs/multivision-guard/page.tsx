import { getDocBySlug } from "@/app/lib/docs-store";
import { DocsViewer } from "../DocsViewer";
import { MULTIVISION_GUARD_GUIDE } from "./guide";

export const dynamic = "force-dynamic";

export default function MultivisionGuardGuidePage() {
  const doc = getDocBySlug(MULTIVISION_GUARD_GUIDE.slug) ?? MULTIVISION_GUARD_GUIDE;
  return <DocsViewer initialDoc={doc} />;
}
