import { useState } from "react";
import type { FitlingCore, MenuRecipe } from "../core/fitlingCore";
import { logRecipe, type Meal } from "../data/diary";
import { supabase } from "../data/supabase";
import { grams, kcal, parseNumber } from "../format";
import { t } from "../i18n";
import { PrimaryButton } from "../ui/Buttons";
import { List, ListRow, ListSection } from "../ui/List";
import { NavBar } from "../ui/NavBar";

/**
 * How many servings of a recipe, logged straight from the log sheet and not only from the week menu (RecipePortionView
 * on iOS, UNFORGET A7): the recipe's values per serving times the servings.
 */
export function RecipePortion({
  core,
  userID,
  recipe,
  title,
  meal,
  day,
  back,
  onBack,
  onSaved,
}: {
  core: FitlingCore;
  userID: string;
  recipe: MenuRecipe;
  title: string;
  meal: Meal;
  day: string;
  back: string;
  onBack: () => void;
  onSaved: () => void;
}) {
  const [servingsText, setServingsText] = useState("1");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string>();
  const servings = parseNumber(servingsText);
  const perServing = { kcal: recipe.kcalPerServing, proteinG: recipe.proteinGPerServing, carbsG: recipe.carbsGPerServing, fatG: recipe.fatGPerServing };
  const { nutrients, problem } = core.entryEdit({ logged: perServing, quantity: 1, newQuantity: servings });
  const problemText = problem && t(problem === "tooLittle" ? "portion.tooLittle" : "portion.tooMuch");

  async function save() {
    if (!nutrients || servings === undefined || saving) return;
    setSaving(true);
    setFailed(undefined);
    try {
      await logRecipe(supabase, core, { userID, recipe, title, servings, meal, day, now: new Date() });
      onSaved();
    } catch (error) {
      // The servings stay as they were typed, to try again.
      setFailed(error instanceof Error ? error.message : "error.server");
      setSaving(false);
    }
  }

  return (
    <div className="sheet-page" data-page="recipePortion">
      <NavBar title={title} back={back} onBack={onBack} />
      <List>
        <ListSection
          footer={
            problemText ? (
              // Save is off for such an amount; this says why. Screen readers hear it from the field.
              <span aria-hidden="true">{problemText}</span>
            ) : undefined
          }
        >
          <ListRow>
            <label className="labeled">
              <span>{t("portion.unit.serving")}</span>
              <span className="value-input">
                <input
                  className="text-field tabular number-input"
                  inputMode="decimal"
                  data-testid="recipe.servings"
                  aria-invalid={problemText !== undefined}
                  aria-describedby="recipe-portion-problem"
                  value={servingsText}
                  onChange={(event) => setServingsText(event.target.value)}
                />
                {/* Not part of the field's name: that is "Porties". */}
                <span className="secondary" aria-hidden="true">
                  {t("day.entry.servings")}
                </span>
              </span>
            </label>
            {/* Always there, so a screen reader announces the line when it appears while typing. */}
            <span id="recipe-portion-problem" className="visually-hidden" aria-live="polite">
              {problemText ?? ""}
            </span>
          </ListRow>
        </ListSection>
        {nutrients && (
          <ListSection>
            <ListRow>
              <span className="labeled">
                <span>{t("portion.energy")}</span>
                <span className="value">{kcal(nutrients.kcal)}</span>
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
        <ListSection
          footer={
            failed ? (
              <span className="message" role="alert">
                {t(failed)}
              </span>
            ) : undefined
          }
        >
          <div className="button-row">
            <PrimaryButton disabled={!nutrients || saving} data-testid="recipe.save" onClick={() => void save()}>
              {t("portion.save")}
              {saving && <span className="spinner" aria-hidden="true" />}
            </PrimaryButton>
          </div>
        </ListSection>
      </List>
    </div>
  );
}
