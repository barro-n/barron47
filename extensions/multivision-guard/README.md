# Multivision Guard

A small Manifest V3 extension for desktop Chrome and compatible Chromium browsers (Edge, Brave). It closes new tabs or windows initiated by Multivision's embedded stream player on barron47.com. No external services, configuration, dependencies or remote code are required.

## Installation

1. Extract `multivision-guard.zip`.
2. Open `chrome://extensions` (or `edge://extensions` in Edge).
3. Enable Developer mode and select **Load unpacked**.
4. Select the extracted `multivision-guard` folder.
5. Reload barron47.com and open Multivision. A red exclamation badge on the extension indicates it has closed an unwanted tab.

For a normal distribution experience the extension would need to be published through the browser extension store. This version is an unpacked local extension.

## Scope and limitations

- The extension uses the browser's navigation-target event and the Multivision iframe's location in the portal. It ignores normal top-level links and unrelated websites. It does not inject code into the third-party player.
- The browser reports a target **after creation**. Closing is best-effort: a new tab can briefly appear, and its initial request might already have begun. The extension cannot guarantee prevention before a request or block redirects inside an existing tab/iframe.
- If multiple unrelated embeds make a popup's origin ambiguous, the extension leaves it alone.
- Existing/signed-in barron47 tabs must be reloaded after installing it so the portal content script can respond. This build only targets the public HTTPS barron47.com and www.barron47.com hosts.
- There is no sandbox on the provider iframe, so the player can operate normally. A provider might still react to a popup being closed.
- The extension needs the `webNavigation` permission to identify the source frame of a new tab, and access to barron47.com to identify its Multivision iframe. Chrome may display a browsing-history permission warning, but the extension does not save, transmit, or log browsing activity. It only evaluates the source of new navigation targets and discards the information.
- Disable or uninstall the extension from the browser's extensions page to stop closing tabs.

## Existing ad blockers

Ordinary filter-list based ad blockers can prevent recognized advertising requests and popup scripts. They may miss unknown or frequently changing destinations. Full uBlock Origin includes a per-site **No popups** switch that can be enabled for barron47.com. It is a practical alternative, if available in the visitor's browser. Other blocker editions and browsers vary in their popup support.

Do not assume an extension is installed or enforcing protection until it has been enabled and tested with the provider.
