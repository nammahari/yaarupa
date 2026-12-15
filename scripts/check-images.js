// Checks which names have a freely-licensed lead photo on Wikimedia Commons.
// Wikipedia also hosts non-free "fair use" images locally (common for deceased
// people). Those are rejected here: only files that exist on Commons are free.
//
// Usage: node scripts/check-images.js names.json [report.json]

const UA = "yaarupa-deck-tool/0.1 (image licence check)";
const CHUNK = 50;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Wikimedia throttles anonymous clients, so pace calls and back off on 429.
async function api(host, params) {
  const url = new URL(`https://${host}/w/api.php`);
  url.search = new URLSearchParams({ ...params, format: "json", formatversion: "2" });
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (res.ok) {
      await sleep(1200);
      return res.json();
    }
    if (res.status !== 429 && res.status < 500) throw new Error(`${host} ${res.status}`);
    await sleep(2000 * 2 ** attempt);
  }
  throw new Error(`${host} still throttled after 6 attempts`);
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// Wikipedia titles -> { requested name: { title, pageimage, disambiguation } }
async function lookup(names) {
  const found = new Map();
  for (const batch of chunk(names, CHUNK)) {
    const data = await api("en.wikipedia.org", {
      action: "query",
      titles: batch.join("|"),
      prop: "pageimages|pageprops",
      piprop: "name",
      redirects: "1",
    });
    const q = data.query || {};
    // Map the title we asked for back to the title Wikipedia resolved to.
    const alias = new Map();
    for (const n of q.normalized || []) alias.set(n.to, n.from);
    for (const r of q.redirects || []) alias.set(r.to, alias.get(r.from) || r.from);

    for (const page of q.pages || []) {
      const asked = alias.get(page.title) || page.title;
      found.set(asked, {
        title: page.title,
        missing: !!page.missing,
        pageimage: page.pageimage || null,
        disambiguation: !!(page.pageprops && "disambiguation" in page.pageprops),
      });
    }
  }
  return found;
}

// Search fallback for names that are missing or land on a disambiguation page.
// The category is passed as a hint: "Vijay" alone is a disambiguation page,
// "Vijay Tamil actors" finds the right article.
async function search(name, hint) {
  const data = await api("en.wikipedia.org", {
    action: "query",
    list: "search",
    srsearch: hint ? `${name} ${hint}` : name,
    srlimit: "1",
  });
  const hit = (data.query && data.query.search && data.query.search[0]) || null;
  return hit ? hit.title : null;
}

// Wikipedia reports filenames with underscores, Commons with spaces.
const normFile = (s) => s.replace(/_/g, " ");

// Commons filenames -> licence metadata. Absent from Commons means not free.
async function licences(files) {
  const out = new Map();
  for (const batch of chunk(files, CHUNK)) {
    const data = await api("commons.wikimedia.org", {
      action: "query",
      titles: batch.map((f) => `File:${f}`).join("|"),
      prop: "imageinfo",
      iiprop: "url|extmetadata",
      iiurlwidth: "500",
    });
    for (const page of (data.query && data.query.pages) || []) {
      const file = normFile(page.title.replace(/^File:/, ""));
      if (page.missing || !page.imageinfo) {
        out.set(file, null);
        continue;
      }
      const info = page.imageinfo[0];
      const meta = info.extmetadata || {};
      const val = (k) => (meta[k] ? String(meta[k].value).replace(/<[^>]*>/g, "").trim() : null);
      out.set(file, {
        thumb: info.thumburl,
        licence: val("LicenseShortName"),
        author: val("Artist"),
        credit: val("Credit"),
        restrictions: val("Restrictions"),
      });
    }
  }
  return out;
}

async function main() {
  const [namesPath, reportPath] = process.argv.slice(2);
  if (!namesPath) {
    console.error("usage: node scripts/check-images.js names.json [report.json]");
    process.exit(1);
  }
  const groups = JSON.parse(await require("node:fs/promises").readFile(namesPath, "utf8"));
  const names = [...new Set(Object.values(groups).flat())];

  // Remember one category per name, to disambiguate it if the direct lookup fails.
  const hints = new Map();
  for (const [group, list] of Object.entries(groups)) {
    const hint = group.split("/").pop().trim();
    for (const n of list) if (!hints.has(n)) hints.set(n, hint);
  }

  // Names the automatic lookup gets wrong are pinned to an exact article title.
  const overrides = JSON.parse(
    await require("node:fs/promises").readFile(`${__dirname}/overrides.json`, "utf8")
  );
  const pinned = names.filter((n) => overrides[n]);
  let resolved = await lookup(names.filter((n) => !overrides[n]));
  if (pinned.length) {
    const byTitle = await lookup(pinned.map((n) => overrides[n]));
    for (const n of pinned) {
      const hit = byTitle.get(overrides[n]);
      if (hit) resolved.set(n, { ...hit, via: "override" });
    }
  }

  const retry = names.filter((n) => {
    if (overrides[n]) return false;
    const r = resolved.get(n);
    return !r || r.missing || r.disambiguation || !r.pageimage;
  });
  console.error(`resolving ${retry.length} of ${names.length} by search...`);
  for (const name of retry) {
    const title = await search(name, hints.get(name));
    if (!title) continue;
    const second = await lookup([title]);
    const hit = second.get(title);
    if (hit && hit.pageimage) resolved.set(name, { ...hit, via: "search" });
  }

  const files = [...new Set([...resolved.values()].map((r) => r.pageimage).filter(Boolean))];
  const meta = await licences(files);

  const rows = {};
  for (const [group, list] of Object.entries(groups)) {
    rows[group] = list.map((name) => {
      const r = resolved.get(name);
      const m = r && r.pageimage ? meta.get(normFile(r.pageimage)) : null;
      return {
        name,
        title: r ? r.title : null,
        file: r ? r.pageimage : null,
        free: !!m,
        licence: m ? m.licence : null,
        author: m ? m.author : null,
        thumb: m ? m.thumb : null,
        restrictions: m ? m.restrictions || null : null,
        via: r && r.via ? r.via : null,
      };
    });
  }

  let total = 0;
  let free = 0;
  console.log("");
  for (const [group, list] of Object.entries(rows)) {
    const ok = list.filter((r) => r.free);
    total += list.length;
    free += ok.length;
    const pct = Math.round((ok.length / list.length) * 100);
    console.log(`${group.padEnd(22)} ${String(ok.length).padStart(2)}/${String(list.length).padEnd(2)}  ${String(pct).padStart(3)}%`);
    for (const r of list.filter((x) => !x.free)) {
      console.log(`   missing: ${r.name}${r.title && r.title !== r.name ? ` (${r.title})` : ""}`);
    }
  }
  console.log(`\nTOTAL ${free}/${total} = ${Math.round((free / total) * 100)}% have a free Commons photo\n`);

  if (reportPath) {
    await require("node:fs/promises").writeFile(reportPath, JSON.stringify(rows, null, 2));
    console.log(`report: ${reportPath}`);
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
