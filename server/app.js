import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { openDb } from './db.js';
import { createMailer } from './mail.js';
import { createAuth, publicUser, HttpError } from './auth.js';
import { GameHub } from './game.js';

const path = p => fileURLToPath(new URL(`../${p}`, import.meta.url));

export async function createApp(env, overrides = {}) {
  const publicUrl = env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || ''; // o Render informa o endereço sozinho
  const secure = publicUrl.startsWith('https://');
  const allowedOrigin = publicUrl ? new URL(publicUrl).host : null;
  if (env.RENDER && !env.DATABASE_URL) throw new Error('Falta DATABASE_URL: sem um banco externo, as contas somem quando o servidor dorme.');
  const db = overrides.db ?? await openDb({ url: env.DATABASE_URL, file: env.DB_DIR || path('data/pg') });
  const mail = overrides.mail ?? createMailer(env);
  const hub = new GameHub(db);
  // Na internet, sem envio de e-mail configurado, o código ficaria só no log: desliga o cadastro por e-mail.
  const emailOff = secure && !overrides.mail && !env.BREVO_API_KEY && !env.SMTP_HOST;
  const auth = createAuth({ db, mail, emailOff, onRename: (id, name) => hub.rename(id, name), googleClientId: env.GOOGLE_CLIENT_ID, secure, verifyGoogle: overrides.verifyGoogle });
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY || env.RENDER) app.set('trust proxy', Number(env.TRUST_PROXY || 1));
  // No Render todo pedido passa pela Cloudflare, que informa aqui o IP verdadeiro.
  if (env.RENDER) app.use((req, res, next) => { const ip = req.headers['cf-connecting-ip']; if (ip) Object.defineProperty(req, 'ip', { value: ip }); next(); });

  // Aceita só pedidos vindos do próprio site (defesa contra CSRF, inclusive no WebSocket).
  const sameOrigin = req => {
    if (!req.headers.origin) return false;
    try { return new URL(req.headers.origin).host === (allowedOrigin ?? req.headers.host); } catch { return false; }
  };

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': [
        "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client",
        "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
        "font-src 'self'", "img-src 'self' data:", "worker-src 'self' blob:",
        "connect-src 'self' ws: wss: https://accounts.google.com/gsi/", 'frame-src https://accounts.google.com/gsi/',
        "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'"].join('; '),
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
      ...(secure && { 'Strict-Transport-Security': 'max-age=31536000' }),
    });
    next();
  });

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method !== 'GET' && !sameOrigin(req)) return res.status(403).json({ error: 'Origem não permitida.' });
    next();
  }, express.json({ limit: '20kb' }), (req, res, next) => { req.body ??= {}; next(); });
  app.use('/api', auth.router);

  app.get('/api/leaderboard', async (req, res) => {
    const c = ['bullet', 'blitz', 'rapid'].includes(req.query.c) ? req.query.c : 'blitz';
    res.json(await db.all(`SELECT u.username, u.${c} rating, COUNT(g.id) games FROM users u
      JOIN games g ON (g.white = u.id OR g.black = u.id) AND g.category = $1 AND g.rated
      WHERE u.verified GROUP BY u.id ORDER BY rating DESC LIMIT 50`, c));
  });
  const GAME = `SELECT g.*, w.username white_name, b.username black_name FROM games g
    JOIN users w ON w.id = g.white JOIN users b ON b.id = g.black`;
  app.get('/api/users/:name', async (req, res) => {
    const u = await db.one('SELECT * FROM users WHERE lower(username) = lower($1) AND verified', req.params.name);
    if (!u) throw new HttpError(404, 'Jogador não encontrado.');
    const s = await db.one(`SELECT COUNT(*) n,
      COUNT(*) FILTER (WHERE (white = $1 AND result = '1-0') OR (black = $1 AND result = '0-1')) w,
      COUNT(*) FILTER (WHERE result = '1/2-1/2') d FROM games WHERE white = $1 OR black = $1`, u.id);
    res.json({
      user: publicUser(u), stats: { games: s.n, wins: s.w, draws: s.d, losses: s.n - s.w - s.d },
      games: await db.all(`${GAME} WHERE g.white = $1 OR g.black = $1 ORDER BY g.created DESC LIMIT 50`, u.id),
    });
  });
  app.get('/api/games/:id', async (req, res) => {
    const g = await db.one(`${GAME} WHERE g.id = $1`, req.params.id);
    if (!g) throw new HttpError(404, 'Partida não encontrada.');
    res.json(g);
  });
  app.use('/api', () => { throw new HttpError(404, 'Não encontrado.'); });

  const day = { maxAge: '1d' };
  app.get('/vendor/chess.js', (req, res) => res.sendFile(path('node_modules/chess.js/dist/esm/chess.js'), day));
  for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm', 'stockfish-19-single.js', 'stockfish-19-single.wasm'])
    app.get(`/vendor/${f}`, (req, res) => res.sendFile(path(`node_modules/stockfish/bin/${f}`), day));
  app.use(express.static(path('public')));

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.code === '23505') err = new HttpError(409, 'Esse nome ou e-mail acabou de ser usado. Tente de novo.');
    const status = err.status ?? 500;
    if (status >= 500 && !(err instanceof HttpError)) console.error(err);
    res.status(status).json({ error: err instanceof HttpError ? err.message : status < 500 ? 'Pedido inválido.' : 'Erro no servidor. Tente de novo.', ...err.extra });
  });

  const server = createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {});
    let user;
    try { user = req.url === '/ws' && sameOrigin(req) && await auth.userFromReq(req); } catch (e) { console.error(e); }
    if (!user) return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    wss.handleUpgrade(req, socket, head, ws => {
      let budget = 40;
      const refill = setInterval(() => { budget = 40; }, 5000);
      ws.alive = true;
      ws.on('pong', () => { ws.alive = true; });
      ws.on('error', () => {});
      ws.on('close', () => { clearInterval(refill); hub.disconnect(ws); });
      ws.on('message', data => {
        if (--budget < 0) return ws.close(1008, 'Mensagens demais');
        let m;
        try { m = JSON.parse(data); } catch { return; }
        if (m && typeof m === 'object') try { hub.handle(ws, m); } catch (e) { console.error(e); }
      });
      hub.connect(ws, user);
    });
  });
  const beat = setInterval(() => {
    const stats = JSON.stringify(hub.stats());
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false; ws.ping(); ws.send(stats);
    }
  }, 15e3);
  const close = async () => {
    clearInterval(beat);
    for (const ws of wss.clients) ws.terminate();
    await new Promise(done => { server.close(done); server.closeAllConnections(); });
    await hub.close();
    await db.close();
  };
  return { server, hub, db, close };
}
