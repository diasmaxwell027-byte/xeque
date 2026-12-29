import { Chess } from '../../vendor/chess.js';
import { $, esc, icon, modal, closeModal, toMoves, boardState, moveList, avatar, RESULT } from '../ui.js';
import { boardLayout, navButtons, stepTo, KEYS, scrollMoves } from '../layout.js';
import { play, playMove } from '../sound.js';
import { app } from '../app.js';
import { store } from '../ui.js';
import { native, connectScreen } from '../native.js';

const GROUPS = [['Bullet', ['1+0', '1+1', '2+1']], ['Blitz', ['3+0', '3+2', '5+0', '5+3']], ['Rápidas', ['10+0', '10+5', '15+10', '30+0']]];
const label = tc => { const [m, s] = tc.split('+'); return s === '0' ? `${m} min` : `${m} | ${s}`; };

function gate(root, back) {
  if (app.user) return false;
  if (app.offline && native) return connectScreen(root, 'Jogar online');
  root.className = 'narrow';
  if (app.offline) root.innerHTML = '<h1>Jogar online</h1><p>O modo online e o login precisam do servidor do Xeque, que não está ligado a esta página. Aqui você pode jogar contra o computador e revisar partidas.</p><a class="btn big" href="#computador">Jogar contra o computador</a>';
  else { store.set('after', back); root.innerHTML = '<h1>Jogar online</h1><p>Entre na sua conta para jogar ao vivo e ganhar rating.</p><a class="btn big" href="#entrar">Entrar ou criar conta</a>'; }
  return {};
}

export function lobby(root) {
  const blocked = gate(root, 'online');
  if (blocked) return blocked;
  let tc = store.get('tc', '10+0'), seeking = null, chal = null;
  const ui = boardLayout(root, {});
  const fen = new Chess().fen();
  ui.board.set({ ...boardState(fen), flip: false });
  ui.setPlayers({ w: { name: app.user.username, avatar: avatar(app.user.username) }, b: { name: 'Adversário', avatar: avatar('?') } }, fen, false);
  function draw() {
    const s = app.stats;
    ui.panel.innerHTML = seeking ? `<h1>Procurando adversário</h1><div class="seek"><div class="pulse"></div><p>${label(seeking)} · a busca aceita ratings mais distantes com o tempo.</p></div><button class="btn alt big" data-act="cancel">Cancelar</button>`
      : `<h1>Jogar online</h1>${GROUPS.map(([g, list]) => `<h3>${g}</h3><div class="tcs" role="radiogroup" aria-label="${g}">${list.map(t => `<button role="radio" aria-checked="${t === tc}" data-tc="${t}">${label(t)}</button>`).join('')}</div>`).join('')}
        <button class="btn big" data-act="seek">Jogar</button><button class="btn alt" data-act="friend">Desafiar um amigo</button>`;
    ui.panel.innerHTML += `<p class="fine">${s ? `${s.online} online · ${s.games} em jogo` : 'Conectando…'} · <a href="#ranking"><u>Ver ranking</u></a></p>`;
  }
  const invite = () => modal(`<h2>Convide seu amigo</h2><p>Partida amistosa de ${label(chal.tc)}, sem valer rating. Deixe esta página aberta: o jogo começa quando ele aceitar.</p>
      <input readonly aria-label="Link do desafio" value="${esc(location.href.split('#')[0])}#desafio-${esc(chal.id)}"><button class="btn big" data-act="copy">Copiar link</button>`, () => app.copyLink(`desafio-${chal.id}`));
  draw();
  root.onclick = e => {
    const d = e.target.closest('button')?.dataset;
    if (!d) return;
    if (d.tc) { tc = d.tc; store.set('tc', tc); draw(); $(`[data-tc="${tc}"]`, root).focus(); }
    if (d.act === 'seek') app.send({ t: 'seek', tc });
    if (d.act === 'cancel') app.send({ t: 'unseek' });
    if (d.act === 'friend') app.send({ t: 'challenge', tc });
  };
  return {
    onmsg(m) {
      if (m.t === 'seeking') seeking = m.tc; else if (m.t === 'unseek') seeking = null;
      else if (m.t === 'challenge') { chal = m; return invite(); } else if (m.t !== 'stats') return;
      draw();
    },
    onclose() { seeking = null; draw(); },
    destroy() { if (seeking) app.ws?.readyState === 1 && app.ws.send('{"t":"unseek"}'); },
  };
}

export function challenge(root, id) {
  const blocked = gate(root, `desafio-${id}`);
  if (blocked) return blocked;
  root.className = 'narrow';
  root.innerHTML = '<h1>Desafio</h1><p>Carregando…</p>';
  const ask = () => app.ws?.readyState === 1 && app.send({ t: 'peek', id });
  ask();
  root.onclick = e => { if (e.target.closest('[data-act=accept]')) app.send({ t: 'accept', id }); };
  return {
    onopen: ask,
    onmsg(m) {
      if (m.t !== 'peek') return;
      root.innerHTML = !m.from ? '<h1>Desafio encerrado</h1><p>Este link já foi usado ou quem convidou saiu.</p><a class="btn big" href="#online">Jogar online</a>'
        : m.own ? '<h1>Este desafio é seu</h1><p>Envie o link para um amigo e deixe a página aberta.</p><button class="btn big" disabled>Aguardando</button>'
        : `<h1>${esc(m.from)} desafiou você</h1><p>Partida amistosa de ${label(m.tc)}.</p><button class="btn big" data-act="accept">Aceitar desafio</button>`;
    },
  };
}

const fmt = ms => {
  const s = Math.max(0, ms) / 1000;
  if (s < 20) return `0:${(Math.floor(s * 10) / 10).toFixed(1).padStart(4, '0')}`;
  const t = Math.ceil(s - .001);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

export function game(root, id) {
  const blocked = gate(root, `partida-${id}`);
  if (blocked) return blocked;
  let g = null, moves = [], ply = 0, flip = false, at = 0, pending = null, warned = false, confirm = null;
  const ui = boardLayout(root, { onMove: uci => {
    if (!g || pending || !app.send({ t: 'move', id, uci, ply: moves.length })) return draw();
    pending = uci;
    const m = new Chess(moves.at(-1)?.after).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    moves = [...moves, m]; ply = moves.length; playMove(m); draw();
  } });
  ui.panel.innerHTML = '<p class="empty">Conectando à partida…</p>';
  const join = () => app.ws?.readyState === 1 && app.ws.send(JSON.stringify({ t: 'join', id }));
  join();

  function clocks() {
    if (!g) return;
    const turn = g.moves.length % 2 ? 'b' : 'w', spent = g.running ? performance.now() - at : 0;
    for (const el of root.querySelectorAll('time')) {
      const c = el.dataset.c, ms = g.clock[c] - (c === turn ? spent : 0);
      el.textContent = fmt(ms);
      el.classList.toggle('run', g.running && c === turn);
      el.classList.toggle('low', ms < 20e3 && !g.result);
      if (c === g.you && c === turn && g.running && ms < 15e3 && !warned) { warned = true; play('low'); }
    }
  }
  const timer = setInterval(clocks, 100);
  function draw() {
    const live = ply === moves.length, fen = ply ? moves[ply - 1].after : new Chess().fen();
    const can = live && !g.result && g.you;
    ui.board.set({ ...boardState(fen, moves[ply - 1], { movable: can || null }), flip, premovable: !!can });
    if (pending) ui.board.set({ dests: new Map() });
    const p = c => {
      const u = c === 'w' ? g.white : g.black, d = g.diff[c];
      return { name: u.username, rating: u.rating, avatar: avatar(u.username), note: (g.result && g.rated && g.result !== '*' ? `<small class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d}</small>` : '') + (g.online[c] || g.result ? '' : '<small class="down">desconectado</small>') };
    };
    ui.setPlayers({ w: p('w'), b: p('b') }, fen, flip, true);
    $('.moves', root).innerHTML = moveList(moves, ply);
    scrollMoves(root); clocks();
  }
  function side() {
    const foe = g.you === 'w' ? 'b' : 'w';
    if (!$('.moves', root)) {
      ui.panel.innerHTML = `<div class="head"><h2></h2><p class="status" role="status"></p></div><div class="moves" data-end="1"></div>${navButtons()}<div class="offer"></div><div class="acts"></div>
        ${g.you ? '<div class="chat"><div class="log" role="log"></div><form><input id="chatmsg" maxlength="200" placeholder="Mensagem" aria-label="Mensagem" autocomplete="off"></form></div>' : ''}`;
    }
    $('h2', root).textContent = `${label(g.tc)} · ${g.rated ? 'Valendo rating' : 'Amistosa'}`;
    const turn = g.moves.length % 2 ? 'b' : 'w';
    $('.status', root).textContent = g.result ? (g.result === '*' ? 'Partida cancelada' : `${RESULT[g.result]} por ${g.reason}`)
      : !g.running && turn === g.you ? 'Sua vez: faça o primeiro lance em até 30 segundos' : turn === g.you ? 'Sua vez' : g.you ? 'Vez do adversário' : 'Você está assistindo';
    const offer = $('.offer', root);
    offer.innerHTML = g.result ? (g.rematch && g.rematch === foe && g.you ? '<p>O adversário quer revanche.</p><button class="btn small" data-act="rematch">Aceitar</button>' : g.rematch ? '<p>Revanche enviada.</p>' : '')
      : confirm ? `<p>${confirm === 'resign' ? 'Desistir da partida?' : 'Oferecer empate?'}</p><button class="btn small ${confirm === 'resign' ? 'danger' : ''}" data-yes="${confirm}">Sim</button><button class="btn alt small" data-act="no">Não</button>`
      : g.drawOffer === foe && g.you ? '<p>O adversário oferece empate.</p><button class="btn small" data-yes="draw">Aceitar</button><button class="btn alt small" data-act="nodraw">Recusar</button>'
      : g.drawOffer ? '<p>Oferta de empate enviada.</p>' : '';
    $('.acts', root).innerHTML = g.result ? `${g.result !== '*' && g.moves.length ? `<a href="#revisao-${esc(id)}">${icon('review')}Revisar</a>` : ''}${g.you && g.result !== '*' ? `<button data-act="rematch">${icon('undo')}Revanche</button>` : ''}<a href="#online">${icon('play')}Nova</a>`
      : !g.you ? '' : g.moves.length < 2 ? `<button data-yes="abort">${icon('x')}Cancelar</button>` : `<button data-act="draw">${icon('half')}Empate</button><button data-act="resign">${icon('flag')}Desistir</button>`;
    const log = $('.log', root);
    if (log && log.childElementCount !== g.chat.length) { log.innerHTML = g.chat.map(c => `<p><b>${esc(c.from)}</b> ${esc(c.text)}</p>`).join(''); log.scrollTop = log.scrollHeight; }
  }
  function finished() {
    play('end');
    if (!g.you || g.result === '*') return;
    const won = g.result === (g.you === 'w' ? '1-0' : '0-1'), d = g.diff[g.you];
    modal(`<h2>${g.result === '1/2-1/2' ? 'Empate' : won ? 'Você venceu!' : 'Você perdeu'}</h2><p>Por ${esc(g.reason)}.</p>
      ${g.rated ? `<p class="rate">${g[g.you === 'w' ? 'white' : 'black'].rating + d} <small class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d}</small></p>` : ''}
      <div class="stack">${g.moves.length ? '<button class="btn big" data-act="review">Revisar partida</button>' : ''}<button class="btn alt" data-act="rematch">Revanche</button></div>`, a => {
      closeModal();
      if (a === 'review') location.hash = `revisao-${id}`; else app.send({ t: 'rematch', id });
    });
  }
  const go = d => { if (!g) return; if (d === 'flip') flip = !flip; else ply = stepTo(d, ply, moves.length); draw(); };
  root.onclick = e => {
    const d = e.target.closest('button')?.dataset;
    if (!d || !g) return;
    if (d.go) go(d.go);
    if (d.ply) { ply = +d.ply; draw(); }
    if (d.yes) { confirm = null; app.send({ t: d.yes, id }); side(); }
    if (d.act === 'draw' || d.act === 'resign') { confirm = d.act; side(); }
    if (d.act === 'no') { confirm = null; side(); }
    if (d.act === 'nodraw' || d.act === 'rematch') app.send({ t: d.act, id });
  };
  root.onsubmit = e => {
    e.preventDefault();
    const i = $('#chatmsg', root);
    if (i.value.trim() && app.send({ t: 'chat', id, text: i.value })) i.value = '';
  };
  return {
    onopen() { pending = null; join(); },
    onmsg(m) {
      if (m.t === 'nogame' && m.id === id) { location.replace(`#revisao-${id}`); return; }
      if (m.t !== 'game' || m.id !== id) return;
      const first = !g, old = g, wasLive = ply === moves.length;
      const same = m.moves.length === moves.length && m.moves.at(-1) === moves.at(-1)?.lan;
      g = m; at = performance.now(); pending = null;
      if (first) flip = g.you === 'b';
      if (!same) {
        moves = toMoves(m.moves);
        if (!first && moves.length > old.moves.length) playMove(moves.at(-1));
      }
      if (first || wasLive || !same) ply = moves.length;
      side(); draw();
      if (!g.result && ui.board.premove && g.you === (moves.length % 2 ? 'b' : 'w')) ui.board.playPremove();
      if (g.result && old && !old.result) finished();
    },
    onclose() { if (g) $('.status', root).textContent = 'Conexão perdida. Reconectando…'; },
    onkey(e) { const k = KEYS[e.key]; if (k && g) { e.preventDefault(); go(k); } },
    destroy() { clearInterval(timer); },
  };
}
