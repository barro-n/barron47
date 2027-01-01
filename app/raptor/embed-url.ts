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

/**
 * The wrapper is trusted, static HTML. The provider iframe inherits the
 * outer iframe's sandbox restrictions even without an attribute of its own.
 */
export function getPlayerWrapperDocument(embedUrl: string): string {
  const escapedUrl = embedUrl
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src http: https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>Multivision stream</title>
  <style>html,body{width:100%;height:100%;margin:0;overflow:hidden;background:#000}iframe{display:block;width:100%;height:100%;border:0;background:#000}</style>
</head>
<body>
  <iframe src="${escapedUrl}" title="Stream player" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="no-referrer"></iframe>
</body>
</html>`;
}
