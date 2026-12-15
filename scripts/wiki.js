// Shared Wikimedia API helpers. Wikimedia throttles anonymous clients hard,
// so every call is paced and retries on 429.

const UA = "yaarupa-deck-tool/0.1 (image licence check)";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

// Image files come from upload.wikimedia.org rather than the API, and are
// throttled just as hard — much harder from shared CI addresses than from a
// laptop, so these retries are what make the workflow survive.
async function fetchRetry(url, attempts = 6) {
  let last;
  for (let i = 0; i < attempts; i++) {
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (res.ok) return res;
    last = res.status;
    if (last !== 429 && last < 500) break;
    const wait = Number(res.headers.get("retry-after")) * 1000 || 2000 * 2 ** i;
    await sleep(Math.min(wait, 60000));
  }
  throw new Error(`${last} ${url}`);
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// Wikipedia reports filenames with underscores, Commons with spaces.
const normFile = (s) => s.replace(/_/g, " ");

const slug = (name) =>
  name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

module.exports = { UA, sleep, api, fetchRetry, chunk, normFile, slug };
