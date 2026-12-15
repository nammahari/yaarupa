// Validates every deck file. Run in CI on each pull request.
//
// Usage: node scripts/check-decks.js

const fs = require("node:fs");
const path = require("node:path");

const dir = path.join(__dirname, "..", "public", "decks");
const errors = [];
const fail = (file, msg) => errors.push(`${file}: ${msg}`);

const indexPath = path.join(dir, "index.json");
let listed = [];
try {
  const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  if (!Array.isArray(index.decks)) fail("index.json", "missing a \"decks\" array");
  else listed = index.decks;
} catch (e) {
  fail("index.json", e.message);
}

const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "index.json");
const seenIds = new Set();
let names = 0;

for (const file of files) {
  let deck;
  try {
    deck = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
  } catch (e) {
    fail(file, `does not parse: ${e.message}`);
    continue;
  }

  for (const field of ["id", "title", "region", "lang", "description", "categories"]) {
    if (!deck[field]) fail(file, `missing required field "${field}"`);
  }
  if (!deck.id) continue;

  if (deck.id !== path.basename(file, ".json")) {
    fail(file, `id "${deck.id}" does not match the file name`);
  }
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(deck.id)) {
    fail(file, `id "${deck.id}" must be lowercase and hyphenated`);
  }
  if (seenIds.has(deck.id)) fail(file, `duplicate id "${deck.id}"`);
  seenIds.add(deck.id);

  if (!listed.includes(deck.id)) {
    fail(file, `not listed in index.json — add "${deck.id}" to the decks array`);
  }

  if (typeof deck.categories !== "object" || Array.isArray(deck.categories)) {
    fail(file, "categories must be an object of category name to names");
    continue;
  }

  const inDeck = new Map();
  for (const [category, list] of Object.entries(deck.categories)) {
    if (!Array.isArray(list)) {
      fail(file, `category "${category}" must be an array`);
      continue;
    }
    if (!list.length) fail(file, `category "${category}" is empty`);

    for (const name of list) {
      names++;
      if (typeof name !== "string" || !name.trim()) {
        fail(file, `category "${category}" has a blank name`);
        continue;
      }
      if (name !== name.trim()) fail(file, `"${name}" has leading or trailing spaces`);
      const key = name.toLowerCase();
      if (inDeck.has(key)) {
        fail(file, `"${name}" appears twice (${inDeck.get(key)} and ${category})`);
      } else {
        inDeck.set(key, category);
      }
    }
  }
}

for (const id of listed) {
  if (!seenIds.has(id)) fail("index.json", `lists "${id}" but public/decks/${id}.json does not exist`);
}

if (errors.length) {
  console.error(`${errors.length} problem${errors.length === 1 ? "" : "s"}:\n`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}

console.log(`${files.length} decks, ${names} names, no problems`);
