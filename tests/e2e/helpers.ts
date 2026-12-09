import { expect, type APIRequestContext, type Page } from "@playwright/test";

// Remplit prénom et nom de famille à partir d'un nom complet, coupé au premier espace
// (« Camille Test 123 » -> « Camille » + « Test 123 »). Le nom complet affiché reste identique.
// Par le rôle « champ de texte » : seul le vrai champ répond, pas un autre élément de la page (ou de
// la page précédente, gardée cachée par Next) dont le nom contiendrait aussi ces mots.
export async function fillAthleteName(page: Page, fullName: string) {
  const [firstName, ...rest] = fullName.split(" ");
  await page.getByRole("textbox", { name: /^Prénom/ }).fill(firstName);
  await page.getByRole("textbox", { name: /^Nom de famille/ }).fill(rest.join(" "));
}

// Onglets de la fiche sportif (maquette du 03/11/2026) : une barre sur ordinateur ; sur téléphone, un
// sélecteur « Vue d'ensemble 1 / 10 » qui déplie les onglets.
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function expectAthleteTab(page: Page, label: string) {
  if (isPhone(page)) {
    await expect(
      page.getByRole("button", {
        name: new RegExp(`^Section de la fiche : ${escapeRegExp(label)},`),
      }),
    ).toBeVisible();
    return;
  }
  await expect(
    page
      .getByRole("navigation", { name: "Sections de la fiche" })
      .getByRole("link", { name: label, exact: true }),
  ).toHaveAttribute("aria-current", "page");
}

// Ouvre un onglet de la fiche sportif (Vue d'ensemble, Profil, Objectifs, Disponibilités, Repères…).
export async function openAthleteTab(page: Page, label: string) {
  if (isPhone(page)) {
    await page.getByRole("button", { name: /^Section de la fiche : / }).click();
  }
  await page
    .getByRole("navigation", { name: "Sections de la fiche" })
    .getByRole("link", { name: label, exact: true })
    .click();
  await expectAthleteTab(page, label);
}

// Navigation de l'espace coach : barre latérale sur ordinateur, menu hamburger sur téléphone.
// Le bouton du menu s'affiche avec la session (derrière Suspense) : on décide d'après la largeur
// d'écran (seuil lg de Tailwind, 1024 px, prompt Claude Design §1) et on laisse Playwright attendre.
function isPhone(page: Page) {
  return (page.viewportSize()?.width ?? 1280) < 1024;
}

async function openCoachMenuIfNeeded(page: Page) {
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Ouvrir le menu" }).click();
  }
}

export async function goToCoachSection(page: Page, name: string) {
  await openCoachMenuIfNeeded(page);
  // Dans la navigation seulement : les pages ont aussi des liens du même nom (« Agenda » d'une carte).
  await page
    .getByRole("navigation", { name: "Navigation principale" })
    .getByRole("link", { name, exact: true })
    .filter({ visible: true })
    .click();
}

// « Se déconnecter » est dans le menu du compte, en bas du menu de gauche (D-38).
async function logoutFromSettingsMenu(page: Page) {
  await page
    .getByRole("button", { name: /^Menu du compte/ })
    .filter({ visible: true })
    .click();
  await page
    .getByRole("group", { name: "Menu du compte" })
    .getByRole("button", { name: "Se déconnecter" })
    .click();
}

export async function logoutCoach(page: Page) {
  await openCoachMenuIfNeeded(page);
  await logoutFromSettingsMenu(page);
}

// Déconnexion du sportif : menu du compte de la barre latérale sur ordinateur ; sur téléphone, onglet
// « Profil » de la barre du bas (comme dans le prototype).
export async function logoutAthlete(page: Page) {
  if (!isPhone(page)) return logoutFromSettingsMenu(page);
  await page
    .getByRole("navigation", { name: "Navigation du sportif" })
    .getByRole("link", { name: "Profil" })
    .click();
  await page.getByRole("button", { name: "Se déconnecter" }).filter({ visible: true }).click();
}

// Filtres de la liste des sportifs (maquette du 03/11/2026) : menus déroulants « Statut » et
// « Programme » (bouton « Statut : Tous (18) »), sur ordinateur comme sur téléphone.
export async function chooseAthleteFilter(
  page: Page,
  group: "Statut" | "Programme",
  label: string,
) {
  // « Programme : Tous » (le menu), pas « Programme : Hyrox. Changer la discipline de … » (une ligne).
  await page.getByRole("button", { name: new RegExp(`^${group} : [^.]+$`) }).click();
  await page
    .getByRole("listbox", { name: group })
    .getByRole("option", { name: new RegExp(`^${label}`) })
    .click();
}

// Page Agenda façon Google Agenda (D-78). Ordinateur : « Semaine ▾ » au centre de la barre ouvre le
// menu des vues. Téléphone : « 3 jours ▾ » ouvre la feuille « Vue et filtres ».
export async function chooseAgendaView(
  page: Page,
  label: "Jour" | "3 jours" | "Semaine" | "Mois" | "Liste",
) {
  await page.getByRole("button", { name: /^Vue : / }).click();
  if (isPhone(page)) {
    await page
      .getByRole("dialog", { name: "Vue et filtres" })
      .getByRole("link", { name: label, exact: true })
      .click();
    return;
  }
  await page
    .getByRole("menu", { name: "Vue de l'agenda" })
    .getByRole("menuitemradio", { name: new RegExp(`^${label}`) })
    .click();
}

// Cases « Individuelles » / « Collectives » de l'Agenda : dans le panneau (ordinateur), dans la
// feuille « Vue et filtres » (téléphone, qui se referme ensuite).
export async function setAgendaFilter(
  page: Page,
  label: "Individuelles" | "Collectives",
  checked: boolean,
) {
  const scope = isPhone(page)
    ? (await page.getByRole("button", { name: /^Vue : / }).click(),
      page.getByRole("dialog", { name: "Vue et filtres" }))
    : page.getByRole("complementary", { name: "Agenda : navigation et filtres" });
  const box = scope.getByRole("checkbox", { name: label });
  if (checked) await box.check();
  else await box.uncheck();
}

export { isPhone };

// Paramètres (kit « Coory Pages », page 13, D-127) : plus de page, une fenêtre. L'ancienne adresse
// /coach/profil?onglet=… ouvre la fenêtre à cette rubrique par-dessus le tableau de bord.
export async function openSettings(page: Page, section: string) {
  await page.goto(`/coach/profil?onglet=${section}`);
  const dialog = page.getByRole("dialog", { name: "Paramètres" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/coach$/);
  return dialog;
}

// Change de rubrique dans la fenêtre : la colonne sur ordinateur, le menu déroulant sur téléphone.
export async function chooseSettingsSection(page: Page, name: string) {
  const dialog = page.getByRole("dialog", { name: "Paramètres" });
  if (isPhone(page)) await dialog.locator("button[aria-expanded]").click();
  await dialog
    .getByRole("navigation", { name: "Sections des paramètres" })
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();
}

// Un coach NEUF, inscrit et confirmé (Mailpit local), dans sa propre organisation vide : pour les
// tests qui suppriment en masse sans toucher aux données des autres tests. L'adresse porte le nom du
// projet et l'heure : le nettoyage de fin de suite la retire.
export async function signUpFreshCoach(
  page: Page,
  request: APIRequestContext,
  testInfo: { project: { name: string } },
) {
  const stamp = `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const email = `coach-neuf-${stamp}@example.test`;
  await page.goto("/inscription");
  await page.getByRole("textbox", { name: /^Prénom/ }).fill("Nina");
  await page.getByLabel("Nom", { exact: true }).fill("Renard");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill("un-mot-de-passe-solide");
  await page.getByLabel("Code d'accès").fill("coory-dev-2026");
  await page.getByRole("checkbox", { name: /J'ai 18 ans ou plus/ }).check({ force: true });
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page).toHaveURL(/\/verifier-email$/);
  let link: string | undefined;
  for (let attempt = 0; attempt < 30 && !link; attempt++) {
    const search = await request.get("http://127.0.0.1:54324/api/v1/search", {
      params: { query: `to:"${email}"` },
    });
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    if (messages.length > 0) {
      const message = await request.get(`http://127.0.0.1:54324/api/v1/message/${messages[0].ID}`);
      const { HTML, Text } = (await message.json()) as { HTML: string; Text: string };
      link = `${Text}\n${HTML}`
        .replaceAll("&amp;", "&")
        .match(/http:\/\/127\.0\.0\.1:54321\/auth\/v1\/verify\?[^\s)\]"<>]+/)?.[0];
    }
    if (!link) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!link) throw new Error(`Aucun e-mail de confirmation reçu pour ${email}`);
  await page.goto(link);
  await expect(page).toHaveURL(/\/bienvenue$/);
  await page.getByRole("button", { name: "Ouvrir mon espace" }).click();
  await expect(page).toHaveURL(/\/coach$/);
  return email;
}

// Séance de l'agenda (demandes d'Antonino du 28/11/2026 : plus de page pour une séance) : touchée dans
// l'agenda ou ouverte par son adresse (…/agenda?seance=), elle s'ouvre en fenêtre par-dessus l'agenda,
// au nom de la séance.
export async function sessionWindow(page: Page, name: string | RegExp) {
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  return dialog;
}

// La fenêtre ouverte, le coach supprime la séance (« Supprimer » puis la confirmation) : retour à
// l'agenda, sans la séance.
export async function deleteFromSessionWindow(page: Page, name: string | RegExp) {
  const dialog = await sessionWindow(page, name);
  await dialog.getByRole("button", { name: "Supprimer", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Supprimer cette séance ?" })
    .getByRole("button", { name: "Supprimer" })
    .click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/coach\/o\/[0-9a-f-]+\/agenda$/);
}

// --- Éditeur de séance en blocs (tranche 2) ---------------------------------------------------------
// L'enregistrement automatique du brouillon : une action serveur, 700 ms après la dernière
// modification. À lancer AVANT le geste qui modifie, puis attendre la promesse (avant un rechargement).
export function draftSaved(page: Page) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === "POST" && "next-action" in response.request().headers(),
  );
}

// La durée de la première étape qui en a une : sa colonne « Durée », puis sa fiche (« 12 min »).
export async function setFirstStepDuration(page: Page, value: string) {
  await page
    .locator("[data-block]")
    .getByRole("button", { name: /^Durée :/ })
    .first()
    .click();
  const sheet = page.getByRole("dialog", { name: /^Durée/ });
  await sheet.getByRole("textbox").fill(value);
  await sheet.getByRole("button", { name: "OK" }).click();
  await expect(
    page.getByRole("button", { name: `Durée : ${value}`, exact: true }).first(),
  ).toBeVisible();
}

// Une entrée d'un menu « ⋯ » : une ligne du menu sur ordinateur, un bouton de la feuille sur téléphone.
export function menuEntry(page: Page, name: string) {
  return page
    .getByRole("menuitem", { name, exact: true })
    .or(page.getByRole("button", { name, exact: true }))
    .filter({ visible: true });
}

// --- Agenda d'un programme (tranche 4) --------------------------------------------------------------
// Ouvre une séance de l'agenda d'un programme (ou d'un modèle) par son titre : sa case (ordinateur, ou
// téléphone « De gauche à droite ») ou sa ligne (téléphone, liste). La première dans l'ordre des
// semaines.
export async function openProgramSession(page: Page, title: string) {
  await page
    .locator("[data-session-key]")
    .filter({ visible: true })
    .filter({ has: page.getByText(title, { exact: true }) })
    .first()
    .click();
  // Téléphone : la page de la séance. Ordinateur : la séance s'ouvre dans l'agenda (?seance=).
  if ((page.viewportSize()?.width ?? 1280) < 1024) {
    await expect(page).toHaveURL(/\/seances\/[^/?]+/);
  } else await expect(page).toHaveURL(/[?&]seance=/);
}

// --- Départ (tranche 5) -----------------------------------------------------------------------------
// Crée un programme (ou un modèle de programme) par l'écran Départ, avec ses choix par défaut ou le
// modèle donné, puis le renomme (« Renommer » du « ⋯ ») si un titre est donné : les programmes de
// test portent le marqueur du projet et de l'heure (nettoyés en fin de suite). Renvoie l'identifiant.
export async function startProgram(
  page: Page,
  options: { athleteId?: string; template?: string; title?: string; asTemplate?: boolean } = {},
): Promise<string> {
  const query = new URLSearchParams();
  if (options.athleteId) query.set("sportif", options.athleteId);
  if (options.template) query.set("modele", options.template);
  if (options.asTemplate) query.set("type", "modele");
  const suffix = query.toString();
  await page.goto(`/coach/programmes/nouveau${suffix ? `?${suffix}` : ""}`);
  await page.getByRole("button", { name: "Commencer" }).filter({ visible: true }).click();
  const address = options.asTemplate
    ? /\/programmes\/modeles\/([0-9a-f-]{36})$/
    : /\/programmes\/([0-9a-f-]{36})$/;
  await expect(page).toHaveURL(address);
  const id = address.exec(new URL(page.url()).pathname)?.[1] ?? "";
  if (options.title) await renameProgram(page, options.title, options.asTemplate);
  return id;
}

// Renomme le programme (ou le modèle) ouvert dans l'éditeur, par « Renommer » de son « ⋯ ».
export async function renameProgram(page: Page, title: string, asTemplate = false) {
  await page
    .getByRole("button", {
      name: asTemplate ? "Plus d'actions sur le modèle" : "Plus d'actions sur le programme",
    })
    .filter({ visible: true })
    .click();
  await menuEntry(page, "Renommer").click();
  const sheet = page.getByRole("dialog", {
    name: asTemplate ? "Renommer le modèle" : "Renommer le programme",
  });
  await sheet.getByLabel("Titre").fill(title);
  const saved = draftSaved(page);
  await sheet.getByRole("button", { name: "Renommer" }).click();
  await saved;
}

// Les adresses ouvertes par window.open (PDF dans un nouvel onglet) : sans écran, Chromium télécharge
// un PDF au lieu de l'afficher, l'onglet ouvert garde une adresse vide. On retient l'adresse demandée.
export async function catchWindowOpen(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const opened: string[] = [];
    Object.assign(window, { __opened: opened });
    window.open = (url?: string | URL) => {
      opened.push(String(url));
      return null;
    };
  });
  return () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.slice());
}
