import type { DocRecord } from "@/app/lib/docs-store";

export const MULTIVISION_GUARD_GUIDE: DocRecord = {
  slug: "multivision-guard",
  eyebrow: "Installation Guide",
  title: "Installing Multivision Guard",
  subtitle: "A lightweight browser extension that closes unwanted tabs opened by Multivision’s third-party stream player.",
  updatedAt: "2027-01-01T00:00:00.000Z",
  body: `> Multivision Guard reduces unwanted popups from third-party streams. It is not a general-purpose ad blocker, antivirus, or guarantee of safe browsing.

## Download

[Download Multivision Guard (ZIP)](https://barron47.com/multivision/multivision-guard.zip)

The extension is a small, unpacked Manifest V3 extension for desktop Google Chrome, Microsoft Edge, and Brave. It is not currently distributed through a browser extension store. Firefox, Safari, and mobile browsers are not supported by this package.

## Installation

- **1. Download and extract the ZIP.** Keep the extracted \`multivision-guard\` folder somewhere permanent, such as your Documents folder. It must contain \`manifest.json\`.
- **2. Open your browser’s extensions page.** Type \`chrome://extensions\` in Chrome, \`edge://extensions\` in Edge, or \`brave://extensions\` in Brave into the address bar.
- **3. Enable Developer mode.** Use the switch on the extensions page (not barron47’s Development Mode).
- **4. Select Load unpacked.** Choose the extracted \`multivision-guard\` folder itself, not the ZIP file or its parent folder.
- **5. Reload barron47.com.** Ensure the extension is enabled, refresh any existing barron47 tabs, and reopen Multivision.

If the extension closes an unwanted tab, its toolbar icon displays a red exclamation badge. You may pin the icon through your browser’s extensions menu.

## How it works

Multivision embeds players from unaffiliated websites. Those player frames can open unwanted pages. Multivision Guard uses browser navigation events to identify new tabs opened by the embedded player and close them. It leaves ordinary top-level links and unrelated websites alone.

The extension needs the browser’s navigation permission and access to barron47.com to determine where a popup originated. The browser may display a browsing-history permission warning. Multivision Guard does not retain or transmit browsing activity, use external services, or load remote code.

## Limitations

A tab may briefly appear or begin loading before the browser reports it to the extension. The extension does not block redirects within the existing player or tab, and it may leave a popup alone if its origin is ambiguous. It only supports the public HTTPS barron47.com and www.barron47.com addresses.

Never interact with unexpected advertisements, fake virus alerts or unfamiliar prompts. Close unwanted tabs immediately.

## Updating or removing

To update, download and extract the new package, replace the files in the installed folder, and choose Reload for Multivision Guard on the browser’s extensions page. Refresh barron47.com afterward.

To disable or remove the extension, open the browser’s extensions page and switch it off or select Remove. You may then delete the extracted folder.

[Return to Multivision](https://barron47.com/multivision)
`,
};
