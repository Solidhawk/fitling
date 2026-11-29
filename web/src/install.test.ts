import { expect, test } from "vitest";
import { type Device, type Guide, guides, installGuide, installSteps } from "./install";
import { translate } from "./i18n";

// User agents as the browsers send them. Safari on iOS 26 keeps saying iOS 18.6 and gives its own version instead.
const ua = {
  safari18: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  safari26: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
  safari16: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1",
  macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
  iPadSafari18: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
  chrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1",
  chromeOld: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/110.0.5481.83 Mobile/15E148 Safari/604.1",
  chromeIPad: "Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1",
  edge: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/138.0.3351.65 Mobile/15E148 Safari/605.1.15",
  firefox: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/141.0 Mobile/15E148 Safari/605.1.15",
  duckDuckGo: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Ddg/18.5 Safari/604.1",
  instagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 389.0.0.29.87 (iPhone15,2; iOS 18_5; nl_NL; nl; scale=3.00; 1179x2556; 754227411)",
  facebook:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/520.0.0.38.101;FBBV/750000000;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.5;FBSS/3;FBID/phone;FBLC/nl_NL;FBOP/5]",
  googleApp: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/380.0.778040468 Mobile/15E148 Safari/604.1",
  webView: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  androidChrome: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36",
  androidTablet: "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
  androidEdge: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36 EdgA/138.0.0.0",
  samsung: "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:141.0) Gecko/141.0 Firefox/141.0",
  opera: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36 OPR/90.0.0.0",
  androidDuckDuckGo: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile DuckDuckGo/5 Safari/537.36",
  uc: "Mozilla/5.0 (Linux; U; Android 13; nl-NL; SM-A536B Build/TP1A.220624.014) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/123.0.6312.80 UCBrowser/13.7.5.1321 Mobile Safari/537.36",
  androidWebView: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36",
  androidInstagram:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36 Instagram 389.0.0.29.87 Android",
  windowsChrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
  linuxFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:141.0) Gecko/20100101 Firefox/141.0",
};

const phone = (userAgent: string, standalone = false): Device => ({ userAgent, maxTouchPoints: 5, standalone });

test("Safari on an iPhone: its own steps, with the web app switch from iOS 26", () => {
  expect(installGuide(phone(ua.safari18))).toBe("iosSafari");
  expect(installGuide(phone(ua.safari26))).toBe("iosSafariWebApp");
  // Safari could always put a page on the home screen.
  expect(installGuide(phone(ua.safari16))).toBe("iosSafari");
});

test("an iPad says it is a Mac, but has touch", () => {
  expect(installGuide({ userAgent: ua.macSafari, maxTouchPoints: 5, standalone: false })).toBe("iosSafariWebApp");
  expect(installGuide({ userAgent: ua.iPadSafari18, maxTouchPoints: 5, standalone: false })).toBe("iosSafari");
  expect(installGuide({ userAgent: ua.chromeIPad, maxTouchPoints: 5, standalone: false })).toBe("iosChrome");
});

test("the other browsers on iOS each have their own steps", () => {
  expect(installGuide(phone(ua.chrome))).toBe("iosChrome");
  expect(installGuide(phone(ua.edge))).toBe("iosEdge");
  expect(installGuide(phone(ua.firefox))).toBe("iosFirefox");
  expect(installGuide(phone(ua.duckDuckGo))).toBe("iosOther");
});

test("before iOS 16.4 only Safari can put the app on the home screen", () => {
  expect(installGuide(phone(ua.chromeOld))).toBe("iosElsewhere");
});

test("a browser inside another app sends to Safari", () => {
  expect(installGuide(phone(ua.instagram))).toBe("iosElsewhere");
  expect(installGuide(phone(ua.facebook))).toBe("iosElsewhere");
  expect(installGuide(phone(ua.googleApp))).toBe("iosElsewhere");
  expect(installGuide(phone(ua.webView))).toBe("iosElsewhere");
});

test("the browsers on Android", () => {
  expect(installGuide(phone(ua.androidChrome))).toBe("androidChrome");
  expect(installGuide(phone(ua.androidTablet))).toBe("androidChrome");
  expect(installGuide(phone(ua.androidEdge))).toBe("androidEdge");
  expect(installGuide(phone(ua.samsung))).toBe("androidSamsung");
  expect(installGuide(phone(ua.androidFirefox))).toBe("androidFirefox");
  expect(installGuide(phone(ua.opera))).toBe("androidOther");
});

// Their "add to home screen" makes a shortcut that opens in that browser again, never the app on its own.
test("a browser on Android that only makes shortcuts sends to Chrome", () => {
  expect(installGuide(phone(ua.androidDuckDuckGo))).toBe("androidElsewhere");
  expect(installGuide(phone(ua.uc))).toBe("androidElsewhere");
});

test("a browser inside another app on Android sends to Chrome", () => {
  expect(installGuide(phone(ua.androidWebView))).toBe("androidElsewhere");
  expect(installGuide(phone(ua.androidInstagram))).toBe("androidElsewhere");
});

test("opened from the home screen, nothing is in the way", () => {
  for (const userAgent of [ua.safari26, ua.chrome, ua.instagram, ua.androidChrome, ua.androidWebView]) {
    expect(installGuide(phone(userAgent, true))).toBeUndefined();
  }
});

test("a computer is not stopped", () => {
  expect(installGuide({ userAgent: ua.macSafari, maxTouchPoints: 0, standalone: false })).toBeUndefined();
  expect(installGuide({ userAgent: ua.windowsChrome, maxTouchPoints: 0, standalone: false })).toBeUndefined();
  // A Windows laptop with a touch screen is still a computer.
  expect(installGuide({ userAgent: ua.windowsChrome, maxTouchPoints: 10, standalone: false })).toBeUndefined();
  expect(installGuide({ userAgent: ua.linuxFirefox, maxTouchPoints: 0, standalone: false })).toBeUndefined();
});

test("every browser that can do it has steps, in each language; one inside another app has none", () => {
  for (const guide of guides) {
    const steps = installSteps(guide);
    if (guide.endsWith("Elsewhere")) expect(steps, guide).toEqual([]);
    else expect(steps.length, guide).toBeGreaterThan(0);
    for (const step of steps) {
      for (const lang of ["nl", "en", "de"] as const) expect(translate(lang, step.text), `${guide} ${lang}`).not.toBe(step.text);
    }
  }
});

test("Safari from iOS 26 says to leave the web app switch on", () => {
  const last = (guide: Guide) => installSteps(guide).at(-1)?.text;
  expect(last("iosSafariWebApp")).toBe("install.ios.safari.webApp");
  expect(last("iosSafari")).toBe("install.ios.add");
});
