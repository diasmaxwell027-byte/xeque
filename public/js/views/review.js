import { Chess } from '../../vendor/chess.js';
import { $, esc, icon, store, toast, modal, closeModal, toMoves, boardState, moveList, avatar, fig, figText, toPgn, copy } from '../ui.js';
import { boardLayout, navButtons, KEYS, scrollMoves } from '../layout.js';
import { playMove } from '../sound.js';
import { app } from '../app.js';
import { CLASSES, reviewGame, winPct, formatEval, lineToSan, terminalEval } from '../review.js';

/** Abre a revisão de uma partida guardada no navegador: { white, black, wr, br, result, moves: [uci], fen? } */
export function openReview(g) {
  store.set('review', g);
  if (location.hash === '#revisao') import('../app.js').then(a => a.route()); else location.hash = 'revisao';
}

export function review(root, id) {
  if (id) {
    root.innerHTML = '<p class="empty">Carregando partida…</p>';
    let inner = null, dead = false;
    app.api(`games/${id}`).then(g => {
      if (!dead) inner = workspace(root, { white: g.white_name, black: g.black_name, wr: g.w_rating, br: g.b_rating, result: g.result, reason: g.reason, moves: g.moves.split(' ').filter(Boolean), created: g.created, side: app.user?.username === g.black_name ? 'b' : 'w' }, true);
    }).catch(e => { root.innerHTML = `<p class="empty">${esc(e.message)}</p>`; });
    return { destroy() { dead = true; inner?.destroy(); }, onkey: e => inner?.onkey(e) };
  }
  const g = store.get('review', null);
  if (g?.moves?.length) return workspace(root, g, true);
  return importer(root);
}
export const analysis = root => workspace(root, { white: 'Brancas', black: 'Pretas', moves: [] }, false);

function parse(text) {
  text = text.trim();
  if (/^([1-8pnbrqkPNBRQK]+\/){7}\S+ [wb]/.test(text)) {
    const p = text.split(/\s+/), fen = new Chess([p[0], p[1], p[2] ?? '-', p[3] ?? '-', p[4] ?? 0, p[5] ?? 1].join(' ')).fen();
    return { white: 'Brancas', black: 'Pretas', moves: [], fen };
  }
  const c = new Chess(); c.loadPgn(text);
  const h = c.getHeaders(), moves = c.history({ verbose: true }), known = v => (v && v !== '?' ? v : null);
  if (!moves.length) throw new Error('vazio');
  return { white: known(h.White) ?? 'Brancas', black: known(h.Black) ?? 'Pretas', wr: known(h.WhiteElo), br: known(h.BlackElo), result: h.Result ?? '*', moves: moves.map(m => m.lan), fen: h.FEN ? moves[0].before : undefined };
}
const importForm = `<label for="pgn">Cole o PGN ou a posição FEN</label><textarea id="pgn" rows="7" placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5 a6" spellcheck="false"></textarea><p class="err" role="alert"></p>`;
function readForm(root) {
  try { return parse($('#pgn', root).value); } catch { $('.err', root).textContent = 'Não consegui ler esse texto. Confira se é um PGN ou FEN completo.'; return null; }
}
function importer(root) {
  root.className = 'narrow';
  const last = store.get('games', [])[0];
  root.innerHTML = `<h1>Revisar uma partida</h1><p>O Stockfish 19 avalia cada lance, dá uma nota de precisão e mostra onde a partida virou.</p>
    ${last ? '<button class="btn big" data-act="last">Revisar minha última partida</button>' : ''}<form>${importForm}<button class="btn ${last ? 'alt' : 'big'}">Revisar partida colada</button></form>`;
  root.onclick = e => { if (e.target.closest('[data-act=last]')) openReview(last); };
  root.onsubmit = e => {
    e.preventDefault();
    const g = readForm(root);
    if (g && !g.moves.length) $('.err', root).textContent = 'Isso é só uma posição. Para estudá-la, use a tela Análise.'; else if (g) openReview(g);
  };
}

const ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const badgeOf = cls => `<i class="mk" style="background:${CLASSES[cls].color}">${CLASSES[cls].mark}</i>`;

function workspace(root, g, isReview) {
  let base, main, branch = null, ply = 0, flip = g.side === 'b', rep = null, tab = isReview ? 'report' : 'moves', live = null, dead = false, ticket = 0;
  const abort = new AbortController();
  const ui = boardLayout(root, { evalbar: true, onMove: play });
  function load(game) { g = game; base = g.fen ?? new Chess().fen(); main = toMoves(g.moves, base); branch = null; ply = 0; rep = null; }
  load(g);
  const line = () => (branch ? [...main.slice(0, branch.at), ...branch.moves] : main);
  const fen = () => (ply ? line()[ply - 1].after : base);
  const onMain = () => !branch || ply <= branch.at;

  function play(uci) {
    const m = new Chess(fen()).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    const cur = line();
    if (cur[ply]?.lan === m.lan) { /* o lance já está na linha */ }
    else if (!isReview && !branch && ply === main.length) main.push(m);
    else if (branch && ply > branch.at) branch.moves = [...branch.moves.slice(0, ply - branch.at), m];
    else if (main[ply]?.lan === m.lan) branch = null;
    else branch = { at: ply, moves: [m] };
    ply++; playMove(m); draw();
  }

  async function engine() {
    const id = ++ticket;
    if (isReview && !rep) return;         // a revisão completa está usando o motor
    if (rep && onMain()) { app._engine?.stop(); live = { lines: rep.evals[ply], depth: rep.depth }; return showLive(); }
    const over = terminalEval(new Chess(fen()));
    live = over ? { lines: [over], depth: 0 } : null;
    showLive();
    if (over) { app._engine?.stop(); return; }
    const update = r => { if (r && !dead && id === ticket) { live = r; showLive(); } };
    update(await app.engine().go(fen(), { depth: 20, movetime: 15e3, multipv: 3, onInfo: update }));
  }
  function showLive() {
    if (dead) return;
    if (live?.lines[0]) ui.setEval(live.lines[0], flip);
    const box = $('.lines', root);
    if (box) box.innerHTML = `<p class="fine">Stockfish 19${live?.depth ? ` · profundidade ${live.depth}` : ''}</p>` + (live?.lines ?? []).filter(l => l.pv).map(l =>
      `<button data-uci="${l.pv[0]}"><b class="${winPct(l) >= 50 ? 'w' : 'b'}">${formatEval(l)}</b><span>${lineToSan(fen(), l.pv).map(m => fig(m.san)).join(' ')}</span></button>`).join('');
    const best = live?.lines[0]?.pv?.[0];
    if (!isReview && best) ui.board.set({ arrows: [{ from: best.slice(0, 2), to: best.slice(2, 4), color: '#81b64c' }] });
  }

  function coach() {
    const all = line();
    if (!onMain()) return `<div class="coach"><p><b>Variante sua.</b> O motor avalia a posição enquanto você testa ideias.</p><button class="btn alt small" data-act="back">Voltar à partida</button></div>`;
    if (!ply) return `<div class="coach"><p>${rep.opening ? `<b>${esc(rep.opening)}.</b> ` : ''}Avance para ver cada lance comentado. Você também pode mover as peças para testar outras ideias.</p></div>`;
    const r = rep.moves[ply - 1], c = CLASSES[r.cls];
    return `<div class="coach">${badgeOf(r.cls)}<p><b style="color:${c.color}">${fig(all[ply - 1].san)} · ${c.name}</b><br>${figText(r.text)}</p><em>${formatEval(rep.evals[ply][0])}</em></div>`;
  }
  function graph() {
    const n = rep.evals.length - 1, W = 600, H = 110, x = i => i / n * W, y = i => H - winPct(rep.evals[i][0]) / 100 * H;
    const pts = rep.evals.map((_, i) => `${x(i).toFixed(1)},${y(i).toFixed(1)}`).join(' ');
    const dots = rep.moves.map((m, i) => (['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(m.cls) ? `<i style="left:${x(i + 1) / W * 100}%;top:${y(i + 1) / H * 100}%;background:${CLASSES[m.cls].color}"></i>` : '')).join('');
    return `<div class="graph" role="img" aria-label="Gráfico da avaliação ao longo da partida"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polygon points="0,${H} ${pts} ${W},${H}"/><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}"/></svg>${dots}<u style="left:${Math.min(ply, n) / n * 100}%"></u></div>`;
  }
  function report() {
    const acc = s => (s.accuracy === null ? '–' : s.accuracy.toFixed(1).replace('.', ','));
    return `<div class="acc"><div><small>${esc(g.white)}</small><b class="w">${acc(rep.white)}</b></div><span>Precisão</span><div><small>${esc(g.black)}</small><b class="b">${acc(rep.black)}</b></div></div>
      <table class="counts"><tbody>${ORDER.map(k => `<tr><td style="color:${CLASSES[k].color}">${rep.white.counts[k] ?? 0}</td><td>${badgeOf(k)}</td><th scope="row">${CLASSES[k].name}</th><td style="color:${CLASSES[k].color}">${rep.black.counts[k] ?? 0}</td></tr>`).join('')}</tbody></table>
      <button class="btn big" data-act="begin">Começar revisão</button>`;
  }
  function panel(progress) {
    const p = ui.panel;
    if (isReview && !rep) {
      if (!$('progress', p)) p.innerHTML = '<h1>Revisão da partida</h1><div class="wait"><img src="pieces/wK.svg" alt=""><p>O Stockfish 19 está analisando os lances.</p><progress max="1" value="0" aria-label="Progresso da análise"></progress></div>';
      $('progress', p).value = progress ?? 0;
      return;
    }
    const marks = rep && rep.moves.map(m => (['best', 'excellent', 'good', 'book', 'forced'].includes(m.cls) ? null : CLASSES[m.cls]));
    p.innerHTML = `${isReview ? `<div class="tabs" role="tablist"><button role="tab" aria-selected="${tab === 'report'}" data-tab="report">Relatório</button><button role="tab" aria-selected="${tab === 'moves'}" data-tab="moves">Lances</button></div>${tab === 'moves' ? coach() : ''}${graph()}` : '<h1>Análise</h1>'}
      ${tab === 'report' ? report() : `<div class="lines"></div><div class="moves">${moveList(onMain() || !branch ? main : line(), ply, onMain() ? marks : marks?.slice(0, branch.at))}</div>`}
      ${navButtons()}<div class="acts">${isReview ? `<button data-act="new">${icon('review')}Outra partida</button>` : `<button data-act="import">${icon('board')}Importar</button><button data-act="reset">${icon('undo')}Limpar</button>`}<button data-act="pgn">${icon('copy')}Copiar PGN</button></div>`;
    showLive(); scrollMoves(root);
  }
  function draw() {
    const all = line(), m = all[ply - 1], r = rep && onMain() && ply ? rep.moves[ply - 1] : null;
    if (branch && ply < branch.at) branch = null;
    const s = { ...boardState(fen(), m, { movable: isReview && !rep ? null : 'both' }), flip };
    if (r) {
      s.badge = { sq: m.to, color: CLASSES[r.cls].color, mark: CLASSES[r.cls].mark };
      if (r.best && r.best !== m.lan && !['book', 'forced'].includes(r.cls)) s.arrows = [{ from: r.best.slice(0, 2), to: r.best.slice(2, 4), color: '#81b64c' }];
    }
    ui.board.set(s);
    ui.setPlayers({ w: { name: g.white, rating: g.wr, avatar: avatar(g.white) }, b: { name: g.black, rating: g.br, avatar: avatar(g.black) } }, fen(), flip);
    panel(); engine();
  }
  async function run() {
    const key = `${base}|${g.moves.join(' ')}|${app.settings.depth}|${app.settings.full}`, cache = store.get('reviews', []);
    const hit = cache.find(c => c.key === key);
    if (hit) rep = hit.rep;
    else {
      const r = await reviewGame(app.engine(), main, { depth: app.settings.depth, signal: abort.signal, onProgress: (p, evals) => {
        if (dead) return;
        panel(p); ply = Math.min(evals.length, main.length);
        ui.board.set({ ...boardState(fen(), main[ply - 1]), flip }, { animate: false });
        ui.setEval(evals.at(-1)[0], flip);
      } }).catch(() => null);
      if (dead) return;
      if (!r) { ui.panel.innerHTML = '<h1>Revisão interrompida</h1><p>O Stockfish não respondeu.</p><button class="btn big" data-act="retry">Tentar de novo</button>'; return; }
      for (const e of r.evals) for (const l of e) if (l.pv) l.pv = l.pv.slice(0, 8);
      rep = r;
      store.set('reviews', [{ key, rep }, ...cache].slice(0, 6));
    }
    ply = 0; draw();
  }

  function go(d) {
    if (isReview && !rep) return;
    const total = line().length;
    if (d === 'flip') flip = !flip;
    else {
      const to = { first: 0, prev: Math.max(0, ply - 1), next: Math.min(total, ply + 1), last: total }[d];
      if (to === ply + 1) playMove(line()[ply]);
      ply = to;
      if (isReview) tab = 'moves';
    }
    draw();
  }
  root.onclick = e => {
    const gr = e.target.closest('.graph');
    if (gr) { const b = gr.getBoundingClientRect(); branch = null; ply = Math.round((e.clientX - b.left) / b.width * main.length); tab = 'moves'; return draw(); }
    const d = e.target.closest('button')?.dataset;
    if (!d) return;
    if (d.go) go(d.go);
    if (d.ply) { ply = +d.ply; draw(); }
    if (d.tab) { tab = d.tab; draw(); }
    if (d.uci) play(d.uci);
    if (d.act === 'begin') { tab = 'moves'; go('next'); scrollTo(0, 0); }
    if (d.act === 'back') { ply = branch.at; branch = null; draw(); }
    if (d.act === 'pgn') copy(toPgn(line(), { white: g.white, black: g.black, result: branch ? '*' : g.result, date: g.created }), 'PGN copiado!');
    if (d.act === 'new') { store.set('review', null); if (location.hash === '#revisao') import('../app.js').then(a => a.route()); else location.hash = 'revisao'; }
    if (d.act === 'retry') { ui.panel.innerHTML = ''; panel(0); run(); }
    if (d.act === 'reset') { load({ white: 'Brancas', black: 'Pretas', moves: [] }); draw(); }
    if (d.act === 'import') modal(`<h2>Importar</h2>${importForm}<button class="btn big" data-act="ok">Abrir</button>`, () => { const n = readForm($('#modal')); if (n) { closeModal(); load(n); draw(); toast('Posição aberta.'); } });
  };
  if (isReview) { ui.setPlayers({ w: { name: g.white, rating: g.wr, avatar: avatar(g.white) }, b: { name: g.black, rating: g.br, avatar: avatar(g.black) } }, base, flip); ui.board.set({ ...boardState(base), flip }); panel(0); run(); } else draw();
  return { destroy() { dead = true; ticket++; abort.abort(); }, onkey(e) { const k = KEYS[e.key]; if (k) { e.preventDefault(); go(k); } } };
}
