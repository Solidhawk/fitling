/** What the app needs to know of the device to tell whether, and how, it goes on the home screen. */
export type Device = { userAgent: string; maxTouchPoints: number; standalone: boolean };

export const guides = [
  "iosSafari",
  "iosSafariWebApp",
  "iosChrome",
  "iosEdge",
  "iosFirefox",
  "iosOther",
  "iosElsewhere",
  "androidChrome",
  "androidEdge",
  "androidSamsung",
  "androidFirefox",
  "androidOther",
  "androidElsewhere",
] as const;

/**
 * The steps to the home screen of one browser. Safari has the web app switch from iOS 26 on; "elsewhere" is a
 * browser inside another app (Instagram, Facebook, the Google app), a browser on iOS before 16.4, or one on Android
 * whose shortcut opens that browser again: none of them gets the app on its own, so the page has to be opened in
 * Safari or Chrome first.
 */
export type Guide = (typeof guides)[number];

/** The pictures next to the steps, drawn in InstallApp.tsx. */
export type Glyph = "share" | "plusSquare" | "check" | "toggle" | "verticalDots" | "menu" | "app";

export type Step = { glyph: Glyph; text: string };

// Apps that show links in a browser of their own. Without "Safari/" the page runs in a bare web view.
const inAppIOS = /FBAN|FBAV|FB_IAB|Instagram|GSA\/|Line\/|MicroMessenger|LinkedInApp|Snapchat|musical_ly|BytedanceWebview|Pinterest/;
const inAppAndroid = /; wv\)|FBAN|FBAV|FB_IAB|Instagram|GSA\/|Line\/|MicroMessenger|LinkedInApp|Snapchat|musical_ly|BytedanceWebview|Pinterest/;

/** The version of iOS in the user agent, 16.4 as 1604. */
function iosVersion(userAgent: string): number | undefined {
  const os = /OS (\d+)_(\d+)/.exec(userAgent);
  return os ? Number(os[1]) * 100 + Number(os[2]) : undefined;
}

/** An iPad in Safari says it is a Mac, but a Mac has no touch screen. */
function isIOS({ userAgent, maxTouchPoints }: Device): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/**
 * Which steps lead from this browser to the home screen, or nothing when the app may simply open: from the home
 * screen, or on a computer. Only iPhones, iPads and Android devices are stopped.
 */
export function installGuide(device: Device): Guide | undefined {
  if (device.standalone) return undefined;
  const { userAgent } = device;
  if (isIOS(device)) {
    if (inAppIOS.test(userAgent) || !userAgent.includes("Safari/")) return "iosElsewhere";
    const other = /CriOS|EdgiOS|FxiOS/.test(userAgent) || /Ddg\/|OPT\/|YaBrowser|DuckDuckGo|Mercury/.test(userAgent);
    // Other browsers got the home screen in iOS 16.4. An iPad as a Mac does not say its version: it is newer.
    const version = iosVersion(userAgent);
    if (other && version !== undefined && version < 1604) return "iosElsewhere";
    if (/CriOS/.test(userAgent)) return "iosChrome";
    if (/EdgiOS/.test(userAgent)) return "iosEdge";
    if (/FxiOS/.test(userAgent)) return "iosFirefox";
    if (other) return "iosOther";
    // Safari from iOS 26 says its own version, and keeps the system at 18.6.
    const safari = Number(/Version\/(\d+)/.exec(userAgent)?.[1] ?? 0);
    return safari >= 26 ? "iosSafariWebApp" : "iosSafari";
  }
  if (/Android/.test(userAgent)) {
    // Inside another app, or a browser whose shortcut opens that browser again instead of the app on its own.
    if (inAppAndroid.test(userAgent) || /DuckDuckGo|UCBrowser|MiuiBrowser|HuaweiBrowser/.test(userAgent)) return "androidElsewhere";
    if (/SamsungBrowser/.test(userAgent)) return "androidSamsung";
    if (/EdgA\//.test(userAgent)) return "androidEdge";
    if (/Firefox\//.test(userAgent)) return "androidFirefox";
    if (/OPR\/|YaBrowser|Vivaldi/.test(userAgent)) return "androidOther";
    if (/Chrome\//.test(userAgent)) return "androidChrome";
    return "androidOther";
  }
  return undefined;
}

const addToHomeScreen: Step = { glyph: "plusSquare", text: "install.ios.addToHomeScreen" };
const add: Step = { glyph: "check", text: "install.ios.add" };

/** The steps of a guide, as keys of the texts, each with the button it is about. */
export function installSteps(guide: Guide): Step[] {
  switch (guide) {
    case "iosSafari":
      return [{ glyph: "share", text: "install.ios.safari.share" }, addToHomeScreen, add];
    case "iosSafariWebApp":
      return [{ glyph: "share", text: "install.ios.safari.share" }, addToHomeScreen, { glyph: "toggle", text: "install.ios.safari.webApp" }];
    case "iosChrome":
      return [{ glyph: "share", text: "install.ios.chrome.share" }, addToHomeScreen, add];
    case "iosEdge":
      return [{ glyph: "share", text: "install.ios.edge.share" }, addToHomeScreen, add];
    case "iosFirefox":
      return [{ glyph: "share", text: "install.ios.firefox.share" }, addToHomeScreen, add];
    case "iosOther":
      return [{ glyph: "share", text: "install.ios.other.share" }, addToHomeScreen, add];
    case "androidChrome":
      return [
        { glyph: "verticalDots", text: "install.android.chrome.menu" },
        { glyph: "plusSquare", text: "install.android.chrome.install" },
      ];
    case "androidEdge":
      return [
        { glyph: "menu", text: "install.android.edge.menu" },
        { glyph: "plusSquare", text: "install.android.edge.add" },
      ];
    case "androidSamsung":
      return [
        { glyph: "menu", text: "install.android.samsung.menu" },
        { glyph: "plusSquare", text: "install.android.samsung.add" },
      ];
    case "androidFirefox":
      return [
        { glyph: "verticalDots", text: "install.android.firefox.menu" },
        { glyph: "plusSquare", text: "install.android.firefox.install" },
      ];
    case "androidOther":
      return [
        { glyph: "verticalDots", text: "install.android.other.menu" },
        { glyph: "plusSquare", text: "install.android.other.add" },
      ];
    case "iosElsewhere":
    case "androidElsewhere":
      // Nothing to tap here: the page has to go to another browser first.
      return [];
  }
}

/** Opened from the home screen: the app runs on its own, without the browser around it. */
export function standalone(): boolean {
  return matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

/** This browser, as installGuide needs it. */
export function thisDevice(): Device {
  return { userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, standalone: standalone() };
}
