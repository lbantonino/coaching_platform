import { expect, test, type Page } from "@playwright/test";

// Page Programmes en trois onglets (tranche 5, maquette v18) : « Mes programmes », « Modèles de
// programme », « Modèles de séance », chacun avec son bouton de création (en-tête sur ordinateur,
// bouton flottant sur téléphone).
const ORG = "0a000000-0000-4000-8000-0000000000a1";
const TEN_K = "7a000000-0000-4000-8000-000000000002";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
}

const tabs = (page: Page) =>
  page.getByRole("navigation", { name: "Programmes et modèles" }).filter({ visible: true });

test("trois onglets, chacun avec son bouton de création", async ({ page }) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes`);
  const nav = tabs(page);
  await expect(nav.getByRole("link")).toHaveCount(3);
  await expect(nav.getByRole("link", { name: "Mes programmes" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const create = page.getByRole("link", { name: "Créer un programme" }).filter({ visible: true });
  await expect(create).toHaveAttribute("href", new RegExp(`/programmes/nouveau$`));

  await nav.getByRole("link", { name: "Modèles de programme" }).click();
  await expect(page).toHaveURL(/onglet=modeles-programme/);
  await expect(
    page.getByRole("link", { name: "Nouveau modèle de programme" }).filter({ visible: true }),
  ).toHaveAttribute("href", /\/programmes\/nouveau\?type=modele$/);

  await tabs(page).getByRole("link", { name: "Modèles de séance" }).click();
  await expect(page).toHaveURL(/onglet=modeles-seance/);
  await expect(
    page.getByRole("button", { name: "Nouveau modèle de séance" }).filter({ visible: true }),
  ).toBeVisible();
});

test("l'ancienne adresse « ?onglet=modeles » ouvre « Modèles de programme »", async ({ page }) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes?onglet=modeles`);
  await expect(tabs(page).getByRole("link", { name: "Modèles de programme" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByText(/^Des programmes types, sans sportif ni date\./)).toBeVisible();
  // « Mes modèles » d'abord, puis « Modèles Coory ».
  const sections = page.locator("main section[aria-labelledby] h2");
  await expect(sections).toHaveText(["Mes modèles", "Modèles Coory"]);
  const coory = page.getByRole("region", { name: "Modèles Coory" });
  await expect(
    coory
      .locator("article")
      .filter({ hasText: "Préparation 10 km" })
      .getByRole("link", { name: "Utiliser ce modèle" }),
  ).toHaveAttribute("href", new RegExp(`nouveau\\?modele=${TEN_K}$`));
});

test("Modèles de séance : le filtre « Coory » et les étapes sur les cartes", async ({ page }) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes?onglet=modeles-seance`);
  await expect(page.getByText(/^Tes séances types et celles de Coory/)).toBeVisible();
  const cards = page.locator("main article[data-template-card]").filter({ visible: true });
  // La carte montre la séance en détail : ses exercices.
  await expect(cards.filter({ hasText: "Full Body A" })).toContainText("Squat bulgare haltères");
  await expect(page.getByRole("region", { name: "Musculation" })).toBeVisible();

  const filter = page.getByRole("navigation", { name: "Origine des modèles" });
  const coory = filter.getByRole("link", { name: /^Coory/ });
  const count = Number((await coory.textContent())?.replace(/\D/g, ""));
  expect(count).toBeGreaterThan(0);
  await coory.click();
  await expect(page).toHaveURL(/source=coory/);
  await expect(cards).toHaveCount(count);
  // Rien que des modèles Coory : chacun se personnalise.
  for (const card of await cards.all()) {
    await expect(card.getByRole("button", { name: /Personnaliser/ })).toBeVisible();
  }
});
