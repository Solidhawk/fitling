import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AuthService, type AuthState } from "./data/auth";
import { useCoreFailure } from "./core/useCore";
import { deleteAccount } from "./data/account";
import { keepPhotosFor } from "./data/photoOwner";
import { flush, noNetwork, retryWaiting, setOfflineUser } from "./data/offline";
import { lookUp } from "./data/profile";
import { stopPushHere } from "./data/push";
import { sessionKey, storedUser, supabase } from "./data/supabase";
import { Home } from "./Home";
import { t } from "./i18n";
import { installGuide, thisDevice } from "./install";
import { Alert } from "./ui/Alert";
import { RulesLoading, useRulesCover } from "./ui/RulesLoading";
import { InstallApp, listenForInstallOffer } from "./screens/InstallApp";
import { NeedsConnection } from "./screens/NeedsConnection";
import { Onboarding } from "./screens/Onboarding";
import { PartnerSetup } from "./screens/PartnerSetup";
import { ResetPassword } from "./screens/ResetPassword";
import { type Lookup, type Screen, screenFor } from "./screens/route";
import { VerifyEmail } from "./screens/VerifyEmail";
import { Welcome } from "./screens/Welcome";

const auth = new AuthService(
  supabase,
  `${location.origin}${import.meta.env.BASE_URL}`,
  () => localStorage.removeItem(sessionKey),
  storedUser,
  noNetwork,
);

/** Opened in the browser of a phone or tablet rather than from its home screen: the steps to get it there. */
const guide = installGuide(thisDevice());
if (guide) listenForInstallOffer();

// An old or used link from an email comes back with an error instead of a session. Read before Supabase handles the
// address, on the same turn as its client is made, and taken out of it, so the screen says it once and not again on
// every reload (review of Fable 5.2 on PR #89).
const linkFailed = guide !== undefined && /(^#|&)error_code=/.test(location.hash);
if (linkFailed) history.replaceState(history.state, "", location.pathname + location.search);

/** Picks the screen from the session and what the server has, as RootView and RootViewModel on iOS. */
export function App() {
  const [authState, setAuthState] = useState<AuthState>(auth.state);
  const [lookup, setLookup] = useState<Lookup>({ kind: "pending" });
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });
  const [resettingPassword, setResettingPassword] = useState(false);
  const [deletionFailed, setDeletionFailed] = useState(false);
  const [installNotice, setInstallNotice] = useState(linkFailed ? "install.linkFailed" : undefined);

  useEffect(() => {
    const unsubscribe = auth.subscribe(setAuthState);
    // The first event may have come before this subscription.
    setAuthState(auth.state);
    return unsubscribe;
  }, []);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setResettingPassword(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userID = authState.kind === "signedIn" ? authState.userID : undefined;

  // Nobody signed in, also after a session that ended by itself: no reminders with a partner's name and mood come to
  // this browser any more, as RootViewModel empties them on iOS.
  useEffect(() => {
    if (authState.kind === "signedOut") void stopPushHere().catch(() => undefined);
  }, [authState.kind]);

  // Progress photos and what is kept for without a connection live in this browser alone and belong to the user who
  // made them (RootViewModel.eraseLocalData). What waits is sent at sign-in, when the connection comes back, when the
  // app comes to the front, and every half minute while it is open.
  useEffect(() => {
    setOfflineUser(userID);
    if (!userID) return;
    void keepPhotosFor(userID);
    const send = () => void flush(supabase).catch(() => undefined);
    const visible = () => document.visibilityState === "visible" && send();
    send();
    window.addEventListener("online", send);
    document.addEventListener("visibilitychange", visible);
    const stopRetrying = retryWaiting(supabase, 30_000);
    return () => {
      window.removeEventListener("online", send);
      document.removeEventListener("visibilitychange", visible);
      stopRetrying();
    };
  }, [userID]);
  const currentUser = useRef(userID);
  currentUser.current = userID;

  // Asked again only when another user signs in; an answer for a user who is no longer signed in is dropped.
  const refresh = useCallback(async () => {
    setLookup({ kind: "pending" });
    if (!userID) return;
    let answer: Lookup;
    try {
      answer = await lookUp(supabase, userID);
    } catch {
      answer = { kind: "failed" };
    }
    if (currentUser.current === userID) setLookup(answer);
  }, [userID]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    setScreen((current) => screenFor(authState, lookup, current));
  }, [authState, lookup]);

  // The screens after sign-in need the rules; without them there is nothing to show but "no connection".
  const needsRules = !guide && (screen.kind === "onboarding" || screen.kind === "partnerSetup" || screen.kind === "home");
  const rules = useCoreFailure(needsRules);

  // Signed in before the rules are there (a slow connection, the first time): how far they are, not a bare spinner.
  // The screens under it are out of reach of the keyboard and screen readers meanwhile (review of Fable 5.2 on PR
  // #74); React 18 does not know `inert`, so it is set on the element.
  const covered = useRulesCover(needsRules && !rules.loaded && !rules.failed);
  const screens = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    screens.current?.toggleAttribute("inert", covered);
  }, [covered]);

  // In the browser of a phone the app only shows the way to the home screen. The link in a reset email still opens
  // here, since the app on the home screen never gets it: the new password is set over this screen, and then this
  // browser signs out again, so nothing of the app runs behind it.
  if (guide) {
    const leave = (notice?: string) => {
      setResettingPassword(false);
      setInstallNotice(notice);
      void auth.signOut().catch(() => undefined);
    };
    return (
      <>
        <InstallApp guide={guide} notice={installNotice} />
        {resettingPassword && <ResetPassword auth={auth} onDone={() => leave("install.passwordChanged")} onCancel={() => leave()} />}
      </>
    );
  }

  return (
    <>
      {covered && <RulesLoading />}
      <div className="app-screens" ref={screens}>
        {screen.kind === "loading" && (
          <main className="screen loading" data-screen="loading" aria-busy="true">
            <span className="spinner" role="progressbar" aria-label={t("common.loading")} />
          </main>
        )}
        {screen.kind === "welcome" && <Welcome auth={auth} />}
        {screen.kind === "verifyEmail" && <VerifyEmail key={screen.email} auth={auth} email={screen.email} />}
        {(screen.kind === "needsConnection" || (needsRules && rules.failed)) && (
          <NeedsConnection
            onRetry={() => {
              rules.retry();
              void refresh();
            }}
          />
        )}
        {screen.kind === "onboarding" && !rules.failed && (
          <Onboarding
            key={screen.userID}
            userID={screen.userID}
            onFinished={() => void refresh()}
            onDeleteAccount={() => deleteAccount(supabase, auth).catch(() => setDeletionFailed(true))}
          />
        )}
        {screen.kind === "partnerSetup" && !rules.failed && <PartnerSetup key={screen.userID} userID={screen.userID} onFinished={() => void refresh()} />}
        {screen.kind === "home" && !rules.failed && <Home key={screen.userID} userID={screen.userID} auth={auth} />}
        {deletionFailed && <Alert title={t("error.server")} onClose={() => setDeletionFailed(false)} />}
        {resettingPassword && (
          <ResetPassword auth={auth} onDone={() => setResettingPassword(false)} onCancel={() => setResettingPassword(false)} />
        )}
      </div>
    </>
  );
}
