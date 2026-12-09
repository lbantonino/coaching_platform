import { toBlocksSession } from "@/domain/training/blocks/session";
import type { ProgramPlan } from "@/domain/training/program-plan";
import type { SessionBody } from "@/domain/training/session-v2";

// Les modèles Coory en blocs (tranche 5) : chaque séance passe par la conversion de la tranche 1
// (mêmes étapes, mêmes valeurs, mêmes identifiants ; l'objectif et le conseil rejoignent le contenu).
// Une séance déjà en blocs ne change pas : la conversion se rejoue sans effet.

export function planInBlocks<P extends ProgramPlan>(plan: P): P {
  return {
    ...plan,
    weeks: plan.weeks.map((week) => ({
      ...week,
      sessions: week.sessions.map((session) => toBlocksSession(session)),
    })),
  };
}

// Une ligne de modeles_coory.sql : « (…, '<json>'::jsonb, null) », le JSON écrit en texte SQL.
const ROW_JSON = /'(\{.*\})'(::jsonb)?, null\)(,?)$/;

// Les modèles écrits à la main (avant la partie générée) : leur JSON passe en blocs, sur place.
export function handWrittenInBlocks(sql: string, sectionStart: string): string {
  const start = sql.indexOf(sectionStart);
  const head = start >= 0 ? sql.slice(0, start) : sql;
  const tail = start >= 0 ? sql.slice(start) : "";
  const converted = head
    .split("\n")
    .map((line) =>
      line.replace(ROW_JSON, (_match, json: string, cast: string | undefined, comma: string) => {
        const value = JSON.parse(json.replaceAll("''", "'")) as ProgramPlan | SessionBody;
        const next = "weeks" in value ? planInBlocks(value) : toBlocksSession(value);
        return `'${JSON.stringify(next).replaceAll("'", "''")}'${cast ?? ""}, null)${comma}`;
      }),
    )
    .join("\n");
  return converted + tail;
}
