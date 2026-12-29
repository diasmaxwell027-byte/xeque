import { Chess } from '../../vendor/chess.js';
import { $, esc, icon, store, modal, closeModal, toMoves, boardState, moveList, botAvatar, avatar, RESULT, plural } from '../ui.js';
import { boardLayout, navButtons, stepTo, KEYS, scrollMoves } from '../layout.js';
import { play, playMove } from '../sound.js';
import { app } from '../app.js';
import { openReview } from './review.js';

// luck: chance de jogar um lance qualquer. Abaixo de 1320 o Stockfish não limita a força sozinho.
const BOTS = [
  { id: 'tico', name: 'Tico', elo: 250, piece: 'wP', color: '#c9824a', luck: .55, say: 'Acabei de aprender como o cavalo anda!' },
  { id: 'lia', name: 'Lia', elo: 500, piece: 'bP', color: '#d8a14d', luck: .34, say: 'Adoro capturar tudo o que vejo.' },
  { id: 'beto', name: 'Beto', elo: 800, piece: 'wN', color: '#6f9a55', luck: .18, say: 'Jogo na praça todo domingo.' },
  { id: 'nara', name: 'Nara', elo: 1100, piece: 'bN', color: '#4f9186', luck: .07, say: 'Cuidado com os meus garfos.' },
  { id: 'caio', name: 'Caio', elo: 1400, piece: 'wB', color: '#4c80a8', uci: 1400, say: 'Já decorei umas três aberturas.' },
  { id: 'iris', name: 'Íris', elo: 1700, piece: 'bB', color: '#6a6fb0', uci: 1700, say: 'Paciência ganha partidas.' },
  { id: 'otto', name: 'Otto', elo: 2000, piece: 'wR', color: '#8d5f9e', uci: 2000, say: 'Seus finais estão em dia?' },
  { id: 'vera', name: 'Vera', elo: 2400, piece: 'bQ', color: '#a94f6b', uci: 2400, say: 'Mostre o que você sabe.' },
  { id: 'sf', name: 'Stockfish 19', elo: 'Máximo', piece: 'wK', color: '#3f4a52', say: 'Boa sorte.' },
];

async function botMove(bot, fen) {
  const legal = new Chess(fen).moves({ verbose: true });
  const wait = new Promise(r => setTimeout(r, 450 + Math.random() * 500));
  if (bot.luck && Math.random() < bot.luck) { await wait; return legal[Math.floor(Math.random() * legal.length)].lan; }
  const options = bot.uci ? { UCI_LimitStrength: true, UCI_Elo: bot.uci } : bot.luck ? { 'Skill Level': bot.elo < 700 ? 0 : 2 } : {};
  const [r] = await Promise.all([app.engine().go(fen, { options, ...(bot.luck ? { depth: bot.elo < 700 ? 2 : 5 } : { movetime: bot.uci ? 400 : 1500 }) }), wait]);
  return r?.best;
}

export function show(root) {
  let bot = BOTS[2], side = 'w', game = null, ply = 0, flip = false, busy = false, dead = false, hint = null, turnId = 0;
  const ui = boardLayout(root, { onMove: uci => move(uci) });
  const you = () => ({ name: 'Você', avatar: avatar(app.user?.username ?? 'Você') });
  const save = () => store.set('botgame', game && !game.result ? { bot: bot.id, side: game.side, moves: game.moves.map(m => m.lan) } : null);
  const fenAt = p => (p ? game.moves[p - 1].after : new Chess().fen());

  function setup() {
    panel(`<h1>Jogar contra o computador</h1><div class="say">${botAvatar(bot)}<p>${esc(bot.say)}</p></div>
      <div class="bots" role="radiogroup" aria-label="Adversário">${BOTS.map(b => `<button role="radio" aria-checked="${b === bot}" data-bot="${b.id}">${botAvatar(b)}<b>${b.name}</b><small>${b.elo}</small></button>`).join('')}</div>
      <div class="seg" role="radiogroup" aria-label="Sua cor">${[['w', 'Brancas'], ['r', 'Sorteio'], ['b', 'Pretas']].map(([v, t]) => `<button role="radio" aria-checked="${v === side}" data-side="${v}">${t}</button>`).join('')}</div>
      <button class="btn big" data-act="start">Jogar</button>
      <p class="fine">O rating dos adversários é aproximado.</p>`);
    flip = side === 'b';
    ui.board.set({ ...boardState(new Chess().fen()), flip, premovable: false });
    ui.setPlayers(names(), new Chess().fen(), flip);
  }
  const panel = html => { ui.panel.innerHTML = html; };
  const names = () => {
    const b = { name: bot.name, rating: bot.elo, avatar: botAvatar(bot) }, s = game?.side ?? (side === 'b' ? 'b' : 'w');
    return s === 'w' ? { w: you(), b } : { w: b, b: you() };
  };
  function start(saved) {
    const s = saved?.side ?? (side === 'r' ? (Math.random() < .5 ? 'w' : 'b') : side);
    game = { side: s, moves: saved ? toMoves(saved.moves) : [], result: null };
    ply = game.moves.length; flip = s === 'b'; hint = null;
    if (!saved) play('start');
    panel(`<div class="head"><h2>Contra ${esc(bot.name)}</h2><p class="status" role="status"></p></div><div class="moves" data-end="1"></div>${navButtons()}
      <div class="acts"><button data-act="undo">${icon('undo')}Desfazer</button><button data-act="hint">${icon('bulb')}Dica</button><button data-act="resign">${icon('flag')}Desistir</button></div>`);
    draw(); think();
  }
  function draw() {
    if (!game) return;
    const live = ply === game.moves.length, fen = fenAt(ply);
    ui.board.set({ ...boardState(fen, game.moves[ply - 1], { movable: live && !game.result ? game.side : null }), flip, premovable: live && !game.result,
      arrows: hint && live ? [{ from: hint.slice(0, 2), to: hint.slice(2, 4), color: '#81b64c' }] : [] });
    ui.setPlayers(names(), fen, flip);
    $('.moves', root).innerHTML = moveList(game.moves, ply);
    const myTurn = new Chess(fenAt(game.moves.length)).turn() === game.side;
    $('.status', root).textContent = game.result ? `${RESULT[game.result]} por ${game.reason}` : myTurn ? 'Sua vez' : `${bot.name} está pensando…`;
    scrollMoves(root);
  }
  function move(uci) {
    if (busy && new Chess(fenAt(game.moves.length)).turn() === game.side) return;
    const c = new Chess(fenAt(game.moves.length));
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    game.moves.push(m); ply = game.moves.length; hint = null; turnId++;
    playMove(m); draw(); save();
    const all = new Chess(); for (const x of game.moves) all.move(x.san); // histórico completo, para repetição
    if (all.isCheckmate()) end(m.color === 'w' ? '1-0' : '0-1', 'xeque-mate');
    else if (all.isStalemate()) end('1/2-1/2', 'afogamento');
    else if (all.isInsufficientMaterial()) end('1/2-1/2', 'material insuficiente');
    else if (all.isThreefoldRepetition()) end('1/2-1/2', 'repetição');
    else if (all.isDrawByFiftyMoves()) end('1/2-1/2', 'regra dos 50 lances');
    else think();
  }
  async function think() {
    const fen = fenAt(game.moves.length);
    if (game.result || new Chess(fen).turn() === game.side) return;
    const id = ++turnId, current = game;
    const best = await botMove(bot, fen);
    if (dead || id !== turnId || current !== game || game.result || !best) return;
    move(best);
    if (!game.result) ui.board.playPremove();
  }
  function end(result, reason) {
    Object.assign(game, { result, reason });
    const w = game.side === 'w', record = { white: w ? 'Você' : bot.name, black: w ? bot.name : 'Você', wr: w ? null : bot.elo, br: w ? bot.elo : null, result, reason, moves: game.moves.map(m => m.lan), created: Date.now(), side: game.side };
    if (game.moves.length) store.set('games', [record, ...store.get('games', [])].slice(0, 40));
    save(); draw(); play('end');
    const won = result === (w ? '1-0' : '0-1');
    const head = result === '1/2-1/2' ? 'Empate' : won ? 'Você venceu!' : `${bot.name} venceu`;
    setTimeout(() => !dead && modal(`<h2>${esc(head)}</h2><p>Por ${esc(reason)}, em ${plural(Math.ceil(game.moves.length / 2), 'lance')}.</p>
      <div class="stack">${game.moves.length ? '<button class="btn big" data-act="review">Revisar partida</button>' : ''}<button class="btn alt" data-act="again">Jogar de novo</button></div>`, a => {
      closeModal();
      if (a === 'review') openReview(record); else { game = null; setup(); }
    }), 700);
    $('.acts', root).innerHTML = `${game.moves.length ? `<button data-act="review">${icon('review')}Revisar</button>` : ''}<button data-act="again">${icon('play')}Nova partida</button>`;
    game.record = record;
  }
  const go = g => { if (!game) return; if (g === 'flip') flip = !flip; else ply = stepTo(g, ply, game.moves.length); draw(); };
  root.onclick = async e => {
    const b = e.target.closest('button'), d = b?.dataset;
    if (!d) return;
    if (d.bot) { bot = BOTS.find(x => x.id === d.bot); setup(); $(`[data-bot=${d.bot}]`, root).focus(); }
    if (d.side) { side = d.side; setup(); $(`[data-side=${d.side}]`, root).focus(); }
    if (d.go) go(d.go);
    if (d.ply) { ply = +d.ply; draw(); }
    if (d.act === 'start') start();
    if (d.act === 'again') { game = null; setup(); }
    if (d.act === 'review') openReview(game.record);
    if (d.act === 'undo' && game.moves.length) {
      const mine = new Chess(fenAt(game.moves.length)).turn() === game.side;
      const keep = Math.max(game.side === 'b' ? 1 : 0, game.moves.length - (mine ? 2 : 1));
      if (keep === game.moves.length) return;
      turnId++; app._engine?.stop(); game.moves.length = keep; ply = keep; hint = null; ui.board.premove = null; draw(); save(); think();
    }
    if (d.act === 'hint') {
      const fen = fenAt(game.moves.length);
      if (new Chess(fen).turn() !== game.side || busy) return;
      busy = true; b.disabled = true;
      const id = turnId, r = await app.engine().go(fen, { depth: 14, movetime: 1500 }).finally(() => { busy = false; b.disabled = false; });
      if (!dead && id === turnId && r?.best) { hint = r.best; ply = game.moves.length; draw(); }
    }
    if (d.act === 'resign') modal('<h2>Desistir da partida?</h2><div class="stack"><button class="btn danger" data-act="yes">Desistir</button><button class="btn alt" data-act="close">Continuar jogando</button></div>', () => { closeModal(); turnId++; app._engine?.stop(); end(game.side === 'w' ? '0-1' : '1-0', 'desistência'); });
  };
  const saved = store.get('botgame', null), savedBot = BOTS.find(b => b.id === saved?.bot);
  if (savedBot && saved.moves.length) { bot = savedBot; start(saved); } else setup();
  app.engine();
  return { destroy() { dead = true; }, onkey(e) { const g = KEYS[e.key]; if (g && game) { e.preventDefault(); go(g); } } };
}
