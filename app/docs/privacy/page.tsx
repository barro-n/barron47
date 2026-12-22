import { DEFAULT_PRIVACY_DOC, getDocBySlug } from "@/app/lib/docs-store";
import { DocsViewer } from "../DocsViewer";

export default function PrivacyWhitepaperPage() {
  const doc = getDocBySlug("privacy") ?? DEFAULT_PRIVACY_DOC;
  return <DocsViewer initialDoc={doc} />;
}
