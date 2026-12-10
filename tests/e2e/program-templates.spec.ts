import { spawnSync } from "node:child_process";

import { expect, test, type Page } from "@playwright/test";

import { draftSaved, menuEntry, openProgramSession, startProgram } from "./helpers";

// Page Programmes en trois onglets (tranche 5, maquette v18) : « Mes programmes », « Modèles de
// programme », « Modèles de séance », chacun avec son bouton de création (en-tête sur ordinateur,
// bouton flottant sur téléphone).
const ORG = "0a000000-0000-4000-8000-0000000000a1";
const TEN_K = "7a000000-0000-4000-8000-000000000002";
// Modèle de séance Coory « Sortie longue ».
const LONG_RUN = "7b000000-0000-4000-8000-000000000001";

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

// --- L'éditeur d'un modèle de séance (tranche 5, tâche 6) -------------------------------------------
const writer = (page: Page) =>
  page.getByRole("textbox", { name: "Écrire un bloc ou toute la séance" });
const blocks = (page: Page) => page.locator("[data-block]");

// Écrit une ligne dans la barre d'écriture et attend son enregistrement.
async function write(page: Page, line: string) {
  await writer(page).fill(line);
  const saved = draftSaved(page);
  await writer(page).press("Enter");
  await saved;
}

// Renomme le modèle ouvert (le nom de sa séance) et attend l'enregistrement : les modèles de test
// portent le marqueur du projet et de l'heure (nettoyés en fin de suite).
async function rename(page: Page, name: string) {
  await page
    .getByRole("button", { name: "Modifier le nom de la séance" })
    .filter({ visible: true })
    .click();
  const sheet = page.getByRole("dialog", { name: "Nom de la séance" });
  await sheet.getByRole("textbox", { name: "Nom de la séance" }).fill(name);
  const saved = draftSaved(page);
  await sheet.getByRole("button", { name: "OK" }).click();
  await saved;
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
}

test("« Nouveau modèle de séance » : il s'écrit, se garde, et sert dans une séance", async ({
  page,
}, testInfo) => {
  const name = `Modèle ${testInfo.project.name}-${Date.now()}`;
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes?onglet=modeles-seance`);
  await page
    .getByRole("button", { name: "Nouveau modèle de séance" })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL(/\/programmes\/modeles\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Nouveau modèle", level: 2 })).toBeVisible();
  await rename(page, name);
  await write(page, "10 min échauffement");
  await expect(blocks(page)).toHaveCount(1);

  await page.reload();
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  await expect(blocks(page)).toHaveCount(1);
  await expect(blocks(page).first()).toContainText(/chauffement/i);
  // Le retour mène à l'onglet des modèles de séance (chemin de l'en-tête sur ordinateur, barre du
  // haut sur téléphone).
  await expect(
    page
      .locator('main a[href*="onglet=modeles-seance"]')
      .or(page.getByRole("banner").getByRole("button", { name: "Modèles de séance" }))
      .filter({ visible: true })
      .first(),
  ).toBeVisible();

  // Dans la bibliothèque d'une séance, onglet « Modèles » : « Mes modèles ».
  await startProgram(page, {
    template: TEN_K,
    title: `Programme ${testInfo.project.name}-${Date.now()}`,
  });
  await openProgramSession(page, "Endurance");
  const phone = (page.viewportSize()?.width ?? 1280) < 1024;
  const panel = phone
    ? page.getByRole("dialog", { name: /^Ajouter (à la séance|dans)/ })
    : page.getByRole("complementary", { name: "Bibliothèque" });
  if (phone) await page.getByRole("button", { name: "Ajouter depuis la bibliothèque" }).click();
  await panel.getByRole("radio", { name: "Modèles", exact: true }).dispatchEvent("click");
  await panel.getByRole("radio", { name: "Mes modèles", exact: true }).dispatchEvent("click");
  await expect(panel.getByRole("button", { name: new RegExp(`^${name},`) })).toBeVisible();
});

test("« Personnaliser » un modèle Coory : la copie s'ouvre et s'écrit, l'original ne change pas", async ({
  page,
}, testInfo) => {
  const name = `Sortie longue ${testInfo.project.name}-${Date.now()}`;
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes?onglet=modeles-seance&source=coory`);
  await page
    .getByRole("article", { name: "Sortie longue" })
    .filter({ visible: true })
    .getByRole("button", { name: "Personnaliser" })
    .click();
  await expect(
    page.getByText("« Sortie longue » copiée dans tes modèles : modifie-la à ta façon."),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/programmes\/modeles\/[0-9a-f-]{36}$/);
  await expect(page).not.toHaveURL(new RegExp(LONG_RUN));
  await expect(page.getByRole("heading", { name: "Sortie longue", level: 2 })).toBeVisible();
  const before = await blocks(page).count();
  expect(before).toBeGreaterThan(0);
  await rename(page, name);
  await write(page, "5 min retour au calme");
  await page.reload();
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  await expect(blocks(page)).toHaveCount(before + 1);

  // « Dupliquer le modèle » ouvre la copie ; « Supprimer le modèle » la range et revient à l'onglet.
  const copied = page.url();
  await page
    .getByRole("button", { name: "Plus d'actions sur la séance" })
    .filter({ visible: true })
    .click();
  await menuEntry(page, "Dupliquer le modèle").click();
  await expect(
    page.getByText("Modèle dupliqué : renomme-le pour en faire une variante."),
  ).toBeVisible();
  await expect(page).not.toHaveURL(copied);
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  await page
    .getByRole("button", { name: "Plus d'actions sur la séance" })
    .filter({ visible: true })
    .click();
  await menuEntry(page, "Supprimer le modèle").click();
  await page.getByRole("dialog").getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(page).toHaveURL(/onglet=modeles-seance/);
  // Au doigt, le retour recule dans l'historique : la liste filtrée « Coory » d'où l'on venait. La
  // première copie reste dans Mes modèles.
  await page.goto(`/coach/o/${ORG}/programmes?onglet=modeles-seance`);
  await expect(page.getByRole("article", { name })).toHaveCount(1);

  // Le modèle Coory : en lecture, sans barre d'écriture, avec « Personnaliser ».
  await page.goto(`/coach/o/${ORG}/programmes/modeles/${LONG_RUN}`);
  await expect(
    page.getByRole("button", { name: "Personnaliser" }).filter({ visible: true }),
  ).toBeVisible();
  await expect(writer(page)).toHaveCount(0);
  await expect(page.getByText(name)).toHaveCount(0);
});

// Relecture finale du lot 1 (M5, regradé) : « Personnaliser » depuis la page d'un modèle de séance
// Coory ouvrait la copie par-dessus l'original, dont la copie renvoyait à l'original (la boucle du
// point 5 du 10/12). La copie prend sa place : son retour mène à la liste.
test("10/12 : après « Personnaliser » un modèle de séance Coory, le retour mène à la liste", async ({
  page,
}) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes?onglet=modeles-seance&source=coory`);
  // Un clic avant l'hydratation de la liste se perd : il est refait tant que le modèle ne s'ouvre pas.
  const card = page
    .getByRole("article", { name: "Sortie longue" })
    .filter({ visible: true })
    .getByRole("button", { name: "Sortie longue" });
  await expect(async () => {
    await card.click({ timeout: 2_000 });
    await expect(page).toHaveURL(new RegExp(`/modeles/${LONG_RUN}$`), { timeout: 2_000 });
  }).toPass();
  await page.getByRole("button", { name: "Personnaliser" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/modeles\/[0-9a-f-]{36}$/);
  await expect(page).not.toHaveURL(new RegExp(LONG_RUN));
  const copy = new URL(page.url()).pathname.split("/").pop() ?? "";
  try {
    // Le retour : chemin de l'en-tête sur ordinateur, barre du haut sur téléphone.
    await page
      .locator("a, button")
      .filter({ has: page.locator(".lucide-arrow-left") })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/programmes\?onglet=modeles-seance/);
  } finally {
    // La copie porte le titre du modèle Coory : rangée aussitôt, pour ne pas doubler « Sortie longue ».
    spawnSync(
      "docker",
      ["exec", "-i", "supabase_db_coaching-platform", "psql", "-U", "postgres", "-tA", "-q"],
      {
        input: `update public.session_templates set archived_at = now() where id = '${copy}';`,
        encoding: "utf8",
      },
    );
  }
});
