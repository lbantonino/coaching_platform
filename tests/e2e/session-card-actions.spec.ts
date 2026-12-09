import { expect, test, type Page } from "@playwright/test";

import { fillAthleteName, goToCoachSection, menuEntry } from "./helpers";

// « ⋯ » d'un exercice (D-187, test sur iPhone du 15/11/2026). Depuis la tranche 2 du programme en
// blocs, Dupliquer et Supprimer se font dans l'éditeur en blocs : la copie suit l'original, les totaux
// de la séance suivent. Brouillon créé depuis le modèle Coory « Développer sa force » pour un sportif
// de test (nettoyé en fin de suite).
const ORG = "0a000000-0000-4000-8000-0000000000a1";
const FORCE = "7a000000-0000-4000-8000-000000000108";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
}

test("« ⋯ » d'un exercice dans l'éditeur en blocs : Dupliquer, puis Supprimer la copie", async ({
  page,
}, testInfo) => {
  const suffix = `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await login(page);
  await goToCoachSection(page, "Sportifs");
  await page.getByRole("link", { name: "Nouveau sportif", exact: true }).click();
  await fillAthleteName(page, `Cartes ${suffix}`);
  await page.getByRole("button", { name: "Enregistrer le sportif" }).click();
  await expect(page.getByRole("heading", { name: `Cartes ${suffix}`, level: 1 })).toBeVisible();
  const athleteId = new URL(page.url()).pathname.split("/").pop() ?? "";

  await page.goto(`/coach/o/${ORG}/programmes/nouveau?sportif=${athleteId}&modele=${FORCE}`);
  await page.getByLabel("Titre du programme").fill(`Force ${suffix}`);
  for (let step = 1; step < 4; step += 1) {
    await page.getByRole("button", { name: "Continuer" }).click();
  }
  await page.getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page).toHaveURL(/\/programmes\/[0-9a-f-]{36}$/);
  // La première séance de la semaine 1, depuis sa case de l'agenda (tranche 4 : le détail de la
  // séance choisie, qui se lisait seulement, n'existe plus).
  await page
    .getByRole("region", { name: "Semaine 1", exact: true })
    .locator("[data-session-key]")
    .first()
    .click();
  // Téléphone : sa page ; ordinateur : ouverte dans l'agenda, sous sa semaine.
  await expect(page).toHaveURL(
    testInfo.project.name === "telephone" ? /\/seances\/[^/]+$/ : /[?&]seance=/,
  );
  const menus = page.getByRole("button", { name: "Actions : Back squat", exact: true });
  await expect(menus).toHaveCount(1);
  // Les totaux de la tête : « ≈ 49 min · 4 exercices ». Une ancienne séance montre d'abord sa durée
  // enregistrée ; la première modification la recalcule d'après la règle de la maquette : on suit donc
  // le nombre d'exercices, et le sens de la durée.
  const totals = page.locator("[data-session-totals]");
  const minutes = async () => Number(/≈ (\d+) min/.exec((await totals.textContent()) ?? "")?.[1]);
  await expect(totals).toContainText("4 exercices");

  await menus.click();
  await menuEntry(page, "Dupliquer").click();
  await expect(menus).toHaveCount(2);
  await expect(totals).toContainText("5 exercices");
  const longer = await minutes();

  await menus.nth(1).click();
  await menuEntry(page, "Supprimer").click();
  await expect(menus).toHaveCount(1);
  await expect(totals).toContainText("4 exercices");
  expect(await minutes()).toBeLessThan(longer);
});
