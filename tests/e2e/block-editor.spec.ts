import { expect, test, type Page } from "@playwright/test";

import {
  draftSaved,
  fillAthleteName,
  goToCoachSection,
  menuEntry,
  openAthleteTab,
  openProgramSession,
  startProgram,
} from "./helpers";

// Éditeur de séance en blocs (tranche 2, maquette v18) : une ligne par étape façon Garmin, chaque
// valeur avec son mot au-dessus (« Allure », « Zone », « Séries »…), touchée → une fiche d'édition.
// En tête : le nom, la discipline, les totaux, et le menu « ⋯ » de la séance.
const ORG = "0a000000-0000-4000-8000-0000000000a1";
// Modèle Coory « Préparation 10 km » (séances v2 de la graine) et « Bloc force 4 semaines » (Mes
// modèles du coach A).
const RUNNING_TEMPLATE = "7a000000-0000-4000-8000-000000000002";
const STRENGTH_TEMPLATE = "7a000000-0000-4000-8000-000000000011";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
}

// Depuis l'agenda d'un programme (ou d'un modèle) : la case de la séance (tranche 4).
async function openFromProgram(page: Page, session: string) {
  await openProgramSession(page, session);
  await expect(page.getByRole("heading", { name: session, level: 2 })).toBeVisible();
}

// Un sportif neuf (avec sa FC max si on la donne), un brouillon depuis un modèle, puis la séance
// ouverte dans l'éditeur.
async function openSession(page: Page, template: string, session: string, hrMax?: number) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const athlete = `Blocs ${suffix}`;
  await login(page);
  await goToCoachSection(page, "Sportifs");
  await page.getByRole("link", { name: "Nouveau sportif", exact: true }).click();
  await fillAthleteName(page, athlete);
  await page.getByRole("button", { name: "Enregistrer le sportif" }).click();
  await expect(page.getByRole("heading", { name: athlete, level: 1 })).toBeVisible();
  const athleteId = new URL(page.url()).pathname.split("/").pop() ?? "";
  if (hrMax) {
    await openAthleteTab(page, "Repères");
    await page.getByLabel("Type de repère").selectOption({ label: "FC max" });
    await page.getByLabel("Fréquence cardiaque (bpm)").fill(String(hrMax));
    await page.getByRole("button", { name: "Ajouter la mesure" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Mesure ajoutée." })).toBeVisible();
  }
  // Départ (tranche 5) : le modèle choisi, ses réglages ; « Commencer ».
  await startProgram(page, { athleteId, template: template });
  await expect(page).toHaveURL(/\/programmes\/[0-9a-f-]{36}$/);
  await openFromProgram(page, session);
}

const blocks = (page: Page) => page.locator("[data-block]");

// La bibliothèque (tranche 3) : à droite sur ordinateur ; sur téléphone, la feuille « Ajouter à la
// séance » (ouverte au besoin). Un élément se nomme « Récup, 2 min » : son nom, puis son détail.
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;
async function library(page: Page) {
  if (!isPhone(page)) return page.getByRole("complementary", { name: "Bibliothèque" });
  const sheet = page.getByRole("dialog", { name: /^Ajouter (à la séance|dans)/ });
  if (!(await sheet.isVisible())) {
    await page.getByRole("button", { name: "Ajouter depuis la bibliothèque" }).click();
  }
  return sheet;
}
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
async function addFromLibrary(page: Page, name: string) {
  const panel = await library(page);
  await panel
    .getByRole("button", { name: new RegExp(`^${escapeRe(name)}(,|$)`) })
    .first()
    .click();
}
async function createExercise(page: Page, name: string) {
  const panel = await library(page);
  await panel.getByRole("searchbox", { name: "Chercher dans la bibliothèque" }).fill(name);
  await panel.getByRole("button", { name: `Créer l'exercice « ${name} »` }).click();
}

// Le menu « ⋯ » de la séance, puis une de ses entrées.
async function sessionMenu(page: Page, entry: string) {
  await page
    .getByRole("button", { name: "Plus d'actions sur la séance" })
    .filter({ visible: true })
    .click();
  await menuEntry(page, entry).click();
}

test("changer l'allure d'une étape", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  // L'étape de la graine vise la zone 2 : la fiche « Cible », mode Allure.
  await blocks(page).first().getByRole("button", { name: /^Zone/ }).click();
  const target = page.getByRole("dialog", { name: "Cible" });
  await target.getByRole("radio", { name: "Allure" }).dispatchEvent("click");
  await target.getByRole("textbox", { name: "Cible : Allure" }).fill("4:10");
  const saved = draftSaved(page);
  await target.getByRole("button", { name: "OK" }).click();
  await expect(blocks(page).first()).toContainText("4:10 /km");
  await saved;
  await page.reload();
  await expect(blocks(page).first()).toContainText("4:10 /km");
});

test("une zone montre les bpm du sportif", async ({ page }) => {
  // FC max de 192 (fiche, Repères) : zone 2 = 129–142 bpm, zone 3 = 144–159 bpm.
  await openSession(page, RUNNING_TEMPLATE, "Endurance", 192);
  const first = blocks(page).first();
  await expect(first).toContainText("129–142 bpm");
  await first.getByRole("button", { name: /^Zone/ }).click();
  const target = page.getByRole("dialog", { name: "Cible" });
  await target.getByRole("textbox", { name: "Cible : Zone" }).fill("3");
  await target.getByRole("button", { name: "OK" }).click();
  await expect(first.getByRole("button", { name: "Zone : 3 (144–159 bpm)" })).toBeVisible();
});

test("musculation : Séries 5 · Reps 8 · Poids 90 kg", async ({ page }) => {
  await openSession(page, STRENGTH_TEMPLATE, "Force A");
  const exercise = blocks(page).filter({ hasText: "Soulevé de terre barre" }).first();
  await exercise.getByRole("button", { name: /^Séries/ }).click();
  await page.getByRole("textbox", { name: "Séries", exact: true }).fill("5");
  await page.getByRole("button", { name: "OK" }).click();
  await exercise.getByRole("button", { name: /^Reps/ }).click();
  await page.getByRole("textbox", { name: "Répétitions", exact: true }).fill("8");
  await page.getByRole("button", { name: "OK" }).click();
  await exercise.getByRole("button", { name: /^Poids/ }).click();
  const load = page.getByRole("dialog", { name: "Poids" });
  await load.getByRole("radio", { name: "kg" }).dispatchEvent("click");
  await load.getByRole("textbox", { name: "Poids : kg" }).fill("90");
  await load.getByRole("button", { name: "OK" }).click();
  await expect(exercise.getByRole("button", { name: "Séries : 5" })).toBeVisible();
  await expect(exercise.getByRole("button", { name: "Reps : 8" })).toBeVisible();
  await expect(exercise.getByRole("button", { name: /^Poids : 90 kg/ })).toBeVisible();
});

test("saisie incomprise : message, la fiche reste ouverte", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  await blocks(page).first().getByRole("button", { name: /^Zone/ }).click();
  const target = page.getByRole("dialog", { name: "Cible" });
  await target.getByRole("radio", { name: "Allure" }).dispatchEvent("click");
  // Un mot est une allure nommée (« seuil ») ; des chiffres seuls ne disent pas l'allure.
  await target.getByRole("textbox", { name: "Cible : Allure" }).fill("12");
  await target.getByRole("button", { name: "OK" }).click();
  await expect(target.getByRole("alert")).toContainText("Allure non comprise");
  await expect(target).toBeVisible();
});

// --- Ajouter des blocs et le menu d'un bloc (Tâche 8) ---------------------------------------------
test("répétition puis étape dedans", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  const before = await blocks(page).count();
  await addFromLibrary(page, "Répétition");
  // La répétition (400 m + récup) arrive à la fin : 3 blocs de plus.
  await expect(blocks(page)).toHaveCount(before + 3);
  await page.getByRole("button", { name: "Ajouter dans la répétition" }).last().click();
  // Téléphone : la bibliothèque s'ouvre aussitôt, « Ajouter dans « Répéter × 4 » ».
  if (!isPhone(page)) {
    await expect(page.getByRole("button", { name: "Les ajouts vont ici" })).toBeVisible();
  }
  await addFromLibrary(page, "Course à pied");
  const repeat = blocks(page).filter({ hasText: "Répéter" }).last();
  await expect(repeat.locator("[data-block]")).toHaveCount(3);
});

test("dupliquer puis supprimer, Annuler", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  const before = await blocks(page).count();
  await page
    .getByRole("button", { name: /^Actions : / })
    .first()
    .click();
  await page.getByRole("button", { name: "Dupliquer", exact: true }).click();
  await expect(blocks(page)).toHaveCount(before + 1);
  await page
    .getByRole("button", { name: /^Actions : / })
    .first()
    .click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(blocks(page)).toHaveCount(before);
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(blocks(page)).toHaveCount(before + 1);
});

test("superset avec le suivant", async ({ page }) => {
  await openSession(page, STRENGTH_TEMPLATE, "Force A");
  // Des noms neufs à chaque passage : « Créer l'exercice » les retient pour l'organisation. Sans « o »
  // (09/12) : un nom retenu qui contient « ok » répondait aussi aux boutons « OK » des autres tests.
  const suffix = Array.from({ length: 5 }, () =>
    String.fromCharCode(97 + Math.floor(Math.random() * 14)),
  ).join("");
  await createExercise(page, `Pompes ${suffix}`);
  await createExercise(page, `Tractions ${suffix}`);
  await page.getByRole("button", { name: `Actions : Pompes ${suffix}` }).click();
  await page.getByRole("button", { name: "Superset avec le suivant" }).click();
  const superset = blocks(page).filter({ hasText: "Superset" }).last();
  await expect(superset).toContainText(`Pompes ${suffix}`);
  await expect(superset).toContainText(`Tractions ${suffix}`);
  await expect(superset.getByRole("button", { name: /^Séries : 3/ })).toBeVisible();
});

test("station Sled push depuis la bibliothèque", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  await addFromLibrary(page, "Sled push");
  const station = blocks(page).last();
  await expect(station).toContainText("Sled push");
  await expect(station).toContainText("Station Hyrox");
  await expect(station).toContainText("50 m");
  await expect(station.getByRole("button", { name: /^Poids : officiel/ })).toBeVisible();
});

test("autre sport depuis la bibliothèque : Vélo", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  await addFromLibrary(page, "Vélo");
  const bike = blocks(page).last();
  await expect(bike).toContainText("Vélo");
  await expect(bike).toContainText("Autre sport");
});

// --- Glisser par la poignée, et le clavier (Tâche 9, ordinateur) ----------------------------------
test("flèche haut sur la poignée", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "telephone", "Clavier : ordinateur seulement.");
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  // Une étape de plus à la fin : la seconde poignée remonte en tête.
  await addFromLibrary(page, "Course à pied");
  const second = await page.locator("[data-grip]").nth(1).getAttribute("data-grip");
  await page.locator(`[data-grip="${second}"]`).focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("[data-grip]").first()).toHaveAttribute("data-grip", second ?? "");
  await expect(page.locator(`[data-grip="${second}"]`)).toBeFocused();
  await expect(page.getByText("Bloc déplacé en position 1.")).toBeAttached();
});

test("glisser une étape dans la répétition", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "telephone", "Glisser à la souris : ordinateur seulement.");
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  await addFromLibrary(page, "Répétition");
  await addFromLibrary(page, "Course à pied");
  const repId = await blocks(page).filter({ hasText: "Répéter" }).last().getAttribute("data-block");
  const stepId = await page.locator("[data-grip]").last().getAttribute("data-grip");
  // La répétition au milieu de l'écran, comme le ferait le coach : sinon la poignée de la dernière
  // étape peut tomber dans la marge du bas de la page (en-tête du programme sur deux lignes).
  await page
    .locator(`[data-block="${repId}"]`)
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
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

// --- L'en-tête de la séance et les deux pages (Tâche 10) -------------------------------------------
test("une séance v2 de la graine garde le reste", async ({ page }) => {
  // « Sortie longue » (v2) : un objectif, une étape, un conseil. Ouverte, l'objectif et le conseil sont
  // des blocs texte au début et à la fin ; changer l'allure de l'étape ne touche pas au reste.
  await openSession(page, RUNNING_TEMPLATE, "Sortie longue");
  await expect(blocks(page)).toHaveCount(3);
  await expect(blocks(page).first()).toContainText("Construire l'endurance de fond");
  await expect(blocks(page).last()).toContainText("Reste en aisance respiratoire");
  // Le texte brut (textContent) : innerText dépend de la mise en page, encore en cours après un
  // rechargement sur téléphone.
  const before = await blocks(page).allTextContents();
  await blocks(page).nth(1).getByRole("button", { name: /^Zone/ }).click();
  const target = page.getByRole("dialog", { name: "Cible" });
  await target.getByRole("radio", { name: "Allure" }).dispatchEvent("click");
  await target.getByRole("textbox", { name: "Cible : Allure" }).fill("5:30");
  const saved = draftSaved(page);
  await target.getByRole("button", { name: "OK" }).click();
  await saved;
  await page.reload();
  await expect(blocks(page)).toHaveCount(3);
  await expect(blocks(page).nth(1)).toContainText("5:30 /km");
  await expect(blocks(page).nth(1)).toContainText("45 min");
  const after = await blocks(page).allTextContents();
  expect(after[0]).toBe(before[0]);
  expect(after[2]).toBe(before[2]);
});

test("discipline Vélo : % FTP proposé", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  await page
    .getByRole("button", { name: /^Discipline : Running/ })
    .filter({ visible: true })
    .click();
  const sheet = page.getByRole("dialog", { name: "Discipline de la séance" });
  await expect(sheet).toContainText("Pour un sport qui n'est pas dans la liste, écris son nom.");
  // L'enregistrement de la discipline d'abord : sinon « saved » plus bas peut être le sien, et le
  // rechargement coupe celui de la cible (trace du 08/12 : second envoi interrompu).
  const disciplineSaved = draftSaved(page);
  await sheet.getByRole("button", { name: "Vélo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /^Discipline : Vélo/ }).filter({ visible: true }),
  ).toBeVisible();
  await disciplineSaved;
  // L'étape suit la séance : sa cible propose le % FTP.
  await blocks(page).first().getByRole("button", { name: /^Zone/ }).click();
  const target = page.getByRole("dialog", { name: "Cible" });
  await target.getByRole("radio", { name: "% FTP" }).dispatchEvent("click");
  await target.getByRole("textbox", { name: "Cible : % FTP" }).fill("75");
  const saved = draftSaved(page);
  await target.getByRole("button", { name: "OK" }).click();
  await expect(
    blocks(page)
      .first()
      .getByRole("button", { name: /^% FTP : 75/ }),
  ).toBeVisible();
  await saved;
  await page.reload();
  await expect(
    page.getByRole("button", { name: /^Discipline : Vélo/ }).filter({ visible: true }),
  ).toBeVisible();
  await expect(
    blocks(page)
      .first()
      .getByRole("button", { name: /^% FTP : 75/ }),
  ).toBeVisible();
});

test("Corriger la durée puis Calculer d'après le contenu", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  const totals = page.locator("[data-session-totals]");
  // La durée en tête, puis la distance estimée (« ≈ 30 min · 5,3 km »).
  await expect(totals).toHaveText(/^≈ 30 min/);
  await sessionMenu(page, "Corriger la durée");
  const duration = page.getByRole("dialog", { name: "Durée de la séance" });
  await duration.getByRole("textbox", { name: "Durée de la séance" }).fill("4");
  await duration.getByRole("button", { name: "OK" }).click();
  await expect(duration.getByRole("alert")).toContainText("Entre 5 et 600 min.");
  await duration.getByRole("textbox", { name: "Durée de la séance" }).fill("50");
  await duration.getByRole("button", { name: "OK" }).click();
  await expect(totals).toHaveText(/^≈ 50 min/);
  await sessionMenu(page, "Corriger la durée");
  await page
    .getByRole("dialog", { name: "Durée de la séance" })
    .getByRole("button", { name: "Calculer d'après le contenu" })
    .click();
  await expect(totals).toHaveText(/^≈ 30 min/);
});

test("séance d'un modèle de programme", async ({ page }) => {
  // Un modèle « Mes modèles » (copie d'un modèle Coory, archivée à la fin) : sa séance s'ouvre sans
  // sportif, donc sans bpm ni allure calculés, et s'enregistre dans le modèle.
  await login(page);
  await page.goto(`/coach/o/${ORG}/programmes/modeles/${RUNNING_TEMPLATE}`);
  await page
    .getByRole("button", { name: "Dupliquer dans Mes modèles" })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page.getByText("Modèle dupliqué dans Mes modèles.")).toBeVisible();
  await expect(page).not.toHaveURL(new RegExp(RUNNING_TEMPLATE));
  const templateUrl = page.url();
  await openFromProgram(page, "Endurance");
  // Téléphone : la page de la séance ; ordinateur : la séance ouverte dans l'agenda du modèle.
  await expect(page).toHaveURL(
    isPhone(page)
      ? /\/modeles\/[0-9a-f-]{36}\/seances\/[^/]+$/
      : /\/modeles\/[0-9a-f-]{36}\?(.+&)?seance=/,
  );
  const first = blocks(page).first();
  await first.getByRole("button", { name: /^Zone/ }).click();
  const target = page.getByRole("dialog", { name: "Cible" });
  await expect(target).toContainText("Converti pour le sportif à la publication.");
  await target.getByRole("textbox", { name: "Cible : Zone" }).fill("3");
  const saved = draftSaved(page);
  await target.getByRole("button", { name: "OK" }).click();
  await saved;
  await page.reload();
  await expect(first.getByRole("button", { name: "Zone : 3", exact: true })).toBeVisible();

  // La copie d'essai repart aux archives.
  await page.goto(templateUrl);
  await page
    .getByRole("button", { name: "Plus d'actions sur le modèle" })
    .filter({ visible: true })
    .first()
    .click();
  await menuEntry(page, "Archiver le modèle").click();
  await page.getByRole("button", { name: "Archiver", exact: true }).click();
  await expect(page).toHaveURL(/onglet=modeles/);
});

// --- Relecture finale de la tranche 2 ------------------------------------------------------------
test("une valeur modifiable est un champ blanc, même au repos", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  const zone = blocks(page).first().getByRole("button", { name: /^Zone/ });
  await expect(zone).toBeVisible();
  await expect(zone).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});

test("téléphone : le ⋯ et la poignée font 44 px au doigt", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "telephone", "Au doigt : téléphone seulement.");
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  const more = blocks(page)
    .first()
    .getByRole("button", { name: /^Actions : / })
    .first();
  const grip = page.locator("[data-grip]").first();
  for (const target of [more, grip]) {
    const box = (await target.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
});

test("lâcher un bloc sur lui-même ne le déplace pas", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "telephone", "Glisser à la souris : ordinateur seulement.");
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  // Deux blocs au moins : sinon « à la fin » et « à sa place » se confondent.
  await addFromLibrary(page, "Course à pied");
  const grips = page.locator("[data-grip]");
  const order = await grips.evaluateAll((nodes) => nodes.map((node) => node.dataset.grip));
  const id = order[0]!;
  const grip = (await page.locator(`[data-grip="${id}"]`).boundingBox())!;
  const own = (await page.locator(`[data-block="${id}"]`).boundingBox())!;
  const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
  const to = { x: own.x + own.width / 2, y: own.y + own.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  const steps = 8;
  for (let i = 1; i <= steps; i += 1) {
    await page.mouse.move(
      from.x + ((to.x - from.x) * i) / steps,
      from.y + ((to.y - from.y) * i) / steps,
    );
  }
  await page.mouse.up();
  // « Rien ne bouge » : on laisse au déplacement le temps de se faire, s'il devait se faire.
  await page.waitForTimeout(400);
  expect(await grips.evaluateAll((nodes) => nodes.map((node) => node.dataset.grip))).toEqual(order);
});

// --- La barre d'écriture (tranche 3) ----------------------------------------------------------------
const writer = (page: Page) =>
  page.getByRole("textbox", { name: "Écrire un bloc ou toute la séance" });

test("barre : « 3x(4x400 r200) R3' » + Entrée donne deux groupes", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  const before = await blocks(page).count();
  await writer(page).fill("3x(4x400 r200) R3'");
  const preview = page.locator("[data-writer]");
  await expect(preview).toContainText("Voici ce que j'ai compris");
  await expect(preview).toContainText("3 fois :");
  await expect(preview).toContainText("4 × 400 m · récup 200 m");
  await writer(page).press("Enter");
  await expect(page.getByText("Répéter × 3 ajouté.")).toBeVisible();
  // Répéter × 3 [Répéter × 4 [400 m, récup 200 m], récup 3 min] : 5 blocs, dont 2 groupes.
  await expect(blocks(page)).toHaveCount(before + 5);
  await expect(writer(page)).toHaveValue("");
});

test("barre : Maj + Entrée passe à la ligne ; la séance collée donne 5 blocs", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  await writer(page).fill("Échauffement 20 min");
  await writer(page).press("Shift+Enter");
  await writer(page).pressSequentially("Retour au calme 10 min");
  await expect(writer(page)).toHaveValue("Échauffement 20 min\nRetour au calme 10 min");
  await writer(page).fill(
    "Échauffement 20 min\n6 x 1000 m à 4:10, 2 min de récup\nGainage 3 x 45 s\nblabla quelconque\nRetour au calme 10 min",
  );
  await expect(page.locator("[data-writer]")).toContainText("Texte libre, gardé tel quel");
  await writer(page).press("Enter");
  await expect(page.getByText("5 blocs ajoutés, dont 1 en texte libre.")).toBeVisible();
  await expect(blocks(page).filter({ hasText: "blabla quelconque" })).toHaveCount(1);
});

test("Ranger en blocs : le texte libre revient dans la barre et devient des blocs", async ({
  page,
}) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  await writer(page).fill("blabla quelconque");
  await writer(page).press("Enter");
  await expect(page.getByText("Texte libre ajouté.")).toBeVisible();
  await page.getByRole("button", { name: "Actions : Texte libre" }).last().click();
  await page.getByRole("button", { name: /^Ranger en blocs/ }).click();
  await expect(page.locator("[data-writer]")).toContainText("Réécris le texte libre");
  await expect(writer(page)).toHaveValue("blabla quelconque");
  await writer(page).fill("6x1000 r2' @4:10");
  await writer(page).press("Enter");
  await expect(page.getByText("Texte libre rangé en blocs.")).toBeVisible();
  await expect(blocks(page).filter({ hasText: "blabla quelconque" })).toHaveCount(0);
  await expect(page.locator("[data-writer]")).not.toContainText("Réécris le texte libre");
});

test("barre : « c'est un sport ou un exercice ? », Coory le retient", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  await page
    .getByRole("button", { name: /^Discipline : Running/ })
    .filter({ visible: true })
    .click();
  const disciplineSaved = draftSaved(page);
  await page
    .getByRole("dialog", { name: "Discipline de la séance" })
    .getByRole("button", { name: "Hyrox", exact: true })
    .click();
  await disciplineSaved;
  // Un mot neuf à chaque passage : la réponse est gardée pour l'organisation.
  const word = `Kayak${Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;
  await writer(page).fill(`${word} 1h`);
  const preview = page.locator("[data-writer]");
  await expect(preview).toContainText(`« ${word} », c'est un sport ou un exercice ?`);
  await preview.getByRole("button", { name: "Un sport" }).click();
  await expect(page.getByText(`Retenu : « ${word} » est un sport.`)).toBeVisible();
  await expect(preview).not.toContainText("c'est un sport ou un exercice ?");
  await writer(page).press("Enter");
  await expect(blocks(page).last()).toContainText(word);
  await expect(blocks(page).last()).toContainText("Autre sport");
  // Retenu en base : après rechargement, plus de question.
  await page.reload();
  await writer(page).fill(`${word} 30 min`);
  await expect(page.locator("[data-writer]")).toContainText("Voici ce que j'ai compris");
  await expect(page.locator("[data-writer]")).not.toContainText("c'est un sport ou un exercice ?");
});

// --- La bibliothèque à côté de la séance (tranche 3) ------------------------------------------------
test("ordinateur : la bibliothèque est à droite ; « developpe » + ↓ + Entrée ajoute", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "telephone", "Colonne à droite : ordinateur seulement.");
  await openSession(page, STRENGTH_TEMPLATE, "Force A");
  const panel = page.getByRole("complementary", { name: "Bibliothèque" });
  await expect(panel).toContainText(
    "Touche pour ajouter à la fin, ou glisse à l'endroit voulu dans la séance.",
  );
  const main = (await page.locator("[data-writer]").boundingBox())!;
  const side = (await panel.boundingBox())!;
  expect(side.x).toBeGreaterThan(main.x + main.width);
  const before = await blocks(page).count();
  const search = panel.getByRole("searchbox", { name: "Chercher dans la bibliothèque" });
  await search.fill("developpe");
  await search.press("ArrowDown");
  const first = panel.locator("[data-lib-item]").first();
  await expect(first).toBeFocused();
  const name = (await first.locator("span").first().textContent()) ?? "";
  await page.keyboard.press("Enter");
  await expect(blocks(page)).toHaveCount(before + 1);
  await expect(blocks(page).last()).toContainText(name);
  // Le focus reste sur l'élément, la recherche aussi ; Échap revient à la recherche.
  await expect(first).toBeFocused();
  await expect(search).toHaveValue("developpe");
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
});

test("« Créer l'exercice » ajoute l'exercice et Coory le retient", async ({ page }) => {
  await openSession(page, STRENGTH_TEMPLATE, "Force A");
  const word = `Mouvement ${Array.from({ length: 5 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;
  await createExercise(page, word);
  await expect(blocks(page).last()).toContainText(word);
  await expect(page.getByText(`${word} ajouté.`)).toBeVisible();
  // Retenu : après rechargement, il est dans la section « Exercices » sans recherche.
  await page.reload();
  const panel = await library(page);
  await expect(
    panel.getByRole("region", { name: "Exercices" }).getByRole("button", { name: word }),
  ).toBeVisible();
});

test("téléphone : « Ajouter depuis la bibliothèque » ouvre la feuille", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "telephone", "Feuille : téléphone seulement.");
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  await expect(page.getByRole("complementary", { name: "Bibliothèque" })).toBeHidden();
  await page.getByRole("button", { name: "Ajouter depuis la bibliothèque" }).click();
  const sheet = page.getByRole("dialog", { name: "Ajouter à la séance" });
  await expect(
    sheet.getByRole("searchbox", { name: "Chercher dans la bibliothèque" }),
  ).toBeVisible();
  const before = await blocks(page).count();
  await sheet.getByRole("button", { name: /^Récup(,|$)/ }).click();
  await expect(sheet).toBeHidden();
  await expect(blocks(page)).toHaveCount(before + 1);
});

test("ordinateur : glisser « Récup » entre deux blocs", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "telephone", "Glisser à la souris : ordinateur seulement.");
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  await addFromLibrary(page, "Retour au calme");
  const order = await page
    .locator("[data-grip]")
    .evaluateAll((nodes) => nodes.map((node) => node.dataset.grip));
  expect(order).toHaveLength(2);
  const second = page.locator(`[data-block="${order[1]}"]`);
  const box = (await second.boundingBox())!;
  const panel = page.getByRole("complementary", { name: "Bibliothèque" });
  await panel
    .getByRole("button", { name: /^Récup(,|$)/ })
    .dragTo(second, { targetPosition: { x: box.width / 2, y: 4 } });
  const after = await page
    .locator("[data-grip]")
    .evaluateAll((nodes) => nodes.map((node) => node.dataset.grip));
  expect(after).toHaveLength(3);
  expect(after[0]).toBe(order[0]);
  expect(after[2]).toBe(order[1]);
  await expect(page.locator(`[data-block="${after[1]}"]`)).toContainText("Récup");
});

// Tranche 3, tâche 6 : les modèles de séance dans la bibliothèque, onglet « Modèles ».
async function models(page: Page, source: "Mes modèles" | "Coory") {
  const panel = await library(page);
  await panel.getByRole("radio", { name: "Modèles", exact: true }).dispatchEvent("click");
  await panel.getByRole("radio", { name: source, exact: true }).dispatchEvent("click");
  return panel;
}

test("Modèles : un modèle Coory remplit une séance vide, Annuler la rend", async ({ page }) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  await page
    .getByRole("button", { name: /^Actions : / })
    .first()
    .click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(blocks(page)).toHaveCount(0);
  await expect(
    page.getByText(/Séance vide\..*onglet « Modèles »/).filter({ visible: true }),
  ).toBeVisible();

  const panel = await models(page, "Coory");
  await expect(panel.getByText("Touche un modèle pour remplir la séance.")).toBeVisible();
  await panel.getByRole("button", { name: /^Sortie longue,/ }).click();
  await expect(page.getByRole("heading", { name: "Sortie longue", level: 2 })).toBeVisible();
  await expect(blocks(page).first()).toBeVisible();
  await expect(
    page.getByText("Modèle « Sortie longue » ajouté : tout reste modifiable."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Endurance", level: 2 })).toBeVisible();
  await expect(blocks(page)).toHaveCount(0);

  // Encore, puis enregistré : la séance garde le nom et le contenu du modèle.
  const again = await models(page, "Coory");
  const saved = draftSaved(page);
  await again.getByRole("button", { name: /^Sortie longue,/ }).click();
  await saved;
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sortie longue", level: 2 })).toBeVisible();
  await expect(blocks(page).first()).toBeVisible();
});

test("Modèles : « Mes modèles » d'abord ; dans une séance remplie, ses blocs vont à la fin", async ({
  page,
}) => {
  await openSession(page, RUNNING_TEMPLATE, "Endurance");
  const before = await blocks(page).count();
  const panel = await library(page);
  await panel.getByRole("radio", { name: "Modèles", exact: true }).dispatchEvent("click");
  await expect(panel.getByRole("radio", { name: "Mes modèles", exact: true })).toBeChecked();
  await panel.getByRole("button", { name: /^Mon fractionné du mercredi,/ }).click();
  await expect(page.getByRole("heading", { name: "Endurance", level: 2 })).toBeVisible();
  expect(await blocks(page).count()).toBeGreaterThan(before);
  await expect(
    page.getByText("Modèle « Mon fractionné du mercredi » ajouté : tout reste modifiable."),
  ).toBeVisible();
});
