// Routes websocket connections to a room's Durable Object and serves the
// photos out of R2. Everything else is a static asset, handled before this
// Worker runs.

export { Room } from "./room.js";

// No I, O, 0 or 1, so a code read aloud is not ambiguous.
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 4;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/room" && request.method === "POST") {
      return json({ code: newCode() });
    }

    const ws = url.pathname.match(/^\/api\/room\/([A-Z0-9]{4})\/ws$/i);
    if (ws) {
      const code = ws[1].toUpperCase();
      const id = env.ROOM.idFromName(code);
      return env.ROOM.get(id).fetch(request);
    }

    const img = url.pathname.match(/^\/img\/([a-z0-9][a-z0-9.-]*\.(?:jpg|png|webp))$/);
    if (img) {
      const key = img[1];
      const cache = caches.default;
      const hit = await cache.match(request);
      if (hit) return hit;

      const object = await env.IMAGES.get(key);
      if (!object) return new Response("not found", { status: 404 });

      const res = new Response(await object.arrayBuffer(), {
        headers: {
          "content-type": object.httpMetadata?.contentType || "image/jpeg",
          "cache-control": "public, max-age=31536000, immutable",
          etag: object.httpEtag,
        },
      });
      ctx.waitUntil(cache.put(request, res.clone()));
      return res;
    }

    return new Response("not found", { status: 404 });
  },
};
