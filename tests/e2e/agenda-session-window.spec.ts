import { expect, test, type Page } from "@playwright/test";

import { deleteFromSessionWindow, sessionWindow } from "./helpers";
import { chooseAthlete, chooseRecurrence, setWhen, submitNewSession } from "./new-session";

// Séance de l'agenda en fenêtre (demandes d'Antonino du 28/11/2026) : toucher une séance l'ouvre
// par-dessus l'agenda, qui reste derrière ; tout s'y modifie (proposition B : les cartes de Coory,
// chaque valeur en puce qu'on touche, « Enregistrer » après un changement) ; il n'y a plus de page de
// séance : son ancienne adresse ouvre l'agenda avec la fenêtre. Données du seed : la piste collective
// du mercredi 6 janvier 2027 (jamais modifiée ici).
const ORG_A = "0a000000-0000-4000-8000-0000000000a1";
const AGENDA = `/coach/o/${ORG_A}/agenda?date=2027-01-06`;
const HELP = "Touche ce qui est en gris, ou le crayon du nom, pour le modifier.";

async function loginAsCoachA(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill("coach-a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("demo-coach-local");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/coach$/);
}

async function openPiste(page: Page) {
  await page.goto(AGENDA);
  const week = page.getByRole("region", { name: /^Semaine du/ });
  await week
    .getByRole("link", { name: /Piste du mercredi/ })
    .filter({ visible: true })
    .first()
    .click();
  // Téléphone : la grille fait défiler plusieurs semaines ; la première piste visible peut être une
  // autre date de la série.
  await expect(page).toHaveURL(/\/agenda\/seances\/[0-9a-f-]+\?date=\d{4}-\d{2}-\d{2}$/);
  return sessionWindow(page, /Piste du mercredi/);
}

test("une séance touchée dans l'agenda s'ouvre en fenêtre, l'agenda reste derrière", async ({
  page,
}) => {
  await loginAsCoachA(page);
  const dialog = await openPiste(page);

  // Ses cartes : quand, le prix et le paiement, les détails ; ses actions en bas. Rien n'a changé :
  // pas d'« Enregistrer ».
  // La date et les heures ne sont plus répétées en tête de carte (28/11) : seulement dans leurs puces.
  const when = dialog.getByRole("region", { name: "Cette séance" });
  await expect(when.getByLabel("Date", { exact: true })).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await expect(when.getByLabel("Début", { exact: true })).toHaveValue("19:00");
  await expect(when).not.toContainText(/Mercredi \d+ \S+/);
  await expect(dialog.getByRole("region", { name: "Prix et paiement" })).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Détails" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Tout modifier" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Supprimer", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Enregistrer" })).toHaveCount(0);
  // La première fois, une ligne dit ce qui se touche ; « Compris » la range pour de bon.
  await expect(dialog.getByText(HELP)).toBeVisible();
  await dialog.getByRole("button", { name: "Compris" }).click();
  await expect(dialog.getByText(HELP)).toHaveCount(0);
  // L'agenda est toujours là, derrière la fenêtre.
  await expect(page.getByRole("region", { name: /^Semaine du/ })).toBeAttached();
  await expect(page.getByRole("heading", { name: "Agenda", level: 1 })).toBeAttached();

  // Fermer : la fenêtre disparaît et l'agenda retrouve son adresse.
  await dialog.getByRole("button", { name: "Fermer" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`${AGENDA.replace(/[?]/g, "\\?")}$`));
  // L'aide ne revient pas sur cet appareil.
  const again = await openPiste(page);
  await expect(again.getByText(HELP)).toHaveCount(0);
});

test("« Tout modifier » et les inscrits ouvrent le formulaire dans la fenêtre, sans changer de page", async ({
  page,
}) => {
  await loginAsCoachA(page);
  const dialog = await openPiste(page);
  const url = page.url();
  await dialog.getByRole("button", { name: "Tout modifier" }).click();
  const editing = page.getByRole("dialog", { name: "Modifier la séance" });
  await expect(editing.getByLabel("Titre")).toHaveValue(/Piste du mercredi/);
  await expect(page).toHaveURL(url);
  // Annuler revient à la fiche de la séance, toujours dans la fenêtre.
  await editing.getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByRole("dialog", { name: /Piste du mercredi/ })).toBeVisible();
  await expect(page).toHaveURL(url);

  // Séance collective : ses participants mènent aux inscrits du formulaire, et un changement pas encore
  // enregistré dans la fiche (la note) l'y suit.
  await dialog.getByLabel("Note", { exact: true }).fill("Note pas encore enregistrée");
  await dialog.getByRole("button", { name: /^Participants/ }).click();
  // Téléphone : la liste des inscrits s'ouvre tout de suite (« OK » revient au formulaire) ;
  // ordinateur (bulle) : le premier sportif à cocher prend le focus.
  const list = editing.getByRole("menu", { name: "Sportifs inscrits" });
  const toggles = editing.getByRole("group", { name: /^Sportifs inscrits :/ });
  await expect(list.or(toggles).first()).toBeVisible();
  if (await list.isVisible())
    await editing.getByRole("button", { name: "OK", exact: true }).click();
  else await expect(toggles.getByRole("button").first()).toBeFocused();
  await expect(editing.getByLabel("Note du coach")).toHaveValue("Note pas encore enregistrée");
  await editing.getByRole("button", { name: "Annuler" }).click();
  // « Annuler » ne garde rien : la fiche revient telle qu'enregistrée.
  await expect(dialog.getByLabel("Note", { exact: true })).not.toHaveValue(
    "Note pas encore enregistrée",
  );
});

test("plus de page de séance : son adresse montre l'agenda avec la fenêtre, sans redirection", async ({
  page,
}) => {
  await loginAsCoachA(page);
  await openPiste(page);
  const url = new URL(page.url());
  const id = url.pathname.split("/").at(-1);
  const date = url.searchParams.get("date");
  // Rechargée (ou ouverte par un lien) : la même adresse, l'agenda de sa date et la fenêtre.
  await page.reload();
  await expect(page).toHaveURL(url.toString());
  const dialog = await sessionWindow(page, /Piste du mercredi/);
  await expect(dialog.getByRole("region", { name: "Cette séance" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Agenda", level: 1 })).toBeAttached();
  // Fermer laisse l'agenda, à la date de la séance.
  await dialog.getByRole("button", { name: "Fermer" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/agenda\\?date=${date}$`));

  // Depuis une autre page de l'app (navigation sans rechargement) : jamais de page blanche.
  await page.goto("/coach/notifications");
  const link = page
    .getByRole("region", { name: "Séances à encaisser" })
    .locator('a[href*="/agenda/seances/"]')
    .first();
  await link.click();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Agenda", level: 1 })).toBeAttached();

  // L'ancienne adresse « Modifier » : la fenêtre, ouverte sur le formulaire complet.
  await page.goto(`/coach/o/${ORG_A}/agenda/seances/${id}/modifier`);
  await expect(
    page.getByRole("dialog", { name: "Modifier la séance" }).getByLabel("Titre"),
  ).toHaveValue(/Piste du mercredi/);
});

test("une séance introuvable le dit dans la fenêtre, l'agenda reste", async ({ page }) => {
  await loginAsCoachA(page);
  await page.goto(`/coach/o/${ORG_A}/agenda/seances/0d000000-0000-4000-8000-00000000dead`);
  const missing = await sessionWindow(page, "Séance introuvable");
  await expect(page.getByRole("heading", { name: "Agenda", level: 1 })).toBeAttached();
  await missing.getByRole("button", { name: "Fermer" }).click();
  await expect(missing).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/coach/o/${ORG_A}/agenda$`));
});

// Modifier sur place (28/11) : le nom, le lieu, le prix, le paiement, la discipline, la note, puis
// l'heure et la date d'UNE date d'une série, et enfin « Supprimer ». Chaque projet crée SA séance (les
// deux tournent en parallèle).
test("dans la fenêtre, on touche une valeur pour la changer, puis « Enregistrer »", async ({
  page,
}, testInfo) => {
  const title = `Fenêtre ${testInfo.project.name}-${Date.now()}`;
  const renamed = `${title} bis`;
  await loginAsCoachA(page);
  await page.goto(`/coach/o/${ORG_A}/agenda?date=2027-03-03`);
  // « Nouvelle séance » de l'agenda (en-tête sur ordinateur, bouton « + » sur téléphone).
  await page
    .getByRole("button", { name: "Nouvelle séance" })
    .filter({ visible: true })
    .first()
    .click();
  const create = page.getByRole("dialog", { name: "Nouvelle séance" });
  await create.getByText("Collective", { exact: true }).click();
  await create.getByLabel("Titre").fill(title);
  await setWhen(create, "2027-03-03", "10:00", "11:00");
  await chooseRecurrence(create, "Chaque semaine");
  await submitNewSession(create);
  await expect(page.getByText("Séance créée.")).toBeVisible();
  await page.waitForLoadState("networkidle");

  const inDay = (date: string, name: string) =>
    page
      .locator(`[data-drop-date="${date}"]`)
      .getByRole("link", { name: new RegExp(name) })
      .filter({ visible: true })
      .first();
  await inDay("2027-03-03", title).click();
  const dialog = await sessionWindow(page, title);

  // « Annuler » remet tout comme avant ; « Enregistrer » n'apparaît qu'après un changement.
  await dialog.getByLabel("Note", { exact: true }).fill("À effacer");
  await dialog.getByRole("button", { name: "Annuler" }).click();
  await expect(dialog.getByLabel("Note", { exact: true })).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Enregistrer" })).toHaveCount(0);

  await dialog.getByLabel("Nom de la séance").fill(renamed);
  await dialog.getByLabel("Lieu", { exact: true }).fill("Parc du Cinquantenaire");
  await dialog.getByLabel("Prix", { exact: true }).fill("70");
  await dialog.getByRole("radio", { name: "Espèces" }).click();
  // La discipline se change en haut de la fenêtre (comme dans ses détails).
  await dialog
    .getByRole("button", { name: /^Discipline :/ })
    .first()
    .click();
  await dialog
    .getByRole("menu", { name: "Discipline" })
    .getByRole("menuitemradio", { name: "Running", exact: true })
    .click();
  await dialog.getByLabel("Note", { exact: true }).fill("Échauffement sur la piste.");
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Séance enregistrée.")).toBeVisible();

  // La fenêtre (à son nouveau nom) et l'agenda derrière suivent ; plus rien « à enregistrer ».
  const window = await sessionWindow(page, renamed);
  await expect(window.getByRole("button", { name: "Enregistrer" })).toHaveCount(0);
  await expect(window.getByLabel("Lieu", { exact: true })).toHaveValue("Parc du Cinquantenaire");
  await expect(window.getByLabel("Prix", { exact: true })).toHaveValue("70");
  await expect(window.getByRole("radio", { name: "Espèces" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(window.getByRole("button", { name: "Discipline : Running" })).toHaveCount(2);
  await expect(window.getByLabel("Note", { exact: true })).toHaveValue(
    "Échauffement sur la piste.",
  );
  await expect(inDay("2027-03-03", renamed)).toBeAttached();

  // L'heure de cette date seulement (la fin suit le début) : la série garde la sienne.
  await window.getByLabel("Début", { exact: true }).fill("10:40");
  await expect(window.getByLabel("Fin", { exact: true })).toHaveValue("11:40");
  await window.getByRole("button", { name: "Enregistrer" }).click();
  await page
    .getByRole("dialog", { name: `Déplacer « ${renamed} »` })
    .getByRole("button", { name: "Seulement le mercredi 3 mars" })
    .click();
  await expect(window.getByText(/^Déplacée · prévue/)).toBeVisible();
  await expect(window.getByLabel("Début", { exact: true })).toHaveValue("10:40");
  await window.getByText("Prochaines dates").click();
  await expect(window.getByRole("link", { name: /^Mercredi 10 mars/ })).toContainText("10:00");

  // La date : le jeudi, pour cette date déjà déplacée (sans redemander).
  await window.getByLabel("Date", { exact: true }).fill("2027-03-04");
  await window.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page).toHaveURL(/\/agenda\/seances\/[0-9a-f-]+\?date=2027-03-04$/);
  await expect(window.getByLabel("Date", { exact: true })).toHaveValue("2027-03-04");
  await expect(inDay("2027-03-04", renamed)).toBeAttached();

  // Supprimer depuis la fenêtre : elle se ferme, la séance quitte l'agenda ; le retour ne rouvre pas
  // la fenêtre d'une séance supprimée.
  await deleteFromSessionWindow(page, renamed);
  await expect(page.getByRole("link", { name: new RegExp(renamed) })).toHaveCount(0);
  await page.goBack();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Agenda", level: 1 })).toBeAttached();
});

// Une séance unique se change entièrement dans la fenêtre : sa date, son heure, sa répétition.
test("une séance unique change de date et se met à revenir chaque semaine, depuis la fenêtre", async ({
  page,
}, testInfo) => {
  const title = `Unique ${testInfo.project.name}-${Date.now()}`;
  await loginAsCoachA(page);
  await page.goto(`/coach/o/${ORG_A}/agenda?date=2027-04-07`);
  await page
    .getByRole("button", { name: "Nouvelle séance" })
    .filter({ visible: true })
    .first()
    .click();
  const create = page.getByRole("dialog", { name: "Nouvelle séance" });
  await create.getByText("Collective", { exact: true }).click();
  await create.getByLabel("Titre").fill(title);
  await setWhen(create, "2027-04-07", "09:00", "10:00");
  await submitNewSession(create);
  await expect(page.getByText("Séance créée.")).toBeVisible();
  await page.waitForLoadState("networkidle");

  await page
    .locator('[data-drop-date="2027-04-07"]')
    .getByRole("link", { name: new RegExp(title) })
    .filter({ visible: true })
    .first()
    .click();
  const window = await sessionWindow(page, title);
  await expect(window.getByRole("button", { name: "Récurrence : Jamais" })).toBeVisible();
  // Le jeudi 8 à 18:00, chaque semaine jusqu'au 29 avril : une seule fois « Enregistrer ».
  await window.getByLabel("Date", { exact: true }).fill("2027-04-08");
  await window.getByLabel("Début", { exact: true }).fill("18:00");
  await chooseRecurrence(window, "Chaque semaine");
  // La fin de la répétition : « Sans fin » d'abord, une date au toucher.
  await expect(window.getByRole("region", { name: "Cette séance" })).toContainText("Sans fin");
  await window.getByLabel("Fin de la répétition").fill("2027-04-29");
  await window.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page).toHaveURL(/\?date=2027-04-08$/);
  await expect(window.getByRole("button", { name: "Enregistrer" })).toHaveCount(0);
  await expect(window.getByLabel("Début", { exact: true })).toHaveValue("18:00");
  await window.getByText("Prochaines dates").click();
  // Chaque jeudi (le jour de la nouvelle date), à 18:00, jusqu'au 29 avril.
  await expect(window.getByRole("link", { name: /^Jeudi 15 avril/ })).toContainText("18:00");
  await expect(window.getByRole("link", { name: /^Jeudi 29 avril/ })).toBeVisible();
  await expect(window.getByRole("link", { name: /^Jeudi 6 mai/ })).toHaveCount(0);
  await deleteFromSessionWindow(page, title);
});

// Séance individuelle (28/11, « On peut modifier ») : son sportif se change dans la fenêtre, même
// quand des paiements sont notés (ils restent au nom de qui a payé, et la fenêtre le dit).
test("le sportif d'une séance individuelle se change, même avec des paiements notés", async ({
  page,
}, testInfo) => {
  const title = `Sportif ${testInfo.project.name}-${Date.now()}`;
  const day = `/coach/o/${ORG_A}/agenda?vue=jour&date=2027-05-05`;
  await loginAsCoachA(page);
  await page.goto(day);
  await page
    .getByRole("button", { name: "Nouvelle séance" })
    .filter({ visible: true })
    .first()
    .click();
  const create = page.getByRole("dialog", { name: "Nouvelle séance" });
  await create.getByLabel("Titre").fill(title);
  await setWhen(create, "2027-05-05", "07:00", "08:00");
  await chooseAthlete(create, "Nadia El Amrani");
  await submitNewSession(create);
  await expect(page.getByText("Séance créée.")).toBeVisible();
  await page.waitForLoadState("networkidle");

  const block = page
    .locator('[data-drop-date="2027-05-05"]')
    .getByRole("link", { name: new RegExp(title) })
    .filter({ visible: true })
    .first();
  await block.click();
  const window = await sessionWindow(page, title);
  await window.getByRole("button", { name: "Sportif : Nadia El Amrani" }).click();
  await window
    .getByRole("menu", { name: "Sportif" })
    .getByRole("menuitemradio", { name: "Thomas Peeters", exact: true })
    .click();
  await window.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Séance enregistrée.")).toBeVisible();
  await expect(window.getByRole("link", { name: "Fiche de Thomas Peeters" })).toBeVisible();
  // L'agenda derrière : le bloc porte le nom du nouveau sportif.
  await expect(block).toContainText("Thomas Peeters");

  // Sa fiche : la fenêtre se ferme en y allant ; le retour ramène à l'agenda, sans la fenêtre.
  await window.getByRole("link", { name: "Fiche de Thomas Peeters" }).click();
  await expect(page).toHaveURL(/\/sportifs\/[0-9a-f-]+$/);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/agenda\\?vue=jour&date=2027-05-05$`));
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(block).toBeVisible();
  await block.click();
  await deleteFromSessionWindow(page, title);

  // Une séance déjà payée et reliée à un programme (démonstration : « Coaching force » de Nadia) : son
  // sportif et son type se changent aussi ; la fenêtre prévient (les paiements restent à qui a payé,
  // le programme renverra à la séance changée). « Annuler » : rien n'est enregistré.
  await page.goto(`/coach/o/${ORG_A}/agenda/seances/ca000000-0000-4000-8000-000000000201`);
  const paid = await sessionWindow(page, "Coaching force");
  await expect(paid.getByRole("button", { name: "Type de séance : Individuelle" })).toBeVisible();
  const note = paid.getByText(/^Les paiements déjà notés pour cette séance ne changent pas/);
  await expect(note).toHaveCount(0);
  await paid.getByRole("button", { name: "Sportif : Nadia El Amrani" }).click();
  await paid
    .getByRole("menu", { name: "Sportif" })
    .getByRole("menuitemradio", { name: "Thomas Peeters", exact: true })
    .click();
  await expect(note).toBeVisible();
  await expect(
    paid.getByText(/^Reliée au programme « .+ »\s: ses séances « avec le coach »/),
  ).toBeVisible();
  await paid.getByRole("button", { name: "Annuler" }).click();
  await expect(note).toHaveCount(0);
  await expect(paid.getByRole("button", { name: "Sportif : Nadia El Amrani" })).toBeVisible();
});

// Le type se change en haut de la fenêtre (28/11) : individuelle -> collective (la sportive devient
// l'inscrite), puis retour à individuelle (l'unique inscrite redevient la sportive). Vérifié après
// rechargement : c'est bien enregistré.
test("le type de séance se change en haut de la fenêtre", async ({ page }, testInfo) => {
  const title = `Type ${testInfo.project.name}-${Date.now()}`;
  await loginAsCoachA(page);
  await page.goto(`/coach/o/${ORG_A}/agenda?vue=jour&date=2027-05-19`);
  await page
    .getByRole("button", { name: "Nouvelle séance" })
    .filter({ visible: true })
    .first()
    .click();
  const create = page.getByRole("dialog", { name: "Nouvelle séance" });
  await create.getByLabel("Titre").fill(title);
  await setWhen(create, "2027-05-19", "09:00", "10:00");
  await chooseAthlete(create, "Nadia El Amrani");
  await submitNewSession(create);
  await expect(page.getByText("Séance créée.")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page
    .locator('[data-drop-date="2027-05-19"]')
    .getByRole("link", { name: new RegExp(title) })
    .filter({ visible: true })
    .first()
    .click();
  let window = await sessionWindow(page, title);

  await window.getByRole("button", { name: "Type de séance : Individuelle" }).click();
  await window
    .getByRole("menu", { name: "Type de séance" })
    .getByRole("menuitemradio", { name: "Collective", exact: true })
    .click();
  await expect(window.getByText("1 inscrit", { exact: true })).toBeVisible();
  await window.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Séance enregistrée.")).toBeVisible();
  await page.reload();
  window = await sessionWindow(page, title);
  await expect(window.getByRole("button", { name: "Type de séance : Collective" })).toBeVisible();
  await expect(window.getByText("1 inscrit", { exact: true })).toBeVisible();

  await window.getByRole("button", { name: "Type de séance : Collective" }).click();
  await window
    .getByRole("menu", { name: "Type de séance" })
    .getByRole("menuitemradio", { name: "Individuelle", exact: true })
    .click();
  await expect(window.getByRole("button", { name: "Sportif : Nadia El Amrani" })).toBeVisible();
  await window.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Séance enregistrée.")).toBeVisible();
  await page.reload();
  window = await sessionWindow(page, title);
  await expect(window.getByRole("button", { name: "Type de séance : Individuelle" })).toBeVisible();
  await expect(window.getByRole("link", { name: "Fiche de Nadia El Amrani" })).toBeVisible();
  await deleteFromSessionWindow(page, title);
});

// Tableau de bord (28/11) : « Séances à venir » et « Prochaine séance » mènent à l'agenda de la date,
// la séance encadrée en violet, SANS ouvrir sa fenêtre ; la toucher l'ouvre.
test("depuis le tableau de bord, la séance est encadrée dans l'agenda, sans fenêtre", async ({
  page,
}) => {
  await loginAsCoachA(page);
  const upcoming = page.getByRole("region", { name: "Séances à venir" });
  const link = upcoming.locator('a[href*="selection="]').filter({ visible: true }).first();
  const id = new URL((await link.getAttribute("href")) ?? "", "http://coory.test").searchParams.get(
    "selection",
  );
  await link.click();
  await expect(page).toHaveURL(/\/agenda\?date=\d{4}-\d{2}-\d{2}&selection=[0-9a-f-]+$/);
  const chosen = page.locator('main [aria-current="true"]').filter({ visible: true }).first();
  await expect(chosen).toBeVisible();
  await expect(chosen).toHaveAttribute("href", new RegExp(`/agenda/seances/${id}\\?date=`));
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // La toucher ouvre sa fenêtre ; la fermer garde l'encadré.
  await chosen.click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toHaveCount(1);
  await dialog.getByRole("button", { name: "Fermer" }).first().click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/selection=/);
  await expect(
    page.locator('main [aria-current="true"]').filter({ visible: true }),
  ).not.toHaveCount(0);

  // « Prochaine séance » : pareil.
  await page.goto("/coach");
  await page
    .locator('section[aria-labelledby="next-session-title"]')
    .locator('a[href*="selection="]')
    .first()
    .click();
  await expect(page).toHaveURL(/selection=/);
  await expect(
    page.locator('main [aria-current="true"]').filter({ visible: true }).first(),
  ).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});
