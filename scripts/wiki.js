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

module.exports = { UA, sleep, api, chunk, normFile, slug };
