// A name can match a real Wikipedia article that is not the right person, or
// not a person at all ("Ameer" -> "Emir", "Hari" -> the deity). A wrong face is
// worse than no face in this game, so every match is checked against Wikidata
// for "instance of: human".
//
// Usage: node scripts/validate-people.js report.json

const fs = require("node:fs/promises");
const { UA, api, chunk } = require("./wiki.js");

async function qids(titles) {
  const out = new Map();
  for (const batch of chunk(titles, 50)) {
    const data = await api("en.wikipedia.org", {
      action: "query",
      titles: batch.join("|"),
      prop: "pageprops",
      ppprop: "wikibase_item",
      redirects: "1",
    });
    for (const page of (data.query && data.query.pages) || []) {
      const id = page.pageprops && page.pageprops.wikibase_item;
      if (id) out.set(page.title, id);
    }
  }
  return out;
}

async function humans(ids) {
  const values = ids.map((id) => `wd:${id}`).join(" ");
  const query = `SELECT ?item ?itemLabel WHERE { VALUES ?item { ${values} } ?item wdt:P31 wd:Q5 . SERVICE wikibase:label { bd:serviceParam wikibase:language "en" } }`;
  const res = await fetch("https://query.wikidata.org/sparql", {
    method: "POST",
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/sparql-results+json",
    },
    body: new URLSearchParams({ query }),
  });
  if (!res.ok) throw new Error(`wikidata ${res.status}`);
  const data = await res.json();
  const out = new Map();
  for (const row of data.results.bindings) {
    out.set(row.item.value.split("/").pop(), row.itemLabel ? row.itemLabel.value : null);
  }
  return out;
}

async function main() {
  const [reportPath] = process.argv.slice(2);
  if (!reportPath) {
    console.error("usage: node scripts/validate-people.js report.json");
    process.exit(1);
  }
  const report = JSON.parse(await fs.readFile(reportPath, "utf8"));

  const byTitle = new Map();
  for (const list of Object.values(report)) {
    for (const row of list) {
      if (row.free && row.title && !byTitle.has(row.title)) byTitle.set(row.title, row.name);
    }
  }

  const titles = [...byTitle.keys()];
  console.error(`checking ${titles.length} articles...`);
  const ids = await qids(titles);
  const label = await humans([...new Set(ids.values())]);

  const notPeople = [];
  const mismatched = [];
  for (const [title, name] of byTitle) {
    const id = ids.get(title);
    if (!id || !label.has(id)) {
      notPeople.push({ name, title, id: id || "(no wikidata item)" });
      continue;
    }
    // A label sharing no word with the name usually means a different person.
    const want = new Set(name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2));
    const got = label.get(id).toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/);
    if (want.size && !got.some((w) => want.has(w))) {
      mismatched.push({ name, title, label: label.get(id) });
    }
  }

  console.log(`\n=== NOT A PERSON (${notPeople.length}) — wrong photo guaranteed ===`);
  for (const r of notPeople) console.log(`  ${r.name.padEnd(26)} -> ${r.title}`);

  console.log(`\n=== PERSON, BUT NAME DOES NOT MATCH (${mismatched.length}) — probably the wrong person ===`);
  for (const r of mismatched) console.log(`  ${r.name.padEnd(26)} -> ${r.title}  [${r.label}]`);

  console.log(`\n${byTitle.size - notPeople.length - mismatched.length} of ${byTitle.size} look correct\n`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
