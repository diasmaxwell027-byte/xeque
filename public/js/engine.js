// Conversa com o Stockfish 19 (WASM) rodando num Web Worker.
export class Engine {
  constructor(file = 'stockfish-19-lite-single.js') {
    this.worker = new Worker(`vendor/${file}`);
    this.job = null;
    this.chain = Promise.resolve();
    this.ticket = 0;
    this.options = {};
    this.ready = new Promise((ok, fail) => {
      this.worker.onerror = e => { fail(new Error('Não foi possível carregar o Stockfish.')); this.job?.done(null); e.preventDefault?.(); };
      this.waiters = { uciok: () => { this.send('isready'); }, readyok: ok };
    });
    this.ready.catch(() => {});
    this.worker.onmessage = e => String(e.data).split('\n').forEach(l => this.read(l));
    this.send('uci');
  }
  send(cmd) { this.worker.postMessage(cmd); }
  read(line) {
    if (this.waiters[line]) return this.waiters[line]();
    const job = this.job;
    if (!job) return;
    if (line.startsWith('bestmove')) {
      this.job = null;
      const best = line.split(' ')[1];
      return job.done({ best: best === '(none)' ? null : best, lines: job.lines.filter(Boolean), depth: job.depth });
    }
    const m = /^info .*?\bdepth (\d+).*?\bmultipv (\d+).*?\bscore (cp|mate) (-?\d+)( (?:lower|upper)bound)?.*? pv (.+)$/.exec(line);
    if (!m || m[5]) return;
    const sign = job.turn === 'w' ? 1 : -1, v = Number(m[4]) * sign;
    job.depth = Number(m[1]);
    job.lines[m[2] - 1] = { [m[3]]: v, pv: m[6].split(' '), depth: job.depth };
    job.onInfo?.({ lines: job.lines.filter(Boolean), depth: job.depth });
  }
  set(options) {
    for (const [k, v] of Object.entries(options)) if (this.options[k] !== v) { this.options[k] = v; this.send(`setoption name ${k} value ${v}`); }
  }
  /** Avalia uma posição. Placar sempre do ponto de vista das brancas. Uma chamada nova interrompe a anterior. */
  go(fen, { depth, movetime, multipv = 1, options = {}, onInfo } = {}) {
    const ticket = ++this.ticket;
    if (this.job) this.send('stop');
    const run = async () => {
      await this.ready;
      if (ticket !== this.ticket) return null;
      return new Promise(done => {
        this.set({ MultiPV: multipv, UCI_LimitStrength: false, 'Skill Level': 20, ...options });
        this.job = { lines: [], depth: 0, turn: fen.split(' ')[1], done, onInfo };
        this.send(`position fen ${fen}`);
        this.send(`go${depth ? ` depth ${depth}` : ''}${movetime ? ` movetime ${movetime}` : ''}${!depth && !movetime ? ' infinite' : ''}`);
      }).then(r => (ticket === this.ticket ? r : null));
    };
    return (this.chain = this.chain.then(run, run));
  }
  stop() { this.ticket++; if (this.job) this.send('stop'); }
  destroy() { this.ticket++; this.job?.done(null); this.job = null; this.worker.terminate(); }
}
