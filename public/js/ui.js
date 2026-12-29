import { Chess } from '../vendor/chess.js';

export const $ = (s, root = document) => root.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(`xq:${k}`)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`xq:${k}`, JSON.stringify(v)); } catch { /* sem espaço ou bloqueado */ } },
};
const PATHS = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', play: 'M13 2L5 14h6l-1 8 9-13h-6z', bot: 'M5 8h14v11H5zM12 8V4M9 13v1M15 13v1M2 12v4M22 12v4',
  review: 'M12 3l2.6 5.7 6.2.7-4.6 4.2 1.3 6.1L12 16.600l-5.500 3.100 1.300-6.100L3.200 9.400l6.200-.7z', board: 'M4 4h16v16H4zM12 4v16M4 12h16', trophy: 'M7 4h10v6a5 5 0 01-10 0zM7 6H3c0 4 2 5 4 5M17 6h4c0 4-2 5-4 5M12 15v5M8 20h8',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-5 4-7 8-7s8 2 8 7', gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.800 2.800M16.200 16.200L19 19M5 19l2.800-2.800M16.200 7.800L19 5',
  first: 'M18 5l-8 7 8 7M7 5v14', prev: 'M15 5l-8 7 8 7', next: 'M9 5l8 7-8 7', last: 'M6 5l8 7-8 7M17 5v14', flip: 'M7 4v15M7 4L3 8M7 4l4 4M17 20V5M17 20l-4-4M17 20l4-4',
  flag: 'M5 21V4h13l-3 4.500 3 4.500H5', half: 'M4 9h16M4 15h16', undo: 'M9 5L4 10l5 5M4 10h10a5 5 0 010 10h-3', bulb: 'M9 18h6M10 21h4M8 14a6 6 0 118 0c-.7.7-1 1.500-1 2H9c0-.5-.3-1.300-1-2z',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4', x: 'M5 5l14 14M19 5L5 19', out: 'M14 4h6v16h-6M10 8l-4 4 4 4M6 12h10',
};
export const icon = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n]}"/></svg>`;

let toastTimer;
export function toast(text) {
  const t = $('#toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 4000);
}
let lastFocus;
export function modal(html, onAct) {
  const m = $('#modal'); lastFocus = document.activeElement;
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="close" data-act="close" aria-label="Fechar">${icon('x')}</button>${html}</div>`;
  m.hidden = false;
  m.onclick = e => {
    const b = e.target.closest('[data-act]');
    if (e.target === m || b?.dataset.act === 'close') return closeModal();
    if (b) onAct?.(b.dataset.act, b);
  };
  m.onkeydown = e => {
    if (e.key === 'Escape') closeModal();
    if (e.key !== 'Tab') return;
    const f = [...m.querySelectorAll('button,a[href],input,select,textarea')], i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  };
  ($('.sheet .btn', m) ?? $('.close', m)).focus();
}
export function closeModal() { const m = $('#modal'); if (m.hidden) return; m.hidden = true; m.innerHTML = ''; lastFocus?.focus?.({ preventScroll: true }); }

const FIG = { N: '♞', B: '♝', R: '♜', Q: '♛', K: '♚' };
export const fig = san => esc(san).replace(/[NBRQK]/g, c => `<span class="fig">${FIG[c]}</span>`);
export const figText = text => esc(text).replace(/\{(.+?)\}/g, (_, s) => `<b>${fig(s)}</b>`);

export function toMoves(ucis, fen) {
  const c = new Chess(fen);
  return ucis.map(u => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }));
}
export function destsOf(chess) {
  const d = new Map();
  for (const m of chess.moves({ verbose: true })) d.has(m.from) ? d.get(m.from).push(m.to) : d.set(m.from, [m.to]);
  return d;
}
export function checkSquare(chess) {
  return chess.inCheck() ? chess.board().flat().find(p => p?.type === 'k' && p.color === chess.turn()).square : null;
}
/** Estado do tabuleiro para uma posição: lance anterior, xeque e casas possíveis. */
export function boardState(fen, move, { movable = null } = {}) {
  const chess = new Chess(fen), turn = chess.turn();
  const can = movable === 'both' ? turn : movable;
  return { fen, last: move ? [move.from, move.to] : null, check: checkSquare(chess), movable: can, dests: can === turn ? destsOf(chess) : new Map(), badge: null, arrows: [] };
}
const VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9 }, FULL = { P: 8, N: 2, B: 2, R: 2, Q: 1 };
/** Peças que a cor capturou e a vantagem de material dela. */
export function captured(fen, color) {
  const pos = fen.split(' ')[0], n = ch => pos.split(ch).length - 1, foe = color === 'w' ? 'b' : 'w';
  let html = '', diff = 0;
  for (const t of 'PNBRQ') {
    const mine = n(color === 'w' ? t : t.toLowerCase()), theirs = n(color === 'w' ? t.toLowerCase() : t);
    diff += (mine - theirs) * VAL[t];
    const k = Math.max(0, FULL[t] - theirs);
    if (k) html += `<span class="caps">${`<img src="pieces/${foe}${t}.svg" alt="">`.repeat(k)}</span>`;
  }
  return html + (diff > 0 ? `<em>+${diff}</em>` : '');
}
export function moveList(moves, current, marks) {
  if (!moves.length) return '<p class="empty">Os lances aparecem aqui.</p>';
  let html = '', n = Number(moves[0].before.split(' ')[5]);
  const cell = (m, i) => {
    const k = marks?.[i];
    return `<button data-ply="${i + 1}" class="${i + 1 === current ? 'on' : ''}">${fig(m.san)}${k ? `<i style="color:${k.color}" title="${k.name}">${k.mark}</i>` : ''}</button>`;
  };
  moves.forEach((m, i) => {
    if (m.color === 'w' || i === 0) html += `<span class="n">${n}.</span>`;
    if (m.color === 'b' && i === 0) html += '<span class="gap">…</span>';
    html += cell(m, i);
    if (m.color === 'b') n++;
  });
  return html;
}
export function toPgn(moves, h = {}) {
  const c = new Chess(moves[0]?.before);
  const d = new Date(h.date ?? Date.now()), p = n => String(n).padStart(2, '0');
  c.setHeader('Event', h.event ?? 'Xeque'); c.setHeader('Site', 'Xeque'); c.setHeader('Date', `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`);
  c.setHeader('White', h.white ?? '?'); c.setHeader('Black', h.black ?? '?'); c.setHeader('Result', h.result ?? '*');
  for (const m of moves) c.move(m.san);
  return c.pgn();
}
export async function copy(text, ok = 'Copiado!') {
  try { await navigator.clipboard.writeText(text); toast(ok); } catch { modal(`<h2>Copie o texto</h2><textarea readonly rows="8">${esc(text)}</textarea>`); $('#modal textarea').select(); }
}
export const avatar = name => {
  const hue = [...String(name)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  return `<span class="ava" style="background:hsl(${hue} 38% 42%)" aria-hidden="true">${esc(String(name)[0]?.toUpperCase())}</span>`;
};
export const botAvatar = b => `<span class="ava" style="background:${b.color}" aria-hidden="true"><img src="pieces/${b.piece}.svg" alt=""></span>`;
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const RESULT = { '1/2-1/2': '½–½', '1-0': '1–0', '0-1': '0–1', '*': '–' };
