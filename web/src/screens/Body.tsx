import { useCallback, useEffect, useRef, useState } from "react";
import type { FitlingCore, IsoDay, MeasurementKind, Targets } from "../core/fitlingCore";
import { addMeasurement, deleteMeasurement, loadMeasurements, type Measurement, measurementKinds } from "../data/body";
import { editedProfile, loadProfile, type Profile, saveProfile } from "../data/profileStore";
import { supabase } from "../data/supabase";
import { today } from "../day";
import { kcal, parseNumber } from "../format";
import { language, t } from "../i18n";
import { usesMetric } from "../units";
import { Alert } from "../ui/Alert";
import { LineChart } from "../ui/LineChart";
import { List, ListRow, ListSection } from "../ui/List";
import { NavBar } from "../ui/NavBar";
import { PickerRow } from "../ui/PickerRow";
import { SwipeRow } from "../ui/SwipeRow";

/**
 * Body weight and circumferences (BodyView on iOS): a chart of one kind, a row to add one and the earlier ones. The
 * user types in their own units; FitlingCore converts and bounds what is stored.
 */
export function Body({ core, userID, onBack }: { core: FitlingCore; userID: string; onBack: () => void }) {
  const metric = usesMetric();
  const [kind, setKind] = useState<MeasurementKind>("weight");
  const [measurements, setMeasurements] = useState<Measurement[]>([]);
  const [value, setValue] = useState("");
  // Undefined while the user leaves it at today: the day is then the one of the moment of adding, also past midnight
  // with the screen still open (UNFORGET S53). A day the user picked stays.
  const [picked, setPicked] = useState<string>();
  const [failed, setFailed] = useState<string>();
  /** A new weight whose daily target the user is asked about (UNFORGET A8). */
  const [weighing, setWeighing] = useState<{ profile: Profile; newTargets: Targets; weightKg: number; before: number }>();
  const symbol = kind === "weight" ? (metric ? "kg" : "lb") : metric ? "cm" : "in";
  const shown = (measurement: Measurement) => core.measurementShown({ value: measurement.value, kind: measurement.kind, usesMetric: metric }).value ?? measurement.value;
  const typed = parseNumber(value);
  const stored = typed === undefined ? undefined : core.measurementStored({ value: typed, kind, usesMetric: metric }).value;

  // Only the newest read is shown: the answer for a kind switched away from never overwrites the one picked last.
  const reads = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++reads.current;
    try {
      const next = await loadMeasurements(supabase, kind);
      if (mine === reads.current) setMeasurements(next);
    } catch (error) {
      if (mine === reads.current) setFailed(error instanceof Error ? error.message : "error.server");
    }
  }, [kind]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function act(work: () => Promise<unknown>) {
    try {
      await work();
    } catch (error) {
      setFailed(error instanceof Error ? error.message : "error.server");
    }
    await reload();
  }

  /**
   * Only the newest weight is the weight now: one for an earlier day leaves the profile as it is (ProfileViewModel
   * .targetsAfterWeighing). Targets that follow the plan and move noticeably are asked about; otherwise the weight goes
   * into the profile at once, targets that follow the plan with it and targets set by hand stay.
   */
  async function weighed(weightKg: number, day: IsoDay) {
    // Read again, not from the list on screen: that can still be loading, and another device can have weighed since
    // (review of Fable 5.2 on PR #75).
    const weights = await loadMeasurements(supabase, "weight");
    if (weights.some((measurement) => measurement.measuredOn > day)) return;
    const profile = await loadProfile(supabase, userID);
    // A weight the profile cannot hold would be refused there.
    if (!core.bodyInput({ usesMetric: true, stored: { heightCm: profile.body.heightCm, weightKg } }).weightValid) return;
    const body = { ...profile.body, weightKg };
    const edit = editedProfile(profile, body, core.dailyPlan({ ...body, today: today() }).targets);
    // A little more or less on the scale follows quietly, as editing the profile does: weighing every day would
    // otherwise ask every day (NutritionEngine.asksAfterWeighing).
    const asks = edit.newTargets !== undefined && Math.abs(edit.newTargets.kcal - profile.targets.kcal) >= core.profileRules().weighInAskKcal;
    if (asks && edit.newTargets) {
      setWeighing({ profile: edit.profile, newTargets: edit.newTargets, weightKg, before: profile.targets.kcal });
      return;
    }
    // This weight is the weight now: a question still open about an earlier one would otherwise write that one back
    // (review of Fable 5.2 on PR #96).
    setWeighing(undefined);
    await saveProfile(supabase, edit.profile, { newTargets: edit.newTargets, today: today(), now: new Date() });
  }

  // One measurement at a time: a double tap stores it once. Only while it is stored: the profile follows after it, and a
  // measurement added meanwhile would otherwise be dropped without a word (UNFORGET S67).
  const adding = useRef(false);
  // The profile follows one weight after the other, so the last weight added is the one it keeps.
  const following = useRef(Promise.resolve());
  function add() {
    if (stored === undefined || adding.current) return;
    adding.current = true;
    void (async () => {
      const now = today();
      const day = picked ?? now;
      let added = false;
      await act(async () => {
        added = await addMeasurement(supabase, userID, { kind, value: stored, day, today: now }, new Date());
        if (added) setValue("");
      }).finally(() => {
        adding.current = false;
      });
      // The measurement is stored and shown: a profile that cannot be read or written now follows at the next weighing,
      // and is not told as if the measurement failed, which would invite adding it twice (review of Fable 5.2 on PR #75).
      if (added && kind === "weight") following.current = following.current.then(() => weighed(stored, day).catch(() => undefined));
    })();
  }

  const number = new Intl.NumberFormat(language(), { maximumFractionDigits: 1 });
  const date = new Intl.DateTimeFormat(language(), { day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="tab-page pushed" data-page="body">
      <NavBar title={t("body.title")} back={t("training.title")} onBack={onBack} large />
      <List>
        <ListSection>
          <PickerRow label={t("body.kind")} value={kind} options={measurementKinds.map((option) => [option, t(`body.${option}`)])} onChange={setKind} />
          {measurements.length >= 2 && (
            <div className="list-row chart-row">
              <LineChart
                points={measurements.map((measurement) => ({ day: measurement.measuredOn, value: shown(measurement) }))}
                unit={symbol}
                label={t(`body.${kind}`)}
                height={180}
                showsPoints={false}
                includesZero={false}
              />
            </div>
          )}
        </ListSection>
        <ListSection header={t("body.new")}>
          <ListRow>
            <span className="value-field">
              <input
                className="text-field large-value"
                inputMode="decimal"
                aria-label={t("body.value")}
                placeholder={t("body.value")}
                data-testid="body.value"
                value={value}
                onChange={(event) => setValue(event.target.value)}
              />
              <span className="secondary">{symbol}</span>
            </span>
          </ListRow>
          <ListRow>
            <label className="labeled picker-row">
              <span>{t("body.date")}</span>
              <input
                className="picker"
                type="date"
                max={today()}
                value={picked ?? today()}
                // Emptied by hand, the field is today again: a measurement needs a day.
                onChange={(event) => setPicked(event.target.value === "" || event.target.value === today() ? undefined : event.target.value)}
              />
            </label>
          </ListRow>
          <ListRow onClick={add} disabled={stored === undefined}>
            <span data-testid="body.add">{t("body.add")}</span>
          </ListRow>
        </ListSection>
        {measurements.length > 0 && (
          <ListSection header={t("body.history")}>
            {[...measurements].reverse().map((measurement) => (
              <SwipeRow key={measurement.id} deleteLabel={t("day.delete")} onDelete={() => void act(() => deleteMeasurement(supabase, measurement.id, new Date()))}>
                <span className="labeled-row" data-testid="body.measurement">
                  <span>{date.format(new Date(`${measurement.measuredOn}T12:00:00`))}</span>
                  <span className="value">{`${number.format(shown(measurement))} ${symbol}`}</span>
                </span>
              </SwipeRow>
            ))}
          </ListSection>
        )}
      </List>
      {weighing && (
        <Alert
          title={t("body.targets.title")}
          message={t(
            "body.targets.message %@ %@ %@",
            `${number.format(core.measurementShown({ value: weighing.weightKg, kind: "weight", usesMetric: metric }).value ?? weighing.weightKg)} ${metric ? "kg" : "lb"}`,
            kcal(weighing.newTargets.kcal),
            kcal(weighing.before),
          )}
          actions={[
            {
              label: t("body.targets.update"),
              onSelect: () => {
                const { profile, newTargets } = weighing;
                setWeighing(undefined);
                void act(() => saveProfile(supabase, profile, { newTargets, today: today(), now: new Date() }));
              },
            },
          ]}
          cancelLabel={t("body.targets.later")}
          onClose={() => setWeighing(undefined)}
        />
      )}
      {failed && <Alert title={t(failed)} onClose={() => setFailed(undefined)} />}
    </div>
  );
}
