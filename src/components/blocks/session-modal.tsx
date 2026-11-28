"use client";

import { useRouter } from "next/navigation";
import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { DESKTOP, popoverAnchor, takeSessionOrigin } from "@/components/blocks/popover-anchor";
import { SessionForm } from "@/components/blocks/session-form";
import { Overlay, type MenuAnchor } from "@/components/ui/overlay";
import { SkeletonBar } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import type { SessionFormState } from "@/features/sessions/actions";
import type { SessionFormInput } from "@/features/sessions/schemas";

// Fenêtre d'une séance de l'agenda (demandes d'Antonino du 28/11/2026 : plus de page pour une séance).
// Ordinateur : bulle à côté de la séance touchée (comme « Nouvelle séance »), au centre sinon ;
// téléphone : panneau du bas. Tout se modifie DANS la fenêtre (SessionWindowForm) ; « Tout modifier »
// (ou les inscrits, une récurrence personnalisée) la bascule sur le formulaire complet, qui reprend les
// changements pas encore enregistrés ; « Enregistrer » revient à la fiche. Fermer : l'agenda retrouve
// son adresse.
// Next 16 (Cache Components) garde en mémoire, cachée, la page qu'on quitte et la remontre telle quelle
// quand on y revient (retour, même séance rouverte) : une fenêtre fermée reviendrait fermée, avec ses
// anciennes saisies (défaut trouvé le 28/11 : rouvrir une séance ne montrait plus rien). Ses effets,
// eux, repartent à chaque retour au premier plan : la fenêtre s'y rouvre, sur une fiche neuve.
type WindowState = {
  close: () => void;
  // draft : les changements de la fiche pas encore enregistrés, repris par le formulaire complet.
  edit: (field?: string, draft?: SessionFormInput) => void;
  done: () => void;
  editing: boolean;
  field: string | undefined;
  draft: SessionFormInput | undefined;
  layout: "sheet" | "popover";
};
const WindowContext = createContext<WindowState | null>(null);
// Le nom de la fenêtre (aria-labelledby) : posé par la fiche de la séance.
export const SESSION_WINDOW_TITLE = "seance-fenetre-titre";
const TITLE_ID = SESSION_WINDOW_TITLE;

export function useSessionWindow(): WindowState {
  const state = useContext(WindowContext);
  if (!state) throw new Error("Hors de la fenêtre d'une séance.");
  return state;
}

export function SessionModal({
  children,
  closeHref,
  startEditing = false,
}: {
  children: ReactNode;
  // Lien direct (notification, tableau de bord…) : fermer laisse l'agenda derrière, à son adresse
  // sans la séance. Sans lui (séance touchée dans l'agenda) : retour en arrière.
  closeHref?: string;
  // Ancienne adresse « …/modifier » : la fenêtre s'ouvre sur le formulaire complet.
  startEditing?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(() => {
    if (typeof window === "undefined") return null;
    const rect = takeSessionOrigin();
    return rect && window.matchMedia(DESKTOP).matches ? popoverAnchor(rect) : null;
  });
  const [editing, setEditing] = useState<{
    field?: string;
    draft?: SessionFormInput;
    key: number;
  } | null>(startEditing ? { key: 1 } : null);
  // Numéro de la fiche affichée : changé à chaque retour au premier plan, il la refait neuve.
  const [generation, setGeneration] = useState(0);
  const shown = useRef(false);
  useEffect(() => {
    // Premier affichage : rien à rouvrir.
    if (!shown.current) {
      shown.current = true;
      return;
    }
    // Revenue au premier plan : rouverte, sur la fiche (ou le formulaire d'une adresse « modifier »),
    // à côté de la séance touchée si on vient de la toucher dans l'agenda.
    const rect = takeSessionOrigin();
    /* eslint-disable react-hooks/set-state-in-effect -- un retour au premier plan (Activity) ne se
       voit que par ses effets : c'est ici qu'on rouvre la fenêtre. */
    if (rect && window.matchMedia(DESKTOP).matches) setAnchor(popoverAnchor(rect));
    setEditing(startEditing ? { key: 1 } : null);
    setGeneration((value) => value + 1);
    setOpen(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [startEditing]);
  const close = useCallback(() => {
    setOpen(false);
    if (closeHref) router.replace(closeHref, { scroll: false });
    else router.back();
  }, [router, closeHref]);
  const edit = useCallback(
    (field?: string, draft?: SessionFormInput) =>
      setEditing((current) => ({ field, draft, key: (current?.key ?? 0) + 1 })),
    [],
  );
  const done = useCallback(() => setEditing(null), []);
  return (
    <WindowContext.Provider
      value={{
        close,
        edit,
        done,
        editing: editing !== null,
        field: editing?.field,
        draft: editing?.draft,
        layout: anchor ? "popover" : "sheet",
      }}
    >
      {/* Échap ou le fond : quitte la modification d'abord, la fenêtre ensuite. */}
      <Overlay
        open={open}
        onClose={editing ? done : close}
        labelledBy={editing ? undefined : TITLE_ID}
        label={editing ? "Modifier la séance" : undefined}
        size="event"
        anchor={anchor}
        // La fiche s'ouvre pour être lue : pas de clavier qui surgit sur le nom (téléphone).
        focusTyping={editing !== null}
      >
        <Fragment key={generation}>{children}</Fragment>
      </Overlay>
    </WindowContext.Provider>
  );
}

// La fiche de la séance, ou son formulaire quand on modifie quelque chose.
export function SessionWindowSwitch({ detail, editor }: { detail: ReactNode; editor: ReactNode }) {
  const { editing } = useSessionWindow();
  return <>{editing ? editor : detail}</>;
}

// Le formulaire façon iPhone, rempli avec la séance (et les changements de la fiche pas encore
// enregistrés) ; type et sportif d'une individuelle fixés.
export function SessionWindowEditor({
  action,
  athletes,
  initial,
  notice,
}: {
  action: (previous: SessionFormState, formData: FormData) => Promise<SessionFormState>;
  athletes: {
    id: string;
    name: string;
    photoPath?: string | null;
    sex?: "female" | "male" | null;
  }[];
  initial: SessionFormInput;
  notice?: string;
}) {
  const { done, field, draft, layout } = useSessionWindow();
  const toast = useToast();
  const onSaved = useCallback(() => {
    done();
    toast("Séance enregistrée.");
  }, [done, toast]);
  return (
    <SessionForm
      action={action}
      athletes={athletes}
      initial={draft ?? initial}
      locked
      submitLabel="Enregistrer"
      layout={layout}
      onCancel={done}
      onSaved={onSaved}
      focusField={field}
      notice={notice}
    />
  );
}

// Séance introuvable (supprimée entre-temps, lien ancien, autre organisation) : un mot dans la
// fenêtre, jamais une page d'erreur à la place de l'agenda.
export function SessionWindowMissing() {
  const { close } = useSessionWindow();
  return (
    <div className="flex flex-col gap-3 px-5 pt-5 pb-6 md:px-6">
      <h2 id={SESSION_WINDOW_TITLE} className="text-[19px] font-bold tracking-[-0.02em]">
        Séance introuvable
      </h2>
      <p className="text-[14px] leading-[1.5] text-text-2">
        Elle a peut-être été supprimée, ou elle n&apos;est pas dans ton agenda.
      </p>
      <button
        type="button"
        onClick={close}
        className="inline-flex h-11 items-center justify-center self-end rounded-[12px] bg-cta px-4 text-[14px] font-semibold text-on-cta transition-[scale] duration-150 active:scale-[0.97] md:h-10"
      >
        Fermer
      </button>
    </div>
  );
}

// Chargement : la place de l'en-tête et de la carte de la séance.
export function SessionModalLoading() {
  return (
    <div
      role="status"
      aria-label="Chargement de la séance"
      className="flex flex-col gap-4 px-5 pt-5 pb-6 md:px-6"
    >
      <SkeletonBar className="h-6 w-3/5" />
      <SkeletonBar className="w-2/5" />
      <div className="flex flex-col gap-3 rounded-[20px] bg-surface p-4 inset-ring inset-ring-line-soft">
        <SkeletonBar className="w-1/2" />
        <SkeletonBar className="h-8 w-2/5" />
        <SkeletonBar className="w-3/5" />
      </div>
    </div>
  );
}
