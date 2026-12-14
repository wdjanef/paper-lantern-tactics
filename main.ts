// Paper Lantern Tactics — Wardens of the Ninth Tower
// Harness entry: copy the static game and screenshots into the output
// directory, then build the judging dossier with the kit's caps.
// Dossier size is checked explicitly: it must stay under the 4 MiB cap.
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML_MAX_BYTES,
  type DossierCaps,
} from "./vendor/makefun-game.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

mkdirSync(out, { recursive: true });
cpSync(join(root, "game"), join(out, "game"), { recursive: true });
mkdirSync(join(out, "screenshots"), { recursive: true });
if (existsSync(join(root, "screenshots"))) {
  cpSync(join(root, "screenshots"), join(out, "screenshots"), { recursive: true });
}

// Dossier caps mirror the scorer's gate.json: text is capped at
// 163840 bytes and the whole dossier must stay under 1.5 MiB.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  max_images: DOSSIER_MAX_IMAGES,
  game_path_max_bytes: GAME_PATH_MAX_BYTES,
  index_html_max_bytes: INDEX_HTML_MAX_BYTES,
};

try {
  // buildDossier returns the dossier bytes (Uint8Array). Write them
  // verbatim — JSON.stringify on a Uint8Array expands every byte into
  // a decimal number and blows the size cap several times over.
  const dossier = buildDossier(out, caps);
  const bytes = dossier.byteLength;
  if (bytes >= DOSSIER_MAX_BYTES) {
    console.error("Dossier too large:", bytes, ">=", DOSSIER_MAX_BYTES);
    process.exit(1);
  }
  writeFileSync(join(out, "dossier.json"), dossier);
  console.log("Paper Lantern Tactics dossier built:", bytes, "bytes, cap", DOSSIER_MAX_BYTES);
} catch (err) {
  if (err instanceof DossierError) {
    console.error("Dossier refused:", err.message);
    process.exit(1);
  }
  throw err;
}
