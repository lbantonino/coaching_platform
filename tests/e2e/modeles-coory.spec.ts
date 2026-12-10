import { spawnSync } from "node:child_process";

import { expect, test, type Page } from "@playwright/test";

import {
  draftSaved,
  fillAthleteName,
  goToCoachSection,
  openProgramSession,
  renameProgram,
  startProgram,
} from "./helpers";

// Modèles Coory (D-177, liste validée par Antonino le 14/11/2026) : les 11 modèles de programme
// s'affichent dans l'onglet Modèles dans l'ordre de la liste ; un modèle s'ouvre pour voir son
// contenu. « Utiliser » (D-178 ; tranche 5) : le Départ s'ouvre avec ce modèle choisi (son rythme,
// ses semaines) ; « Commencer » ouvre le brouillon. Le sportif se choisit au moment de publier.
const ORG = "0a000000-0000-4000-8000-0000000000a1";
const TEN_K = "7a000000-0000-4000-8000-000000000002";
const HYBRID_2 = "7a000000-0000-4000-8000-000000000110";
const HYBRID_3 = "7a000000-0000-4000-8000-000000000111";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
}

// La carte du modèle Coory, par son adresse : une copie dans Mes modèles porte le même titre (d'autres
// parcours en font une, en parallèle).
const useCard = (page: Page, title: string, id: string) =>
  page
    .locator("main article")
    .filter({ hasText: title })
    .getByRole("link", { name: "Utiliser ce modèle" })
    .and(page.locator(`[href*="modele=${id}"]`))
    .click();

// Prénoms des sportifs de test : jamais un mot de libellé (« Discipline… » faisait échouer un autre
// parcours, qui cherche le champ « Discipline » pendant que celui-ci tourne en parallèle).
test("D-177, D-178 : modèles dans l'ordre, « Utiliser » mène au Départ", async ({
  page,
}, testInfo) => {
  const suffix = `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  await login(page);

  // L'onglet « Modèles de programme » (tranche 5) : la section « Modèles Coory », dans l'ordre de la
  // liste validée.
  await page.goto(`/coach/o/${ORG}/programmes?onglet=modeles`);
  const titles = page.getByRole("region", { name: "Modèles Coory" }).locator("article h3");
  await expect(titles.first()).toHaveText("Réussir son 5 km");
  expect((await titles.allTextContents()).slice(0, 11)).toEqual([
    "Réussir son 5 km",
    "Préparation 10 km",
    "Préparation semi-marathon",
    "Préparation marathon",
    "Améliorer son seuil",
    "Améliorer sa vitesse (VMA)",
    "Développer sa force",
    "Renforcement musculaire et hypertrophie",
    "Préparation Hyrox (toutes catégories)",
    "Hybride : 2 running + 2 musculation",
    "Hybride : 3 running + 2 musculation",
  ]);
  await expect(
    page.locator("main article").filter({ hasText: "Hybride : 3 running + 2 musculation" }),
  ).toContainText("8 sem. · 5 séances / sem.");

  // Ouvrir le modèle : son contenu, en lecture (course et musculation la même semaine).
  await page.getByRole("link", { name: "Hybride : 3 running + 2 musculation" }).click();
  await expect(page).toHaveURL(new RegExp(`/programmes/modeles/${HYBRID_3}$`));
  await expect(
    page.getByText("Force · Full body A").filter({ visible: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("Sortie longue").filter({ visible: true }).first()).toBeVisible();

  // « Utiliser » : le Départ, avec ce modèle choisi et son rythme (5 séances, 8 semaines) ;
  // « Commencer » ouvre le brouillon, sans sportif (il se choisit au moment de publier).
  await page.getByRole("link", { name: "Utiliser" }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/programmes/nouveau\\?modele=${HYBRID_3}$`));
  await expect(
    page.getByRole("button", { name: /Hybride : 3 running \+ 2 musculation/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "5", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("textbox", { name: "Nombre de semaines" })).toHaveValue("8 semaines");
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page).toHaveURL(/\/programmes\/[0-9a-f-]{36}$/);
  // Un programme sans sportif : renommé avec le marqueur du test (nettoyé en fin de suite).
  await renameProgram(page, `Hybride ${suffix}`);

  // Le brouillon a les 8 semaines du modèle (l'agenda des semaines, tranche 4) et ses séances de
  // course et de musculation.
  await expect(page.locator("[data-week]").filter({ visible: true })).toHaveCount(8);
  await expect(
    page.getByText("Force · Full body B").filter({ visible: true }).first(),
  ).toBeVisible();
});

test("D-178 : « Utiliser ce modèle » depuis la carte, un Départ neuf à chaque modèle", async ({
  page,
}) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes?onglet=modeles`);

  // Un modèle hybride : la carte ouvre le Départ avec ce modèle choisi. On vise le bouton du modèle
  // Coory : d'autres parcours copient ces modèles dans Mes modèles, sous le même titre.
  // La page laissée (Next 16 la garde cachée) reste dans le document : on ne vise que le visible.
  await useCard(page, "Hybride : 2 running + 2 musculation", HYBRID_2);
  await expect(page).toHaveURL(new RegExp(`/programmes/nouveau\\?modele=${HYBRID_2}$`));
  await expect(
    page
      .getByRole("button", { name: /^Modèle Coory Hybride : 2 running \+ 2 musculation/ })
      .filter({ visible: true }),
  ).toHaveAttribute("aria-pressed", "true");
  // Un autre choix, puis retour aux modèles : le 10 km repart d'un Départ neuf, avec le 10 km.
  await page
    .getByRole("button", { name: /^Page blanche/ })
    .filter({ visible: true })
    .click();
  await page.goBack();
  await expect(page).toHaveURL(/onglet=modeles/);
  await useCard(page, "Préparation 10 km", TEN_K);
  await expect(page).toHaveURL(new RegExp(`/programmes/nouveau\\?modele=${TEN_K}$`));
  await expect(
    page.getByRole("button", { name: /^Modèle Coory Préparation 10 km/ }).filter({ visible: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: /^Page blanche/ }).filter({ visible: true }),
  ).toHaveAttribute("aria-pressed", "false");
});

// (Tranche 5 : la fenêtre « Utiliser ce modèle » et sa liste de sportifs sont retirées ; le test « un
// sportif en bas de la liste ne fait pas remonter la fenêtre » part avec elles.)

// D-179 (demande d'Antonino du 14/11) : dans un programme parti d'un modèle, renommer une étape de
// course et un exercice de musculation ; les nouveaux noms restent après l'enregistrement.
test("D-179 : renommer une étape de course et un exercice", async ({ page }, testInfo) => {
  const phone = testInfo.project.name === "telephone";
  const suffix = `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const athlete = `Rémi ${suffix}`;
  await login(page);
  await goToCoachSection(page, "Sportifs");
  await page.getByRole("link", { name: "Nouveau sportif", exact: true }).click();
  await fillAthleteName(page, athlete);
  await page.getByRole("button", { name: "Enregistrer le sportif" }).click();
  await expect(page.getByRole("heading", { name: athlete, level: 1 })).toBeVisible();

  const athleteId = new URL(page.url()).pathname.split("/").pop() ?? "";
  await startProgram(page, { athleteId, template: HYBRID_2 });
  const programUrl = page.url();

  const openSession = async (title: string) => {
    // La case de la séance dans l'agenda (tranche 4).
    await openProgramSession(page, title);
    await expect(page.getByRole("heading", { name: title, level: 2 })).toBeVisible();
  };
  const finish = async (saved: Promise<unknown>) => {
    await saved;
    if (phone) {
      // Téléphone : « ← Semaine 1 » remonte jusqu'à la semaine (geste de retour cohérent, 17/11).
      await page.getByRole("button", { name: "Semaine 1", exact: true }).click();
      await expect(page).toHaveURL(/\/[0-9a-f-]{36}(\?semaine=1)?$/);
    } else {
      // Ordinateur : la séance est ouverte dans l'agenda (tranche 4) ; « Fermer la séance » la referme.
      await page.getByRole("button", { name: "Fermer la séance" }).click();
      await expect(page).not.toHaveURL(/[?&]seance=/);
    }
  };

  // Running : l'étape « Endurance » devient « Footing facile » (éditeur en blocs, tranche 2 : le nom
  // de l'étape ouvre sa fiche « Nom de l'étape »). Le nom de la ligne, pas le titre de la séance du
  // même nom, qui se renomme d'un clic depuis le 24/11.
  const blocks = page.locator("[data-block]");
  await openSession("Endurance");
  await blocks.getByRole("button", { name: "Endurance", exact: true }).first().click();
  const stepName = page.getByRole("textbox", { name: "Nom de l'étape" });
  await expect(stepName).toHaveValue("Endurance");
  await stepName.fill("Footing facile");
  const stepSaved = draftSaved(page);
  await page.getByRole("button", { name: "OK" }).click();
  await expect(blocks.getByRole("button", { name: "Footing facile", exact: true })).toBeVisible();
  await finish(stepSaved);

  // Musculation : « Back squat » devient « Squat arrière » (le nom ouvre le choix d'un exercice ; un
  // nom sans fiche de la Bibliothèque s'écrit dans la recherche).
  await openSession("Force · Full body A");
  await blocks.getByRole("button", { name: "Back squat", exact: true }).first().click();
  // Le choix d'un exercice (la bibliothèque de la séance a aussi sa recherche, tranche 3).
  const picker = page.getByRole("dialog", { name: "Changer d'exercice" });
  await picker.getByRole("searchbox").fill("Squat arrière");
  const exerciseSaved = draftSaved(page);
  await picker.getByRole("button", { name: /Ajouter « Squat arrière » sans fiche/ }).click();
  await expect(blocks.getByRole("button", { name: "Squat arrière", exact: true })).toBeVisible();
  await finish(exerciseSaved);

  // Enregistré dans le brouillon : rouvertes depuis la page du programme, les séances gardent les noms.
  await page.goto(programUrl);
  await openSession("Endurance");
  await expect(blocks.getByRole("button", { name: "Footing facile", exact: true })).toBeVisible();
  await page.goto(programUrl);
  await openSession("Force · Full body A");
  await expect(blocks.getByRole("button", { name: "Squat arrière", exact: true })).toBeVisible();
});

// D-180 (demande d'Antonino du 14/11) : un même programme change d'objectif dans l'année (marathon,
// force, Hyrox) ; le coach en change la discipline depuis le menu « ··· », et le retrouve sous le
// bon filtre de la page Programmes.
test("D-180 : changer la discipline d'un programme", async ({ page }, testInfo) => {
  const suffix = `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const athlete = `Nora ${suffix}`;
  await login(page);
  await goToCoachSection(page, "Sportifs");
  await page.getByRole("link", { name: "Nouveau sportif", exact: true }).click();
  await fillAthleteName(page, athlete);
  await page.getByRole("button", { name: "Enregistrer le sportif" }).click();
  await expect(page.getByRole("heading", { name: athlete, level: 1 })).toBeVisible();

  const athleteId = new URL(page.url()).pathname.split("/").pop() ?? "";
  await startProgram(page, { athleteId, template: TEN_K, title: athlete });

  const openSheet = async () => {
    await page
      .getByRole("button", { name: "Plus d'actions sur le programme" })
      .filter({ visible: true })
      .first()
      .click();
    // Ordinateur : un menu ; téléphone : une feuille de boutons.
    await page
      .getByRole("menuitem", { name: "Changer la discipline" })
      .or(page.getByRole("button", { name: "Changer la discipline" }))
      .first()
      .click();
    return page.getByRole("dialog", { name: "Changer la discipline" });
  };
  let sheet = await openSheet();
  await expect(sheet.getByRole("radio", { name: "Running" })).toBeChecked();
  await sheet.getByText("Hybride", { exact: true }).click();
  await sheet.getByRole("button", { name: "Changer" }).click();
  await expect(sheet).toBeHidden();
  await expect(
    page.getByText("Enregistré", { exact: true }).filter({ visible: true }).first(),
  ).toBeVisible();

  // Rouverte, la fenêtre part de la discipline actuelle.
  sheet = await openSheet();
  await expect(sheet.getByRole("radio", { name: "Hybride" })).toBeChecked();
  await sheet.getByRole("button", { name: "Fermer" }).click();

  // La page Programmes, filtrée sur Hybride, montre le programme.
  await page.goto(`/coach/o/${ORG}/programmes?discipline=hybride`);
  await expect(page.getByRole("link", { name: athlete }).first()).toBeVisible();
});

// Point 5 du 10/12 : « Dupliquer dans Mes modèles » ouvrait la copie, dont le retour menait au modèle
// Coory, dont le retour menait à la copie, à l'infini. La copie prend maintenant la place du modèle
// Coory : son retour mène à la liste.
test("10/12 : après « Dupliquer dans Mes modèles », le retour mène à la liste", async ({
  page,
}) => {
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes?onglet=modeles-programme`);
  await page.locator(`main a[href$="/modeles/${TEN_K}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`/modeles/${TEN_K}$`));
  await page
    .getByRole("button", { name: "Dupliquer dans Mes modèles" })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/modeles\/[0-9a-f-]{36}$/);
  await expect(page).not.toHaveURL(new RegExp(TEN_K));
  const copy = new URL(page.url()).pathname.split("/").pop() ?? "";
  const back = page
    .getByRole("link")
    .filter({ has: page.locator(".lucide-arrow-left") })
    .filter({ visible: true })
    .first();
  await back.click();
  await expect(page).toHaveURL(/\/programmes\?onglet=modeles-programme$/);
  // La copie porte le titre du modèle Coory (aucun marqueur à nettoyer) : on la range aussitôt, pour
  // ne pas doubler « Préparation 10 km » dans les autres parcours.
  const archived = spawnSync(
    "docker",
    ["exec", "-i", "supabase_db_coaching-platform", "psql", "-U", "postgres", "-tA", "-q"],
    {
      input: `update public.program_templates set archived_at = now() where id = '${copy}';`,
      encoding: "utf8",
    },
  );
  expect(archived.status).toBe(0);
});
