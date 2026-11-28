import { useState } from "react";
import type { FitlingCore } from "../core/fitlingCore";
import { type FoodEntry, type Meal, meals, updateEntry } from "../data/diary";
import { supabase } from "../data/supabase";
import { decimal, grams, kcal, parseNumber } from "../format";
import { t } from "../i18n";
import { FormSheet } from "../ui/FormSheet";
import { ListRow, ListSection } from "../ui/List";
import { Segmented } from "../ui/Segmented";

/**
 * A logged entry with another amount or in another meal (EntryEditView.swift, UNFORGET A6). What it holds scales from
 * what it was logged with, so the form works without the product, also when that product has changed or is gone.
 */
export function EntryEdit({ core, entry, onClose, onSaved }: { core: FitlingCore; entry: FoodEntry; onClose: () => void; onSaved: () => void }) {
  const [quantityText, setQuantityText] = useState(decimal(entry.quantity, 1));
  const [meal, setMeal] = useState<Meal>(entry.meal);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string>();
  const quantity = parseNumber(quantityText);
  const logged = { kcal: entry.kcal, proteinG: entry.proteinG, carbsG: entry.carbsG, fatG: entry.fatG };
  const { nutrients, problem } = core.entryEdit({ logged, quantity: entry.quantity, newQuantity: quantity });
  const problemText = problem && t(problem === "tooLittle" ? "portion.tooLittle" : "portion.tooMuch");
  const unit = entry.quantityUnit === "serving" ? t("entry.edit.servings") : entry.quantityUnit === "ml" ? "ml" : "g";

  async function save() {
    if (!nutrients || quantity === undefined || saving) return;
    setSaving(true);
    setFailed(undefined);
    try {
      await updateEntry(supabase, core, entry, { quantity, meal }, new Date());
      onSaved();
    } catch (error) {
      // The form stays as it was typed, to try again.
      setFailed(error instanceof Error ? error.message : "error.server");
      setSaving(false);
    }
  }

  return (
    <FormSheet title={entry.name} saveLabel={t("common.save")} canSave={nutrients !== undefined && !saving} onSave={() => void save()} onCancel={onClose}>
      <ListSection
        footer={
          problemText ? (
            // Save is off for such an amount; this says why. Screen readers hear it from the field.
            <span data-testid="entry.edit.problem" aria-hidden="true">
              {problemText}
            </span>
          ) : undefined
        }
      >
        <ListRow>
          <label className="labeled">
            <span>{t("portion.quantity")}</span>
            <span className="value-input">
              <input
                className="text-field tabular number-input"
                inputMode="decimal"
                data-testid="entry.edit.quantity"
                aria-invalid={problemText !== undefined}
                aria-describedby="entry-edit-problem"
                value={quantityText}
                onChange={(event) => setQuantityText(event.target.value)}
              />
              <span className="secondary">{unit}</span>
            </span>
          </label>
          {/* Always there, so a screen reader announces the line when it appears while typing. */}
          <span id="entry-edit-problem" className="visually-hidden" aria-live="polite">
            {problemText ?? ""}
          </span>
        </ListRow>
      </ListSection>
      <ListSection>
        <ListRow>
          <Segmented label={t("entry.edit.meal")} value={meal} options={meals.map((option) => [option, t(`meal.${option}`)])} onChange={setMeal} />
        </ListRow>
      </ListSection>
      {nutrients && (
        <ListSection>
          <ListRow>
            <span className="labeled">
              <span>{t("portion.energy")}</span>
              <span className="value" data-testid="entry.edit.energy">
                {kcal(nutrients.kcal)}
              </span>
            </span>
          </ListRow>
          {(
            [
              ["targets.protein", nutrients.proteinG],
              ["targets.carbs", nutrients.carbsG],
              ["targets.fat", nutrients.fatG],
            ] as const
          ).map(([key, value]) => (
            <ListRow key={key}>
              <span className="labeled">
                <span>{t(key)}</span>
                {value === undefined ? <span className="secondary">{t("portion.unknown")}</span> : <span className="tabular">{grams(value)}</span>}
              </span>
            </ListRow>
          ))}
        </ListSection>
      )}
      {failed && (
        <ListSection
          footer={
            <span className="message" role="alert">
              {t(failed)}
            </span>
          }
        />
      )}
    </FormSheet>
  );
}
