import { CookingPot, Repeat, ScanBarcode, Search, SquarePen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FitlingCore, IsoDay, MenuRecipe, RecipeSummary } from "../core/fitlingCore";
import { favoriteProducts, type FoodEntry, logAgain, type Meal, mealAgain, recentProducts, usualProducts } from "../data/diary";
import { lookUp } from "../data/lookup";
import { loadMenu } from "../data/menu";
import { type OpenFoodFactsHit, searchOpenFoodFacts } from "../data/openFoodFacts";
import { onlineSearchMinimum, type Product, productName, searchProducts } from "../data/products";
import { supabase } from "../data/supabase";
import { useHistoryStack } from "../historyStack";
import { addDays, today } from "../day";
import { kcal } from "../format";
import { language, t } from "../i18n";
import { Alert } from "../ui/Alert";
import { useDialogFocus } from "../ui/dialogFocus";
import { List, ListRow, ListSection } from "../ui/List";
import { NavBar } from "../ui/NavBar";
import { ProductRow } from "../ui/ProductRow";
import { AddProduct } from "./AddProduct";
import { Portion } from "./Portion";
import { RecipePortion } from "./RecipePortion";
import { RecipePicker } from "./Recipes";
import { Scan } from "./Scan";

type Step =
  | { kind: "list" }
  | { kind: "portion"; product: Product }
  | { kind: "addProduct"; gtin?: string }
  | { kind: "recipes"; recipes: RecipeSummary[]; rows: MenuRecipe[] }
  | { kind: "recipe"; recipe: MenuRecipe; title: string };

/** What a scan led to that needs the user: nobody knows the barcode, or there is no connection. */
type ScanAlert = { kind: "unknown"; gtin: string } | { kind: "unavailable" };

/**
 * Choosing what to log: search by name, recent products, favourites, a scanned barcode or an own product; then the
 * portion (LogFoodView.swift). A sheet with its own stack; swiping back goes one screen back.
 */
export function LogFood({ core, userID, meal, day, onClose }: { core: FitlingCore; userID: string; meal: Meal; day: string; onClose: () => void }) {
  const [stack, setStack] = useState<Step[]>([{ kind: "list" }]);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<Product[]>([]);
  // What the user usually eats at this meal (FoodDiary.usualProducts); not under Recent as well.
  const [usual, setUsual] = useState<Product[]>([]);
  const [favorites, setFavorites] = useState<Product[]>([]);
  /** The same meal as on an earlier day, to log again with one tap (UNFORGET A7). */
  const [again, setAgain] = useState<{ day: IsoDay; entries: FoodEntry[] }>();
  const [logging, setLogging] = useState(false);
  // Both lists were read: "Nog niets gelogd" is then true when both are empty.
  const [listsRead, setListsRead] = useState(false);
  const [results, setResults] = useState<{ own: Product[]; online: Product[] }>({ own: [], online: [] });
  const [searching, setSearching] = useState(false);
  // What Open Food Facts finds by name (LogFoodViewModel.openFoodFactsResults): it comes in on its own, as it takes
  // longer than Fitling's own products.
  const [openFoodFacts, setOpenFoodFacts] = useState<{ hits: OpenFoodFactsHit[]; failed?: true }>({ hits: [] });
  const [searchingOpenFoodFacts, setSearchingOpenFoodFacts] = useState(false);
  // The hit being looked up, which shows a spinner until its portion opens.
  const [lookingUpGtin, setLookingUpGtin] = useState<string>();
  const [scanning, setScanning] = useState(false);
  const [scanAlert, setScanAlert] = useState<ScanAlert>();
  const [failed, setFailed] = useState<string>();
  const sheet = useRef<HTMLDivElement>(null);
  const lookingUp = useRef(false);
  // Shown in the scan sheet while a code is looked up, so the camera does not seem dead (UNFORGET A3).
  const [isLookingUp, setIsLookingUp] = useState(false);
  const step = stack[stack.length - 1];
  // Cancel, Escape and saving close the sheet through the history as well, so its screens leave nothing behind there;
  // once, or a second press would go back past the page under the sheet.
  const closing = useRef(false);
  const push = (next: Step) => setStack((current) => [...current, next]);
  // The list counts as a screen too: Back on it closes the sheet, as swiping a sheet down on the iPhone (UNFORGET S40).
  const back = useHistoryStack(stack.length, (depth) => {
    if (depth === 0) {
      onClose();
      return;
    }
    // Back to a screen of the sheet, not out of it: closing can be asked for again.
    closing.current = false;
    setStack((current) => current.slice(0, depth));
  });
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    history.go(-stack.length);
  };
  useDialogFocus(sheet, close);
  // The next step replaces the row that was tapped: the focus goes to its title, as a pushed screen on the iPhone and
  // each step of the onboarding, not to the page behind the sheet.
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    sheet.current?.querySelector<HTMLElement>(".nav-title")?.focus();
  }, [step]);

  useEffect(() => {
    // Each list shows as it comes, and one that cannot be read does not hide the other. "Nog niets gelogd" only once
    // both were read: after a failed read it would not be true.
    void Promise.all([recentProducts(supabase, core).then(setRecent), favoriteProducts(supabase).then(setFavorites)]).then(
      () => setListsRead(true),
      (error: unknown) => setFailed(error instanceof Error ? error.message : "error.server"),
    );
    // What is usual at this meal is an extra: when it cannot be read, for example without a connection before this
    // meal's sheet was ever opened, the sheet works without it (review of Fable 5.2 on PR #85).
    usualProducts(supabase, core, meal).then(setUsual, () => setUsual([]));
  }, [core, meal]);
  const recentNotUsual = recent.filter((product) => !usual.some((other) => other.id === product.id));

  // Nothing to offer when it cannot be read: the rest of the sheet works without it.
  useEffect(() => {
    let current = true;
    mealAgain(supabase, core, meal, day).then(
      (found) => current && setAgain(found),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [core, meal, day]);

  /**
   * Shared and own recipes, as the menu orders them, to log one straight away (UNFORGET A7). The row waits while they
   * are read, and a screen opened meanwhile is not covered by the picker (review of Fable 5.2 on PR #79).
   */
  const [openingRecipes, setOpeningRecipes] = useState(false);
  async function openRecipes() {
    if (openingRecipes) return;
    setOpeningRecipes(true);
    const depth = stack.length;
    try {
      const { steps: _, ...menu } = await loadMenu(supabase, today());
      const overview = core.menuOverview({ menu: { userID, today: today(), languages: [...navigator.languages], ...menu } });
      setStack((current) => (current.length === depth ? [...current, { kind: "recipes", recipes: overview.recipes, rows: menu.recipes }] : current));
    } catch (error) {
      setFailed(error instanceof Error ? error.message : "error.server");
    } finally {
      setOpeningRecipes(false);
    }
  }

  async function repeat() {
    if (!again || logging) return;
    setLogging(true);
    try {
      await logAgain(supabase, userID, again.entries, meal, day, new Date());
      close();
    } catch (error) {
      setFailed(error instanceof Error ? error.message : "error.server");
      setLogging(false);
    }
  }

  const againTitle =
    again &&
    // Yesterday as the user lives it, not the day before the one shown (review of Fable 5.2 on PR #77).
    (again.day === addDays(today(), -1)
      ? t("log.again.yesterday")
      : t("log.again.day %@", new Intl.DateTimeFormat(language(), { weekday: "long" }).format(new Date(`${again.day}T12:00:00`))));

  // Waits for a pause in typing, so every keystroke does not search online; an answer to an older term is dropped.
  useEffect(() => {
    if (query.trim() === "") {
      setResults({ own: [], online: [] });
      setOpenFoodFacts({ hits: [] });
      // An answer still on its way no longer counts, so it does not end the spinner either (review of Fable 5.2 on
      // PR #91).
      setSearchingOpenFoodFacts(false);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      // One letter stays in this browser, for Open Food Facts too (UNFORGET A2).
      if (core.searchKey({ text: query }).key.length >= onlineSearchMinimum) {
        setSearchingOpenFoodFacts(true);
        searchOpenFoodFacts(supabase, query)
          .then(
            (found) => current && setOpenFoodFacts(found),
            () => current && setOpenFoodFacts({ hits: [], failed: true }),
          )
          .finally(() => current && setSearchingOpenFoodFacts(false));
      } else {
        setOpenFoodFacts({ hits: [] });
        setSearchingOpenFoodFacts(false);
      }
      setSearching(true);
      searchProducts(supabase, core, query, [...favorites, ...recent])
        .then(
          (found) => {
            if (!current) return;
            setResults(found);
            if (found.failed) setFailed(found.failed);
          },
          (error: unknown) => current && setFailed(error instanceof Error ? error.message : "error.server"),
        )
        .finally(() => current && setSearching(false));
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, core, favorites, recent]);

  /** A barcode from the camera or typed in (LogFoodViewModel.handleScan); while one is looked up, the camera waits. */
  async function handleScan(code: string) {
    // While an alert about the last code is open, the camera waits too.
    if (lookingUp.current || scanAlert) return;
    lookingUp.current = true;
    setIsLookingUp(true);
    try {
      const result = await lookUp(supabase, core, code, new Date());
      if (result.kind === "found") {
        setScanning(false);
        push({ kind: "portion", product: result.product });
      } else if (result.kind === "notFound") {
        setScanAlert({ kind: "unknown", gtin: result.gtin });
      } else if (result.kind === "unavailable") {
        setScanAlert({ kind: "unavailable" });
      }
    } catch (error) {
      setFailed(error instanceof Error ? error.message : "error.server");
    } finally {
      lookingUp.current = false;
      setIsLookingUp(false);
    }
  }

  /** A hit of Open Food Facts is looked up as a scanned barcode: the portion opens once Fitling has the product. */
  async function chooseHit(hit: OpenFoodFactsHit) {
    if (lookingUp.current) return;
    setLookingUpGtin(hit.gtin);
    try {
      await handleScan(hit.gtin);
    } finally {
      setLookingUpGtin(undefined);
    }
  }

  // A product the list already shows (the same barcode) is not shown again under Open Food Facts.
  const shownGtins = new Set([...results.own, ...results.online].flatMap((product) => (product.gtin ? [product.gtin] : [])));
  const openFoodFactsHits = openFoodFacts.hits.filter((hit) => !shownGtins.has(hit.gtin));

  const title = t(`meal.${meal}`);
  const productSection = (key: string, products: Product[]) =>
    products.length > 0 && (
      <ListSection header={t(key)}>
        {products.map((product) => (
          <ProductRow
            key={product.id}
            name={productName(core, product)}
            brand={product.brand}
            kcal100={product.kcal100}
            unit={product.quantityUnit}
            imageURL={product.imageURL}
            onClick={() => push({ kind: "portion", product })}
          />
        ))}
      </ListSection>
    );

  return (
    <div ref={sheet} className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-screen="logFood">
      {step.kind === "portion" && (
        <Portion
          key={step.product.id}
          core={core}
          userID={userID}
          product={step.product}
          meal={meal}
          day={day}
          back={title}
          onBack={back}
          onSaved={close}
        />
      )}
      {step.kind === "recipes" && (
        <RecipePicker
          core={core}
          title={t("log.recipe")}
          recipes={step.recipes}
          onPick={(id) => {
            const recipe = step.rows.find((row) => row.id === id);
            const summary = step.recipes.find((row) => row.id === id);
            if (recipe && summary) setStack((current) => [...current.slice(0, -1), { kind: "recipe", recipe, title: summary.title }]);
          }}
          onCancel={back}
        />
      )}
      {step.kind === "recipe" && (
        <RecipePortion
          core={core}
          userID={userID}
          recipe={step.recipe}
          title={step.title}
          meal={meal}
          day={day}
          back={title}
          onBack={back}
          onSaved={close}
        />
      )}
      {step.kind === "addProduct" && (
        <AddProduct
          core={core}
          userID={userID}
          gtin={step.gtin}
          back={title}
          onBack={back}
          onSaved={(product) => setStack((current) => [...current.slice(0, -1), { kind: "portion", product }])}
        />
      )}
      {step.kind === "list" && (
        <>
          <NavBar
            title={title}
            leading={
              <button type="button" className="nav-back nav-action" onClick={close}>
                {t("common.cancel")}
              </button>
            }
          />
          <div className="search-bar">
            <Search aria-hidden="true" size={18} strokeWidth={2.2} />
            <input
              type="search"
              className="search-field"
              placeholder={t("log.search.prompt")}
              aria-label={t("log.search.prompt")}
              data-testid="log.search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <List>
            {query.trim() === "" ? (
              <>
                <ListSection>
                  <ListRow onClick={() => setScanning(true)}>
                    <span className="inline-action" data-testid="log.scan">
                      <ScanBarcode aria-hidden="true" size={20} strokeWidth={2.2} />
                      <span>{t("log.scan")}</span>
                    </span>
                  </ListRow>
                  <ListRow onClick={() => push({ kind: "addProduct" })}>
                    <span className="inline-action" data-testid="log.ownProduct">
                      <SquarePen aria-hidden="true" size={20} strokeWidth={2.2} />
                      <span>{t("log.ownProduct")}</span>
                    </span>
                  </ListRow>
                  {/* A recipe straight away, not only from the week menu (UNFORGET A7). */}
                  <ListRow onClick={() => void openRecipes()} disabled={openingRecipes}>
                    <span className="inline-action" data-testid="log.recipe">
                      <CookingPot aria-hidden="true" size={20} strokeWidth={2.2} />
                      <span>{t("log.recipe")}</span>
                    </span>
                  </ListRow>
                </ListSection>
                {/* Under scanning: it comes in a moment later and must not move them away from a finger (review of Fable
                    5.2 on PR #77). */}
                {again && againTitle && (
                  <ListSection>
                    <ListRow onClick={() => void repeat()} disabled={logging}>
                      <span className="product-row">
                        <Repeat aria-hidden="true" size={20} strokeWidth={2.2} />
                        <span className="entry-text">
                          <span>{againTitle}</span>
                          <span className="footnote secondary again-names">
                            {again.entries.map((entry) => entry.name).join(", ")} · {kcal(again.entries.reduce((total, entry) => total + entry.kcal, 0))}
                          </span>
                        </span>
                      </span>
                    </ListRow>
                  </ListSection>
                )}
                {productSection(`log.usual.${meal}`, usual)}
                {productSection("log.favorites", favorites)}
                {productSection("log.recent", recentNotUsual)}
                {listsRead && usual.length === 0 && favorites.length === 0 && recent.length === 0 && <ListSection footer={t("log.empty")} />}
              </>
            ) : (
              <>
                {productSection("log.results.device", results.own)}
                {productSection("log.results.online", results.online)}
                {openFoodFactsHits.length > 0 && (
                  <ListSection header={t("log.results.openFoodFacts")}>
                    {openFoodFactsHits.map((hit) => (
                      <ProductRow
                        key={hit.gtin}
                        name={core.localizedText({ values: hit.name, languages: [...navigator.languages] }).text}
                        brand={hit.brand}
                        imageURL={hit.imageURL}
                        busy={lookingUpGtin === hit.gtin}
                        onClick={() => void chooseHit(hit)}
                      />
                    ))}
                  </ListSection>
                )}
                {searching || searchingOpenFoodFacts ? (
                  <div className="loading search-loading">
                    <span className="spinner" role="progressbar" aria-label={t("common.loading")} />
                  </div>
                ) : (
                  results.own.length === 0 &&
                  results.online.length === 0 &&
                  openFoodFactsHits.length === 0 &&
                  // One letter only searches what this browser and the user's own products hold: say to type on,
                  // not "nothing found" (UNFORGET A2).
                  (core.searchKey({ text: query }).key.length < onlineSearchMinimum ? (
                    <ListSection footer={t("log.results.typeMore")} />
                  ) : (
                    <ListSection footer={t("log.results.none")}>
                      <ListRow onClick={() => push({ kind: "addProduct" })}>{t("log.ownProduct")}</ListRow>
                    </ListSection>
                  ))
                )}
                {openFoodFacts.failed && !searchingOpenFoodFacts && <ListSection footer={t("log.results.openFoodFacts.failed")} />}
              </>
            )}
          </List>
        </>
      )}
      {scanning && (
        <Scan
          isBarcode={(code) => core.barcode({ text: code }).gtin !== undefined}
          isLookingUp={isLookingUp}
          onCode={(code) => void handleScan(code)}
          onCancel={() => setScanning(false)}
        />
      )}
      {scanAlert?.kind === "unknown" && (
        <Alert
          title={t("scan.unknown.title")}
          message={t("scan.unknown.body")}
          actions={[
            {
              label: t("scan.unknown.add"),
              onSelect: () => {
                setScanning(false);
                setScanAlert(undefined);
                push({ kind: "addProduct", gtin: scanAlert.gtin });
              },
            },
          ]}
          onClose={() => setScanAlert(undefined)}
        />
      )}
      {scanAlert?.kind === "unavailable" && (
        <Alert title={t("common.connection.title")} message={t("scan.offline.body")} onClose={() => setScanAlert(undefined)} />
      )}
      {failed && <Alert title={t(failed)} onClose={() => setFailed(undefined)} />}
    </div>
  );
}
