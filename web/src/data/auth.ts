import { AuthApiError, AuthRetryableFetchError, AuthWeakPasswordError, type SupabaseClient } from "@supabase/supabase-js";

export type AuthState =
  | { kind: "loading" }
  | { kind: "signedOut" }
  | { kind: "awaitingEmailVerification"; email: string }
  | { kind: "signedIn"; userID: string; email: string };

/**
 * The String Catalog key for what went wrong, the same as AuthFailure.messageKey on iOS
 * (AuthViewModels.swift). Thrown as the Error's message, so a form shows `t(error.message)`.
 */
export function failureKey(error: unknown): string {
  if (error instanceof AuthWeakPasswordError) return "auth.error.weakPassword";
  if (error instanceof AuthRetryableFetchError || error instanceof TypeError) return "error.network";
  if (error instanceof AuthApiError) {
    if (error.status === 429 || error.code === "over_request_rate_limit" || error.code === "over_email_send_rate_limit") {
      return "auth.error.rateLimited";
    }
    if (error.code === "invalid_credentials") return "auth.error.invalidCredentials";
    if (error.code === "user_already_exists") return "auth.error.userExists";
    if (error.code === "email_not_confirmed") return "auth.error.emailNotConfirmed";
    if (error.code === "weak_password") return "auth.error.weakPassword";
  }
  return "error.server";
}

/** Signing in with email and password, as AuthService.swift does for the iOS app. */
export class AuthService {
  state: AuthState = { kind: "loading" };
  private listeners = new Set<(state: AuthState) => void>();

  constructor(
    readonly client: SupabaseClient,
    /** Where the links in the mails lead back to: the web app itself. */
    readonly redirectTo: string,
    /** Removes the session stored in this browser, for signing out without a connection. */
    private readonly forgetSession: () => void = () => undefined,
    /** The user of the session stored in this browser, if there is one. */
    private readonly storedUser: () => { id: string; email?: string } | undefined = () => undefined,
    /** The browser knows there is no network. */
    noNetwork: () => boolean = () => false,
  ) {
    // Without a network supabase-js reports the stored session only after it gave up refreshing an expired token,
    // half a minute or more; the app opens on what this browser has straight away.
    const stored = noNetwork() ? storedUser() : undefined;
    if (stored) this.state = { kind: "signedIn", userID: stored.id, email: stored.email ?? "" };
    client.auth.onAuthStateChange((event, session) => {
      // Opening the app without a connection after its token ran out: the token cannot be refreshed, but the session
      // is still there and is refreshed once the connection is back. The user stays signed in, as on the iPhone; a
      // session the server turned down is removed first, so that one does not count.
      const user = session?.user ?? (event === "INITIAL_SESSION" ? this.storedUser() : undefined);
      if (user) {
        this.set({ kind: "signedIn", userID: user.id, email: user.email ?? "" });
      } else if (this.state.kind !== "awaitingEmailVerification") {
        this.set({ kind: "signedOut" });
      }
    });
  }

  subscribe(listener: (state: AuthState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A repeat of the same state (a tab that comes back, a refreshed token) is no change and is not passed on. */
  private set(state: AuthState) {
    if (JSON.stringify(state) === JSON.stringify(this.state)) return;
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }

  /** Runs a Supabase call; any failure becomes an Error whose message is the String Catalog key. */
  private async run<R extends { error: unknown }>(work: () => Promise<R>): Promise<R> {
    let result: R;
    try {
      result = await work();
    } catch (error) {
      throw new Error(failureKey(error));
    }
    if (result.error) throw new Error(failureKey(result.error));
    return result;
  }

  /** With email confirmation on there is no session yet: the user waits for the link. */
  async signUp(email: string, password: string): Promise<void> {
    let data;
    try {
      ({ data } = await this.run(() => this.client.auth.signUp({ email, password, options: { emailRedirectTo: this.redirectTo } })));
    } catch (error) {
      if (!(error instanceof Error && error.message === "auth.error.userExists")) throw error;
      // Already an account for this address (email confirmation off): the same password signs in, as someone who
      // forgot they signed up expects. Otherwise the form says there is an account (UNFORGET A1).
      try {
        await this.signIn(email, password);
        return;
      } catch (signInError) {
        // Only a wrong password means "there is an account"; another reason, such as the network, is told as it is
        // (review of Fable 5.2 on PR #70).
        if (signInError instanceof Error && signInError.message === "auth.error.invalidCredentials") {
          throw new Error("auth.error.userExists");
        }
        throw signInError;
      }
    }
    if (data.session?.user) {
      this.set({ kind: "signedIn", userID: data.session.user.id, email });
    } else {
      this.set({ kind: "awaitingEmailVerification", email });
    }
  }

  async signIn(email: string, password: string): Promise<void> {
    const { data } = await this.run(() => this.client.auth.signInWithPassword({ email, password }));
    if (!data.user) throw new Error("error.server");
    this.set({ kind: "signedIn", userID: data.user.id, email: data.user.email ?? email });
  }

  /**
   * Only this browser, as AuthService.swift with scope .local: the user's other devices stay signed in. Without a
   * connection it signs out all the same, as on iOS: the stored session is forgotten and no longer refreshed.
   */
  async signOut(): Promise<void> {
    let error: unknown;
    try {
      ({ error } = await this.client.auth.signOut({ scope: "local" }));
    } catch (thrown) {
      error = thrown;
    }
    if (error) {
      if (failureKey(error) !== "error.network") throw new Error(failureKey(error));
      await this.client.auth.stopAutoRefresh();
      this.forgetSession();
    }
    this.set({ kind: "signedOut" });
  }

  async sendPasswordReset(email: string): Promise<void> {
    await this.run(() => this.client.auth.resetPasswordForEmail(email, { redirectTo: this.redirectTo }));
  }

  async updatePassword(password: string): Promise<void> {
    await this.run(() => this.client.auth.updateUser({ password }));
  }

  async resendVerification(email: string): Promise<void> {
    await this.run(() => this.client.auth.resend({ type: "signup", email, options: { emailRedirectTo: this.redirectTo } }));
  }

  /** Back to Welkom from "confirm your email", for example after a typo in the address. */
  leaveVerification(): void {
    if (this.state.kind === "awaitingEmailVerification") this.set({ kind: "signedOut" });
  }
}
