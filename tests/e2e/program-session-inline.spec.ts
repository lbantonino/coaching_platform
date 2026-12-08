import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { setFirstStepDuration } from "./helpers";

// « Séance choisie » de l'éditeur de programme. Le nom et la durée s'y changent sur place (demande
// d'Antonino du 24/11/2026) ; depuis la tranche 2 du programme en blocs, ses cartes se lisent
// seulement, et une étape se règle dans l'éditeur en blocs (« Modifier la séance »), puis revient
// changée. Chaque test crée son sportif (« Nouveau sportif » de l'assistant) et son brouillon, retirés
// en fin de suite.
const ORG = "0a000000-0000-4000-8000-0000000000a1";
const TEN_K = "7a000000-0000-4000-8000-000000000002";

async function newProgram(page: Page, testInfo: TestInfo, template: string): Promise<Locator> {
  const phone = testInfo.project.name === "telephone";
  const stamp = `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
  await page.goto(`/coach/o/${ORG}/programmes/nouveau?modele=${template}`);
  await page.getByRole("searchbox").fill(`Inline ${stamp}`);
  await page.getByText("Nouveau sportif", { exact: true }).click();
  for (let step = 1; step < 4; step += 1) {
    await page.getByRole("button", { name: "Continuer" }).click();
  }
  await page.getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page).toHaveURL(/\/programmes\/[0-9a-f-]{36}(\?.*)?$/);
  // Ordinateur : la première séance est déjà dans « Séance choisie » ; téléphone : on l'ouvre.
  if (phone) {
    await page.locator("button[aria-pressed]").filter({ visible: true }).first().click();
    await expect(page.getByRole("button", { name: "Modifier la séance" })).toBeVisible();
    return page.locator("main");
  }
  return page.getByRole("complementary", { name: "Séance choisie" });
}

test("le nom et la durée se changent depuis la séance choisie ; une étape, par « Modifier la séance »", async ({
  page,
}, testInfo) => {
  const phone = testInfo.project.name === "telephone";
  const detail = await newProgram(page, testInfo, TEN_K);

  // Le nom : un clic, Entrée.
  await detail
    .getByRole("heading", { level: 2 })
    .filter({ visible: true })
    .getByRole("button")
    .click();
  await detail.getByRole("textbox", { name: "Nom de la séance" }).fill("Footing du lundi");
  await page.keyboard.press("Enter");
  await expect(
    detail.getByRole("heading", { name: "Footing du lundi", level: 2 }).filter({ visible: true }),
  ).toBeVisible();

  // La durée : écrite à la main, elle ne suit plus le contenu (« Calculer » y revient).
  await detail.getByRole("button", { name: /^Durée : / }).click();
  await detail.getByRole("textbox", { name: "Durée de la séance (min)" }).fill("50");
  await page.keyboard.press("Enter");
  await expect(
    detail.getByRole("button", { name: "Durée : 50 min. Changer la durée" }),
  ).toBeVisible();
  await expect(detail.getByRole("button", { name: "Calculer" })).toBeVisible();

  // Les cartes se lisent : aucune ne s'ouvre, aucune ne propose Dupliquer ou Supprimer.
  // (Le nombre et son unité sont collés par une espace insécable, que « \s » reconnaît ; le texte de
  // la carte colle aussi son titre au nombre : « Course à pied30 min ».)
  await expect(
    detail.getByRole("list", { name: "Étapes de la séance" }).filter({ visible: true }),
  ).toContainText(/(?<!\d)30\smin\b/);
  await expect(detail.getByRole("button", { name: /^Modifier « / })).toHaveCount(0);
  await expect(detail.getByRole("button", { name: /^Plus d'actions sur « / })).toHaveCount(0);

  // Une étape se règle dans l'éditeur en blocs ; « Terminer » ramène au programme, qui la montre.
  await page.getByRole("button", { name: "Modifier la séance" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/seances\/[^/]+$/);
  await expect(page.getByRole("heading", { name: "Footing du lundi", level: 2 })).toBeVisible();
  await setFirstStepDuration(page, "12 min");
  await page.getByRole("button", { name: "Terminer" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/programmes\/[0-9a-f-]{36}(\?.*)?$/);
  if (phone) {
    await page
      .getByRole("button", { name: /^Footing du lundi/ })
      .filter({ visible: true })
      .first()
      .click();
  }
  const back = phone
    ? page.locator("main")
    : page.getByRole("complementary", { name: "Séance choisie" });
  await expect(
    back.getByRole("heading", { name: "Footing du lundi", level: 2 }).filter({ visible: true }),
  ).toBeVisible();
  await expect(
    back.getByRole("list", { name: "Étapes de la séance" }).filter({ visible: true }),
  ).toContainText(/(?<!\d)12\smin\b/);
  await expect(
    back.getByRole("button", { name: "Durée : 50 min. Changer la durée" }),
  ).toBeVisible();
});
