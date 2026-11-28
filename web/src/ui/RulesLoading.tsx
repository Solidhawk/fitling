import { useEffect, useState } from "react";
import { useCoreProgress } from "../core/useCore";
import { t } from "../i18n";

/** Shown only when the rules take longer than this: read from the device they are there before anyone notices. */
const noticeableMs = 800;

/** True once the screens have waited for the rules for longer than `noticeableMs`; false again once they are there. */
export function useRulesCover(waiting: boolean): boolean {
  const [noticeable, setNoticeable] = useState(false);
  useEffect(() => {
    if (!waiting) {
      setNoticeable(false);
      return;
    }
    const timer = setTimeout(() => setNoticeable(true), noticeableMs);
    return () => clearTimeout(timer);
  }, [waiting]);
  return waiting && noticeable;
}

/**
 * Over the app while the rules are still coming down after sign-in, the first time on a slow connection: what is
 * happening and how far it is, instead of a bare spinner (UNFORGET A14). The screens under it wait for the rules too,
 * and are out of reach meanwhile (App, inert). A status, so a screen reader says it.
 */
export function RulesLoading() {
  const progress = useCoreProgress();
  const percent = progress === undefined ? undefined : Math.round(progress * 100);
  return (
    <div className="rules-loading" role="status" data-screen="rulesLoading">
      <p className="rules-loading-title" id="rules-loading-title">
        {t("app.loadingRules")}
      </p>
      <div
        className="rules-loading-bar"
        role="progressbar"
        aria-labelledby="rules-loading-title"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span className={percent === undefined ? "rules-loading-fill unknown" : "rules-loading-fill"} style={percent === undefined ? undefined : { width: `${percent}%` }} />
      </div>
      <p className="footnote secondary">{t("app.loadingRules.once")}</p>
    </div>
  );
}
