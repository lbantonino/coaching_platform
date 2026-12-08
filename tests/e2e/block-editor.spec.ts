import { expect, test, type Page } from "@playwright/test";

import { fillAthleteName, goToCoachSection } from "./helpers";

// Éditeur de séance en blocs (tranche 2, maquette v18) : une ligne par étape façon Garmin, chaque
// valeur avec son mot au-dessus (« Allure », « Zone », « Séries »…), touchée → une fiche d'édition.
// La page monte l'éditeur à la Tâche 10 : d'ici là, ces parcours attendent.
const ORG = "0a000000-0000-4000-8000-0000000000a1";
// Modèles Coory de la graine : « Préparation 10 km » et un programme de musculation.
const RUNNING_TEMPLATE = "7a000000-0000-4000-8000-000000000002";
const STRENGTH_TEMPLATE = "7a000000-0000-4000-8000-000000000011";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
}

// Un sportif neuf, un brouillon depuis un modèle, puis la première séance ouverte dans l'éditeur.
async function openSession(page: Page, template: string, phone: boolean, session: string) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await login(page);
  await goToCoachSection(page, "Sportifs");
  await page.getByRole("link", { name: "Nouveau sportif", exact: true }).click();
  await fillAthleteName(page, `Blocs ${suffix}`);
  await page.getByRole("button", { name: "Enregistrer le sportif" }).click();
  const athleteId = new URL(page.url()).pathname.split("/").pop() ?? "";
  await page.goto(`/coach/o/${ORG}/programmes/nouveau?sportif=${athleteId}&modele=${template}`);
  await page.getByLabel("Titre du programme").fill(`Blocs ${suffix}`);
  for (let step = 1; step < 4; step += 1) {
    await page.getByRole("button", { name: "Continuer" }).click();
  }
  await page.getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page).toHaveURL(/\/programmes\/[0-9a-f-]{36}$/);
  if (phone) await page.getByRole("button", { name: session, exact: true }).click();
  await page.getByRole("button", { name: "Modifier la séance" }).click();
  await expect(page).toHaveURL(/\/seances\/[^/]+$/);
  return athleteId;
}

const openRunningSession = (page: Page, phone: boolean) =>
  openSession(page, RUNNING_TEMPLATE, phone, "Endurance");

test.fixme("changer l'allure d'une étape", async ({ page }, testInfo) => {
  // page branchée à la Tâche 10
  await openRunningSession(page, testInfo.project.name === "telephone");
  await page
    .getByRole("button", { name: /^Allure/ })
    .first()
    .click();
  await page.getByLabel("Allure").fill("4:10");
  await page.getByRole("button", { name: "OK" }).click();
  await expect(page.locator("[data-block]").first()).toContainText("4:10 /km");
  await page.reload();
  await expect(page.locator("[data-block]").first()).toContainText("4:10 /km");
});

test.fixme("une zone montre les bpm du sportif", async ({ page }, testInfo) => {
  // page branchée à la Tâche 10 ; le sportif a une FC max de 192 (fiche, Repères).
  const athleteId = await openRunningSession(page, testInfo.project.name === "telephone");
  const sessionUrl = page.url();
  await page.goto(`/coach/o/${ORG}/sportifs/${athleteId}`);
  await page.getByRole("button", { name: "Ajouter un repère" }).click();
  await page.getByLabel("FC max (bpm)").fill("192");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await page.goto(sessionUrl);
  await page
    .getByRole("button", { name: /^Allure/ })
    .first()
    .click();
  await page.getByRole("radio", { name: "Zone" }).dispatchEvent("click");
  await page.getByLabel("Zone").fill("2");
  await page.getByRole("button", { name: "OK" }).click();
  const first = page.locator("[data-block]").first();
  await expect(first).toContainText("Zone");
  await expect(first).toContainText("129–142 bpm");
});

test.fixme("musculation : Séries 4 · Reps 8 · Poids 90 kg", async ({ page }, testInfo) => {
  // page branchée à la Tâche 10
  await openSession(page, STRENGTH_TEMPLATE, testInfo.project.name === "telephone", "Force");
  const exercise = page.locator("[data-block]").filter({ hasText: "Séries" }).first();
  await exercise.getByRole("button", { name: /^Séries/ }).click();
  await page.getByLabel("Séries").fill("4");
  await page.getByRole("button", { name: "OK" }).click();
  await exercise.getByRole("button", { name: /^Reps/ }).click();
  await page.getByLabel("Répétitions").fill("8");
  await page.getByRole("button", { name: "OK" }).click();
  await exercise.getByRole("button", { name: /^Poids/ }).click();
  await page.getByRole("radio", { name: "kg" }).dispatchEvent("click");
  await page.getByLabel("Poids").fill("90");
  await page.getByRole("button", { name: "OK" }).click();
  await expect(exercise).toContainText("4");
  await expect(exercise).toContainText("8");
  await expect(exercise).toContainText("90 kg");
});

test.fixme("saisie incomprise : message, la fiche reste ouverte", async ({ page }, testInfo) => {
  // page branchée à la Tâche 10
  await openRunningSession(page, testInfo.project.name === "telephone");
  await page
    .getByRole("button", { name: /^Allure/ })
    .first()
    .click();
  await page.getByLabel("Allure").fill("vite vite");
  await page.getByRole("button", { name: "OK" }).click();
  await expect(page.getByRole("alert")).toContainText("Allure non comprise");
  await expect(page.getByRole("dialog", { name: "Cible" })).toBeVisible();
});

// --- Ajouter des blocs et le menu d'un bloc (Tâche 8) ---------------------------------------------
test.fixme("répétition puis étape dedans", async ({ page }, testInfo) => {
  // page branchée à la Tâche 10
  await openRunningSession(page, testInfo.project.name === "telephone");
  const before = await page.locator("[data-block]").count();
  await page.getByRole("button", { name: "Répétition", exact: true }).click();
  // La répétition (400 m + récup) arrive à la fin : 3 blocs de plus.
  await expect(page.locator("[data-block]")).toHaveCount(before + 3);
  await page.getByRole("button", { name: "Ajouter dans la répétition" }).click();
  await expect(page.getByRole("button", { name: "Les ajouts vont ici" })).toBeVisible();
  await page.getByRole("button", { name: "Étape", exact: true }).click();
  const repeat = page.locator("[data-block]").filter({ hasText: "Répéter" }).last();
  await expect(repeat.locator("[data-block]")).toHaveCount(3);
});

test.fixme("dupliquer puis supprimer, Annuler", async ({ page }, testInfo) => {
  // page branchée à la Tâche 10
  await openRunningSession(page, testInfo.project.name === "telephone");
  const before = await page.locator("[data-block]").count();
  await page
    .getByRole("button", { name: /^Actions : / })
    .first()
    .click();
  await page.getByRole("button", { name: "Dupliquer" }).click();
  await expect(page.locator("[data-block]")).toHaveCount(before + 1);
  await page
    .getByRole("button", { name: /^Actions : / })
    .first()
    .click();
  await page.getByRole("button", { name: "Supprimer" }).click();
  await expect(page.locator("[data-block]")).toHaveCount(before);
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(page.locator("[data-block]")).toHaveCount(before + 1);
});

test.fixme("superset avec le suivant", async ({ page }, testInfo) => {
  // page branchée à la Tâche 10
  await openSession(page, STRENGTH_TEMPLATE, testInfo.project.name === "telephone", "Force");
  await page.getByRole("button", { name: "Exercice", exact: true }).click();
  await page.getByRole("searchbox").fill("Pompes test");
  await page.getByRole("button", { name: /Ajouter « Pompes test » sans fiche/ }).click();
  await page.getByRole("searchbox").fill("Tractions test");
  await page.getByRole("button", { name: /Ajouter « Tractions test » sans fiche/ }).click();
  await page.getByRole("button", { name: /^Ajouter \(2\)/ }).click();
  await page.getByRole("button", { name: "Actions : Pompes test" }).click();
  await page.getByRole("button", { name: "Superset avec le suivant" }).click();
  const superset = page.locator("[data-block]").filter({ hasText: "Superset" }).last();
  await expect(superset).toContainText("Pompes test");
  await expect(superset).toContainText("Tractions test");
  await expect(superset.getByRole("button", { name: /^Séries : 3/ })).toBeVisible();
});

test.fixme("station Sled push depuis Plus de blocs", async ({ page }, testInfo) => {
  // page branchée à la Tâche 10
  await openRunningSession(page, testInfo.project.name === "telephone");
  await page.getByRole("button", { name: "Plus de blocs" }).click();
  await page.getByRole("button", { name: /^Sled push/ }).click();
  const station = page.locator("[data-block]").last();
  await expect(station).toContainText("Sled push");
  await expect(station).toContainText("Station Hyrox");
  await expect(station).toContainText("50 m");
  await expect(station.getByRole("button", { name: /^Poids : officiel/ })).toBeVisible();
});

test.fixme("autre sport : Padel", async ({ page }, testInfo) => {
  // page branchée à la Tâche 10
  await openRunningSession(page, testInfo.project.name === "telephone");
  await page.getByRole("button", { name: "Plus de blocs" }).click();
  await page.getByPlaceholder("Un autre sport, ex. Padel").fill("Padel");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  const padel = page.locator("[data-block]").last();
  await expect(padel).toContainText("Padel");
  await expect(padel).toContainText("Autre sport");
});

// --- Glisser par la poignée, et le clavier (Tâche 9, ordinateur) ----------------------------------
test.fixme("flèche haut sur la poignée", async ({ page }, testInfo) => {
  // page branchée à la Tâche 10
  test.skip(testInfo.project.name === "telephone", "Clavier : ordinateur seulement.");
  await openRunningSession(page, false);
  const second = await page.locator("[data-grip]").nth(1).getAttribute("data-grip");
  await page.locator(`[data-grip="${second}"]`).focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("[data-grip]").first()).toHaveAttribute("data-grip", second ?? "");
  await expect(page.locator(`[data-grip="${second}"]`)).toBeFocused();
  await expect(page.getByText("Bloc déplacé en position 1.")).toBeAttached();
});

test.fixme("glisser une étape dans la répétition", async ({ page }, testInfo) => {
  // page branchée à la Tâche 10
  test.skip(testInfo.project.name === "telephone", "Glisser à la souris : ordinateur seulement.");
  await openRunningSession(page, false);
  await page.getByRole("button", { name: "Répétition", exact: true }).click();
  await page.getByRole("button", { name: "Étape", exact: true }).click();
  const repId = await page
    .locator("[data-block]")
    .filter({ hasText: "Répéter" })
    .last()
    .getAttribute("data-block");
  const stepId = await page.locator("[data-grip]").last().getAttribute("data-grip");
  const grip = (await page.locator(`[data-grip="${stepId}"]`).boundingBox())!;
  const body = (await page.locator(`[data-block="${repId}"] [data-group-body]`).boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  const steps = 12;
  for (let i = 1; i <= steps; i += 1) {
    const x = grip.x + ((body.x + body.width / 2 - grip.x) * i) / steps;
    const y = grip.y + ((body.y + body.height - 8 - grip.y) * i) / steps;
    await page.mouse.move(x, y);
  }
  await page.mouse.up();
  await expect(page.locator(`[data-block="${repId}"] [data-block="${stepId}"]`)).toBeVisible();
  await expect(page.getByText("Bloc mis dans la répétition.")).toBeVisible();
});
