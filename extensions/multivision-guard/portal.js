/* global chrome */

// Only runs in the top-level barron47 portal. No remote frames are inspected.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || message?.type !== "multivision-guard:frames") return;
  const players = [];
  const otherFrames = [];
  for (const frame of document.querySelectorAll("iframe")) {
    const isPlayer = frame.matches(".raptor-player-wrap > iframe.raptor-iframe");
    (isPlayer ? players : otherFrames).push(frame.src);
  }
  sendResponse({ players, otherFrames });
});
