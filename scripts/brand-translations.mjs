#!/usr/bin/env node
/**
 * Brand the WeFlix product name in the generated web message catalogs.
 *
 * `scripts/sync-translations` installs the platform's catalogs into
 * `web/src/locales/` verbatim, so the text names the product "Silo" wherever it
 * refers to itself. This step rewrites that word in the catalogs' message
 * *values* only; resource keys and every other field stay byte-identical, so the
 * generated files keep their shape.
 *
 * Run it after every `scripts/sync-translations`, then commit `web/src/locales/`:
 *
 *   node scripts/brand-translations.mjs           # rewrite in place
 *   node scripts/brand-translations.mjs --check   # exit 1 if anything is unbranded
 *
 * The rewrite is the product name only: `Silo` -> `WeFlix`, case-sensitive, so
 * lowercase technical names (`silo.ticket.*`, `siloserver.org`, the `silo.*`
 * storage keys) are never touched. Message *keys* are never touched either,
 * which is why the check parses the JSON instead of grepping the file: 656
 * message keys carry the brand word and must stay exactly as they are.
 */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LOCALES = join("web", "src", "locales");
const BRAND_FROM = "Silo";
const BRAND_TO = "WeFlix";

// Messages where the word means the farm building, not the product: the label of
// the "Grain silo" profile picture.
const NOT_THE_PRODUCT = new Set(["profiles.farm.silo"]);

// A message's own line, `  "some.key": [`, two spaces deep.
const KEY_LINE = /^  "([^"]+)": /;

// Every message part is written as `"value": "…"` on its own line, so the
// rewrite can stay textual and leave the rest of the file untouched.
const VALUE_LINE = /^(\s*)"value": "(.*)"(,?)\r?$/;

const checkOnly = process.argv.includes("--check");

/** Every string held in a `value` field, wherever the message nests it. */
function unbrandedValues(node, key, out) {
  if (NOT_THE_PRODUCT.has(key)) return out;
  if (Array.isArray(node)) {
    for (const child of node) unbrandedValues(child, key, out);
    return out;
  }
  if (node && typeof node === "object") {
    for (const [name, child] of Object.entries(node)) {
      if (name === "value" && typeof child === "string") {
        if (child.includes(BRAND_FROM))
          out.push(`${key}: ${child.slice(0, 100)}`);
      } else {
        unbrandedValues(child, key, out);
      }
    }
  }
  return out;
}

let files = 0;
let changedFiles = 0;
let replacements = 0;
const unbranded = [];
const compounds = [];

function collectUnbranded(text, name) {
  for (const [key, message] of Object.entries(JSON.parse(text))) {
    const found = unbrandedValues(message, key, []);
    unbranded.push(...found.map((item) => `${name} ${item}`));
  }
}

for (const name of readdirSync(LOCALES).sort()) {
  if (!name.endsWith(".json")) continue;
  files += 1;

  const path = join(LOCALES, name);
  const before = readFileSync(path, "utf8");

  if (checkOnly) {
    collectUnbranded(before, name);
    continue;
  }

  let hits = 0;
  let messageKey = "";
  const after = before
    .split("\n")
    .map((line) => {
      messageKey = KEY_LINE.exec(line)?.[1] ?? messageKey;
      const match = VALUE_LINE.exec(line);
      if (!match || NOT_THE_PRODUCT.has(messageKey)) return line;
      const [, indent, value, comma] = match;
      const branded = value.split(BRAND_FROM).join(BRAND_TO);
      if (branded === value) return line;
      hits += 1;
      // Germanic languages compound the name ("Silo-Server") in prose. Kept as
      // a sample so a future catalog change cannot quietly brand something
      // that is not the product.
      if (/Silo[- ]?[A-Za-z]/.test(value) && compounds.length < 8) {
        compounds.push(`${name}: ${value.slice(0, 100)}`);
      }
      return `${indent}"value": "${branded}"${comma}`;
    })
    .join("\n");

  if (hits > 0) {
    changedFiles += 1;
    replacements += hits;
    writeFileSync(path, after, "utf8");
  }

  // The rewrite is textual, so confirm by parsing that no value kept the name.
  collectUnbranded(readFileSync(path, "utf8"), name);
}

if (unbranded.length > 0) {
  const headline = checkOnly
    ? `brand-translations: ${unbranded.length} message value(s) still name the product "${BRAND_FROM}":`
    : `brand-translations: ${unbranded.length} value(s) could not be rewritten in place:`;
  console.error(headline);
  for (const item of unbranded.slice(0, 10)) console.error(`  ${item}`);
  console.error(
    checkOnly
      ? "Run `node scripts/brand-translations.mjs` and commit the result."
      : 'A value is not on its own `"value": "…"` line; teach the script that shape.',
  );
  process.exit(1);
}

if (checkOnly) {
  console.log(
    `brand-translations: ok (${files} catalogs, every value branded "${BRAND_TO}")`,
  );
  process.exit(0);
}

console.log(
  `brand-translations: ${replacements} value(s) branded "${BRAND_TO}" in ${changedFiles} of ${files} catalogs`,
);
if (compounds.length > 0) {
  console.log(
    "sample of values where the brand compounds with another word (prose):",
  );
  for (const sample of compounds) console.log(`  ${sample}`);
}
