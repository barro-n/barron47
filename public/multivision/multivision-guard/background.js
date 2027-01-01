/* global chrome */
import { isPortalUrl, isPlayerPopup } from "./policy.js";

export async function handleNavigationTarget(details, api = chrome) {
  // A top-frame link is a normal portal action, not a player popup.
  if (details.sourceFrameId <= 0 || details.sourceTabId === details.tabId) return;
  try {
    const sourceTab = await api.tabs.get(details.sourceTabId);
    if (!isPortalUrl(sourceTab.url)) return;

    const [frames, snapshot] = await Promise.all([
      api.webNavigation.getAllFrames({ tabId: details.sourceTabId }),
      api.tabs.sendMessage(details.sourceTabId, { type: "multivision-guard:frames" }, { frameId: 0 }),
    ]);

    if (!isPlayerPopup({
      pageUrl: sourceTab.url,
      sourceFrameId: details.sourceFrameId,
      frames,
      snapshot,
    })) return;

    // Chrome reports a newly created navigation target, so removal is
    // best-effort after creation; it is not a request-level network block.
    await api.tabs.remove(details.tabId);
    const tabId = details.sourceTabId;
    await api.action.setBadgeBackgroundColor({ tabId, color: "#d00000" });
    await api.action.setBadgeText({ tabId, text: "!" });
    await api.action.setTitle({ tabId, title: "Multivision Guard — unwanted player tab closed" });
  } catch {
    // Source or target may close while the event is being processed. Never
    // fall back to closing a tab without establishing its player origin.
  }
}

if (typeof chrome !== "undefined") {
  chrome.webNavigation.onCreatedNavigationTarget.addListener(details => {
    void handleNavigationTarget(details);
  });
}
