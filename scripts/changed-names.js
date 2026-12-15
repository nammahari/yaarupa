// Prints the names a branch adds to the decks, as a check-images.js input file.
// Used in CI so a pull request is only checked for the names it introduces,
// not all 539.
//
// Usage: node scripts/changed-names.js origin/main > new-names.json

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const dir = path.join(__dirname, "..", "public", "decks");

function namesAt(ref) {
  const out = new Set();
  let files;
  try {
    files = execFileSync("git", ["ls-tree", "--name-only", `${ref}:public/decks`], {
      encoding: "utf8",
    })
      .split("\n")
      .filter((f) => f.endsWith(".json") && f !== "index.json");
  } catch {
    return out; // No decks at that ref yet.
  }
  for (const file of files) {
    try {
      const deck = JSON.parse(
        execFileSync("git", ["show", `${ref}:public/decks/${file}`], { encoding: "utf8" })
      );
      for (const list of Object.values(deck.categories || {})) {
        for (const n of list) out.add(n);
      }
    } catch {
      // A deck that does not parse at the base ref is not this branch's problem.
    }
  }
  return out;
}

const base = process.argv[2] || "origin/main";
const before = namesAt(base);

const added = {};
for (const file of fs.readdirSync(dir)) {
  if (!file.endsWith(".json") || file === "index.json") continue;
  const deck = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
  for (const [category, list] of Object.entries(deck.categories || {})) {
    const fresh = list.filter((n) => !before.has(n));
    if (fresh.length) added[`${deck.id} / ${category}`] = fresh;
  }
}

process.stdout.write(JSON.stringify(added, null, 2) + "\n");
console.error(`${Object.values(added).flat().length} new names against ${base}`);
