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
