// Downloads the free Commons photo for each name in a check-images report,
// then writes the photo index the app reads and the credits file the CC
// licences require.
//
// Usage: node scripts/fetch-images.js report.json [width]

const fs = require("node:fs/promises");
const path = require("node:path");
const { api, fetchRetry, chunk, slug, sleep, normFile } = require("./wiki.js");

// Shared CI addresses are throttled far harder than a home connection.
const PACE = Number(process.env.FETCH_PACE_MS) || (process.env.CI ? 700 : 150);

const OUT_DIR = path.join(__dirname, "..", "public", "images");
const INDEX = path.join(OUT_DIR, "index.json");
const CREDITS = path.join(__dirname, "..", "CREDITS.md");

// Re-queried at fetch time so every photo comes back at one consistent width,
// and so we pick up the licence URL that attribution needs.
async function thumbs(files, width) {
  const out = new Map();
  for (const batch of chunk(files, 50)) {
    const data = await api("commons.wikimedia.org", {
      action: "query",
      titles: batch.map((f) => `File:${f}`).join("|"),
      prop: "imageinfo",
      iiprop: "url|extmetadata",
      iiurlwidth: String(width),
    });
    for (const page of (data.query && data.query.pages) || []) {
      if (page.missing || !page.imageinfo) continue;
      const info = page.imageinfo[0];
      const meta = info.extmetadata || {};
      const val = (k) => (meta[k] ? String(meta[k].value).replace(/<[^>]*>/g, "").trim() : null);
      out.set(normFile(page.title.replace(/^File:/, "")), {
        url: info.thumburl || info.url,
        descriptionurl: info.descriptionurl,
        licence: val("LicenseShortName"),
        licenceUrl: val("LicenseUrl"),
        author: val("Artist"),
      });
    }
  }
  return out;
}

async function download(url, dest) {
  const res = await fetchRetry(url);
  await fs.writeFile(dest, Buffer.from(await res.arrayBuffer()));
}

async function main() {
  const [reportPath, widthArg] = process.argv.slice(2);
  if (!reportPath) {
    console.error("usage: node scripts/fetch-images.js report.json [width]");
    process.exit(1);
  }
  const width = Number(widthArg) || 480;
  const report = JSON.parse(await fs.readFile(reportPath, "utf8"));

  // One entry per name, even when a name sits in several decks.
  const wanted = new Map();
  for (const list of Object.values(report)) {
    for (const row of list) {
      if (row.free && row.file && !wanted.has(row.name)) wanted.set(row.name, row.file);
    }
  }

  const meta = await thumbs([...new Set(wanted.values())], width);
  await fs.mkdir(OUT_DIR, { recursive: true });

  // Merged, not replaced, so CI can fetch only the names a change adds instead
  // of pulling all 539 photos again on every deck edit.
  let index = {};
  try {
    index = JSON.parse(await fs.readFile(INDEX, "utf8"));
  } catch {
    // First run.
  }
  const taken = new Map();
  let fetched = 0;
  let skipped = 0;

  for (const [name, file] of wanted) {
    const m = meta.get(normFile(file));
    // No stated licence means it cannot be attributed, so it cannot be shipped.
    if (!m || !m.url || !m.licence) {
      skipped++;
      continue;
    }
    let id = slug(name);
    if (taken.has(id) && taken.get(id) !== name) id = `${id}-${slug(file).slice(0, 8)}`;
    taken.set(id, name);

    const ext = (m.url.match(/\.(jpe?g|png|webp)(?:$|\?)/i) || [, "jpg"])[1].toLowerCase();
    const filename = `${id}.${ext === "jpeg" ? "jpg" : ext}`;
    const dest = path.join(OUT_DIR, filename);

    try {
      await fs.access(dest);
    } catch {
      await download(m.url, dest);
      fetched++;
      process.stdout.write(`\r${fetched} downloaded  `);
      await sleep(PACE);
    }

    index[name] = {
      file: filename,
      licence: m.licence,
      licenceUrl: m.licenceUrl,
      author: m.author,
      source: m.descriptionurl,
    };
  }

  await fs.writeFile(INDEX, JSON.stringify(index, null, 2));

  const lines = [
    "# Photo credits",
    "",
    "Every photo here comes from Wikimedia Commons under the licence listed.",
    "Photos are scaled, not otherwise altered. Names, decks and code in this",
    "repository are the project's own work; the photos are not.",
    "",
    "| Person | Photographer / source | Licence |",
    "| --- | --- | --- |",
  ];
  for (const [name, v] of Object.entries(index).sort((a, b) => a[0].localeCompare(b[0]))) {
    const lic = v.licenceUrl ? `[${v.licence}](${v.licenceUrl})` : v.licence || "see source";
    lines.push(`| [${name}](${v.source}) | ${(v.author || "unknown").replace(/\|/g, "/")} | ${lic} |`);
  }
  await fs.writeFile(CREDITS, lines.join("\n") + "\n");

  console.log(`\n${Object.keys(index).length} photos indexed, ${fetched} newly downloaded, ${skipped} unavailable`);
  console.log(`index:   public/images/index.json`);
  console.log(`credits: CREDITS.md`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
