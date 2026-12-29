import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';
import { createMailer } from '../server/mail.js';
import { categoryOf, elo } from '../server/game.js';

const mails = [];
const tokens = {};
// Sem TEST_DATABASE_URL, usa o Postgres embutido, só na memória.
const db = await openDb({ url: process.env.TEST_DATABASE_URL });
const srv = await createApp({ GOOGLE_CLIENT_ID: 'x' }, {
  db,
  mail: async (to, _s, text) => mails.push({ to, code: /\d{6}/.exec(text)[0] }),
  verifyGoogle: async c => { if (!tokens[c]) throw new Error('inválido'); return tokens[c]; },
});
srv.server.listen(0);
await once(srv.server, 'listening');
const base = `http://localhost:${srv.server.address().port}`;
test.after(() => srv.close());

async function post(path, body, { cookie, origin = base } = {}) {
  const r = await fetch(`${base}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin && { origin }), ...(cookie && { cookie }) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0], raw: r.headers.get('set-cookie') };
}
const lastCode = to => mails.findLast(m => m.to === to).code;
async function account(username) {
  const email = `${username}@ex.com`, password = 'senha-boa-1';
  assert.equal((await post('register', { username, email, password })).status, 200);
  return (await post('verify', { email, password, code: lastCode(email) })).cookie;
}
class Client {
  constructor(cookie) { this.log = []; this.wait = []; this.ws = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { cookie, origin: base } }); this.ws.on('message', d => { this.log.push(JSON.parse(d)); this.wait = this.wait.filter(f => !f()); }); }
  send(m) { this.ws.send(JSON.stringify(m)); }
  next(ok) { return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error(`tempo esgotado; última: ${JSON.stringify(this.log.at(-1))}`)), 4000); const f = () => { const i = this.log.findIndex(ok); if (i < 0) return false; clearTimeout(t); res(this.log.splice(0, i + 1).at(-1)); return true; }; if (!f()) this.wait.push(f); }); }
}
async function playMoves(id, w, b, ucis) { for (const [i, uci] of ucis.entries()) { (i % 2 ? b : w).send({ t: 'move', id, uci, ply: i }); await Promise.all([w, b].map(c => c.next(m => m.t === 'game' && m.moves.length === i + 1))); } }

test('ritmos e Elo', () => {
  assert.equal(categoryOf('2+1'), 'bullet'); assert.equal(categoryOf('5+3'), 'blitz'); assert.equal(categoryOf('10+0'), 'rapid');
  assert.equal(elo(1200, 1200, 1, 32), 16); assert.equal(elo(1200, 1200, 0.5, 32), 0);
});

test('cadastro por e-mail exige código e senha certos', async () => {
  const email = 'ana@ex.com', password = 'senha-boa-1';
  assert.equal((await post('register', { username: 'ana', email, password: 'curta' })).status, 400);
  assert.equal((await post('register', { username: 'ana', email, password })).status, 200);
  assert.equal((await post('login', { login: 'ana', password })).status, 403);
  const code = lastCode(email);
  assert.equal((await post('verify', { email, password: 'outra-senha', code })).status, 400);
  assert.equal((await post('verify', { email, password, code: code === '000000' ? '000001' : '000000' })).status, 400);
  const ok = await post('verify', { email, password, code });
  assert.equal(ok.status, 200); assert.match(ok.raw, /HttpOnly/); assert.equal(ok.body.user.pass, undefined);
  assert.equal((await post('login', { login: 'ANA', password: 'errada-123' })).status, 401);
  assert.equal((await post('login', { login: 'ANA', password })).status, 200);
  assert.equal((await post('register', { username: 'outra', email, password })).status, 409);
});

test('código trava depois de 5 erros', async () => {
  await post('register', { username: 'trava', email: 'trava@ex.com', password: 'senha-boa-1' });
  const code = lastCode('trava@ex.com'), bad = code === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) await post('verify', { email: 'trava@ex.com', password: 'senha-boa-1', code: bad });
  assert.equal((await post('verify', { email: 'trava@ex.com', password: 'senha-boa-1', code })).status, 400);
});

test('redefinir senha derruba sessões antigas', async () => {
  const cookie = await account('rita');
  const before = mails.length;
  await post('forgot', { email: 'rita@ex.com' });
  while (mails.length === before) await new Promise(r => setTimeout(r, 5)); // o código sai depois da resposta
  assert.equal((await post('reset', { email: 'rita@ex.com', password: 'nova-senha-9', code: lastCode('rita@ex.com') })).status, 200);
  const me = await (await fetch(`${base}/api/me`, { headers: { cookie } })).json();
  assert.equal(me.user, null);
  assert.equal((await post('login', { login: 'rita', password: 'nova-senha-9' })).status, 200);
});

test('Google cria conta e não herda senha de cadastro não confirmado', async () => {
  tokens.ze = { sub: '1', email: 'ze@gmail.com', email_verified: true, given_name: 'Zé' };
  await post('register', { username: 'invasor', email: 'ze@gmail.com', password: 'senha-do-invasor' });
  assert.equal((await post('google', { credential: 'falso' })).status, 401);
  assert.equal((await post('google', { credential: 'ze' })).status, 200);
  assert.equal((await post('login', { login: 'ze@gmail.com', password: 'senha-do-invasor' })).status, 401);
  tokens.lu = { sub: '2', email: 'lu@gmail.com', email_verified: true, given_name: 'Lu' };
  assert.match((await post('google', { credential: 'lu' })).body.user.username, /^[A-Za-z0-9_]{3,20}$/);
});

test('pedidos de outro site são recusados', async () => {
  assert.equal((await post('login', {}, { origin: 'https://mau.example' })).status, 403);
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { origin: base } });
  const [e] = await once(ws, 'error'); assert.match(e.message, /401/);
});

test('partida online: pareamento, mate, rating, histórico e revanche', async () => {
  const cookies = [await account('bia'), await account('leo')], cs = cookies.map(c => new Client(c));
  await Promise.all(cs.map(c => c.next(m => m.t === 'stats')));
  cs.forEach(c => c.send({ t: 'seek', tc: '3+2' }));
  const g = await cs[0].next(m => m.t === 'game'); await cs[1].next(m => m.t === 'game');
  const [w, b] = g.you === 'w' ? cs : [cs[1], cs[0]];
  b.send({ t: 'move', id: g.id, uci: 'e7e5', ply: 0 }); // fora da vez
  assert.equal((await b.next(m => m.t === 'game')).moves.length, 0);
  w.send({ t: 'move', id: g.id, uci: 'e2e5', ply: 0 }); // ilegal
  assert.equal((await w.next(m => m.t === 'game')).moves.length, 0);
  await playMoves(g.id, w, b, ['f2f3', 'e7e5', 'g2g4']);
  b.send({ t: 'move', id: g.id, uci: 'd8h4', ply: 3 });
  const end = await b.next(m => m.t === 'game' && m.result); await w.next(m => m.t === 'game' && m.result);
  assert.deepEqual([end.result, end.reason, end.diff], ['0-1', 'xeque-mate', { w: -16, b: 16 }]);
  const saved = await (await fetch(`${base}/api/games/${g.id}`)).json();
  assert.equal(saved.moves, 'f2f3 e7e5 g2g4 d8h4'); assert.equal(saved.email, undefined);
  const prof = await (await fetch(`${base}/api/users/${end.black.username}`)).json();
  assert.equal(prof.user.blitz, 1216); assert.equal(prof.stats.wins, 1); assert.equal(prof.user.email, undefined);
  const lb = await (await fetch(`${base}/api/leaderboard?c=blitz`)).json(); assert.equal(lb[0].username, end.black.username);
  w.send({ t: 'rematch', id: g.id }); await b.next(m => m.t === 'game' && m.rematch);
  b.send({ t: 'rematch', id: g.id });
  const re = await w.next(m => m.t === 'game' && m.id !== g.id); assert.equal(re.you, 'b');
  // o relógio zera e o tempo decide
  const [nw, nb] = [b, w];
  await nw.next(m => m.t === 'game' && m.id === re.id);
  await playMoves(re.id, nw, nb, ['e2e4', 'e7e5']);
  const live = srv.hub.games.get(re.id); live.clock.w = 80; srv.hub.arm(live);
  const flag = await nb.next(m => m.t === 'game' && m.result); assert.deepEqual([flag.result, flag.reason], ['0-1', 'tempo']);
  cs.forEach(c => c.ws.close());
});

test('desafio por link é amistoso e o empate precisa de acordo', async () => {
  const [a, b] = [await account('davi'), await account('nina')].map(c => new Client(c));
  await Promise.all([a, b].map(c => c.next(m => m.t === 'stats')));
  a.send({ t: 'challenge', tc: '10+0', color: 'w' });
  const { id } = await a.next(m => m.t === 'challenge');
  a.send({ t: 'accept', id }); assert.match((await a.next(m => m.t === 'error')).text, /si mesmo/);
  b.send({ t: 'peek', id }); assert.equal((await b.next(m => m.t === 'peek')).from, 'davi');
  b.send({ t: 'accept', id });
  const g = await a.next(m => m.t === 'game'); await b.next(m => m.t === 'game');
  assert.equal(g.rated, false); assert.equal(g.you, 'w');
  await playMoves(g.id, a, b, ['d2d4', 'd7d5']);
  a.send({ t: 'draw', id: g.id }); await b.next(m => m.t === 'game' && m.drawOffer === 'w');
  b.send({ t: 'draw', id: g.id });
  const end = await a.next(m => m.t === 'game' && m.result);
  assert.deepEqual([end.result, end.reason, end.diff], ['1/2-1/2', 'acordo', { w: 0, b: 0 }]);
  a.ws.close(); b.ws.close();
});

test('na internet sem envio de e-mail, só o Google fica ligado', async () => {
  const s = await createApp({ RENDER: 'true', DATABASE_URL: 'x', RENDER_EXTERNAL_URL: 'https://xeque.example' }, { db: { ...db, close() {} } });
  s.server.listen(0); await once(s.server, 'listening');
  const url = `http://localhost:${s.server.address().port}/api`;
  assert.equal((await (await fetch(`${url}/me`)).json()).email, false);
  const r = await fetch(`${url}/register`, { method: 'POST', headers: { origin: 'https://xeque.example', 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 503);
  await s.close();
  await assert.rejects(createApp({ RENDER: 'true' }), /DATABASE_URL/);
});

test('envio pela API do Brevo', async () => {
  let sent;
  const mail = createMailer({ BREVO_API_KEY: 'k', MAIL_FROM: 'eu@ex.com' }, async (url, o) => { sent = { url, ...o }; return new Response('{}', { status: 201 }); });
  await mail('ana@ex.com', 'Oi', 'texto');
  assert.equal(sent.headers['api-key'], 'k'); assert.equal(JSON.parse(sent.body).to[0].email, 'ana@ex.com');
  await assert.rejects(createMailer({ BREVO_API_KEY: 'k' }, async () => new Response('não', { status: 401 }))('a', 'b', 'c'), /401/);
});
