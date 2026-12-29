const FILES = 'abcdefgh';
const NAMES = { p: 'peão', n: 'cavalo', b: 'bispo', r: 'torre', q: 'dama', k: 'rei' };

function parseFen(fen) {
  const map = new Map();
  fen.split(' ')[0].split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) if (ch > '0' && ch < '9') f += +ch; else map.set(FILES[f++] + (8 - r), (ch < 'a' ? 'w' : 'b') + ch.toUpperCase());
  });
  return map;
}
const dist = (a, b) => Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) + Math.abs(a[1] - b[1]);

/** Tabuleiro: arrastar, clicar, teclado, pré-lance, setas (botão direito) e animações. */
export class Board {
  constructor(el, { onMove, interactive = true } = {}) {
    this.el = el; this.onMove = onMove;
    this.state = { fen: '', flip: false, last: null, check: null, movable: null, dests: new Map(), arrows: [], badge: null, premovable: false };
    this.pieces = new Map(); this.selected = null; this.premove = null; this.marks = new Set(); this.drawn = [];
    el.classList.add('board');
    el.innerHTML = '<div class="squares"></div><div class="pieces"></div><svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg><div class="badge" hidden></div><div class="promo" hidden></div>';
    [this.sqEl, this.pcEl, this.svg, this.badgeEl, this.promoEl] = el.children;
    this.squares = new Map();
    for (let i = 0; i < 64; i++) {
      const s = document.createElement('div');
      this.sqEl.append(s);
    }
    this.layout();
    if (!interactive) return;
    el.tabIndex = 0;
    el.setAttribute('role', 'application');
    el.setAttribute('aria-label', 'Tabuleiro. Use as setas para escolher a casa e Enter para mover.');
    el.addEventListener('pointerdown', e => this.down(e));
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('keydown', e => this.key(e));
  }
  layout() {
    this.squares.clear();
    [...this.sqEl.children].forEach((s, i) => {
      const x = i % 8, y = i >> 3, sq = this.at(x, y);
      s.className = (x + y) % 2 ? 'dark' : 'light';
      s.innerHTML = (x === 0 ? `<i class="rank">${sq[1]}</i>` : '') + (y === 7 ? `<i class="file">${sq[0]}</i>` : '');
      this.squares.set(sq, s);
    });
  }
  at(x, y) { return this.state.flip ? FILES[7 - x] + (y + 1) : FILES[x] + (8 - y); }
  xy(sq) { const f = FILES.indexOf(sq[0]), r = 8 - sq[1]; return this.state.flip ? { x: 7 - f, y: 7 - r } : { x: f, y: r }; }
  place(el, sq) { const { x, y } = this.xy(sq); el.style.transform = `translate(${x * 100}%, ${y * 100}%)`; }

  set(next, { animate = true } = {}) {
    const prev = this.state;
    this.state = { ...prev, ...next };
    if (prev.flip !== this.state.flip) { this.layout(); animate = false; }
    if (prev.fen !== this.state.fen) { this.closePromo(); this.drawn = []; this.marks.clear(); if (!this.dragging) this.selected = null; }
    this.sync(animate);
    this.paint();
  }
  sync(animate) {
    const want = parseFen(this.state.fen), have = this.pieces, next = new Map(), missing = [];
    this.pcEl.classList.toggle('still', !animate || !!this.skipAnim);
    this.skipAnim = false;
    for (const [sq, code] of want) {
      const p = have.get(sq);
      if (p?.code === code) { next.set(sq, p); have.delete(sq); } else missing.push([sq, code]);
    }
    for (const [sq, code] of missing) {
      let from = null;
      for (const [s, p] of have) if (p.code === code && (!from || dist(s, sq) < dist(from, sq))) from = s;
      let p;
      if (from) { p = have.get(from); have.delete(from); } else {
        p = { code, el: document.createElement('div') };
        p.el.className = 'piece'; p.el.style.backgroundImage = `url(pieces/${code}.svg)`;
        this.pcEl.append(p.el);
      }
      next.set(sq, p);
    }
    for (const p of have.values()) p.el.remove();
    this.pieces = next;
    for (const [sq, p] of next) if (this.dragging?.piece !== p) this.place(p.el, sq);
  }
  paint() {
    const { last, check, dests, arrows, badge, movable } = this.state;
    const targets = this.selected && !this.isPre() ? dests.get(this.selected) ?? [] : [];
    for (const [sq, el] of this.squares) {
      const c = el.classList;
      c.toggle('last', !!last?.includes(sq));
      c.toggle('sel', sq === this.selected);
      c.toggle('check', sq === check);
      c.toggle('pre', !!this.premove && (this.premove.from === sq || this.premove.to === sq));
      c.toggle('mark', this.marks.has(sq));
      c.toggle('cursor', sq === this.cursor);
      const t = targets.includes(sq);
      c.toggle('dot', t && !this.pieces.has(sq));
      c.toggle('ring', t && this.pieces.has(sq));
    }
    for (const p of this.pieces.values()) p.el.classList.toggle('mine', p.code[0] === movable);
    this.svg.innerHTML = [...arrows, ...this.drawn].map(a => this.arrow(a)).join('');
    this.badgeEl.hidden = !badge;
    if (badge) {
      const { x, y } = this.xy(badge.sq);
      Object.assign(this.badgeEl.style, { left: `${(x + 1) * 12.5}%`, top: `${y * 12.5}%`, background: badge.color });
      this.badgeEl.textContent = badge.mark;
      this.badgeEl.classList.toggle('in', x === 7); this.badgeEl.classList.toggle('low', y === 0);
    }
  }
  arrow({ from, to, color = '#ffaa00' }) {
    const a = this.xy(from), b = this.xy(to), dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (!len) return '';
    const ux = dx / len, uy = dy / len, w = .1, h = .24, t = len - .36;
    const pt = (l, s) => `${(a.x + .5 + ux * l - uy * s).toFixed(3)},${(a.y + .5 + uy * l + ux * s).toFixed(3)}`;
    return `<polygon fill="${color}" points="${pt(.3, w)} ${pt(t, w)} ${pt(t, h)} ${pt(len, 0)} ${pt(t, -h)} ${pt(t, -w)} ${pt(.3, -w)}"/>`;
  }

  isPre() { return this.state.premovable && !this.state.dests.size; }
  canPick(sq) { return !!this.state.movable && this.pieces.get(sq)?.code[0] === this.state.movable && (this.state.dests.size > 0 || this.state.premovable); }
  sqAt(e) {
    const r = this.el.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * 8), y = Math.floor((e.clientY - r.top) / r.height * 8);
    return x < 0 || y < 0 || x > 7 || y > 7 ? null : this.at(x, y);
  }
  down(e) {
    if (this.promoEl.contains(e.target) || this.dragging) return;
    this.closePromo();
    const sq = this.sqAt(e);
    if (!sq) return;
    this.cursor = null;
    if (e.button === 2) return this.draw(e, sq);
    if (e.button) return;
    if (this.drawn.length || this.marks.size) { this.drawn = []; this.marks.clear(); }
    if (this.premove) this.premove = null;
    if (this.selected && this.selected !== sq && !this.canPick(sq)) { this.attempt(this.selected, sq); return; }
    if (this.selected && this.selected !== sq && this.state.dests.get(this.selected)?.includes(sq)) { this.attempt(this.selected, sq); return; }
    if (!this.canPick(sq)) { this.selected = null; return this.paint(); }
    e.preventDefault();
    this.el.focus({ preventScroll: true });
    const again = this.selected === sq, piece = this.pieces.get(sq), rect = this.el.getBoundingClientRect(), size = rect.width / 8;
    this.selected = sq;
    this.dragging = { piece };
    this.paint();
    let moved = false;
    const o = { x: e.clientX, y: e.clientY };
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (!moved && Math.hypot(ev.clientX - o.x, ev.clientY - o.y) < 5) return;
      moved = true;
      piece.el.classList.add('drag');
      piece.el.style.transform = `translate(${ev.clientX - rect.left - size / 2}px, ${ev.clientY - rect.top - size / 2}px)`;
    };
    const end = ev => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      this.dragging = null;
      piece.el.classList.remove('drag');
      const to = ev.type === 'pointerup' && moved ? this.sqAt(ev) : null;
      const here = [...this.pieces].find(([, p]) => p === piece)?.[0];
      if (here) { this.pcEl.classList.add('still'); this.place(piece.el, here); }
      if (!here) this.selected = null;
      else if (to && to !== here) { this.skipAnim = true; this.attempt(here, to); this.skipAnim = false; }
      else if (!moved && again) this.selected = null;
      this.paint();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  }
  draw(e, from) {
    const up = ev => {
      removeEventListener('pointerup', up);
      const to = this.sqAt(ev);
      if (!to) return;
      if (to === from) this.marks.has(from) ? this.marks.delete(from) : this.marks.add(from);
      else {
        const i = this.drawn.findIndex(a => a.from === from && a.to === to);
        i < 0 ? this.drawn.push({ from, to }) : this.drawn.splice(i, 1);
      }
      this.paint();
    };
    addEventListener('pointerup', up);
  }
  attempt(from, to) {
    this.selected = null;
    if (this.isPre()) { this.premove = { from, to }; return this.paint(); }
    if (!this.state.dests.get(from)?.includes(to)) return this.paint();
    const p = this.pieces.get(from);
    if (p.code[1] === 'P' && (to[1] === '8' || to[1] === '1')) { this.paint(); return this.askPromo(from, to, p.code[0]); }
    this.onMove?.(from + to);
  }
  /** Joga o pré-lance guardado, se ele for legal agora. */
  playPremove() {
    const p = this.premove; this.premove = null;
    if (p && this.state.dests.get(p.from)?.includes(p.to)) {
      const promo = this.pieces.get(p.from)?.code[1] === 'P' && '18'.includes(p.to[1]) ? 'q' : '';
      this.onMove?.(p.from + p.to + promo);
    } else this.paint();
  }
  askPromo(from, to, color) {
    const { x, y } = this.xy(to), el = this.promoEl;
    el.innerHTML = 'qnrb'.split('').map(t => `<button type="button" data-p="${t}" aria-label="Promover a ${NAMES[t]}" style="background-image:url(pieces/${color}${t.toUpperCase()}.svg)"></button>`).join('');
    Object.assign(el.style, { left: `${x * 12.5}%`, top: y === 0 ? '0' : 'auto', bottom: y === 0 ? 'auto' : '0' });
    el.hidden = false;
    el.onclick = e => { const t = e.target.dataset.p; if (t) { this.closePromo(); this.onMove?.(from + to + t); } };
    el.firstChild.focus();
  }
  closePromo() { this.promoEl.hidden = true; }
  key(e) {
    if (this.promoEl.contains(e.target)) { if (e.key === 'Escape') { this.closePromo(); this.el.focus(); } return; }
    if (e.key === 'Escape') { this.selected = this.premove = null; return this.paint(); }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (step && this.state.movable && !e.altKey) {
      e.preventDefault(); e.stopPropagation();
      const c = this.cursor ? this.xy(this.cursor) : { x: 4, y: 7 };
      if (this.cursor) { c.x = Math.min(7, Math.max(0, c.x + step[0])); c.y = Math.min(7, Math.max(0, c.y + step[1])); }
      this.cursor = this.at(c.x, c.y); this.paint();
    } else if ((e.key === 'Enter' || e.key === ' ') && this.cursor) {
      e.preventDefault();
      if (this.selected && this.selected !== this.cursor && !this.canPick(this.cursor)) this.attempt(this.selected, this.cursor);
      else { this.selected = this.selected === this.cursor || !this.canPick(this.cursor) ? null : this.cursor; this.paint(); }
    }
  }
}
