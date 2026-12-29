import { randomBytes, randomInt, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import express from 'express';
import { OAuth2Client } from 'google-auth-library';

const kdf = promisify(scrypt);
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const DAY = 86400e3, SESSION_MS = 30 * DAY, CODE_MS = 15 * 60e3;
const COOKIE = 'xeque_sid';
const sha = s => createHash('sha256').update(s).digest('hex');

async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await kdf(password, salt, 32, SCRYPT)).toString('hex')}`;
}
const DUMMY = await hashPassword(randomBytes(12).toString('hex'));
async function checkPassword(password, stored) {
  const [salt, hash] = (stored || DUMMY).split(':').map(h => Buffer.from(h, 'hex'));
  return timingSafeEqual(await kdf(password, salt, 32, SCRYPT), hash) && !!stored;
}

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

export function createLimiter() {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.until < now) hits.delete(k); }, 60e3).unref();
  return (key, max, ms) => {
    const now = Date.now();
    let h = hits.get(key);
    if (!h || h.until < now) hits.set(key, h = { n: 0, until: now + ms });
    if (++h.n > max) throw new HttpError(429, 'Muitas tentativas. Espere alguns minutos e tente de novo.');
  };
}

export const publicUser = u => ({ id: u.id, username: u.username, bullet: u.bullet, blitz: u.blitz, rapid: u.rapid, created: u.created });

export function createAuth({ db, mail, googleClientId, secure, verifyGoogle, emailOff = false, onRename = () => {} }) {
  const limit = createLimiter();
  const router = express.Router();
  const google = new OAuth2Client();
  verifyGoogle ??= async credential =>
    (await google.verifyIdToken({ idToken: credential, audience: googleClientId })).getPayload();

  const q = {
    byEmail: e => db.one('SELECT * FROM users WHERE lower(email) = lower($1)', e),
    byName: n => db.one('SELECT * FROM users WHERE lower(username) = lower($1)', n),
    bySub: s => db.one('SELECT * FROM users WHERE google_sub = $1', s),
  };

  function readToken(req) {
    for (const part of (req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=');
      if (part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
    }
  }
  const userFromReq = async req => {
    const t = readToken(req);
    return t ? db.one('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = $1 AND s.expires > $2', sha(t), Date.now()) : undefined;
  };
  const cookieOpts = { httpOnly: true, sameSite: 'lax', secure, path: '/' };

  async function signIn(res, user) {
    const token = randomBytes(32).toString('base64url');
    await db.all('DELETE FROM sessions WHERE expires < $1', Date.now());
    await db.all('INSERT INTO sessions VALUES ($1, $2, $3)', sha(token), user.id, Date.now() + SESSION_MS);
    res.cookie(COOKIE, token, { ...cookieOpts, maxAge: SESSION_MS });
    res.json({ user: me(user) });
  }
  const me = u => ({ ...publicUser(u), email: u.email });

  async function sendCode(user, kind) {
    limit(`mail:${user.id}`, 6, 3600e3);
    const code = String(randomInt(1e6)).padStart(6, '0');
    await db.all(`INSERT INTO codes VALUES ($1, $2, $3, $4, 0)
      ON CONFLICT (user_id, kind) DO UPDATE SET hash = EXCLUDED.hash, expires = EXCLUDED.expires, tries = 0`, user.id, kind, sha(`${user.id}:${code}`), Date.now() + CODE_MS);
    const subject = kind === 'verify' ? 'Confirme seu e-mail no Xeque' : 'Redefinir sua senha no Xeque';
    await mail(user.email, subject, `Olá, ${user.username}!\n\nSeu código é: ${code}\n\nEle vale por 15 minutos. Se não foi você, ignore esta mensagem.`);
  }
  async function useCode(user, kind, code) {
    const bad = new HttpError(400, 'Código inválido ou vencido.');
    if (!user) throw bad;
    // Conta a tentativa antes de comparar: pedidos simultâneos não ganham chances extras.
    const row = await db.one('UPDATE codes SET tries = tries + 1 WHERE user_id = $1 AND kind = $2 AND expires > $3 AND tries < 5 RETURNING hash', user.id, kind, Date.now());
    if (row?.hash !== sha(`${user.id}:${code}`)) throw bad;
    if (!await db.one('DELETE FROM codes WHERE user_id = $1 AND kind = $2 AND hash = $3 RETURNING kind', user.id, kind, row.hash)) throw bad;
  }
  const mustSendMail = () => { if (emailOff) throw new HttpError(503, 'O envio de e-mails ainda não foi ligado neste servidor. Entre com o Google.'); };

  const str = (v, max = 254) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const cleanEmail = v => {
    const e = str(v).toLowerCase();
    if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(e)) throw new HttpError(400, 'Digite um e-mail válido.');
    return e;
  };
  const cleanName = v => {
    const n = str(v, 40);
    if (!/^[A-Za-z0-9_]{3,20}$/.test(n)) throw new HttpError(400, 'O nome de usuário precisa ter de 3 a 20 letras sem acento, números ou _.');
    return n;
  };
  const cleanPass = v => {
    if (typeof v !== 'string' || v.length < 8 || v.length > 200) throw new HttpError(400, 'A senha precisa ter pelo menos 8 caracteres.');
    return v;
  };

  router.post('/register', async (req, res) => {
    mustSendMail();
    limit(`reg:${req.ip}`, 10, 3600e3);
    const username = cleanName(req.body.username), email = cleanEmail(req.body.email), pass = await hashPassword(cleanPass(req.body.password));
    const old = await q.byEmail(email), named = await q.byName(username);
    if (old?.verified) throw new HttpError(409, 'Já existe uma conta com esse e-mail.');
    if (named && named.id !== old?.id) throw new HttpError(409, 'Esse nome de usuário já está em uso.');
    // Um cadastro nunca confirmado não prende o e-mail: quem se cadastra de novo substitui.
    if (old) await db.all('UPDATE users SET username = $1, pass = $2 WHERE id = $3 AND NOT verified', username, pass, old.id);
    else await db.all('INSERT INTO users (username, email, pass, created) VALUES ($1, $2, $3, $4)', username, email, pass, Date.now());
    await sendCode(await q.byEmail(email), 'verify');
    res.json({ needsCode: true });
  });

  // Exige também a senha: assim o dono do e-mail nunca ativa uma conta com a senha de outra pessoa.
  router.post('/verify', async (req, res) => {
    limit(`code:${req.ip}`, 30, 900e3);
    const user = await q.byEmail(cleanEmail(req.body.email));
    if (!await checkPassword(String(req.body.password ?? '').slice(0, 200), user?.pass)) throw new HttpError(400, 'Código inválido ou vencido.');
    await useCode(user, 'verify', str(req.body.code, 6));
    await db.all('UPDATE users SET verified = TRUE WHERE id = $1', user.id);
    await signIn(res, user);
  });

  router.post('/login', async (req, res) => {
    const login = str(req.body.login);
    limit(`login:${req.ip}`, 30, 900e3);
    limit(`login:${login.toLowerCase()}`, 15, 900e3);
    const user = login.includes('@') ? await q.byEmail(login) : await q.byName(login);
    if (!await checkPassword(String(req.body.password ?? '').slice(0, 200), user?.pass)) throw new HttpError(401, 'Usuário ou senha incorretos.');
    if (!user.verified) {
      mustSendMail();
      await sendCode(user, 'verify');
      throw new HttpError(403, 'Confirme seu e-mail para entrar.', { needsCode: true, email: user.email });
    }
    await signIn(res, user);
  });

  router.post('/google', async (req, res) => {
    if (!googleClientId) throw new HttpError(503, 'O login com Google ainda não foi configurado neste servidor.');
    limit(`google:${req.ip}`, 30, 900e3);
    let p;
    try { p = await verifyGoogle(str(req.body.credential, 5000)); } catch { throw new HttpError(401, 'Não foi possível confirmar sua conta Google.'); }
    if (!p?.sub || !p.email || !p.email_verified) throw new HttpError(401, 'Sua conta Google não tem um e-mail confirmado.');
    let user = await q.bySub(p.sub);
    if (!user && (user = await q.byEmail(p.email))) {
      if (!user.verified) { // cadastro feito por quem não provou ser dono do e-mail: descarta a senha
        await db.all('UPDATE users SET pass = NULL WHERE id = $1', user.id);
        await db.all('DELETE FROM sessions WHERE user_id = $1', user.id);
      }
      await db.all('UPDATE users SET google_sub = $1, verified = TRUE WHERE id = $2', p.sub, user.id);
    }
    if (!user) {
      const base = (p.given_name || p.email.split('@')[0]).normalize('NFD').replace(/[^A-Za-z0-9_]/g, '').slice(0, 14) || 'jogador';
      let username = base.length >= 3 ? base : `${base}xadrez`;
      while (await q.byName(username)) username = base + randomInt(1000, 99999);
      await db.all('INSERT INTO users (username, email, google_sub, verified, created) VALUES ($1, $2, $3, TRUE, $4)', username, p.email.toLowerCase(), p.sub, Date.now());
      user = await q.bySub(p.sub);
    }
    await signIn(res, user);
  });

  router.post('/forgot', async (req, res) => {
    mustSendMail();
    limit(`forgot:${req.ip}`, 10, 3600e3);
    const user = await q.byEmail(cleanEmail(req.body.email));
    res.json({ ok: true }); // resposta igual para e-mails com e sem conta
    if (user) sendCode(user, 'reset').catch(e => console.error('Falha ao enviar código:', e.message));
  });

  router.post('/reset', async (req, res) => {
    limit(`code:${req.ip}`, 30, 900e3);
    const user = await q.byEmail(cleanEmail(req.body.email)), pass = cleanPass(req.body.password);
    await useCode(user, 'reset', str(req.body.code, 6));
    await db.all('UPDATE users SET pass = $1, verified = TRUE WHERE id = $2', await hashPassword(pass), user.id);
    await db.all('DELETE FROM sessions WHERE user_id = $1', user.id);
    await signIn(res, user);
  });

  router.post('/logout', async (req, res) => {
    const t = readToken(req);
    if (t) await db.all('DELETE FROM sessions WHERE hash = $1', sha(t));
    res.clearCookie(COOKIE, cookieOpts);
    res.json({ ok: true });
  });

  router.post('/username', async (req, res) => {
    const user = await userFromReq(req);
    if (!user) throw new HttpError(401, 'Entre na sua conta.');
    limit(`name:${user.id}`, 5, DAY);
    const username = cleanName(req.body.username), other = await q.byName(username);
    if (other && other.id !== user.id) throw new HttpError(409, 'Esse nome de usuário já está em uso.');
    await db.all('UPDATE users SET username = $1 WHERE id = $2', username, user.id);
    onRename(user.id, username);
    res.json({ user: me({ ...user, username }) });
  });

  router.get('/me', async (req, res) => {
    const u = await userFromReq(req);
    res.json({ user: u ? me(u) : null, googleClientId: googleClientId || null, email: !emailOff });
  });

  return { router, userFromReq };
}
