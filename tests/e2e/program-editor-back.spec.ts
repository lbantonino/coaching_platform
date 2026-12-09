import { expect, test, type Page } from "@playwright/test";

import { fillAthleteName, goToCoachSection, menuEntry, openProgramSession } from "./helpers";

// Téléphone : la page d'un programme est un agenda des semaines, sans niveaux (tranche 4) ; une case
// ouvre la page de la séance. Cas signalé le 15/11 : le retour de la séance (« ← Semaine 1 ») revenait
// au programme en AJOUTANT une page, et le geste de retour rouvrait la séance. Il recule d'une page
// (comme le geste) et le programme montre ce qui vient d'être changé.
const ORG = "0a000000-0000-4000-8000-0000000000a1";
// Modèle Coory « Préparation 10 km » pour créer un brouillon de test (nettoyé en fin de suite).
const TEN_K = "7a000000-0000-4000-8000-000000000002";
const PROGRAM = new RegExp(`/coach/o/${ORG}/programmes/[0-9a-f-]{36}(\\?.*)?$`);

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
}

test("téléphone : après une séance ouverte puis « ← Semaine 1 », le geste de retour ne rouvre pas la séance", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "telephone", "Le retour de la barre est celui du téléphone.");
  const suffix = `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await login(page);
  await goToCoachSection(page, "Sportifs");
  await page.getByRole("link", { name: "Nouveau sportif", exact: true }).click();
  await fillAthleteName(page, `Retour ${suffix}`);
  await page.getByRole("button", { name: "Enregistrer le sportif" }).click();
  await expect(page.getByRole("heading", { name: `Retour ${suffix}`, level: 1 })).toBeVisible();
  const athleteId = new URL(page.url()).pathname.split("/").pop() ?? "";
  await page.goto(`/coach/o/${ORG}/programmes/nouveau?sportif=${athleteId}&modele=${TEN_K}`);
  for (let step = 1; step < 4; step += 1) {
    await page.getByRole("button", { name: "Continuer" }).click();
  }
  await page.getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page).toHaveURL(PROGRAM);

  // Une séance de la semaine 1 : l'éditeur en blocs ; on la renomme par son menu « ⋯ ».
  await openProgramSession(page, "Endurance");
  const name = `Renommée ${suffix.slice(-6)}`;
  await page
    .getByRole("button", { name: "Plus d'actions sur la séance" })
    .filter({ visible: true })
    .click();
  await menuEntry(page, "Renommer la séance").click();
  const rename = page.getByRole("dialog", { name: "Nom de la séance" });
  await rename.getByRole("textbox", { name: "Nom de la séance" }).fill(name);
  await rename.getByRole("button", { name: "OK" }).click();
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  // Le retour de la barre du téléphone : « ← Semaine 1 ».
  await page.getByRole("banner").getByRole("button", { name: "Semaine 1", exact: true }).click();

  // De retour sur l'agenda, avec le nouveau nom ; le geste de retour suivant quitte le programme,
  // comme son retour : il ne rouvre pas la séance.
  await expect(page).toHaveURL(PROGRAM);
  await expect(page).not.toHaveURL(/\/seances\//);
  await expect(page.getByText(name).filter({ visible: true }).first()).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/\/seances\//);
  await expect(page).not.toHaveURL(PROGRAM);
});
