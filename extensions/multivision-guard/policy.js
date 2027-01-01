const PORTAL_HOSTS = new Set(["barron47.com", "www.barron47.com"]);

export function isPortalUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && PORTAL_HOSTS.has(url.hostname) && !url.port;
  } catch {
    return false;
  }
}

function comparableUrl(raw) {
  try {
    const url = new URL(raw);
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

function sameUrl(a, b) {
  const left = comparableUrl(a);
  return left !== null && left === comparableUrl(b);
}

function httpOrigin(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

/** Find the direct child of the portal that contains a potentially nested ad frame. */
export function directChildFrame(frames, sourceFrameId) {
  const byId = new Map(frames.map(frame => [frame.frameId, frame]));
  const seen = new Set();
  let current = byId.get(sourceFrameId);
  while (current && current.frameId !== 0 && !seen.has(current.frameId)) {
    seen.add(current.frameId);
    if (current.parentFrameId === 0) return current;
    current = byId.get(current.parentFrameId);
  }
  return null;
}

export function isPlayerPopup({ pageUrl, sourceFrameId, frames, snapshot }) {
  if (!isPortalUrl(pageUrl) || !Number.isInteger(sourceFrameId) || sourceFrameId <= 0) return false;
  if (!snapshot || !Array.isArray(snapshot.players) || snapshot.players.length === 0 ||
      !Array.isArray(snapshot.otherFrames) || !Array.isArray(frames)) return false;

  const sourceRoot = directChildFrame(frames, sourceFrameId);
  if (!sourceRoot) return false;

  // First prefer the exact iframe URL. Never close a popup attributed to a
  // different portal app's iframe.
  if (snapshot.otherFrames.some(url => sameUrl(url, sourceRoot.url))) return false;
  if (snapshot.players.some(url => sameUrl(url, sourceRoot.url))) return true;

  // Some players redirect their document. If Multivision is the only embed
  // in the portal, any known descendant frame belongs to that player.
  if (snapshot.players.length === 1 && snapshot.otherFrames.length === 0) return true;

  // A same-origin redirect is attributable only if other app frames don't
  // share that origin. Ambiguous multi-app cases are left alone.
  const origin = httpOrigin(sourceRoot.url);
  return origin !== null &&
    snapshot.players.some(url => httpOrigin(url) === origin) &&
    !snapshot.otherFrames.some(url => httpOrigin(url) === origin);
}
