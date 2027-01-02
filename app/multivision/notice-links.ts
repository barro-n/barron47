export function getNoticeLinks(userAgent: string) {
  const liteChrome = "https://chromewebstore.google.com/detail/ublock-origin-lite/ddkjiahejlhfcafbddmgiahcphecmpfh";
  const lite = "uBlock Origin Lite";
  if (/Firefox\//i.test(userAgent)) {
    return { ublockName: "uBlock Origin", ublock: "https://addons.mozilla.org/addon/ublock-origin/", abp: "https://adblockplus.org/en/adblock-plus-firefox" };
  }
  if (/Edg\//i.test(userAgent)) {
    return { ublockName: lite, ublock: "https://microsoftedge.microsoft.com/addons/detail/ublock-origin-lite/cimighlppcgcoapaliogpjjdehbnofhn", abp: "https://adblockplus.org/en/adblock-plus-edge" };
  }
  if (/OPR\//i.test(userAgent)) {
    return { ublockName: lite, ublock: liteChrome, abp: "https://adblockplus.org/en/adblock-plus-opera" };
  }
  if (/Chrome\//i.test(userAgent) && !/Android/i.test(userAgent)) {
    return { ublockName: lite, ublock: liteChrome, abp: "https://adblockplus.org/adblock-plus-chrome" };
  }
  if (/Safari\//i.test(userAgent) && !/CriOS|FxiOS|EdgiOS/i.test(userAgent)) {
    return { ublockName: lite, ublock: "https://apps.apple.com/app/ublock-origin-lite/id6745342698", abp: "https://adblockplus.org/en/ad-blocker-safari" };
  }
  return { ublockName: "uBlock Origin", ublock: "https://ublockorigin.com/", abp: "https://adblockplus.org/download" };
}
