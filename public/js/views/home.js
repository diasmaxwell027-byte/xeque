import { $, esc, icon, store, toMoves, boardState, RESULT, plural } from '../ui.js';
import { Board } from '../board.js';
import { app } from '../app.js';
import { openReview } from './review.js';

// Partida da Ópera: Morphy x Duque de Brunswick e Conde Isouard, Paris, 1858.
const OPERA = 'e2e4 e7e5 g1f3 d7d6 d2d4 c8g4 d4e5 g4f3 d1f3 d6e5 f1c4 g8f6 f3b3 d8e7 b1c3 c7c6 c1g5 b7b5 c3b5 c6b5 c4b5 b8d7 e1c1 a8d8 d1d7 d8d7 h1d1 e7e6 b5d7 f6d7 b3b8 d7b8 d1d8'.split(' ');

export function gameRow(g, me) {
  const mine = me === g.white ? 'w' : me === g.black ? 'b' : null;
  const won = g.result === '1-0' ? 'w' : g.result === '0-1' ? 'b' : null;
  const tone = !mine || !won ? 'draw' : won === mine ? 'win' : 'loss';
  return `<li><i class="res ${tone}">${tone === 'win' ? '+' : tone === 'loss' ? '−' : '='}</i>
    <span class="vs"><b>${esc(g.white)}</b>${g.wr ? ` <small>${esc(g.wr)}</small>` : ''}<br><b>${esc(g.black)}</b>${g.br ? ` <small>${esc(g.br)}</small>` : ''}</span>
    <span class="meta">${RESULT[g.result]} por ${esc(g.reason)}<br><small>${esc(g.tc ?? 'Sem relógio')} · ${plural(Math.ceil(g.n / 2), 'lance')} · ${new Date(g.created).toLocaleDateString('pt-BR')}</small></span>
    <button class="btn alt small" data-rev="${esc(g.key)}">Revisar</button></li>`;
}
export const fromServer = g => ({ key: g.id, white: g.white_name, black: g.black_name, wr: g.w_rating, br: g.b_rating, result: g.result, reason: g.reason, tc: g.tc, n: g.moves.split(' ').filter(Boolean).length, created: g.created });
export const localGames = () => store.get('games', []).map((g, i) => ({ ...g, key: `local:${i}`, n: g.moves.length }));
export function onReview(e) {
  const b = e.target.closest('[data-rev]');
  if (!b) return;
  const k = b.dataset.rev;
  if (k.startsWith('local:')) openReview(store.get('games', [])[k.slice(6)]); else location.hash = `revisao-${k}`;
}

export function show(root) {
  root.className = 'home';
  const card = (h, i, t, d, main) => `<a class="go ${main ? 'main' : ''}" href="#${h}">${icon(i)}<span><strong>${t}</strong><small>${d}</small></span></a>`;
  root.innerHTML = `<section class="hero"><div><h1>Jogue xadrez.<br>Entenda cada lance.</h1>
      <div class="gos">
        ${card('online', 'play', 'Jogar online', 'Partidas ao vivo com relógio e rating', true)}
        ${card('computador', 'bot', 'Jogar contra o computador', 'Nove adversários, do iniciante ao Stockfish 19')}
        ${card('revisao', 'review', 'Revisar uma partida', 'Brilhantes, erros e capivaradas explicados')}
      </div></div>
      <figure><div class="b"></div><figcaption>Partida da Ópera: Morphy, Paris, 1858</figcaption></figure></section>
    <section class="recent"><h2>Suas últimas partidas</h2><ul class="games"></ul></section>`;
  const board = new Board($('.b', root), { interactive: false }), moves = toMoves(OPERA);
  let i = matchMedia('(prefers-reduced-motion: reduce)').matches ? moves.length : 0;
  const draw = () => board.set(boardState(i ? moves[i - 1].after : moves[0].before, moves[i - 1]));
  draw();
  const timer = i ? null : setInterval(() => { i = i >= moves.length + 3 ? 0 : i + 1; if (i <= moves.length) draw(); }, 1400);
  const list = $('.games', root);
  const render = games => { list.innerHTML = games.sort((a, b) => b.created - a.created).slice(0, 8).map(g => gameRow(g, app.user && g.tc ? app.user.username : 'Você')).join('') || '<li class="empty">Nenhuma partida ainda. Comece jogando contra o computador.</li>'; };
  render(localGames());
  if (app.user) app.api(`users/${app.user.username}`).then(d => render([...localGames(), ...d.games.map(fromServer)])).catch(() => {});
  root.onclick = onReview;
  return { destroy: () => clearInterval(timer) };
}
