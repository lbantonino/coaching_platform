import "server-only";

import path from "node:path";

import { Font, Path, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";

// Éléments communs aux PDF de Coory : police, couleurs, logo, titres. Le livre d'un programme
// (book-pdf.tsx, tranche 6) et le PDF d'une conversation de l'assistant (conversation-pdf.tsx) s'en
// servent. Les mesures du PDF de conversation viennent d'une maquette de 620 px pour une page A4
// (595,28 pt) : u() garde ses proportions. Un PDF ne lit pas les variables CSS du thème : couleurs en
// hexadécimal, sur fond blanc.

export const u = (px: number) => (px * 595.28) / 620;

export const INK = "#17151d";
export const INK_2 = "#4a4855";
export const MUTED = "#64626e";
export const VIOLET = "#6a3ee0";

// ---------------------------------------------------------------------------
// Police : Plus Jakarta Sans intégrée au fichier (licence OFL, fichiers dans ./fonts).
// ---------------------------------------------------------------------------
export const FONT = "Plus Jakarta Sans";
let fontsReady = false;

export function registerPdfFonts() {
  if (fontsReady) return;
  const file = (name: string) =>
    path.join(process.cwd(), "src/features/programs/pdf/fonts", `PlusJakartaSans-${name}.ttf`);
  Font.register({
    family: FONT,
    fonts: [
      { src: file("Regular"), fontWeight: 400 },
      { src: file("Italic"), fontWeight: 400, fontStyle: "italic" },
      { src: file("Medium"), fontWeight: 500 },
      { src: file("SemiBold"), fontWeight: 600 },
      { src: file("Bold"), fontWeight: 700 },
      { src: file("ExtraBold"), fontWeight: 800 },
    ],
  });
  // Pas de césure « endur-ance » : un mot passe entier à la ligne.
  Font.registerHyphenationCallback((word) => [word]);
  fontsReady = true;
}

// La police n'a ni l'espace fine insécable (U+202F) ni le liant invisible (U+2060) : un signe absent
// s'imprimerait en carré vide.
export const pdfText = (text: string) => text.replace(/\u202f/g, "\u00a0").replace(/\u2060/g, "");

// « 10 min », « 4 × 6 », « Wall balls 20 » : l'unité et le nombre restent ensemble (comme dans l'app).
export const glue = (text: string) =>
  pdfText(text)
    .replace(/(\d) (bpm|min|km|m|s|kg)\b/g, "$1\u00a0$2")
    .replace(/(\d) (\/500)/g, "$1\u00a0$2")
    .replace(/(\d) × (\d)/g, "$1\u00a0×\u00a0$2")
    .replace(/@ (\d)/g, "@\u00a0$1");

// Logo Coory (kit de marque, version fond clair), 15 px de haut, jamais redessiné : les deux tracés
// du symbole et le mot COORY en Plus Jakarta Sans 800.
export function PdfLogo() {
  const scale = 15 / 72;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        flexShrink: 0,
        // Pas de hauteur fixe : React-PDF supprime une ligne de texte qui dépasse sa boîte.
        marginTop: u(3),
      }}
    >
      {/* Le texte réserve la place des jambages au-dessus et au-dessous des capitales : le symbole
          descend de 2,4 px pour rester centré sur les capitales, comme dans le kit de marque. */}
      <Svg
        width={u(240 * 0.5167 * scale)}
        height={u(120 * 0.5167 * scale)}
        viewBox="0 0 240 120"
        style={{ marginTop: u(2.4) }}
      >
        <Path
          fill="#17151D"
          d="M126.69 0H60A60 60 0 0 0 60 120H95.31L103.68 88H60A28 28 0 0 1 60 32H118.32Z"
        />
        <Path
          fill="#8B5CF6"
          d="M144.69 0H180A60 60 0 0 1 180 120H113.31L121.68 88H180A28 28 0 0 0 180 32H136.32Z"
        />
      </Svg>
      <Text
        style={{
          marginLeft: u((148 - 240 * 0.5167) * scale),
          fontSize: u(72 * scale),
          fontWeight: 800,
          letterSpacing: u(0.72 * scale),
          lineHeight: 1,
          flexShrink: 0,
          color: "#17151D",
        }}
      >
        COORY
      </Text>
    </View>
  );
}

// Titre de page : petit titre en capitales, grand titre, sous-titre, filet noir de 1,5 px.
export const titleStyles = StyleSheet.create({
  block: {
    flexDirection: "column",
    gap: u(2),
    paddingBottom: u(10),
    borderBottomWidth: u(1.5),
    borderBottomColor: INK,
  },
  kicker: {
    fontSize: u(10),
    fontWeight: 800,
    letterSpacing: u(10 * 0.07),
    textTransform: "uppercase",
    color: MUTED,
  },
  // Interligne 1 dans la maquette : en CSS les jambages débordent de la ligne sans la pousser ; React-PDF
  // les pose sur la ligne suivante, d'où 1,15 pour garder l'écart de la maquette avec le sous-titre.
  title: { fontSize: u(30), fontWeight: 800, letterSpacing: u(-30 * 0.03), lineHeight: 1.15 },
  subtitle: { fontSize: u(12), fontWeight: 500, color: INK_2 },
});
