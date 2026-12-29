import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { Chess } from 'chess.js';

// No navegador, chess.js é servido em /vendor; aqui aponta para o pacote.
registerHooks({ resolve: (s, c, next) => next(s.endsWith('/vendor/chess.js') ? 'chess.js' : s, c) });
const { classify, refine, winPct, isSacrifice, moveAccuracy } = await import('../public/js/review.js');
const { findOpening } = await import('../public/js/openings.js');
const { toMoves } = await import('../public/js/ui.js');

test('chance de vitória e precisão', () => {
  assert.equal(winPct({ cp: 0 }), 50); assert.equal(winPct({ mate: -3 }), 0); assert.ok(winPct({ cp: 100 }) > 58);
  assert.ok(moveAccuracy(0) > 99.9); assert.ok(moveAccuracy(30) < 30);
});
test('nome da abertura', () => {
  assert.deepEqual(findOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'h5']), { name: 'Ruy López', book: 5 });
  assert.deepEqual(findOpening(['h4']), { name: null, book: 0 });
});
test('sacrifício de verdade x troca simples', () => {
  const mv = (fen, san) => new Chess(fen).move(san);
  assert.equal(isSacrifice(mv('4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16', 'Qb8+')), true);
  assert.equal(isSacrifice(mv('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'exd5')), false);
});
test('capivarada, resposta punitiva e correção do horizonte', () => {
  const moves = toMoves(['h2h4', 'e7e5', 'g2g4', 'd8h4', 'h1h4']);
  const evals = [[{ cp: 20, pv: ['e2e4'] }], [{ cp: -60, pv: ['e7e5'] }], [{ cp: -50, pv: ['e2e3'] }], [{ cp: -200, pv: ['d7d5'] }], [{ cp: 900, pv: ['h1h4'] }], [{ cp: 900, pv: ['b8c6'] }]];
  const r = classify(moves, evals);
  assert.equal(r.moves[3].cls, 'blunder'); assert.match(r.moves[3].text, /ganha a dama/); assert.equal(r.moves[1].cls, 'best');
  const m = toMoves(['f2f3', 'e7e5']), e = [[{ cp: 0, pv: ['f2f3'] }, { cp: -10, pv: ['e2e4'] }], [{ cp: -900, pv: ['e7e5'] }], [{ cp: -900, pv: ['g2g4'] }]];
  refine(m, e);
  assert.equal(e[0][0].pv[0], 'e2e4'); assert.equal(e[0][1].cp, -900);
});
