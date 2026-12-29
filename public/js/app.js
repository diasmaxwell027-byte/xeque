import { $, esc, icon, store, toast, modal, closeModal, avatar, copy } from './ui.js';
import { sound, play } from './sound.js';
import { Engine } from './engine.js';
import { native, autoConnect } from './native.js';
import * as home from './views/home.js';
import * as bots from './views/bots.js';
import * as online from './views/online.js';
import * as review from './views/review.js';
import * as account from './views/account.js';

export const app = {
  user: null, email: true, offline: false, googleClientId: null, stats: null, liveGame: null,
  settings: { theme: 'verde', sound: true, coords: true, depth: 14, full: false, ...store.get('settings', {}) },
  engine() {
    const file = this.settings.full && !this.offline ? 'stockfish-19-single.js' : 'stockfish-19-lite-single.js';
    if (this._engine && this._file !== file) { this._engine.destroy(); this._engine = null; }
    if (!this._engine) {
      this._file = file; this._engine = new Engine(file);
      this._engine.ready.catch(() => { this._engine = null; toast('Não foi possível carregar o Stockfish. Recarregue a página.'); });
    }
    return this._engine;
  },
  async api(path, body) {
    const r = await fetch(`api/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) throw Object.assign(new Error(data?.error ?? 'Sem conexão com o servidor.'), { status: r.status, data });
    return data;
  },
  send(msg) {
    if (this.ws?.readyState === 1) { this.ws.send(JSON.stringify(msg)); return true; }
    toast('Conectando ao servidor. Tente de novo em instantes.');
    return false;
  },
  setUser(user) {
    const changed = this.user?.id !== user?.id;
    this.user = user;
    if (changed) { this.liveGame = null; this.connect(); }
    nav();
  },
  connect() {
    clearTimeout(this.retry);
    if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; }
    if (!this.user) return;
    const url = new URL('ws', location.href); url.protocol = url.protocol.replace('http', 'ws'); url.hash = '';
    const ws = this.ws = new WebSocket(url);
    ws.onopen = () => { this.tries = 0; view?.onopen?.(); };
    ws.onmessage = e => this.receive(JSON.parse(e.data));
    ws.onclose = () => { this.tries = (this.tries ?? 0) + 1; view?.onclose?.(); this.retry = setTimeout(() => this.connect(), Math.min(15e3, 500 * 2 ** this.tries)); };
  },
  receive(m) {
    if (m.t === 'stats') this.stats = m;
    if (m.t === 'error') toast(m.text);
    if (m.t === 'game' && m.you) {
      if (!m.result) this.liveGame = m.id; else if (this.liveGame === m.id) this.liveGame = null;
      $('#nav .live')?.toggleAttribute('hidden', !this.liveGame || location.hash.startsWith('#partida'));
      if ($('#nav .live')) $('#nav .live').href = `#partida-${this.liveGame}`;
    }
    if (m.t === 'start') { play('start'); closeModal(); location.hash = `partida-${m.id}`; return; }
    view?.onmsg?.(m);
  },
  applySettings() {
    store.set('settings', this.settings);
    document.body.dataset.board = this.settings.theme;
    document.body.classList.toggle('nocoords', !this.settings.coords);
    sound.on = this.settings.sound;
  },
};

const LINKS = [['inicio', 'home', 'Início'], ['online', 'play', 'Online'], ['computador', 'bot', 'Robôs'], ['revisao', 'review', 'Revisão'], ['analise', 'board', 'Análise'], ['ranking', 'trophy', 'Ranking']];
function nav() {
  const here = location.hash.slice(1).split('-')[0] || 'inicio';
  $('#nav').innerHTML = `<a class="logo" href="#inicio"><img src="pieces/wN.svg" alt=""><span>Xeque</span></a>
    ${LINKS.map(([h, i, t]) => `<a href="#${h}" ${h === here ? 'aria-current="page"' : ''} class="k-${h}">${icon(i)}<span>${t}</span></a>`).join('')}
    <a class="live" ${app.liveGame && here !== 'partida' ? '' : 'hidden'} href="#partida-${esc(app.liveGame)}">Voltar à partida</a>
    <div class="foot">
      ${app.user ? `<a href="#perfil-${esc(app.user.username)}" class="me">${avatar(app.user.username)}<span>${esc(app.user.username)}</span></a>`
        : `<a class="btn small" href="#entrar">Entrar</a>`}
      <button class="plain" data-settings>${icon('gear')}<span>Ajustes</span></button>
    </div>`;
  $('#nav [data-settings]').onclick = settings;
}
const THEMES = [['verde', 'Verde'], ['madeira', 'Madeira'], ['azul', 'Azul'], ['grafite', 'Grafite']];
function settings() {
  const s = app.settings;
  modal(`<h2>Ajustes</h2>
    <fieldset class="themes"><legend>Tabuleiro</legend>${THEMES.map(([id, t]) => `<label data-board="${id}"><input type="radio" name="theme" value="${id}" ${s.theme === id ? 'checked' : ''}><i></i>${t}</label>`).join('')}</fieldset>
    <label class="row"><span>Sons</span><input type="checkbox" name="sound" ${s.sound ? 'checked' : ''}></label>
    <label class="row"><span>Coordenadas no tabuleiro</span><input type="checkbox" name="coords" ${s.coords ? 'checked' : ''}></label>
    <label class="row"><span>Profundidade da revisão</span><select name="depth">${[[12, 'Rápida'], [14, 'Normal'], [18, 'Profunda']].map(([v, t]) => `<option value="${v}" ${s.depth === v ? 'selected' : ''}>${t} (${v})</option>`).join('')}</select></label>
    ${app.offline ? '' : `<label class="row"><span>Stockfish 19 completo<small>Mais forte, mas baixa 95 MB na primeira vez</small></span><input type="checkbox" name="full" ${s.full ? 'checked' : ''}></label>`}
    ${native?.getServer() ? `<div class="row"><span>Servidor<small>${esc(native.getServer())}</small></span><button class="btn alt small" data-act="server">Desconectar</button></div>` : ''}
    <button class="btn" data-act="close">Pronto</button>`, a => { if (a === 'server') native.clearServer(); });
  $('#modal').onchange = e => {
    const { name, type, checked, value } = e.target;
    s[name] = type === 'checkbox' ? checked : name === 'depth' ? Number(value) : value;
    app.applySettings();
  };
}

const ROUTES = {
  inicio: home.show, online: online.lobby, partida: online.game, desafio: online.challenge, computador: bots.show,
  revisao: review.review, analise: review.analysis, ranking: account.ranking, perfil: account.profile, entrar: account.login,
};
let view = null;
export function route() {
  view?.destroy?.();
  view = null;
  app._engine?.stop();
  closeModal();
  const hash = location.hash.slice(1), i = hash.indexOf('-');
  const name = i < 0 ? hash : hash.slice(0, i), arg = i < 0 ? '' : hash.slice(i + 1);
  const root = $('#view');
  root.className = ''; root.innerHTML = '';
  root.onclick = root.onsubmit = root.oninput = null;
  scrollTo(0, 0);
  nav();
  view = (ROUTES[name] ?? home.show)(root, arg) ?? null;
}
app.copyLink = hash => copy(`${location.href.split('#')[0]}#${hash}`, 'Link copiado!');

app.applySettings();
try { const m = await app.api('me'); app.googleClientId = m.googleClientId; app.email = m.email; app.user = m.user; if (m.user) app.connect(); } catch { app.offline = true; }
addEventListener('hashchange', route);
addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || !$('#modal').hidden || e.ctrlKey || e.metaKey) return;
  view?.onkey?.(e);
});
route();
if (app.offline) autoConnect();
// Mantém acordado o servidor gratuito enquanto alguém está com o Xeque aberto e conectado.
setInterval(() => { if (app.ws?.readyState === 1 && !document.hidden) app.ws.send('{"t":"ping"}'); }, 240e3);
