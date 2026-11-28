import { ChevronsUpDown, CircleEllipsis, Info, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FitlingCore, WorkoutEntry } from "../core/fitlingCore";
import { supabase } from "../data/supabase";
import { discardWorkout, finishWorkout, logSet, removeSet, type TrainingRows } from "../data/training";
import { parseNumber } from "../format";
import { language, t } from "../i18n";
import { trainingInput } from "../training/input";
import { adviceText, recordText, weight } from "../training/texts";
import { usesPounds } from "../units";
import { ActionSheet } from "../ui/ActionSheet";
import { Alert } from "../ui/Alert";
import { PrimaryButton } from "../ui/Buttons";
import { useDialogFocus } from "../ui/dialogFocus";
import { List, ListRow, ListSection } from "../ui/List";
import { Menu } from "../ui/Menu";
import { NavBar } from "../ui/NavBar";
import { RestTimer } from "../ui/RestTimer";
import { SwipeRow } from "../ui/SwipeRow";
import { ExercisePicker } from "./ExercisePicker";
import { ExerciseSheet } from "./ExerciseProgress";

/** What the user is about to log for one exercise, as typed, in their own unit (WorkoutViewModel.Draft). */
interface Draft {
  weight: string;
  reps: string;
  rpe?: number;
  isWarmup: boolean;
}

const rpeChoices = Array.from({ length: 9 }, (_, index) => 6 + index / 2);

function typed(value: number | undefined): string {
  return value === undefined ? "" : new Intl.NumberFormat(language(), { maximumFractionDigits: 2, useGrouping: false }).format(value);
}

/**
 * A workout in progress (WorkoutView.swift): per exercise the advice, the sets so far and the next set to log, with a
 * rest timer after every working set. The next set is filled in from the advice when the exercise appears, and keeps
 * what the user typed after that.
 */
export function Workout({
  core,
  userID,
  rows,
  sessionID,
  onChanged,
  onClose,
}: {
  core: FitlingCore;
  userID: string;
  rows: TrainingRows;
  sessionID: string;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const pounds = usesPounds();
  const sheet = useRef<HTMLDivElement>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [restEndsAt, setRestEndsAt] = useState<number>();
  const [adding, setAdding] = useState(false);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [records, setRecords] = useState<string[]>([]);
  const [opened, setOpened] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);

  // In the gym the phone lies down between sets: the screen stays on during a workout (UNFORGET A9). The browser lets
  // go of the lock when the app goes to the background, so it is taken again on return.
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    let gone = false;
    const take = async () => {
      if (gone || document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      // One lock at a time: a second request while the first is held would leave the first unreleased.
      if (lock && !lock.released) return;
      try {
        lock = await navigator.wakeLock.request("screen");
      } catch {
        // Refused, for instance by battery saving: the workout works all the same.
      }
      if (gone) void lock?.release();
    };
    void take();
    document.addEventListener("visibilitychange", take);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release();
    };
  }, []);
  useDialogFocus(sheet, () => undefined);

  const input = useMemo(() => trainingInput(userID, rows), [userID, rows]);
  const session = rows.sessions.find((candidate) => candidate.id === sessionID);
  const workout = useMemo(
    () => (session ? core.workout({ training: input, sessionID, added, usesPounds: pounds }) : undefined),
    [core, input, session, sessionID, added, pounds],
  );
  // The next set goes after the last one, also before the read after a quick second set is back.
  const nextPosition = useRef(0);
  const entries = workout?.entries ?? [];
  const sets = rows.sets.filter((set) => set.sessionID === sessionID).sort((a, b) => a.position - b.position);

  // An exercise that appears gets its next set filled in once (WorkoutViewModel.prefill).
  const missing = entries.filter((entry) => drafts[entry.exerciseID] === undefined);
  if (missing.length > 0) {
    setDrafts((shown) => {
      const next = { ...shown };
      for (const entry of missing) {
        next[entry.exerciseID] ??= { weight: typed(entry.draft.weight), reps: typed(entry.draft.reps), isWarmup: false };
      }
      return next;
    });
  }

  const empty: Draft = { weight: "", reps: "", isWarmup: false };
  const draftOf = (entry: WorkoutEntry): Draft => drafts[entry.exerciseID] ?? empty;
  // From the latest drafts, not those of this render: what is typed while a set is saved stays.
  const change = (entry: WorkoutEntry, patch: Partial<Draft>) =>
    setDrafts((shown) => ({ ...shown, [entry.exerciseID]: { ...(shown[entry.exerciseID] ?? empty), ...patch } }));

  function stored(entry: WorkoutEntry) {
    const draft = draftOf(entry);
    const reps = parseNumber(draft.reps);
    return core.loggedSet({
      weight: parseNumber(draft.weight),
      reps: reps === undefined || !Number.isInteger(reps) ? undefined : reps,
      rpe: draft.rpe,
      usesPounds: pounds,
    });
  }

  /** Log is free again once the write is done; reading everything back follows without holding it. True when it worked. */
  async function act(work: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    let done = true;
    try {
      await work();
    } catch (error) {
      done = false;
      setFailed(error instanceof Error ? error.message : "error.server");
    }
    setBusy(false);
    await onChanged();
    return done;
  }

  /** Stores the draft as a set; a working set starts the rest timer, and RPE is asked again for the next one. */
  function log(entry: WorkoutEntry) {
    const set = stored(entry);
    if (!set.canLog || busy) return;
    const draft = draftOf(entry);
    const position = Math.max(nextPosition.current, Math.max(-1, ...sets.map((candidate) => candidate.position)) + 1);
    nextPosition.current = position + 1;
    void act(async () => {
      await logSet(supabase, userID, { sessionID, exerciseID: entry.exerciseID, position, weightKg: set.weightKg, reps: set.reps, rpe: set.rpe, isWarmup: draft.isWarmup }, new Date());
      if (!draft.isWarmup) setRestEndsAt(Date.now() + entry.restSeconds * 1000);
      change(entry, { rpe: undefined });
    });
  }

  function finish() {
    if (!session) return;
    const found = core.workoutRecords({ training: input, sessionID, exerciseIDs: entries.map((entry) => entry.exerciseID) });
    void act(async () => {
      await finishWorkout(supabase, session, new Date());
      setRestEndsAt(undefined);
      if (found.length === 0) onClose();
      else setRecords(found.map((record) => recordText(record.name, record.record, pounds)));
    });
  }

  function discard() {
    setConfirmingDiscard(false);
    const cleanup = core.discardCleanup({ training: input, sessionID });
    // Closed only once it is thrown away: a refusal stays on screen with the workout, to try again.
    void act(() => discardWorkout(supabase, sessionID, cleanup, new Date())).then((done) => done && onClose());
  }

  // The long first-time advice once, at the first exercise it applies to; later ones point back to it.
  const firstNew = entries.find((entry) => entry.advice.kind === "findStartingWeight")?.exerciseID;
  const adviceFor = (entry: WorkoutEntry) =>
    entry.advice.kind === "findStartingWeight" && entry.exerciseID !== firstNew ? t("training.advice.startAgain") : adviceText(entry.advice, pounds);

  return (
    <div ref={sheet} className="sheet workout" role="dialog" aria-modal="true" aria-label={workout?.title ?? t("training.session.free")} tabIndex={-1}>
      <NavBar
        title={workout?.title ?? t("training.session.free")}
        leading={
          <Menu
            label={t("training.workout.options")}
            icon={<CircleEllipsis aria-hidden="true" size={24} strokeWidth={2} />}
            testID="workout.options"
            items={[
              { label: t("training.workout.later"), onSelect: onClose },
              { label: t("training.workout.discard"), onSelect: () => setConfirmingDiscard(true), destructive: true },
            ]}
          />
        }
        trailing={
          <button type="button" className="nav-back nav-action nav-confirm" data-testid="workout.finish" disabled={busy} onClick={finish}>
            {t("training.workout.finish")}
          </button>
        }
      />
      <List>
        {entries.map((entry) => {
          const draft = draftOf(entry);
          const done = sets.filter((set) => set.exerciseID === entry.exerciseID);
          return (
            <ListSection
              key={entry.exerciseID}
              header={
                <span className="row-stack entry-header">
                  <span className="row-headline heavy">{entry.name}</span>
                  <span className="footnote">{t("training.workout.target %lld %lld %lld", entry.rules.targetSets, entry.rules.repMin, entry.rules.repMax)}</span>
                </span>
              }
            >
              <ListRow onClick={() => setOpened(entry.exerciseID)} chevron>
                <span className="icon-label" data-testid={`workout.exercise.${entry.exerciseID}`}>
                  <Info aria-hidden="true" size={22} strokeWidth={2} />
                  <span>{t("training.exercise.explain")}</span>
                </span>
              </ListRow>
              <div className="list-row advice-row">{adviceFor(entry)}</div>
              {done.map((set, index) => (
                <SwipeRow key={set.id} deleteLabel={t("day.delete")} onDelete={() => void act(() => removeSet(supabase, set.id, new Date()))}>
                  <span className="set-row" data-testid="workout.set">
                    <span className="set-number">{index + 1}</span>
                    <span className="set-summary">{t("training.set.summary %@ %lld", weight(set.weightKg, pounds), set.reps)}</span>
                    {set.isWarmup ? (
                      <span className="footnote secondary">{t("training.set.warmup")}</span>
                    ) : (
                      set.rpe !== undefined && (
                        <span className="footnote secondary">
                          {t("training.set.rpe %@", new Intl.NumberFormat(language(), { maximumFractionDigits: 1 }).format(set.rpe))}
                        </span>
                      )
                    )}
                  </span>
                </SwipeRow>
              ))}
              <div className="list-row draft-row">
                <div className="draft-fields">
                  <label className="number-box">
                    <span className="number-box-label">{t("training.set.weight")}</span>
                    <span className="number-box-field">
                      <input
                        inputMode="decimal"
                        aria-label={t("training.set.weight")}
                        placeholder={t("training.set.weight")}
                        data-testid={`workout.weight.${entry.exerciseID}`}
                        value={draft.weight}
                        onChange={(event) => change(entry, { weight: event.target.value })}
                        onKeyDown={(event) => event.key === "Enter" && log(entry)}
                      />
                      <span className="secondary">{pounds ? "lb" : "kg"}</span>
                    </span>
                  </label>
                  <label className="number-box">
                    <span className="number-box-label">{t("training.set.reps")}</span>
                    <span className="number-box-field">
                      <input
                        inputMode="numeric"
                        aria-label={t("training.set.reps")}
                        placeholder={t("training.set.reps")}
                        data-testid={`workout.reps.${entry.exerciseID}`}
                        value={draft.reps}
                        onChange={(event) => change(entry, { reps: event.target.value })}
                        onKeyDown={(event) => event.key === "Enter" && log(entry)}
                      />
                      <span className="secondary">{t("training.set.repsUnit")}</span>
                    </span>
                  </label>
                </div>
                <div className="draft-options">
                  <label className="rpe-field">
                    <span>{t("training.set.rpeLabel")}</span>
                    <span className="picker-value">
                      <select
                        className="picker rpe-picker"
                        value={draft.rpe === undefined ? "" : String(draft.rpe)}
                        onChange={(event) => change(entry, { rpe: event.target.value === "" ? undefined : Number(event.target.value) })}
                      >
                        <option value="">{t("training.set.rpeNone")}</option>
                        {rpeChoices.map((value) => (
                          <option key={value} value={String(value)}>
                            {new Intl.NumberFormat(language(), { maximumFractionDigits: 1 }).format(value)}
                          </option>
                        ))}
                      </select>
                      <ChevronsUpDown className="picker-chevrons" aria-hidden="true" size={14} strokeWidth={2.4} />
                    </span>
                  </label>
                  <label className="toggle-row warmup-toggle">
                    <span>{t("training.set.warmup")}</span>
                    <input type="checkbox" role="switch" className="switch" checked={draft.isWarmup} onChange={(event) => change(entry, { isWarmup: event.target.checked })} />
                  </label>
                </div>
                <PrimaryButton disabled={!stored(entry).canLog || busy} onClick={() => log(entry)} data-testid={`workout.log.${entry.exerciseID}`}>
                  {t("training.set.log")}
                </PrimaryButton>
              </div>
            </ListSection>
          );
        })}
        <ListSection>
          <ListRow onClick={() => setAdding(true)}>
            <span className="inline-action" data-testid="workout.add">
              <Plus aria-hidden="true" size={18} strokeWidth={2.4} />
              <span>{t("training.workout.addExercise")}</span>
            </span>
          </ListRow>
        </ListSection>
      </List>
      {restEndsAt !== undefined && <RestTimer endsAt={restEndsAt} onSkip={() => setRestEndsAt(undefined)} />}
      {adding && (
        <ExercisePicker
          core={core}
          input={input}
          equipment={rows.equipment}
          onCancel={() => setAdding(false)}
          onPick={(exerciseID) => {
            setAdding(false);
            setAdded((shown) => (shown.includes(exerciseID) ? shown : [...shown, exerciseID]));
          }}
        />
      )}
      {confirmingDiscard && (
        <ActionSheet
          title={t("training.workout.discard.title")}
          actions={[{ label: t("training.workout.discard"), destructive: true, onSelect: discard }]}
          onCancel={() => setConfirmingDiscard(false)}
        />
      )}
      {records.length > 0 && (
        <Alert
          title={t("training.records.title")}
          message={records.join("\n")}
          onClose={() => {
            setRecords([]);
            onClose();
          }}
        />
      )}
      {opened && (
        <ExerciseSheet
          label={workout?.title ?? t("training.session.free")}
          core={core}
          userID={userID}
          input={input}
          rows={rows}
          exerciseID={opened}
          onBack={() => setOpened(undefined)}
          onChanged={onChanged}
        />
      )}
      {failed && <Alert title={t(failed)} onClose={() => setFailed(undefined)} />}
    </div>
  );
}
