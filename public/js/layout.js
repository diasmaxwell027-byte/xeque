import { $, icon, captured, esc } from './ui.js';
import { Board } from './board.js';
import { winPct, formatEval } from './review.js';

/** Estrutura comum das telas com tabuleiro: jogadores, barra de avaliação e painel lateral. */
export function boardLayout(root, { onMove, evalbar = false }) {
  root.className = 'play';
  root.innerHTML = `<section class="stage ${evalbar ? 'has-eval' : ''}">
      <div class="player top"></div>
      <div class="boardrow"><div class="eval" ${evalbar ? '' : 'hidden'}><i></i><b></b></div><div class="b"></div></div>
      <div class="player bottom"></div>
    </section><aside class="panel"></aside>`;
  const board = new Board($('.b', root), { onMove });
  const bar = $('.eval', root);
  return {
    board, panel: $('.panel', root), evalbar: bar,
    setEval(line, flip) {
      const w = winPct(line), text = formatEval(line).replace(/^[+-]/, '');
      bar.classList.toggle('flip', flip);
      bar.firstChild.style.setProperty('--w', `${w}%`);
      bar.lastChild.textContent = line?.cp !== undefined && !line.over ? Math.abs(line.cp / 100).toFixed(1) : text;
      bar.lastChild.className = w >= 50 ? 'w' : 'b';
      bar.title = `Avaliação: ${formatEval(line)}`;
    },
    /** players = { w: {name, rating, avatar, note}, b: ... } */
    setPlayers(players, fen, flip, clocks) {
      for (const [cls, c] of [['.top', flip ? 'w' : 'b'], ['.bottom', flip ? 'b' : 'w']]) {
        const p = players[c], el = $(`.player${cls}`, root);
        el.innerHTML = `${p.avatar}<div class="who"><strong>${esc(p.name)}</strong>${p.rating ? `<small>${esc(p.rating)}</small>` : ''}${p.note ?? ''}<div class="cap">${captured(fen, c)}</div></div>
          ${clocks ? `<time data-c="${c}" class="${c}"></time>` : ''}`;
      }
    },
  };
}
export const navButtons = (extra = '') => `<div class="steps">
  <button data-go="first" aria-label="Início">${icon('first')}</button><button data-go="prev" aria-label="Lance anterior">${icon('prev')}</button>
  <button data-go="next" aria-label="Próximo lance">${icon('next')}</button><button data-go="last" aria-label="Fim">${icon('last')}</button>
  <button data-go="flip" aria-label="Virar tabuleiro">${icon('flip')}</button>${extra}</div>`;
export function stepTo(go, ply, total) {
  return { first: 0, prev: Math.max(0, ply - 1), next: Math.min(total, ply + 1), last: total }[go] ?? ply;
}
export const KEYS = { ArrowLeft: 'prev', ArrowRight: 'next', ArrowUp: 'first', ArrowDown: 'last', f: 'flip' };
export function scrollMoves(root) {
  const box = $('.moves', root), on = $('.moves .on', root);
  if (box) box.scrollTop = on ? on.offsetTop - box.offsetTop - box.clientHeight / 2 : on === null && box.dataset.end ? box.scrollHeight : 0;
}
