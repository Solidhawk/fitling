import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { type Glyph, type Guide, installSteps } from "../install";
import { PrimaryButton, SecondaryButton } from "../ui/Buttons";

/** Chrome, Edge and Samsung Internet on Android offer to install the app themselves (not in the DOM types). */
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let offered: InstallPrompt | undefined;
const offerChanged = new Set<() => void>();

/**
 * From the start, when this screen will show: the browser offers it once, perhaps before the screen is on the page.
 * Its own bar at the bottom is held back, since this screen has the button.
 */
export function listenForInstallOffer() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    offered = event as InstallPrompt;
    for (const changed of offerChanged) changed();
  });
}

/** The address of the app, without what this visit added to it. */
const link = `${location.origin}${import.meta.env.BASE_URL}`;

/**
 * In the browser of a phone or tablet instead of from the home screen: only the way there, with the steps of this
 * browser. The app on the home screen of an iPhone keeps its own storage, so signing in happens there. `notice` is a
 * key for what just happened here: a new password, or a link from an email that no longer works.
 */
export function InstallApp({ guide, notice }: { guide: Guide; notice?: string }) {
  const ios = guide.startsWith("ios");
  const elsewhere = guide.endsWith("Elsewhere");
  const [prompt, setPrompt] = useState(offered);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const changed = () => setPrompt(offered);
    const done = () => setInstalled(true);
    offerChanged.add(changed);
    window.addEventListener("appinstalled", done);
    return () => {
      offerChanged.delete(changed);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  async function install() {
    if (!prompt) return;
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === "accepted") setInstalled(true);
    } finally {
      // An offer can be used once; after "no" the steps below remain.
      offered = undefined;
      setPrompt(undefined);
    }
  }

  const system = ios ? "ios" : "android";
  const message = installed ? "install.android.installed" : notice;
  // Always on the page, so a screen reader reads what comes into it.
  const heading = (
    <div>
      <h1 className="large-title flush">{t(elsewhere ? `install.title.${system}.elsewhere` : `install.title.${system}`)}</h1>
      <p className="install-notice" role="status">
        {message ? t(message) : ""}
      </p>
    </div>
  );

  // A browser inside another app cannot do it at all: only the way to Safari or Chrome, with the link as the action.
  if (elsewhere) {
    return (
      <main className="screen padded install" data-screen="install">
        <AppIcon />
        {heading}
        <p className="install-lead">{t(`install.${system}.elsewhere.open`)}</p>
        <CopyLink primary />
      </main>
    );
  }

  // Safari and Chrome look the same when another app (Gmail, WhatsApp) shows the page in them.
  const target = guide === "iosSafari" || guide === "iosSafariWebApp" || guide === "androidChrome";
  return (
    <main className="screen padded install" data-screen="install">
      <AppIcon />
      {heading}
      {!installed && (
        <>
          <p className="install-lead">{t("install.body")}</p>
          {prompt && <PrimaryButton onClick={() => void install()}>{t("install.android.button")}</PrimaryButton>}
          {/* VoiceOver leaves out a list without bullets unless it is said to be one. */}
          <ol className="card install-steps" role="list">
            {installSteps(guide).map((step) => (
              <li key={step.text}>
                <StepGlyph glyph={step.glyph} />
                <span className="install-step-text">{t(step.text)}</span>
              </li>
            ))}
            <li>
              <StepGlyph glyph="app" />
              <span className="install-step-text">{t(`install.${system}.then`)}</span>
            </li>
          </ol>
          <CopyLink lead={t(target ? (ios ? "install.ios.fallback.safari" : "install.android.fallback.chrome") : `install.${system}.fallback`)} primary={false} />
        </>
      )}
    </main>
  );
}

/** The icon as it will stand on the home screen. */
function AppIcon() {
  return <img className="install-icon" src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width={72} height={72} />;
}

/**
 * The link to open in another browser, to read or to copy. Without a clipboard (often inside another app) the link
 * is selected and copied the old way; when that fails too, the screen says to hold the link.
 */
function CopyLink({ lead, primary }: { lead?: string; primary: boolean }) {
  const [copied, setCopied] = useState(false);
  const [byHand, setByHand] = useState(false);
  const address = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      const selection = getSelection();
      if (address.current && selection) selection.selectAllChildren(address.current);
      // Some web views throw here instead of saying no.
      let done: boolean;
      try {
        done = document.execCommand("copy");
      } catch {
        done = false;
      }
      if (done) setCopied(true);
      else setByHand(true);
    }
  }

  const Button = primary ? PrimaryButton : SecondaryButton;
  return (
    <section className="install-link" aria-label={t("install.link")}>
      {lead && <p className="footnote secondary">{lead}</p>}
      <p className="install-address" ref={address}>
        {link}
      </p>
      <Button onClick={() => void copy()}>{t(copied ? "install.copied" : "install.copy")}</Button>
      <p className={byHand && !copied ? "footnote" : "visually-hidden"} role="status">
        {copied ? t("install.copied") : byHand ? t("install.copyByHand") : ""}
      </p>
    </section>
  );
}

/** The button a step is about, drawn as the browsers draw it: one 2 pt stroke on a 24 pt grid. */
function StepGlyph({ glyph }: { glyph: Glyph }) {
  if (glyph === "app") {
    return <img className="install-glyph install-glyph-app" src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width={44} height={44} />;
  }
  return (
    <span className="install-glyph" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {glyph === "share" && (
          <>
            <path d="M8.5 9.5H7a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7.5a2 2 0 0 0-2-2h-1.5" />
            <path d="M12 14V3.5" />
            <path d="M8.5 7 12 3.5 15.5 7" />
          </>
        )}
        {glyph === "plusSquare" && (
          <>
            <rect x="4" y="4" width="16" height="16" rx="4" />
            <path d="M12 8.5v7M8.5 12h7" />
          </>
        )}
        {glyph === "check" && <path d="M5 12.5 10 17.5 19 7" />}
        {glyph === "toggle" && (
          <>
            <rect x="2.5" y="6.5" width="19" height="11" rx="5.5" fill="var(--sprout)" stroke="none" />
            {/* The knob of a switch is white in light and dark, as on iOS. */}
            <circle cx="16" cy="12" r="4" fill="#fff" stroke="none" />
          </>
        )}
        {glyph === "verticalDots" && (
          <g fill="currentColor" stroke="none">
            <circle cx="12" cy="5.5" r="1.9" />
            <circle cx="12" cy="12" r="1.9" />
            <circle cx="12" cy="18.5" r="1.9" />
          </g>
        )}
        {glyph === "menu" && <path d="M5 7h14M5 12h14M5 17h14" />}
      </svg>
    </span>
  );
}
