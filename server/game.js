import { randomBytes } from 'node:crypto';
import { Chess } from 'chess.js';

export const TIME_CONTROLS = ['1+0', '1+1', '2+1', '3+0', '3+2', '5+0', '5+3', '10+0', '10+5', '15+10', '30+0'];
const FIRST_MOVE_MS = 30e3, ABANDON_MS = 60e3;

export const parseTc = tc => { const [m, s] = tc.split('+').map(Number); return { base: m * 60e3, inc: s * 1e3 }; };
export function categoryOf(tc) {
  const { base, inc } = parseTc(tc), total = base + 40 * inc;
  return total < 180e3 ? 'bullet' : total < 600e3 ? 'blitz' : 'rapid';
}
export function elo(a, b, score, k) { return Math.round(k * (score - 1 / (1 + 10 ** ((b - a) / 400)))); }

// Sem torre, dama, peão ou duas peças menores, não dá para vencer por tempo.
function canMate(chess, color) {
  const men = chess.board().flat().filter(p => p && p.color === color && p.type !== 'k');
  return men.length > 1 || men.some(p => 'pqr'.includes(p.type));
}

class Game {
  constructor({ white, black, tc, rated }) {
    Object.assign(this, { id: randomBytes(6).toString('base64url'), tc, rated, category: categoryOf(tc) });
    this.players = { w: white, b: black };
    const { base, inc } = parseTc(tc);
    this.inc = inc;
    this.clock = { w: base, b: base };
    this.chess = new Chess();
    this.moves = [];
    this.times = [];
    this.created = this.turnAt = Date.now();
    this.chat = [];
    this.drawOffer = this.rematch = null;
    this.result = this.reason = null;
    this.diff = { w: 0, b: 0 };
    this.watchers = new Set();
    this.gone = {};
  }
  colorOf(uid) { return this.players.w.id === uid ? 'w' : this.players.b.id === uid ? 'b' : null; }
  get running() { return !this.result && this.moves.length >= 2; }
  remaining(now = Date.now()) {
    const c = { ...this.clock };
    if (this.running) { const t = this.chess.turn(); c[t] = Math.max(0, c[t] - (now - this.turnAt)); }
    return c;
  }
}

export class GameHub {
  constructor(db, { onError = console.error } = {}) {
    this.db = db;
    this.onError = onError;
    this.users = new Map();      // uid -> { id, username, bullet, blitz, rapid }
    this.saving = new Set();
    this.sockets = new Map();    // uid -> Set<socket>
    this.games = new Map();      // partidas em andamento e recém-terminadas
    this.playing = new Map();    // uid -> partida em andamento
    this.seeks = new Map();      // uid -> { tc, rating, at }
    this.challenges = new Map(); // id -> desafio por link
    this.pairTimer = setInterval(() => this.pair(), 1000);
    this.pairTimer.unref();
  }
  async close() {
    clearInterval(this.pairTimer);
    for (const g of this.games.values()) { clearTimeout(g.timer); for (const t of Object.values(g.gone)) clearTimeout(t); }
    await Promise.all(this.saving);
  }

  user(id) { return this.users.get(id); }
  rename(id, username) { const u = this.users.get(id); if (u) u.username = username; }
  send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
  sendUser(uid, msg) { for (const ws of this.sockets.get(uid) ?? []) this.send(ws, msg); }
  stats() { return { t: 'stats', online: this.sockets.size, games: this.playing.size / 2, seeks: this.seeks.size }; }

  connect(ws, { id: uid, username, bullet, blitz, rapid }) {
    ws.uid = uid;
    if (!this.users.has(uid)) this.users.set(uid, { id: uid, username, bullet, blitz, rapid });
    if (!this.sockets.has(uid)) this.sockets.set(uid, new Set());
    this.sockets.get(uid).add(ws);
    this.send(ws, this.stats());
    const g = this.playing.get(uid);
    if (g) {
      const c = g.colorOf(uid);
      clearTimeout(g.gone[c]); delete g.gone[c];
      this.broadcast(g);
    }
  }
  disconnect(ws) {
    for (const g of this.games.values()) g.watchers.delete(ws);
    const set = this.sockets.get(ws.uid);
    if (!set) return;
    set.delete(ws);
    if (set.size) return;
    this.sockets.delete(ws.uid);
    this.seeks.delete(ws.uid);
    for (const [id, c] of this.challenges) if (c.uid === ws.uid) this.challenges.delete(id);
    const g = this.playing.get(ws.uid);
    if (g && !g.result) {
      const c = g.colorOf(ws.uid);
      g.gone[c] = setTimeout(() => this.finish(g, c === 'w' ? '0-1' : '1-0', 'abandono'), ABANDON_MS);
      this.broadcast(g);
    }
  }

  handle(ws, m) {
    const uid = ws.uid;
    const fail = text => this.send(ws, { t: 'error', text });
    if (m.t === 'ping') return this.send(ws, { t: 'pong' });
    if (m.t === 'unseek') { this.seeks.delete(uid); return this.sendUser(uid, { t: 'unseek' }); }
    if (m.t === 'uncha') { const c = this.challenges.get(m.id); if (c?.uid === uid) this.challenges.delete(m.id); return; }

    if (['seek', 'challenge', 'accept'].includes(m.t) && this.playing.has(uid)) return fail('Você já está em uma partida.');
    if (m.t === 'seek') {
      if (!TIME_CONTROLS.includes(m.tc)) return fail('Ritmo inválido.');
      this.seeks.set(uid, { uid, tc: m.tc, rating: this.user(uid)[categoryOf(m.tc)], at: Date.now() });
      this.sendUser(uid, { t: 'seeking', tc: m.tc });
      return this.pair();
    }
    if (m.t === 'challenge') {
      if (!TIME_CONTROLS.includes(m.tc)) return fail('Ritmo inválido.');
      for (const [id, c] of this.challenges) if (c.uid === uid) this.challenges.delete(id);
      const id = randomBytes(6).toString('base64url');
      this.challenges.set(id, { uid, tc: m.tc, color: ['w', 'b'].includes(m.color) ? m.color : null });
      return this.send(ws, { t: 'challenge', id, tc: m.tc });
    }
    if (m.t === 'peek') {
      const c = this.challenges.get(m.id);
      return this.send(ws, { t: 'peek', id: m.id, from: c ? this.user(c.uid).username : null, tc: c?.tc, own: c?.uid === uid });
    }
    if (m.t === 'accept') {
      const c = this.challenges.get(m.id);
      if (!c) return fail('Esse desafio não existe mais.');
      if (c.uid === uid) return fail('Envie o link para outra pessoa: você não pode jogar contra si mesmo.');
      if (this.playing.has(c.uid)) return fail('Seu adversário já está em outra partida.');
      this.challenges.delete(m.id);
      const color = c.color ?? (Math.random() < 0.5 ? 'w' : 'b');
      return this.start(color === 'w' ? c.uid : uid, color === 'w' ? uid : c.uid, c.tc, false);
    }

    const g = this.games.get(m.id);
    if (m.t === 'join') {
      if (!g) return this.send(ws, { t: 'nogame', id: m.id });
      if (!g.colorOf(uid)) g.watchers.add(ws);
      return this.send(ws, this.view(g, uid));
    }
    if (!g) return fail('Partida não encontrada.');
    const color = g.colorOf(uid);
    if (!color) return fail('Você está só assistindo.');

    if (m.t === 'chat') {
      const text = String(m.text ?? '').trim().slice(0, 200), now = Date.now();
      if (!text || now - (ws.lastChat ?? 0) < 700) return;
      ws.lastChat = now;
      g.chat.push({ from: g.players[color].username, text });
      if (g.chat.length > 100) g.chat.shift();
      return this.broadcast(g);
    }
    if (m.t === 'rematch') {
      if (!g.result || this.playing.get(uid) === g) return;
      const other = g.players[color === 'w' ? 'b' : 'w'].id;
      if (g.rematch && g.rematch !== color) {
        if (this.playing.has(uid) || this.playing.has(other)) return fail('Seu adversário já está em outra partida.');
        g.rematch = null;
        return this.start(g.players.b.id, g.players.w.id, g.tc, g.rated);
      }
      if (!this.sockets.has(other)) return fail('Seu adversário saiu.');
      g.rematch = color;
      return this.broadcast(g);
    }
    if (g.result) return;
    if (m.t === 'move') return this.move(g, color, m, ws);
    if (m.t === 'resign') return this.finish(g, color === 'w' ? '0-1' : '1-0', 'desistência');
    if (m.t === 'abort' && g.moves.length < 2) return this.finish(g, '*', 'cancelada');
    if (m.t === 'draw') {
      if (g.drawOffer && g.drawOffer !== color) return this.finish(g, '1/2-1/2', 'acordo');
      if (g.lastOffer?.[color] !== undefined && g.moves.length - g.lastOffer[color] < 6) return fail('Espere alguns lances para oferecer empate de novo.');
      g.lastOffer = { ...g.lastOffer, [color]: g.moves.length };
      g.drawOffer = color;
      return this.broadcast(g);
    }
    if (m.t === 'nodraw' && g.drawOffer && g.drawOffer !== color) { g.drawOffer = null; return this.broadcast(g); }
  }

  move(g, color, m, ws) {
    const resync = () => this.send(ws, this.view(g, ws.uid));
    if (g.chess.turn() !== color || m.ply !== g.moves.length || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m.uci)) return resync();
    const now = Date.now();
    if (g.running) {
      const left = g.clock[color] - (now - g.turnAt);
      if (left <= 0) return this.flag(g);
      g.clock[color] = left + g.inc;
    }
    try { g.chess.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] }); }
    catch { if (g.running) g.clock[color] -= g.inc - (now - g.turnAt); return resync(); }
    g.moves.push(m.uci);
    g.times.push(g.clock[color]);
    g.turnAt = now;
    if (g.drawOffer && g.drawOffer !== color) g.drawOffer = null;
    const c = g.chess;
    if (c.isCheckmate()) return this.finish(g, color === 'w' ? '1-0' : '0-1', 'xeque-mate');
    if (c.isStalemate()) return this.finish(g, '1/2-1/2', 'afogamento');
    if (c.isInsufficientMaterial()) return this.finish(g, '1/2-1/2', 'material insuficiente');
    if (c.isThreefoldRepetition()) return this.finish(g, '1/2-1/2', 'repetição');
    if (c.isDrawByFiftyMoves()) return this.finish(g, '1/2-1/2', 'regra dos 50 lances');
    this.arm(g);
    this.broadcast(g);
  }

  arm(g) {
    clearTimeout(g.timer);
    const ms = g.running ? g.remaining()[g.chess.turn()] : FIRST_MOVE_MS;
    g.timer = setTimeout(() => (g.running ? this.flag(g) : this.finish(g, '*', 'cancelada')), ms + 5);
  }
  flag(g) {
    const loser = g.chess.turn(), winner = loser === 'w' ? 'b' : 'w';
    g.clock[loser] = 0;
    if (!canMate(g.chess, winner)) return this.finish(g, '1/2-1/2', 'tempo x material insuficiente');
    this.finish(g, winner === 'w' ? '1-0' : '0-1', 'tempo');
  }

  start(whiteId, blackId, tc, rated) {
    const cat = categoryOf(tc);
    const player = id => { const u = this.user(id); return { id, username: u.username, rating: u[cat] }; };
    const g = new Game({ white: player(whiteId), black: player(blackId), tc, rated });
    this.games.set(g.id, g);
    for (const id of [whiteId, blackId]) {
      this.playing.set(id, g);
      this.seeks.delete(id);
      for (const [cid, c] of this.challenges) if (c.uid === id) this.challenges.delete(cid);
      this.sendUser(id, { t: 'start', id: g.id });
    }
    this.arm(g);
    this.broadcast(g);
    return g;
  }

  pair() {
    const now = Date.now(), list = [...this.seeks.values()].sort((a, b) => a.at - b.at);
    for (const a of list) {
      if (!this.seeks.has(a.uid)) continue;
      const range = s => 100 + (now - s.at) / 1000 * 25; // a faixa de rating cresce com a espera
      const b = list.filter(s => s.uid !== a.uid && s.tc === a.tc && this.seeks.has(s.uid))
        .filter(s => Math.abs(s.rating - a.rating) <= Math.max(range(a), range(s)))
        .sort((x, y) => Math.abs(x.rating - a.rating) - Math.abs(y.rating - a.rating))[0];
      if (b) { const [w, k] = Math.random() < 0.5 ? [a, b] : [b, a]; this.start(w.uid, k.uid, a.tc, true); }
    }
  }

  async finish(g, result, reason) {
    if (g.result) return;
    g.clock = g.remaining();
    g.result = result; g.reason = reason; g.drawOffer = null;
    clearTimeout(g.timer);
    for (const c of 'wb') clearTimeout(g.gone[c]);
    if (result !== '*') {
      const job = this.save(g).catch(this.onError);
      this.saving.add(job);
      await job;
      this.saving.delete(job);
    }
    for (const c of 'wb') this.playing.delete(g.players[c].id); // só depois de salvar: a próxima partida já usa o rating novo
    this.broadcast(g);
    setTimeout(() => this.games.delete(g.id), 10 * 60e3).unref();
  }
  async save(g) {
    const { w, b } = g.players, cat = g.category; // cat vem de categoryOf, nunca do usuário
    const work = async db => {
      const diff = { w: 0, b: 0 };
      if (g.rated && g.moves.length >= 2) {
        const k = async id => ((await db.one('SELECT COUNT(*) n FROM games WHERE rated AND category = $1 AND (white = $2 OR black = $2)', cat, id)).n < 30 ? 32 : 16);
        const s = g.result === '1-0' ? 1 : g.result === '0-1' ? 0 : 0.5;
        diff.w = elo(w.rating, b.rating, s, await k(w.id));
        diff.b = elo(b.rating, w.rating, 1 - s, await k(b.id));
      }
      const saved = await db.one(`INSERT INTO games VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (id) DO NOTHING RETURNING id`,
        g.id, w.id, b.id, g.tc, cat, g.rated, g.moves.join(' '), g.result, g.reason, w.rating, b.rating, diff.w, diff.b, g.created);
      if (saved) for (const [p, d] of [[w, diff.w], [b, diff.b]]) if (d) await db.all(`UPDATE users SET ${cat} = GREATEST(100, ${cat} + $1) WHERE id = $2`, d, p.id);
      return diff;
    };
    // O banco grátis pode estar dormindo ou a rede falhar: tenta de novo. O id evita salvar duas vezes.
    for (let i = 0; ; i++) {
      try { g.diff = await this.db.tx(work); break; } catch (e) { if (i >= 3) throw e; await new Promise(r => setTimeout(r, 500 * 2 ** i)); }
    }
    for (const c of 'wb') { const u = this.users.get(g.players[c].id); if (u) u[cat] = Math.max(100, u[cat] + g.diff[c]); }
  }

  view(g, uid) {
    const on = c => this.sockets.has(g.players[c].id);
    return {
      t: 'game', id: g.id, you: g.colorOf(uid), white: g.players.w, black: g.players.b, tc: g.tc, rated: g.rated, category: g.category,
      moves: g.moves, clock: g.remaining(), running: g.running, result: g.result, reason: g.reason, diff: g.diff,
      drawOffer: g.drawOffer, rematch: g.rematch, chat: g.colorOf(uid) ? g.chat : [], online: { w: on('w'), b: on('b') }, created: g.created,
    };
  }
  broadcast(g) {
    for (const c of 'wb') this.sendUser(g.players[c].id, this.view(g, g.players[c].id));
    for (const ws of g.watchers) this.send(ws, this.view(g, ws.uid));
  }
}
