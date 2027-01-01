/**
 * Request autoplay from the embedded player. Support for this query parameter
 * is provider-dependent; the iframe's autoplay permission is still required.
 */
export function getAutoplayEmbedUrl(sourceUrl: string): string {
  // Keep the original query encoding (some embed URLs contain signed tokens).
  const hashIndex = sourceUrl.indexOf("#");
  const url = hashIndex === -1 ? sourceUrl : sourceUrl.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : sourceUrl.slice(hashIndex);
  const queryIndex = url.indexOf("?");
  if (queryIndex === -1) return `${url}?autoplay=1${hash}`;

  const base = url.slice(0, queryIndex);
  const query = url.slice(queryIndex + 1);
  const fields = query.split("&").filter((field) =>
    field !== "" && !/^autoplay(?:=|$)/i.test(field),
  );
  fields.push("autoplay=1");
  return `${base}?${fields.join("&")}${hash}`;
}

/** The scripts + same-origin sandbox is only safe for an external player. */
export function getExternalAutoplayEmbedUrl(sourceUrl: string, parentOrigin: string): string | null {
  try {
    const source = new URL(sourceUrl);
    if ((source.protocol !== "https:" && source.protocol !== "http:") || source.origin === parentOrigin) {
      return null;
    }
    return getAutoplayEmbedUrl(sourceUrl);
  } catch {
    return null;
  }
}
