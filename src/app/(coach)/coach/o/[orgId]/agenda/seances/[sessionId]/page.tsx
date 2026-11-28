import type { Metadata } from "next";

import AgendaPage from "../../page";

export const metadata: Metadata = {
  title: "Agenda",
};

// Plus de page pour une séance (demandes d'Antonino du 28/11/2026) : une séance s'ouvre toujours en
// fenêtre par-dessus l'agenda. Touchée dans l'agenda, son adresse est « interceptée » (agenda/@modal)
// et l'agenda reste derrière. Ouverte autrement (lien d'une autre page, notification, rechargement, ou
// si l'interception ne s'applique pas), cette adresse montre la même chose que …/agenda?seance= :
// l'agenda de sa date, la fenêtre ouverte. Pas de redirection : rien ne reste vide entre deux pages.
export default function SessionPage({
  params,
  searchParams,
}: PageProps<"/coach/o/[orgId]/agenda/seances/[sessionId]">) {
  return (
    <AgendaPage
      params={params}
      searchParams={Promise.all([params, searchParams]).then(([{ sessionId }, query]) => ({
        ...query,
        seance: sessionId,
      }))}
    />
  );
}
