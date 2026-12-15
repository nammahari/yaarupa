// One Durable Object per room. Holds who is in it, who has been given which
// name, and the scores. WebSockets are hibernated, so nothing is kept in memory
// between messages: state is read from storage on every handler.

const DECK = "tamil-nadu";
const MIN_PLAYERS = 2;

const blank = () => ({
  phase: "lobby",
  round: 0,
  players: [],
  hostId: null,
  memoriseSeconds: 30,
  endsAt: null,
  assignments: {},
  used: [],
});

export class Room {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async load() {
    return (await this.ctx.storage.get("game")) || blank();
  }

  async save(game) {
    await this.ctx.storage.put("game", game);
  }

  // The deck and photo index are static assets, read once and cached on the
  // instance. They are immutable between deploys, so this is safe.
  async pool() {
    if (this.cached) return this.cached;
    const origin = "https://assets.invalid";
    const [deckRes, imgRes] = await Promise.all([
      this.env.ASSETS.fetch(`${origin}/decks/${DECK}.json`),
      this.env.ASSETS.fetch(`${origin}/images/index.json`),
    ]);
    const deck = await deckRes.json();
    const images = await imgRes.json();

    const out = [];
    for (const [category, names] of Object.entries(deck.categories)) {
      for (const name of names) {
        const image = images[name];
        if (image) out.push({ name, category, image: image.file });
      }
    }
    this.cached = out;
    return out;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (!url.pathname.endsWith("/ws")) return new Response("not found", { status: 404 });
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected a websocket", { status: 426 });
    }

    const id = url.searchParams.get("id");
    const name = (url.searchParams.get("name") || "").trim().slice(0, 20);
    if (!id || !name) return new Response("id and name are required", { status: 400 });

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id });

    const game = await this.load();
    const existing = game.players.find((p) => p.id === id);
    if (existing) {
      existing.name = name;
      existing.connected = true;
    } else if (game.phase === "lobby") {
      game.players.push({ id, name, score: 0, connected: true, guessed: false });
      if (!game.hostId) game.hostId = id;
    } else {
      // Joining mid-round would mean no card and nothing to guess.
      server.close(4001, "game already started");
      return new Response(null, { status: 101, webSocket: client });
    }
    await this.save(game);
    this.broadcast(game);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const { id } = ws.deserializeAttachment() || {};
    const game = await this.load();
    if (!id || !game.players.some((p) => p.id === id)) return;

    // Everything that changes the game is the moderator's to do.
    const isHost = id === game.hostId;

    if (msg.type === "settings" && isHost && game.phase === "lobby") {
      const s = Number(msg.memoriseSeconds);
      if (s >= 10 && s <= 120) game.memoriseSeconds = Math.round(s);
    } else if (msg.type === "start" && isHost && game.phase !== "memorise") {
      if (game.players.filter((p) => p.connected).length < MIN_PLAYERS) return;
      await this.deal(game);
    } else if (msg.type === "reveal" && isHost && game.phase === "memorise") {
      game.phase = "play";
      game.endsAt = null;
    } else if (msg.type === "guessed" && isHost && game.phase === "play") {
      const p = game.players.find((x) => x.id === msg.id);
      if (p && !p.guessed) {
        p.guessed = true;
        p.score++;
      }
    } else if (msg.type === "next" && isHost && game.phase === "play") {
      await this.deal(game);
    } else {
      return;
    }

    await this.save(game);
    this.broadcast(game);
  }

  async deal(game) {
    const pool = await this.pool();
    const playing = game.players.filter((p) => p.connected);

    // Do not repeat a name until the deck runs out.
    let fresh = pool.filter((c) => !game.used.includes(c.name));
    if (fresh.length < playing.length) {
      game.used = [];
      fresh = pool;
    }

    const picked = [];
    const taken = new Set();
    while (picked.length < playing.length) {
      const c = fresh[Math.floor(Math.random() * fresh.length)];
      if (taken.has(c.name)) continue;
      taken.add(c.name);
      picked.push(c);
    }

    game.assignments = {};
    playing.forEach((p, i) => {
      game.assignments[p.id] = picked[i];
      p.guessed = false;
    });
    game.used.push(...picked.map((c) => c.name));
    game.round++;
    game.phase = "memorise";
    game.endsAt = Date.now() + game.memoriseSeconds * 1000;

    // Ends the memorise phase even if every phone is asleep.
    await this.ctx.storage.setAlarm(game.endsAt);
  }

  async alarm() {
    const game = await this.load();
    if (game.phase === "memorise") {
      game.phase = "play";
      game.endsAt = null;
      await this.save(game);
      this.broadcast(game);
    }
  }

  async webSocketClose(ws) {
    const { id } = ws.deserializeAttachment() || {};
    const game = await this.load();
    const p = game.players.find((x) => x.id === id);
    if (!p) return;
    p.connected = false;
    if (game.phase === "lobby") game.players = game.players.filter((x) => x.id !== id);
    if (game.hostId === id) {
      const next = game.players.find((x) => x.connected);
      game.hostId = next ? next.id : null;
    }
    await this.save(game);
    this.broadcast(game);
  }

  // Each socket gets its own payload: a player is never sent their own card.
  broadcast(game) {
    for (const ws of this.ctx.getWebSockets()) {
      const { id } = ws.deserializeAttachment() || {};
      if (!id) continue;
      const me = game.players.find((p) => p.id === id);
      try {
        ws.send(
          JSON.stringify({
            type: "state",
            you: id,
            host: game.hostId,
            phase: game.phase,
            round: game.round,
            memoriseSeconds: game.memoriseSeconds,
            endsAt: game.endsAt,
            players: game.players.map((p) => ({
              id: p.id,
              name: p.name,
              score: p.score,
              connected: p.connected,
              guessed: p.guessed,
            })),
            cards:
              game.phase === "lobby"
                ? []
                : game.players
                    .filter((p) => p.id !== id && game.assignments[p.id])
                    .map((p) => ({
                      player: p.name,
                      playerId: p.id,
                      ...game.assignments[p.id],
                    })),
            // Revealed only once they have worked it out.
            mine: me && me.guessed ? game.assignments[id] || null : null,
          })
        );
      } catch {
        // A dead socket is cleaned up by webSocketClose.
      }
    }
  }
}
