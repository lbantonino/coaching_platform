import { ChevronRight, MessageCircle } from "lucide-react";
import Link from "next/link";
import { type ReactNode } from "react";
import { z } from "zod";

import { DeleteMoreMenu } from "@/components/blocks/more-menu";
import {
  SessionWindowEditor,
  SessionWindowMissing,
  SessionWindowSwitch,
} from "@/components/blocks/session-modal";
import { SessionWindowForm, type WindowPeople } from "@/components/blocks/session-window-form";
import { NotAvailableButton } from "@/components/blocks/not-available";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Quoted } from "@/components/ui/quoted";
import { FEATURES } from "@/config/features";
import { formatMoney, formatVatRate } from "@/domain/billing/money";
import { addVat, coveredByPackage, paymentMethodLabel, splitVat } from "@/domain/billing/payments";
import { dayLabel } from "@/features/agenda/calendar";
import { addDays } from "@/features/agenda/items";
import { mondayOf } from "@/features/agenda/week";
import { listAthletes } from "@/features/athletes/queries";
import { requireOrgAccess } from "@/features/auth/guards";
import { listPackageCovers } from "@/features/billing/payment-queries";
import { listProgramsLinkedToCoachSession } from "@/features/programs/queries";
import {
  deleteSession,
  markSessionPaid,
  moveSession,
  unmarkSessionPaid,
  updateSession,
  type MoveSessionInput,
} from "@/features/sessions/actions";
import { getSession, listSessionPayments, type CoachSession } from "@/features/sessions/queries";
import { personLockText } from "@/features/sessions/session-core";
import {
  scheduleRule,
  sessionFormInitial,
  type SessionFormInput,
  sessionOccurrences,
  sessionTimeLabel,
} from "@/features/sessions/schemas";
import { todayIsoInBrussels } from "@/lib/format";

import { PaymentRows, type PaymentRow } from "./payment-rows";

// La séance dans sa fenêtre, par-dessus l'agenda (demandes d'Antonino du 28/11/2026 : plus de page pour
// une séance ; proposition B : les cartes de Coory, chaque valeur en puce façon iOS qu'on touche). Le
// serveur lit la séance et calcule ce qui vient de la base (date affichée, paiements, prix) ; la fenêtre
// (SessionWindowForm) fait le reste.
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
// Téléphone : « Lun 26 oct. » (la date longue ne laisse pas la place aux boutons de paiement).
const compactDay = new Intl.DateTimeFormat("fr-BE", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const shortDate = new Intl.DateTimeFormat("fr-BE", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
// Cartes de la fenêtre (blanc, rayon 20, contour fin intérieur).
const card = "rounded-[20px] bg-surface inset-ring inset-ring-line-soft";

export async function SessionDetail({
  orgId,
  sessionId,
  dateParam,
  enrolFailed,
  linkMode = "session",
}: {
  // Fenêtre ouverte par l'agenda (« session » : …/seances/[id]) ou par un lien direct (« agenda » :
  // …/agenda?seance=[id]) : ses liens de date gardent la même forme.
  linkMode?: "session" | "agenda";
  orgId: string;
  sessionId: string;
  dateParam: string | null;
  enrolFailed: boolean;
}) {
  const { membership } = await requireOrgAccess(orgId);
  const organizationId = membership.organizationId;
  // Séance introuvable : un mot dans la fenêtre (jamais une page d'erreur à la place de l'agenda).
  if (!z.uuid().safeParse(sessionId).success) return <SessionWindowMissing />;
  const [session, payments, covers, linkedPrograms] = await Promise.all([
    getSession(organizationId, sessionId),
    listSessionPayments(organizationId, sessionId),
    listPackageCovers(organizationId),
    listProgramsLinkedToCoachSession(organizationId, sessionId),
  ]);
  if (!session) return <SessionWindowMissing />;
  // Prix dans la devise de la séance (D-69).
  const money = (cents: number) => formatMoney(cents, session.currency);

  const today = todayIsoInBrussels();
  // Prochaines dates : les six mois à venir.
  const horizon = addDays(today, 180);
  const agendaPath = `/coach/o/${organizationId}/agenda`;
  const sessionPath = `${agendaPath}/seances/${session.id}`;
  const athlete = session.kind === "individual" ? (session.athletes[0] ?? null) : null;

  // La date affichée : celle touchée dans l'Agenda (?date=, une date de cette séance), sinon la
  // prochaine, sinon la dernière passée.
  const requested =
    dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
      ? sessionOccurrences(session, addDays(dateParam, -1), addDays(dateParam, 1)).find(
          (occurrence) => occurrence.date === dateParam,
        )
      : undefined;
  const upcoming = sessionOccurrences(session, today, horizon);
  const current =
    requested ?? upcoming[0] ?? sessionOccurrences(session, addDays(today, -365), today).at(-1);
  const others = upcoming.filter((occurrence) => occurrence.date !== current?.date);
  const next = others.slice(0, 8);
  const badge =
    current?.date === today ? "Aujourd'hui" : current?.date === addDays(today, 1) ? "Demain" : null;

  // Paiements (D-52) : les dates des trois semaines passées et de la semaine en cours, la plus récente
  // d'abord ; chacune se marque « payée » (vrai paiement reçu, compté dans l'encaissé).
  const monday = mondayOf(today);
  // Ordinateur : jusqu'à douze semaines en arrière, autant que la carte Prix en montre (03/11) ;
  // téléphone : les quatre dernières semaines, comme avant.
  const payable = sessionOccurrences(session, addDays(monday, -84), addDays(monday, 6))
    .reverse()
    .slice(0, 13);
  const recentPayable = payable.filter((o) => o.date >= addDays(monday, -21)).slice(0, 6);
  const paidByDate = new Map(payments.map((payment) => [payment.sessionDate, payment]));
  const priced = session.priceCents !== null && session.paymentMethod !== null;
  // Forfait du sportif (séance individuelle) : ses dates comprises dans la période ne se paient pas.
  const athleteId = athlete?.id ?? null;
  const hasPackage = recentPayable.some((occurrence) =>
    coveredByPackage(covers, athleteId, occurrence.originalDate),
  );
  // TVA de la séance (D-163, 0 = sans TVA).
  const vatRate = session.vatRate;
  const amountLabel =
    session.priceCents === null
      ? ""
      : money(session.priceVatIncluded ? session.priceCents : addVat(session.priceCents, vatRate));
  const paymentRow = (occurrence: NonNullable<typeof current>): PaymentRow => {
    const paid = paidByDate.get(occurrence.originalDate);
    const time = sessionTimeLabel(occurrence.startTime, session.allDay).toLowerCase();
    return {
      date: occurrence.originalDate,
      compact: `${capitalize(compactDay.format(utc(occurrence.date)).replace(".", ""))} · ${time}`,
      long: `${capitalize(dayLabel(occurrence.date))} · ${time}`,
      state: paid
        ? "paid"
        : coveredByPackage(covers, athleteId, occurrence.originalDate)
          ? "covered"
          : occurrence.date > today
            ? "future"
            : "unpaid",
      paidLabel: paid
        ? `Payée le ${shortDate.format(utc(paid.receivedOn))} · ${formatMoney(paid.amountCents, paid.currency)}`
        : null,
    };
  };
  const currentRow = current ? paymentRow(current) : null;
  // « 65,00 € HTVA · 78,65 € TVAC (21 %) · Virement » ; sans TVA (D-163), le prix seul.
  const priceDetail =
    session.priceCents === null
      ? null
      : `${
          vatRate === 0
            ? money(session.priceCents)
            : session.priceVatIncluded
              ? `${money(session.priceCents)} TVAC · ${money(splitVat(session.priceCents, vatRate).exclCents)} HTVA`
              : `${money(session.priceCents)} HTVA · ${money(addVat(session.priceCents, vatRate))} TVAC (${formatVatRate(vatRate)})`
        }${
          session.paymentMethod
            ? ` · ${paymentMethodLabel(session.paymentMethod, membership.country)}`
            : ""
        }${session.kind === "group" ? " · prix de toute la séance" : ""}`;
  const mark = markSessionPaid.bind(null, organizationId, session.id);
  const remove = deleteSession.bind(null, organizationId, session.id);
  // Revue MVP du 13/11 (B4) : une séance reliée à des séances de programme (« avec le coach ») le
  // dit avant d'être supprimée ; ces séances afficheront « Rendez-vous supprimé ».
  const linkedText =
    linkedPrograms.length > 0 ? (
      <>
        {" "}
        Elle est reliée {linkedPrograms.length > 1 ? "aux programmes" : "au programme"}{" "}
        {linkedPrograms
          .map((program) =>
            program.athleteName
              ? `« ${program.title} » (${program.athleteName})`
              : `« ${program.title} »`,
          )
          .join(", ")}{" "}
        : leurs séances avec le coach afficheront « Rendez-vous supprimé ».
      </>
    ) : null;
  // Kit (boîte 18) : le nom de la séance en gras en tête du texte.
  const deleteText = session.repeatsWeekly ? (
    <>
      <Quoted>{session.title}</Quoted> : toutes ses dates seront supprimées. Pour l&apos;arrêter à
      une date, utilise plutôt « Modifier ».{linkedText}
    </>
  ) : (
    <>
      <Quoted>{session.title}</Quoted> disparaîtra de l&apos;agenda et des sportifs inscrits.
      {linkedText}
    </>
  );

  // Le formulaire de la fenêtre : les sportifs proposés et les valeurs de la séance, comme la page
  // « Modifier la séance ».
  const athletesList = await listAthletes(organizationId, { status: "all", q: "" });
  const enrolledIds = new Set(session.athletes.map((person) => person.id));
  const choices = athletesList
    .filter((person) => person.status !== "archived" || enrolledIds.has(person.id))
    .map((person) => ({
      id: person.id,
      name: person.displayName,
      photoPath: person.photoPath,
      sex: person.sex === "female" || person.sex === "male" ? person.sex : null,
    }));
  const initial = sessionFormInitial(session, enrolledIds);
  // Le type et le sportif se changent dans la fenêtre (28/11/2026), sauf si un paiement est noté pour
  // la séance (il appartient à qui a payé ; la base le refuse aussi) ou si un programme publié la
  // relie (ses séances « avec le coach » sont celles de ce sportif).
  const people: WindowPeople = {
    choices: choices.map((person) => ({
      id: person.id,
      name: person.name,
      photoPath: person.photoPath ?? null,
    })),
    lock: personLockText(payments.length, linkedPrograms),
    hrefPrefix: `/coach/o/${organizationId}/sportifs/`,
  };
  return (
    <SessionModalBody
      session={session}
      organizationId={organizationId}
      enrolFailed={enrolFailed}
      current={current ?? null}
      badge={badge}
      athlete={athlete}
      people={people}
      priced={priced}
      hasPackage={hasPackage}
      amountLabel={amountLabel}
      priceNote={session.vatRate > 0 ? priceDetail : null}
      currentRow={currentRow}
      rows={payable.map(paymentRow)}
      mark={mark}
      unmark={unmarkSessionPaid.bind(null, organizationId, session.id)}
      remove={remove}
      deleteText={deleteText}
      next={next.slice(0, 8)}
      dateHrefPrefix={
        linkMode === "agenda" ? `${agendaPath}?seance=${session.id}&date=` : `${sessionPath}?date=`
      }
      move={moveSession.bind(null, organizationId)}
      askScope={
        session.repeatsWeekly &&
        !current?.moved &&
        ["daily", "weekly"].includes(scheduleRule(session)?.freq ?? "")
      }
      initial={initial}
      editor={
        <SessionWindowEditor
          action={updateSession.bind(null, organizationId, session.id)}
          athletes={choices}
          initial={initial}
          notice={
            session.repeatsWeekly
              ? "Ces changements valent pour toute la série. Pour une seule date, change sa date ou son heure dans la fiche."
              : undefined
          }
        />
      }
    />
  );
}

type Occurrence = ReturnType<typeof sessionOccurrences>[number];

// Fenêtre de la séance (demandes d'Antonino du 28/11/2026, proposition B) : les cartes de Coory, chaque
// valeur en puce façon iOS qu'on touche pour la changer (SessionWindowForm). Le serveur rend ce qui
// vient de la base telle quelle : les paiements des dates, les prochaines dates, la suppression.
// « Tout modifier » ouvre le formulaire complet dans la même fenêtre.
function SessionModalBody({
  session,
  organizationId,
  enrolFailed,
  current,
  badge,
  athlete,
  people,
  priced,
  hasPackage,
  amountLabel,
  priceNote,
  currentRow,
  rows,
  mark,
  unmark,
  remove,
  deleteText,
  next,
  dateHrefPrefix,
  move,
  askScope,
  initial,
  editor,
}: {
  session: CoachSession;
  organizationId: string;
  enrolFailed: boolean;
  current: Occurrence | null;
  badge: string | null;
  athlete: CoachSession["athletes"][number] | null;
  people: WindowPeople;
  priced: boolean;
  hasPackage: boolean;
  amountLabel: string;
  // « 65,00 € HTVA · 78,65 € TVAC (21 %) » : seulement avec de la TVA.
  priceNote: string | null;
  currentRow: PaymentRow | null;
  rows: PaymentRow[];
  mark: Parameters<typeof PaymentRows>[0]["mark"];
  unmark: Parameters<typeof PaymentRows>[0]["unmark"];
  remove: () => Promise<void>;
  deleteText: ReactNode;
  next: Occurrence[];
  // « …/seances/[id]?date= » (fenêtre de l'agenda) ou « …/agenda?seance=[id]&date= » (lien direct).
  dateHrefPrefix: string;
  move: (input: MoveSessionInput) => Promise<{ ok: boolean; error?: string }>;
  askScope: boolean;
  initial: SessionFormInput;
  editor: ReactNode;
}) {
  const showPayments = priced || hasPackage;
  const otherRows = rows.filter((row) => row.date !== currentRow?.date);
  // Rien à dire (ni aujourd'hui, ni demain, ni déplacée) : pas de ligne.
  const badges =
    current && (badge || current.moved) ? (
      <>
        {badge ? (
          <span
            key="jour"
            className="inline-flex h-5 items-center rounded-[5px] bg-violet-soft px-2 text-[11.5px] font-medium text-violet-text"
          >
            {badge}
          </span>
        ) : null}
        {current.moved ? (
          <Badge key="deplacee" tone="moved">
            Déplacée · prévue {dayLabel(current.originalDate)}
          </Badge>
        ) : null}
      </>
    ) : null;
  const payments = showPayments ? (
    <>
      {priceNote ? (
        <p key="tva" className="pb-1 text-[12.5px] text-muted">
          {priceNote}
        </p>
      ) : null}
      {currentRow ? (
        <PaymentRows
          key="date"
          priced={priced}
          amountLabel={amountLabel}
          mark={mark}
          unmark={unmark}
          rows={[currentRow]}
        />
      ) : null}
      {otherRows.length > 0 ? (
        <details key="autres" className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 border-t border-line text-[13px] font-medium text-violet-text [&::-webkit-details-marker]:hidden">
            Les autres dates
            <ChevronRight
              aria-hidden
              size={14}
              strokeWidth={2}
              className="transition-transform duration-200 group-open:rotate-90"
            />
          </summary>
          <PaymentRows
            priced={priced}
            amountLabel={amountLabel}
            mark={mark}
            unmark={unmark}
            rows={otherRows}
          />
        </details>
      ) : null}
    </>
  ) : null;
  const extra = (
    <>
      {enrolFailed ? (
        <p
          key="inscriptions"
          role="alert"
          className="rounded-wide border border-warn/50 bg-warn-soft p-4 text-[14px]"
        >
          La séance est créée, mais les inscriptions n&apos;ont pas pu être enregistrées. Touche «
          Participants » pour les ajouter.
        </p>
      ) : null}
      {session.repeatsWeekly && next.length > 0 ? (
        <details key="prochaines" className={`${card} group px-4 py-1`}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
            <span className="text-[15px] font-semibold tracking-[-0.01em]">Prochaines dates</span>
            <ChevronRight
              aria-hidden
              size={15}
              strokeWidth={2}
              className="shrink-0 text-faint transition-transform duration-200 group-open:rotate-90"
            />
          </summary>
          <ul className="flex flex-col pb-2">
            {next.map((occurrence) => (
              <li key={occurrence.date}>
                <Link
                  replace
                  href={`${dateHrefPrefix}${occurrence.date}`}
                  className="flex min-h-11 items-center justify-between gap-3 rounded-xl px-1 text-[13.5px] transition-colors duration-150 hover:bg-selected-hover"
                >
                  <span className="font-medium">{capitalize(dayLabel(occurrence.date))}</span>
                  <span className="text-muted tabular">
                    {sessionTimeLabel(occurrence.startTime, session.allDay)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );

  return (
    <SessionWindowSwitch
      detail={
        <SessionWindowForm
          sessionId={session.id}
          initial={initial}
          occurrence={
            current
              ? {
                  date: current.date,
                  originalDate: current.originalDate,
                  startTime: current.startTime,
                }
              : null
          }
          askScope={askScope}
          badges={badges}
          people={people}
          payments={payments}
          extra={extra}
          footerStart={
            <DeleteMoreMenu
              menuTitle={session.title}
              action={remove}
              confirmTitle="Supprimer cette séance ?"
              confirmText={deleteText}
              button="Supprimer"
              buttonClassName="flex min-h-11 items-center gap-2 rounded-xl px-2 text-[14px] font-medium text-alert transition-colors duration-150 hover:bg-alert-soft md:min-h-10"
            />
          }
          writeButton={
            athlete ? (
              <WriteButton
                athleteId={athlete.id}
                className={buttonClass({
                  variant: "outline",
                  className:
                    "h-11! rounded-[12px]! bg-surface px-3.5! text-[14px]! font-medium! md:h-10!",
                })}
              >
                <MessageCircle aria-hidden strokeWidth={1.8} className="size-4" />
                Écrire
              </WriteButton>
            ) : null
          }
          dateHrefPrefix={dateHrefPrefix}
          update={updateSession.bind(null, organizationId, session.id)}
          move={move}
        />
      }
      editor={editor}
    />
  );
}

// « Écrire » : le fil du sportif (la fenêtre se ferme : le retour ramène à l'agenda), ou (MVP espace
// coach seul, D-167) la fenêtre « pas encore ».
function WriteButton({
  athleteId,
  className,
  children,
}: {
  athleteId: string;
  className: string;
  children: ReactNode;
}) {
  return FEATURES.messages ? (
    <Link href={`/coach/messages?sportif=${athleteId}`} replace className={className}>
      {children}
    </Link>
  ) : (
    <NotAvailableButton className={className}>{children}</NotAvailableButton>
  );
}
