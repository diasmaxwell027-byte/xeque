import { $, esc, avatar, modal, closeModal, store, toast, plural } from '../ui.js';
import { app } from '../app.js';
import { native, ask, connectScreen } from '../native.js';
import { gameRow, fromServer, onReview } from './home.js';

const needServer = root => { if (native) return connectScreen(root, 'Conectar ao servidor'); root.className = 'narrow'; root.innerHTML = '<h1>Precisa do servidor</h1><p>Contas e ranking funcionam no site completo do Xeque, com o servidor ligado.</p><a class="btn big" href="#computador">Jogar contra o computador</a>'; };

let gsi;
const loadGoogle = () => (gsi ??= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  s.onload = ok; s.onerror = () => { gsi = null; no(); }; document.head.append(s);
}));

export function login(root) {
  if (app.offline) return needServer(root);
  if (app.user) { location.replace(`#perfil-${app.user.username}`); return; }
  root.className = 'auth';
  let mode = 'login', email = '', password = '', dead = false;
  const field = (id, label, type, auto, extra = '') => `<label for="${id}">${label}</label><input id="${id}" name="${id}" type="${type}" autocomplete="${auto}" required ${extra}>`;
  const code = field('code', 'Código de 6 números', 'text', 'one-time-code', 'inputmode="numeric" pattern="[0-9]{6}" maxlength="6"');
  const newPass = l => field('password', l, 'password', 'new-password', 'minlength="8" maxlength="200"');
  const FORMS = {
    login: () => ['Entrar', field('login', 'E-mail ou nome de usuário', 'text', 'username') + field('password', 'Senha', 'password', 'current-password'), 'Entrar', '<button type="button" data-mode="forgot">Esqueci minha senha</button>'],
    register: () => ['Criar conta', field('username', 'Nome de usuário', 'text', 'username', 'pattern="[A-Za-z0-9_]{3,20}" title="3 a 20 letras sem acento, números ou _"') + field('email', 'E-mail', 'email', 'email') + newPass('Senha (8 ou mais caracteres)'), 'Criar conta', ''],
    verify: () => ['Confirme seu e-mail', `<p>Enviamos um código para <b>${esc(email)}</b>.</p>${code}`, 'Confirmar', ''],
    forgot: () => ['Recuperar senha', `<p>Enviaremos um código para o seu e-mail.</p>${field('email', 'E-mail', 'email', 'email')}`, 'Enviar código', ''],
    reset: () => ['Nova senha', `<p>Se houver uma conta com <b>${esc(email)}</b>, o código chega em instantes.</p>${code}${newPass('Nova senha')}`, 'Salvar e entrar', ''],
  };
  function draw() {
    const [title, body, button, extra] = FORMS[mode](), main = mode === 'login' || mode === 'register';
    // Servidor sem envio de e-mail: não há como criar senha, então só o Google aparece.
    if (!app.email) {
      root.innerHTML = '<div class="card"><img class="crest" src="pieces/wN.svg" alt=""><h1>Entrar</h1><p>Use sua conta Google. Se for sua primeira vez, a conta no Xeque é criada na hora.</p><div class="google"></div><p class="err" role="alert"></p></div>';
      return google();
    }
    root.innerHTML = `<div class="card"><img class="crest" src="pieces/wN.svg" alt=""><h1>${title}</h1>
      ${main ? `<div class="google"></div><p class="or"><span>ou</span></p>` : ''}
      <form>${body}<p class="err" role="alert"></p><button class="btn big">${button}</button></form>
      <div class="links">${extra}${mode === 'login' ? '<button type="button" data-mode="register">Criar uma conta</button>' : '<button type="button" data-mode="login">Voltar para entrar</button>'}</div></div>`;
    if (main) google();
    $('input', root)?.focus({ preventScroll: true });
  }
  async function google() {
    const box = $('.google', root);
    if (!app.googleClientId) { box.innerHTML = '<button class="btn alt" type="button" disabled>Continuar com Google</button><small>Falta configurar o GOOGLE_CLIENT_ID no servidor.</small>'; return; }
    if (native) { // o Google não aceita o botão web dentro de aplicativos: usa a tela nativa do Android
      box.innerHTML = '<button class="btn alt" type="button">Continuar com Google</button>';
      box.firstChild.onclick = async () => {
        const r = await ask('google', app.googleClientId);
        if (dead) return;
        if (r.credential) submit('google', { credential: r.credential }); else if (r.error) $('.err', root).textContent = r.error;
      };
      return;
    }
    try {
      await loadGoogle();
      if (dead) return;
      const id = window.google.accounts.id;
      id.initialize({ client_id: app.googleClientId, callback: r => submit('google', { credential: r.credential }) });
      id.renderButton(box, { theme: 'filled_black', size: 'large', text: 'continue_with', shape: 'pill', locale: 'pt-BR', width: 300 });
    } catch { box.innerHTML = '<small>Não foi possível carregar o login do Google.</small>'; }
  }
  async function submit(path, body) {
    const btn = $('form .btn', root) ?? $('.google .btn', root); if (btn) btn.disabled = true; $('.err', root).textContent = '';
    try {
      const r = await app.api(path, body);
      if (r.user) { const next = store.get('after', null); store.set('after', null); app.setUser(r.user); location.hash = next ?? 'inicio'; return; }
      mode = path === 'forgot' ? 'reset' : 'verify'; draw();
    } catch (e) {
      if (dead) return;
      if (e.data?.needsCode) { email = e.data.email; mode = 'verify'; return draw(); }
      $('.err', root).textContent = e.message; if (btn) btn.disabled = false;
    }
  }
  root.onclick = e => { const m = e.target.closest('[data-mode]')?.dataset.mode; if (m) { mode = m; draw(); } };
  root.onsubmit = e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.email) email = f.email;
    if (f.password && mode !== 'reset') password = f.password;
    submit({ login: 'login', register: 'register', verify: 'verify', forgot: 'forgot', reset: 'reset' }[mode], mode === 'verify' ? { email, password, code: f.code } : { ...f, email });
  };
  draw();
  return { destroy() { dead = true; password = ''; } };
}

export function ranking(root) {
  if (app.offline) return needServer(root);
  root.className = 'page';
  let cat = 'blitz';
  const load = async () => {
    root.innerHTML = `<h1>Ranking</h1><div class="seg" role="radiogroup" aria-label="Ritmo">${[['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rápidas']].map(([k, t]) => `<button role="radio" aria-checked="${k === cat}" data-cat="${k}">${t}</button>`).join('')}</div><div class="out"></div>`;
    const mine = cat, out = $('.out', root);
    try {
      const rows = await app.api(`leaderboard?c=${cat}`);
      if (mine !== cat) return;
      out.innerHTML = rows.length ? `<ol class="rank">${rows.map((r, i) => `<li><b>${i + 1}</b>${avatar(r.username)}<a href="#perfil-${esc(r.username)}">${esc(r.username)}</a><small>${plural(r.games, 'partida')}</small><strong>${r.rating}</strong></li>`).join('')}</ol>` : '<p class="empty">Ninguém jogou valendo rating neste ritmo ainda. Seja o primeiro!</p>';
    } catch (e) { out.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
  };
  root.onclick = e => { const c = e.target.closest('[data-cat]')?.dataset.cat; if (c) { cat = c; load(); } };
  load();
}

export function profile(root, name) {
  if (app.offline) return needServer(root);
  root.className = 'page';
  app.api(`users/${encodeURIComponent(name)}`).then(({ user: u, stats: s, games }) => {
    const wdl = [plural(s.wins, 'vitória'), plural(s.draws, 'empate'), plural(s.losses, 'derrota')], own = app.user?.id === u.id;
    root.innerHTML = `<header class="prof">${avatar(u.username)}<div><h1>${esc(u.username)}</h1><small>No Xeque desde ${new Date(u.created).toLocaleDateString('pt-BR')}</small></div>
        ${own ? '<div class="own"><button class="btn alt small" data-act="rename">Mudar nome</button><button class="btn alt small" data-act="logout">Sair</button></div>' : ''}</header>
      <div class="rates">${[['Bullet', u.bullet], ['Blitz', u.blitz], ['Rápidas', u.rapid]].map(([t, v]) => `<div><small>${t}</small><b>${v}</b></div>`).join('')}</div>
      ${s.games ? `<div class="wdl" role="img" aria-label="${wdl.join(', ')}"><i class="win" style="flex:${s.wins}"></i><i class="draw" style="flex:${s.draws}"></i><i class="loss" style="flex:${s.losses}"></i></div><p class="fine">${wdl.join(' · ')}</p>` : ''}
      <h2>Partidas</h2><ul class="games">${games.map(g => gameRow(fromServer(g), u.username)).join('') || '<li class="empty">Nenhuma partida online ainda.</li>'}</ul>`;
  }).catch(e => { root.innerHTML = `<p class="empty">${esc(e.message)}</p>`; });
  root.onclick = e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'logout') app.api('logout', {}).then(() => { app.setUser(null); location.hash = 'inicio'; }).catch(x => toast(x.message));
    else if (act === 'rename') modal(`<h2>Mudar nome</h2><label for="nn">Novo nome de usuário</label><input id="nn" maxlength="20" value="${esc(app.user.username)}"><button class="btn big" data-act="ok">Salvar</button>`, async () => {
      try { const { user } = await app.api('username', { username: $('#nn').value }); closeModal(); app.setUser(user); location.hash = `perfil-${user.username}`; } catch (x) { toast(x.message); }
    });
    else onReview(e);
  };
}
