import { Chess } from '../vendor/chess.js';
import { findOpening } from './openings.js';

export const CLASSES = {
  brilliant: { name: 'Brilhante', mark: '!!', color: '#26c2a3' },
  great: { name: 'Ótimo', mark: '!', color: '#749bbf' },
  best: { name: 'Melhor', mark: '★', color: '#81b64c' },
  excellent: { name: 'Excelente', mark: '✓', color: '#81b64c' },
  good: { name: 'Bom', mark: '•', color: '#95b776' },
  book: { name: 'Teórico', mark: '≡', color: '#d5a47d' },
  forced: { name: 'Forçado', mark: '→', color: '#97a08e' },
  inaccuracy: { name: 'Imprecisão', mark: '?!', color: '#f7c631' },
  mistake: { name: 'Erro', mark: '?', color: '#ffa459' },
  miss: { name: 'Chance perdida', mark: '×', color: '#ff7769' },
  blunder: { name: 'Capivarada', mark: '??', color: '#fa412d' },
};
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const PIECE = { p: 'um peão', n: 'um cavalo', b: 'um bispo', r: 'uma torre', q: 'a dama' };

/** Chance de vitória das brancas (0 a 100) a partir da avaliação. */
export function winPct(line) {
  if (!line) return 50;
  if (line.mate !== undefined) return line.mate > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, line.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}
export function formatEval(line) {
  if (!line) return '0.0';
  if (line.over) return line.over;
  if (line.mate !== undefined) return `${line.mate < 0 ? '-' : ''}M${Math.abs(line.mate)}`;
  return `${line.cp > 0 ? '+' : ''}${(line.cp / 100).toFixed(line.cp > -1000 && line.cp < 1000 ? 2 : 1)}`;
}
export const moveAccuracy = loss => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

// Quanto o lado que joga ganha capturando em sq, com trocas até o fim.
function exchange(chess, sq, depth = 0) {
  const caps = chess.moves({ verbose: true }).filter(m => m.to === sq && m.captured);
  if (!caps.length || depth > 8) return 0;
  const m = caps.reduce((a, b) => (VALUE[a.piece] <= VALUE[b.piece] ? a : b));
  chess.move(m);
  const gain = VALUE[m.captured] - exchange(chess, sq, depth + 1);
  chess.undo();
  return Math.max(0, gain);
}
/** O lance entrega material de verdade (pelo menos o valor de uma qualidade)? */
export function isSacrifice(move) {
  if (move.piece === 'k') return false;
  const chess = new Chess(move.after);
  const squares = new Set(chess.moves({ verbose: true }).filter(m => m.captured && m.captured !== 'p').map(m => m.to));
  let worst = 0;
  for (const sq of squares) worst = Math.max(worst, exchange(chess, sq));
  return worst - (move.captured ? VALUE[move.captured] : 0) >= 2;
}

export function terminalEval(chess) {
  if (chess.isCheckmate()) return chess.turn() === 'w' ? { mate: -0.5, over: '0-1' } : { mate: 0.5, over: '1-0' };
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { cp: 0, over: '½-½' };
  return null;
}

/**
 * Corrige o "efeito horizonte": se a posição seguinte mostra algo que o motor não viu antes
 * (um mate por sacrifício, por exemplo), a avaliação anterior passa a levar isso em conta.
 */
export function refine(moves, evals) {
  for (let i = moves.length - 1; i >= 0; i--) {
    const { lan, color } = moves[i], after = evals[i + 1][0], lines = evals[i];
    if (!after || !lines.length) continue;
    const pov = l => (color === 'w' ? winPct(l) : 100 - winPct(l));
    const old = lines.findIndex(l => l.pv?.[0] === lan);
    if (old < 0 ? pov(after) <= pov(lines[0]) + 1 : Math.abs(pov(after) - pov(lines[old])) <= 3) continue;
    const score = after.mate === undefined ? { cp: after.cp } : { mate: after.over ? Math.sign(after.mate) : after.mate + ((color === 'w') === after.mate > 0 ? Math.sign(after.mate) : 0) };
    const line = { ...score, pv: [lan, ...(after.pv ?? [])], depth: after.depth };
    if (old < 0) lines.unshift(line); else lines[old] = line;
    lines.sort((a, b) => pov(b) - pov(a));
    lines.length = Math.min(lines.length, 2);
  }
  return evals;
}

/** Classifica cada lance. evals[i] = linhas do motor na posição antes do lance i. */
export function classify(moves, evals) {
  const { name: opening, book } = new Chess().fen() === moves[0].before ? findOpening(moves.map(m => m.san)) : { name: null, book: 0 };
  const out = [];
  moves.forEach((m, i) => {
    const [best, second] = evals[i], sign = m.color === 'w' ? 1 : -1;
    const pov = line => (sign > 0 ? winPct(line) : 100 - winPct(line));
    const before = pov(best), after = pov(evals[i + 1][0]);
    const isBest = best?.pv?.[0] === m.lan;
    const loss = isBest ? 0 : Math.max(0, before - after);
    const gap = second ? before - pov(second) : 0;
    const prev = moves[i - 1], recapture = prev?.captured && prev.to === m.to;
    const legal = new Chess(m.before).moves().length;
    let cls;
    if (i < book) cls = 'book';
    else if (legal === 1) cls = 'forced';
    else if (loss <= 2) {
      const onlyMate = isBest && best.mate * sign > 0 && !(second?.mate * sign > 0);
      if ((onlyMate || (before < 97 && after >= 45 && (!second || pov(second) < 97))) && isSacrifice(m)) cls = 'brilliant';
      else if (isBest && gap >= 12 && !recapture && after >= 35 && before < 99.5) cls = 'great';
      else cls = isBest ? 'best' : 'excellent';
    } else if (loss <= 5) cls = 'good';
    else if (loss <= 10) cls = 'inaccuracy';
    else {
      const gift = ['mistake', 'blunder', 'miss'].includes(out[i - 1]?.cls);
      cls = gift && after >= 40 ? 'miss' : loss <= 20 ? 'mistake' : 'blunder';
    }
    out.push({ cls, loss, accuracy: moveAccuracy(loss), best: best?.pv?.[0], text: explain(m, cls, best, evals[i + 1][0], opening) });
  });
  return { moves: out, opening, book, white: summary(out.filter((_, i) => moves[i].color === 'w')), black: summary(out.filter((_, i) => moves[i].color === 'b')) };
}
function summary(mine) {
  const counts = {};
  for (const m of mine) counts[m.cls] = (counts[m.cls] ?? 0) + 1;
  if (!mine.length) return { accuracy: null, counts };
  const mean = mine.reduce((s, m) => s + m.accuracy, 0) / mine.length;
  const harmonic = mine.length / mine.reduce((s, m) => s + 1 / Math.max(5, m.accuracy), 0);
  return { accuracy: (mean + harmonic) / 2, counts };
}

export function lineToSan(fen, pv, max = 8) {
  const c = new Chess(fen), out = [];
  for (const u of pv.slice(0, max)) {
    try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); } catch { break; }
  }
  return out;
}

function explain(m, cls, best, after, opening) {
  const sign = m.color === 'w' ? 1 : -1;
  const bestMove = best?.pv && lineToSan(m.before, best.pv, 1)[0];
  const alt = bestMove && bestMove.lan !== m.lan ? ` O melhor era {${bestMove.san}}.` : '';
  const reply = after?.pv && lineToSan(m.after, after.pv, 1)[0];
  if (m.san.endsWith('#')) return 'Xeque-mate! Fim de jogo.';
  switch (cls) {
    case 'book': return opening ? `Lance de teoria: ${opening}.` : 'Lance de teoria.';
    case 'forced': return 'Era o único lance possível.';
    case 'brilliant': return 'Sacrifício que funciona! Você entrega material e fica com uma posição boa.';
    case 'great': return 'Você achou o único lance bom desta posição.';
    case 'best': return after?.mate * sign > 0 ? `Melhor lance. O mate sai em ${Math.abs(after.mate)}.` : 'Era o melhor lance da posição.';
    case 'excellent': return `Quase tão bom quanto o melhor.${alt}`;
    case 'good': return `Lance razoável, mas havia opção melhor.${alt}`;
  }
  let why = '';
  if (after?.mate * sign < 0) why = ` Permite mate em ${Math.abs(after.mate)}.`;
  else if (best?.mate * sign > 0) why = ` Deixa escapar um mate em ${Math.abs(best.mate)}.`;
  else if (reply?.captured && VALUE[reply.captured] >= 3 && exchange(new Chess(m.after), reply.to) > (m.captured ? VALUE[m.captured] : 0)) why = ` Com {${reply.san}}, o adversário ganha ${PIECE[reply.captured]}.`;
  else if (reply) why = ` A melhor resposta é {${reply.san}}.`;
  if (cls === 'miss') why = ` O adversário errou e dava para aproveitar.${why}`;
  const head = { inaccuracy: 'Lance impreciso.', mistake: 'Isso é um erro.', miss: 'Chance perdida.', blunder: 'Capivarada!' }[cls];
  return head + why + alt;
}

/** Analisa a partida inteira com o Stockfish. signal.aborted interrompe. */
export async function reviewGame(engine, moves, { depth = 14, onProgress, signal } = {}) {
  const fens = [moves[0].before, ...moves.map(m => m.after)], evals = [];
  for (let i = 0; i < fens.length; i++) {
    const over = terminalEval(new Chess(fens[i]));
    if (over) evals.push([over]);
    else {
      const r = await engine.go(fens[i], { depth, movetime: 4000, multipv: 2 });
      if (signal?.aborted || !r) return null;
      evals.push(r.lines);
    }
    onProgress?.((i + 1) / fens.length, evals);
  }
  refine(moves, evals);
  return { ...classify(moves, evals), evals, depth };
}
