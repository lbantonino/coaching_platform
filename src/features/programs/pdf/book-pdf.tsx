import "server-only";

import { Document, Link, Page, renderToBuffer, Text, View } from "@react-pdf/renderer";
import type { Style } from "@react-pdf/types";
import type { ReactNode } from "react";

import type { SessionCard } from "@/domain/training/blocks/cards";
import {
  pdfBook,
  type BookDay,
  type BookEntry,
  type BookFormat,
  type BookInput,
  type BookPage,
  type CoverPage,
  type PdfBook,
  type TocRow,
  type WeekPage,
} from "@/domain/training/pdf/book";
import { columnGrow, type BookFiche, type FicheBlock } from "@/domain/training/pdf/book-fiches";
import type { BookTone } from "@/domain/training/pdf/book-session";

import { FONT, glue, pdfText, registerPdfFonts } from "./pdf-kit";

// Le livre du PDF mis en page (tranche 6, maquette v18, règles .pg de shell.html) : au téléphone, une
// page de 360 pt de large qui s'allonge avec sa semaine ; en A4, des feuilles de 595 × 842 pt. Tout ce
// qui s'écrit vient du livre (domain/training/pdf) : ce fichier ne décide que des tailles, des
// couleurs et des liens. Couleurs du papier en hexadécimal (un PDF ne lit pas les variables CSS).

const INK = "#17151d";
const INK_2 = "#3b3946";
const INK_3 = "#6b6977";
const LINE = "#e2e1e7";
const TINT = "#f6f5fa";
const GRAY = "#a9a7b4";
const VIOLET = "#6a3ee0";
const WHITE = "#ffffff";

// Barre des cartes (remplissage) et texte de l'étiquette, par discipline ; les autres sports en gris.
const TONES: Record<BookTone, { fill: string; text: string; badge: string; badgeText: string }> = {
  running: { fill: "#7776ff", text: "#4b4ad6", badge: "#4b4ad6", badgeText: WHITE },
  strength: { fill: "#dd2d4a", text: "#b81d38", badge: "#b81d38", badgeText: WHITE },
  hyrox: { fill: "#ffc04f", text: "#9a5b00", badge: "#ffc04f", badgeText: INK },
  other: { fill: GRAY, text: "#55535f", badge: "#55535f", badgeText: WHITE },
};

// Tailles de base : au téléphone, la proportion de la maquette (11 px sur 300 px de large) ; en A4,
// un texte qui se lit imprimé (jamais sous 8 pt).
type Metrics = {
  base: number;
  page: Style;
  size: { width: number; height?: number } | "A4";
  // Largeur de la colonne des noms dans une carte.
  name: number;
  nameHalf: number;
  dayBox: number;
};
const METRICS: Record<BookFormat, Metrics> = {
  phone: {
    base: 12.5,
    size: { width: 360 },
    page: { paddingTop: 22, paddingHorizontal: 19, paddingBottom: 26 },
    name: 8.2,
    nameHalf: 8.2,
    dayBox: 2.8,
  },
  a4: {
    base: 9.5,
    size: "A4",
    page: { paddingTop: 34, paddingHorizontal: 34, paddingBottom: 46 },
    name: 10,
    nameHalf: 7.4,
    dayBox: 2.5,
  },
};

type Ctx = { format: BookFormat; m: Metrics; em: (value: number) => number };
const ctxOf = (format: BookFormat): Ctx => {
  const m = METRICS[format];
  return { format, m, em: (value: number) => value * m.base };
};

const t = (text: string) => glue(pdfText(text));

// Grand titre d'une page (semaine, fiche, sommaire suite) : « .pg h4 » de la maquette.
const H4_STYLE = (em: (value: number) => number): Style => ({
  fontSize: em(1.62),
  lineHeight: 1.15,
  fontWeight: 700,
  letterSpacing: em(-0.03),
});

// --- Cadre d'une page ---------------------------------------------------------------
function Sheet({
  ctx,
  book,
  page,
  bookmark,
  children,
}: {
  ctx: Ctx;
  book: PdfBook;
  page: BookPage;
  bookmark: string | null;
  children: ReactNode;
}) {
  const { em, format } = ctx;
  const footer = `${page.number} / ${book.pages.length}`;
  return (
    <Page
      size={ctx.m.size}
      style={{
        ...ctx.m.page,
        fontFamily: FONT,
        fontSize: em(1),
        lineHeight: 1.42,
        color: INK,
        backgroundColor: WHITE,
      }}
      {...(page.kind === "fiches" ? {} : { id: page.anchor })}
      {...(bookmark ? { bookmark: pdfText(bookmark) } : {})}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          gap: 8,
          color: INK_3,
          fontSize: em(0.82),
          fontWeight: 600,
          paddingBottom: em(0.8),
          borderBottomWidth: 1,
          borderBottomColor: LINE,
          marginBottom: em(1.1),
        }}
      >
        <Text style={{ flexShrink: 1 }}>{t(book.header.left)}</Text>
        <Text style={{ flexShrink: 0, textAlign: "right" }}>{t(book.header.right)}</Text>
      </View>
      {children}
      {format === "a4" ? (
        <Text
          fixed
          style={{
            position: "absolute",
            bottom: 18,
            left: 0,
            right: 0,
            textAlign: "center",
            color: INK_3,
            fontSize: em(0.82),
            fontWeight: 600,
          }}
        >
          {footer}
        </Text>
      ) : (
        <Text
          style={{
            marginTop: em(1.4),
            textAlign: "center",
            color: INK_3,
            fontSize: em(0.82),
            fontWeight: 600,
          }}
        >
          {footer}
        </Text>
      )}
    </Page>
  );
}

// --- Sommaire -----------------------------------------------------------------------
function Toc({ ctx, row, half }: { ctx: Ctx; row: TocRow; half: boolean }) {
  const { em, format } = ctx;
  return (
    <Link
      src={`#${row.anchor}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: em(0.7),
        paddingVertical: em(format === "phone" ? 0.45 : 0.55),
        paddingHorizontal: em(format === "phone" ? 0.6 : 0.7),
        borderRadius: em(0.5),
        backgroundColor: TINT,
        textDecoration: "none",
        color: INK,
        ...(half ? { width: "49%" } : {}),
      }}
    >
      <View
        style={{
          width: em(0.32),
          alignSelf: "stretch",
          borderRadius: em(0.2),
          backgroundColor: row.tone ? TONES[row.tone].fill : INK_3,
        }}
      />
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
        <Text style={{ fontWeight: 700 }}>{t(row.title)}</Text>
        {row.sub ? <Text style={{ color: INK_3, fontSize: em(0.9) }}>{t(row.sub)}</Text> : null}
      </View>
      <Text style={{ flexShrink: 0, color: VIOLET, fontWeight: 700 }}>{t(`p. ${row.page}`)}</Text>
    </Link>
  );
}

function CoverView({ ctx, page }: { ctx: Ctx; page: CoverPage }) {
  const { em, format } = ctx;
  const heading = (text: string) => (
    <Text
      style={{
        fontSize: em(0.85),
        fontWeight: 700,
        color: INK_3,
        marginTop: em(0.9),
        marginBottom: em(0.4),
      }}
    >
      {t(text)}
    </Text>
  );
  // A4 : les semaines deux par rangée, les fiches sur toute la largeur ; au téléphone, une par ligne.
  const list = (rows: TocRow[], grid: boolean) => (
    <View
      style={{
        flexDirection: grid ? "row" : "column",
        flexWrap: grid ? "wrap" : "nowrap",
        justifyContent: "space-between",
        rowGap: em(0.42),
      }}
    >
      {rows.map((row) => (
        <Toc key={row.anchor} ctx={ctx} row={row} half={grid} />
      ))}
    </View>
  );
  return (
    <View>
      {page.continued ? (
        <Text style={{ ...H4_STYLE(em), marginBottom: em(0.6) }}>{t("Sommaire (suite)")}</Text>
      ) : (
        <>
          <Text
            style={{
              fontSize: em(2.4),
              lineHeight: 1.12,
              fontWeight: 700,
              letterSpacing: em(-0.06),
              marginTop: em(0.6),
              marginBottom: em(0.25),
            }}
          >
            {t(page.title)}
          </Text>
          <Text style={{ color: INK_2, marginTop: em(0.35), marginBottom: em(0.6) }}>
            {t(page.lead)}
          </Text>
        </>
      )}
      {page.weeks.length > 0 ? (
        <>
          {heading("Semaines")}
          {list(page.weeks, format === "a4")}
        </>
      ) : null}
      {page.fiches.length > 0 ? (
        <>
          {heading("Fiches et repères")}
          {list(page.fiches, false)}
        </>
      ) : null}
    </View>
  );
}

// --- Cartes d'une séance ---------------------------------------------------------------
function StepView({
  ctx,
  card,
  tone,
  nameWidth,
  nested,
}: {
  ctx: Ctx;
  card: Extract<SessionCard, { kind: "card" }>;
  tone: BookTone;
  nameWidth: number;
  nested: number;
}) {
  const { em, format } = ctx;
  const rest = card.role === "rest";
  const soft = card.role === "warmup" || card.role === "cooldown";
  const background = nested % 2 === 1 ? WHITE : TINT;
  const pad =
    format === "a4"
      ? {
          paddingTop: em(0.32),
          paddingBottom: em(0.32),
          paddingRight: em(0.6),
          paddingLeft: em(0.9),
        }
      : {
          paddingTop: em(0.6),
          paddingBottom: em(0.6),
          paddingRight: em(0.75),
          paddingLeft: em(1.05),
        };
  const bar = (
    <View
      style={{
        position: "absolute",
        top: 0,
        bottom: 0,
        left: 0,
        width: em(0.32),
        backgroundColor: rest ? GRAY : TONES[tone].fill,
        opacity: soft ? 0.45 : 1,
      }}
    />
  );
  const box: Style = {
    position: "relative",
    borderRadius: em(0.55),
    backgroundColor: background,
    overflow: "hidden",
    ...pad,
  };
  // Un texte sans titre (consigne) : un bloc de texte.
  if (!card.title) {
    return (
      <View style={box} wrap={false}>
        {bar}
        <Text style={{ fontWeight: 400, color: INK_2 }}>
          {t([...card.lines, ...card.sub].join("\n"))}
        </Text>
      </View>
    );
  }
  // Graisses de la maquette v18 : le nom en 600, les valeurs en 400, celles d'un exercice de
  // musculation en 600 ; un repos tout en 400.
  const value = !rest && tone === "strength" ? 600 : 400;
  return (
    <View style={{ ...box, flexDirection: "row", columnGap: em(0.8) }} wrap={false}>
      {bar}
      <Text
        style={{ width: em(nameWidth), fontWeight: rest ? 400 : 600, color: rest ? INK_2 : INK }}
      >
        {t(card.title)}
      </Text>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
        {card.lines.map((line, i) => (
          <Text key={i} style={{ fontWeight: rest ? 400 : value, color: rest ? INK_2 : INK }}>
            {t(line)}
          </Text>
        ))}
        {card.sub.map((line, i) => (
          <Text
            key={`s${i}`}
            style={{ marginTop: em(0.1), fontSize: em(0.88), fontWeight: 400, color: INK_3 }}
          >
            {t(line)}
          </Text>
        ))}
      </View>
    </View>
  );
}

function CardsView({
  ctx,
  cards,
  tone,
  nameWidth,
  nested,
}: {
  ctx: Ctx;
  cards: SessionCard[];
  tone: BookTone;
  nameWidth: number;
  nested: number;
}) {
  const { em, format } = ctx;
  const gap = em(format === "a4" ? 0.32 : 0.5);
  return (
    <View style={{ flexDirection: "column", rowGap: gap }}>
      {cards.map((card, i) =>
        card.kind === "card" ? (
          <StepView
            key={i}
            ctx={ctx}
            card={card}
            tone={tone}
            nameWidth={nameWidth}
            nested={nested}
          />
        ) : (
          <View
            key={i}
            wrap={false}
            style={{
              position: "relative",
              flexDirection: "column",
              rowGap: gap,
              borderRadius: em(0.7),
              backgroundColor: nested % 2 === 1 ? WHITE : TINT,
              overflow: "hidden",
              ...(format === "a4"
                ? {
                    paddingTop: em(0.36),
                    paddingBottom: em(0.42),
                    paddingRight: em(0.42),
                    paddingLeft: em(0.78),
                  }
                : {
                    paddingTop: em(0.6),
                    paddingBottom: em(0.65),
                    paddingRight: em(0.6),
                    paddingLeft: em(0.95),
                  }),
            }}
          >
            <View
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: 0,
                width: em(0.32),
                backgroundColor: TONES[tone].fill,
              }}
            />
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                columnGap: em(0.55),
                rowGap: em(0.3),
                paddingLeft: em(0.2),
              }}
            >
              <Text
                style={{
                  fontSize: em(0.86),
                  fontWeight: 600,
                  letterSpacing: em(0.06),
                  textTransform: "uppercase",
                  color: INK_2,
                }}
              >
                {t(card.title)}
              </Text>
              {card.aside ? (
                <Text
                  style={{
                    paddingVertical: em(0.12),
                    paddingHorizontal: em(0.5),
                    borderRadius: em(0.3),
                    backgroundColor: TONES[tone].badge,
                    color: TONES[tone].badgeText,
                    fontSize: em(0.92),
                    fontWeight: 600,
                  }}
                >
                  {t(card.aside)}
                </Text>
              ) : null}
              {card.sub ? (
                <Text style={{ fontSize: em(0.9), fontWeight: 500, color: INK_3 }}>
                  {t(card.sub)}
                </Text>
              ) : null}
            </View>
            <CardsView
              ctx={ctx}
              cards={card.cards}
              tone={tone}
              nameWidth={nameWidth}
              nested={nested + 1}
            />
            {card.footer ? (
              <StepView
                ctx={ctx}
                card={{
                  kind: "card",
                  role: "rest",
                  title: "Repos",
                  lines: [card.footer.replace(/^Repos /, "")],
                  sub: [],
                  path: [],
                }}
                tone={tone}
                nameWidth={nameWidth}
                nested={nested + 1}
              />
            ) : null}
          </View>
        ),
      )}
    </View>
  );
}

function SessionView({ ctx, entry, half }: { ctx: Ctx; entry: BookEntry; half: boolean }) {
  const { em, format, m } = ctx;
  const tone = TONES[entry.tone];
  return (
    <View
      style={{
        flexDirection: "column",
        rowGap: em(format === "a4" ? 0.25 : 0.35),
        ...(half ? { width: "48.5%" } : {}),
      }}
    >
      <View wrap={false}>
        <Text
          style={{ fontSize: em(0.76), fontWeight: 600, letterSpacing: em(0.09), color: tone.text }}
        >
          {t(entry.tag)}
        </Text>
        {/* v14 : la durée et les km à côté du titre. */}
        <View style={{ flexDirection: "row", alignItems: "flex-end", columnGap: em(0.8) }}>
          <Text
            style={{
              flexGrow: 1,
              flexShrink: 1,
              fontSize: em(format === "a4" ? 1.2 : 1.32),
              fontWeight: 600,
              letterSpacing: em(-0.012),
              lineHeight: 1.18,
            }}
          >
            {t(entry.title)}
          </Text>
          {entry.total ? (
            <Text style={{ flexShrink: 0, fontSize: em(0.9), fontWeight: 500, color: INK_3 }}>
              {t(entry.total)}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={{ marginTop: em(format === "a4" ? 0.4 : 0.6) }}>
        <CardsView
          ctx={ctx}
          cards={entry.cards}
          tone={entry.tone}
          nameWidth={half ? m.nameHalf : m.name}
          nested={0}
        />
      </View>
      {entry.link ? (
        <Link src={`#${entry.link.anchor}`} style={{ textDecoration: "none" }}>
          <Text style={{ marginTop: em(0.1), color: INK_2 }}>{t(entry.link.text)}</Text>
        </Link>
      ) : null}
    </View>
  );
}

function DayView({ ctx, day }: { ctx: Ctx; day: BookDay }) {
  const { em, format, m } = ctx;
  const side = format === "a4" && day.sessions.length > 1;
  const box = em(m.dayBox);
  const numeric = /^\d+$/.test(day.box.top);
  return (
    <View
      style={{
        flexDirection: "column",
        rowGap: em(format === "a4" ? 0.55 : 0.75),
        marginBottom: em(format === "a4" ? 1.2 : 1.6),
      }}
    >
      <View
        wrap={false}
        style={{
          flexDirection: "row",
          alignItems: "center",
          columnGap: em(0.7),
          paddingBottom: em(0.6),
          borderBottomWidth: 1,
          borderBottomColor: INK,
        }}
      >
        <View
          style={{
            width: box,
            height: box,
            borderRadius: em(0.55),
            backgroundColor: INK,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            style={{
              color: WHITE,
              fontWeight: 700,
              fontSize: em(numeric ? 1.3 : 0.72),
              lineHeight: 1,
            }}
          >
            {t(day.box.top)}
          </Text>
          {day.box.bottom ? (
            <Text
              style={{
                color: WHITE,
                opacity: 0.85,
                fontWeight: 600,
                fontSize: em(0.6),
                letterSpacing: em(0.04),
                marginTop: em(0.2),
                lineHeight: 1,
              }}
            >
              {t(day.box.bottom)}
            </Text>
          ) : null}
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1 }}>
          <Text
            style={{
              fontSize: em(1.5),
              fontWeight: 700,
              letterSpacing: em(-0.015),
              lineHeight: 1.12,
            }}
          >
            {t(day.name)}
          </Text>
          {day.date ? <Text style={{ color: INK_3, fontWeight: 500 }}>{t(day.date)}</Text> : null}
        </View>
        {day.sessions.length > 1 ? (
          <Text style={{ fontSize: em(0.9), fontWeight: 500, color: INK_3 }}>
            {t(`${day.sessions.length} séances`)}
          </Text>
        ) : null}
      </View>
      <View
        style={{
          flexDirection: side ? "row" : "column",
          flexWrap: side ? "wrap" : "nowrap",
          justifyContent: "space-between",
          rowGap: em(1.2),
        }}
      >
        {day.sessions.map((entry) => (
          <SessionView key={entry.key} ctx={ctx} entry={entry} half={side} />
        ))}
      </View>
    </View>
  );
}

function WeekView({ ctx, page }: { ctx: Ctx; page: WeekPage }) {
  const { em } = ctx;
  return (
    <View>
      <View style={{ marginBottom: em(0.5) }}>
        <Text style={H4_STYLE(em)}>{t(page.heading)}</Text>
        {page.sub ? (
          <Text style={{ color: INK_3, marginTop: em(0.2), marginBottom: em(0.4) }}>
            {t(page.sub)}
          </Text>
        ) : null}
        {page.restLine ? (
          <Text style={{ color: INK_3, fontSize: em(0.92), marginBottom: em(0.6) }}>
            {t(page.restLine)}
          </Text>
        ) : null}
      </View>
      {page.empty ? (
        <Text style={{ color: INK_3, fontSize: em(0.92) }}>{t("Semaine de repos.")}</Text>
      ) : (
        page.days.map((day) => (
          <DayView key={`${day.key}-${day.sessions[0]?.key ?? ""}`} ctx={ctx} day={day} />
        ))
      )}
    </View>
  );
}

// --- Fiches ----------------------------------------------------------------------------
function TableView({ ctx, block }: { ctx: Ctx; block: Extract<FicheBlock, { kind: "table" }> }) {
  const { em } = ctx;
  const wide = block.head.length > 6;
  const size = em(wide ? 0.8 : 1);
  const cell = (i: number): Style => ({
    flexGrow: columnGrow(block, i),
    flexBasis: 0,
    paddingVertical: em(0.35),
    paddingHorizontal: em(wide ? 0.2 : 0.4),
  });
  return (
    <View style={{ marginTop: em(0.4), marginBottom: em(0.8), fontSize: size }}>
      <View
        wrap={false}
        style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: LINE }}
      >
        {block.head.map((head, i) => (
          <Text
            key={i}
            style={{ ...cell(i), fontWeight: 700, color: INK_3, fontSize: size * 0.88 }}
          >
            {t(head)}
          </Text>
        ))}
      </View>
      {block.rows.map((row, r) => (
        <View
          key={r}
          wrap={false}
          style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: LINE }}
        >
          {row.map((item, i) => (
            <View key={i} style={cell(i)}>
              <Text style={{ fontWeight: item.strong ? 700 : 500 }}>{t(item.text)}</Text>
              {item.sub ? (
                <Text style={{ color: INK_3, fontSize: size * 0.9 }}>{t(item.sub)}</Text>
              ) : null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function BlockView({ ctx, block }: { ctx: Ctx; block: FicheBlock }) {
  const { em } = ctx;
  switch (block.kind) {
    case "kicker":
      return (
        <Text
          style={{
            fontSize: em(0.86),
            fontWeight: 700,
            color: INK_3,
            marginTop: em(0.9),
            marginBottom: em(0.2),
          }}
        >
          {t(block.text)}
        </Text>
      );
    case "table":
      return <TableView ctx={ctx} block={block} />;
    case "para":
      // « .ft » de la maquette : texte en encre 2, interligne 1,5.
      return (
        // React-PDF multiplie un interligne sans unité par la taille posée SUR l'élément (18 pt
        // sinon) : la taille est toujours donnée avec l'interligne.
        <Text style={{ marginBottom: em(0.6), color: INK_2, fontSize: em(1), lineHeight: 1.5 }}>
          {t(block.lines.join("\n"))}
        </Text>
      );
    case "list":
      return (
        <View style={{ marginBottom: em(0.6), rowGap: em(0.2) }}>
          {block.items.map((item, i) => (
            <View key={i} style={{ flexDirection: "row", columnGap: em(0.5) }}>
              <Text style={{ color: INK_3, fontSize: em(1), lineHeight: 1.5 }}>•</Text>
              <Text
                style={{
                  flexGrow: 1,
                  flexShrink: 1,
                  color: INK_2,
                  fontSize: em(1),
                  lineHeight: 1.5,
                }}
              >
                {t(item)}
              </Text>
            </View>
          ))}
        </View>
      );
    case "tip":
      return (
        <View
          wrap={false}
          style={{
            paddingVertical: em(0.6),
            paddingHorizontal: em(0.8),
            borderRadius: em(0.5),
            backgroundColor: TINT,
            marginTop: em(0.4),
          }}
        >
          <Text style={{ color: INK_2 }}>{t(block.text)}</Text>
        </View>
      );
  }
}

function FicheView({
  ctx,
  fiche,
  blocks,
  continued,
  id,
}: {
  ctx: Ctx;
  fiche: BookFiche;
  blocks: FicheBlock[];
  continued: boolean;
  id: boolean;
}) {
  const { em, format } = ctx;
  // A4 : les Repères posent la course et le vélo côte à côte, la musculation dessous.
  const pairs: FicheBlock[][] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i]!;
    const next = blocks[i + 1];
    if (block.kind === "kicker" && next?.kind === "table") {
      pairs.push([block, next]);
      i += 1;
    } else pairs.push([block]);
  }
  const sideBySide = format === "a4" && fiche.kind === "reperes" && !continued && pairs.length >= 2;
  const section = (group: FicheBlock[], key: number, half = false) => (
    <View key={key} style={half ? { width: "48.5%" } : {}}>
      {group.map((block, i) => (
        <BlockView key={i} ctx={ctx} block={block} />
      ))}
    </View>
  );
  return (
    <View {...(id ? { id: fiche.anchor } : {})}>
      <Text style={H4_STYLE(em)}>{t(continued ? `${fiche.title} (suite)` : fiche.title)}</Text>
      {fiche.lead && !continued ? (
        <Text style={{ color: INK_2, marginTop: em(0.35), marginBottom: em(0.6) }}>
          {t(fiche.lead)}
        </Text>
      ) : (
        <View style={{ height: em(0.6) }} />
      )}
      {sideBySide ? (
        <>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            {section(pairs[0]!, 0, true)}
            {section(pairs[1]!, 1, true)}
          </View>
          {pairs.slice(2).map((group, i) => section(group, i + 2))}
        </>
      ) : (
        pairs.map((group, i) => section(group, i))
      )}
    </View>
  );
}

// --- Le document --------------------------------------------------------------------------
function PageView({ ctx, book, page }: { ctx: Ctx; book: PdfBook; page: BookPage }) {
  switch (page.kind) {
    case "cover":
      return (
        <Sheet ctx={ctx} book={book} page={page} bookmark={page.continued ? null : "Sommaire"}>
          <CoverView ctx={ctx} page={page} />
        </Sheet>
      );
    case "week":
      return (
        <Sheet ctx={ctx} book={book} page={page} bookmark={page.continued ? null : page.caption}>
          <WeekView ctx={ctx} page={page} />
        </Sheet>
      );
    case "fiche":
      return (
        <Sheet
          ctx={ctx}
          book={book}
          page={page}
          bookmark={page.continued ? null : page.fiche.title}
        >
          <FicheView
            ctx={ctx}
            fiche={page.fiche}
            blocks={page.blocks}
            continued={page.continued}
            id={false}
          />
        </Sheet>
      );
    case "fiches":
      return (
        <Sheet
          ctx={ctx}
          book={book}
          page={page}
          bookmark={page.fiches.map((fiche) => fiche.title).join(" · ")}
        >
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            {page.fiches.map((fiche) => (
              <View key={fiche.key} style={{ width: "48.5%" }}>
                <FicheView ctx={ctx} fiche={fiche} blocks={fiche.blocks} continued={false} id />
              </View>
            ))}
          </View>
        </Sheet>
      );
  }
}

export async function renderBookPdf(
  book: PdfBook,
  format: BookFormat,
  author: string,
): Promise<Buffer> {
  registerPdfFonts();
  const ctx = ctxOf(format);
  return renderToBuffer(
    <Document
      title={pdfText(book.documentTitle)}
      author={pdfText(author)}
      subject="Programme"
      creator="Coory"
      producer="Coory"
      language="fr-FR"
    >
      {book.pages.map((page) => (
        <PageView key={`${page.number}`} ctx={ctx} book={book} page={page} />
      ))}
    </Document>,
  );
}

// Nombre de pages d'un PDF produit par React-PDF (les dictionnaires des pages ne sont pas compressés).
export function pdfPageCount(pdf: Buffer): number {
  return (pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
}

// Le livre mis en page et rendu. En A4, si une estimation de hauteur était trop courte, une feuille
// déborde sur la suivante et les « p. N » seraient faux : le PDF est recompté et, au besoin, refait
// avec des hauteurs majorées (book-layout.ts). Au téléphone, chaque page s'allonge : un seul rendu.
export async function renderBook(
  input: BookInput,
  format: BookFormat,
  author: string,
  scales: readonly number[] = [1, 1.12, 1.25, 1.45, 1.7],
): Promise<{ book: PdfBook; pdf: Buffer; scale: number }> {
  let last: { book: PdfBook; pdf: Buffer; scale: number } | null = null;
  for (const scale of format === "phone" ? [1] : scales) {
    const book = pdfBook(input, format, { scale });
    const pdf = await renderBookPdf(book, format, author);
    last = { book, pdf, scale };
    if (pdfPageCount(pdf) === book.pages.length) return last;
  }
  return last!;
}
