// One-off bootstrap: turns the flat source list into the deck files, dropping
// names that have no freely-licensed photo. After this runs, public/decks/*.json
// is the source of truth and is edited by hand — contributors add names there,
// not here. Delete this script once the decks are committed.
//
// Usage: node scripts/build-decks.js

const fs = require("node:fs");
const path = require("node:path");

const DECKS = {
  "tamil-nadu": {
    title: "Tamil Nadu",
    region: "IN-TN",
    lang: "ta",
    description: "Tamil cinema, music, writers, politics and famous Tamils.",
  },
  "south-indian-cinema": {
    title: "South Indian cinema",
    region: "IN",
    lang: "en",
    description: "Telugu, Malayalam and Kannada stars.",
  },
  india: {
    title: "India",
    region: "IN",
    lang: "en",
    description: "Indian politicians, cricketers and sportspeople.",
  },
  bollywood: {
    title: "Bollywood",
    region: "IN",
    lang: "hi",
    description: "Hindi film actors, directors and singers.",
  },
  hollywood: {
    title: "Hollywood",
    region: "US",
    lang: "en",
    description: "Film stars and directors.",
  },
  "world-music": {
    title: "World music",
    region: "global",
    lang: "en",
    description: "Pop, rock and hip-hop icons.",
  },
  "world-sports": {
    title: "World sports",
    region: "global",
    lang: "en",
    description: "Football and other sporting legends.",
  },
  "history-science": {
    title: "History & science",
    region: "global",
    lang: "en",
    description: "Scientists, inventors, leaders and writers who shaped the world.",
  },
};

const root = path.join(__dirname, "..");
const source = JSON.parse(fs.readFileSync(path.join(__dirname, "source-names.json"), "utf8"));
const excluded = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, "no-photo.json"), "utf8")));

const out = {};
for (const [key, names] of Object.entries(source)) {
  const [deckId, category] = key.split("/").map((s) => s.trim());
  if (!DECKS[deckId]) throw new Error(`unknown deck: ${deckId}`);
  const kept = names.filter((n) => !excluded.has(n));
  if (kept.length) (out[deckId] ||= {})[category] = kept;
}

const dir = path.join(root, "public", "decks");
fs.mkdirSync(dir, { recursive: true });

let total = 0;
for (const [id, categories] of Object.entries(out)) {
  const count = Object.values(categories).flat().length;
  total += count;
  fs.writeFileSync(
    path.join(dir, `${id}.json`),
    JSON.stringify({ id, ...DECKS[id], categories }, null, 2) + "\n"
  );
  console.log(`${id.padEnd(22)} ${String(count).padStart(3)} names`);
}

fs.writeFileSync(
  path.join(dir, "index.json"),
  JSON.stringify({ decks: Object.keys(DECKS) }, null, 2) + "\n"
);

console.log(`\n${total} names across ${Object.keys(out).length} decks (${excluded.size} dropped for having no free photo)`);
