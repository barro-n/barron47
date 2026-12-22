import { getDocBySlug } from "@/app/lib/docs-store";
import { DocsViewer } from "../DocsViewer";

export const dynamic = "force-dynamic";

export default async function DynamicDocPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9-_]/g, "");
  const fallback = getDocBySlug(cleanSlug) ?? {
    slug: cleanSlug,
    eyebrow: "Document",
    title: cleanSlug,
    subtitle: "",
    body: "",
    updatedAt: new Date().toISOString(),
  };
  return <DocsViewer initialDoc={fallback} />;
}
