import { Suspense } from "react";

import { SessionDetail } from "@/app/(coach)/coach/o/[orgId]/agenda/seances/[sessionId]/session-detail";
import { SessionModal, SessionModalLoading } from "@/components/blocks/session-modal";

// Séance touchée dans l'agenda (demandes d'Antonino du 28/11/2026) : sa fenêtre, par-dessus l'agenda
// (ordinateur : à côté de la séance ; téléphone : panneau du bas). Le retour la ferme. Il n'y a plus de
// page de séance : l'adresse ouverte directement (rechargement, lien) mène à l'agenda, la fenêtre
// ouverte (…/agenda?seance=, voir la page de l'agenda).
export default function SessionModalPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string; sessionId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <SessionModal>
      <Suspense fallback={<SessionModalLoading />}>
        {Promise.all([params, searchParams]).then(([{ orgId, sessionId }, query]) => (
          <SessionDetail
            orgId={orgId}
            sessionId={sessionId}
            dateParam={typeof query.date === "string" ? query.date : null}
            enrolFailed={query.inscriptions === "echec"}
          />
        ))}
      </Suspense>
    </SessionModal>
  );
}
