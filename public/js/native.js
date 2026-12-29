import { $, esc } from './ui.js';

/** Ponte com o aplicativo Android (null no navegador). */
export const native = window.XequeApp ?? null;
const waiting = {};
addEventListener('xeque-native', e => { const { type, ...data } = e.detail, w = waiting[type]; delete waiting[type]; w?.(data); });
/** Chama uma função do app e espera a resposta dela. */
export const ask = (method, ...args) => new Promise(ok => { waiting[method]?.({ error: '' }); waiting[method] = ok; native[method](...args); });

let waking = null, failed = false;
/** Chama o servidor, que pode levar cerca de um minuto para acordar. Devolve true se respondeu. */
const wake = () => (waking ??= ask('wake').then(r => { failed = !r.ready; waking = null; return !!r.ready; }));
const enter = () => native.openServer(location.hash.slice(1));

/** Ao abrir o app: troca para o modo online assim que o servidor responder, sem interromper quem já está jogando. */
export async function autoConnect() {
  if (!native?.getServer()) return;
  if (await wake() && /^#?(inicio)?$/.test(location.hash)) enter();
}

/** Tela mostrada no lugar do login e do online enquanto o app não está conectado. */
export function connectScreen(root, title) {
  let dead = false;
  root.className = 'narrow';
  const form = () => {
    root.innerHTML = `<h1>${title}</h1><p>Digite o endereço do servidor do Xeque para jogar online.</p>
      <form><label for="srv">Endereço do servidor</label><input id="srv" type="url" inputmode="url" autocapitalize="off" autocomplete="off" placeholder="https://" value="${esc(native.getServer())}" required><p class="err" role="alert"></p><button class="btn big">Conectar</button></form>
      <a class="btn alt" href="#computador">Jogar contra o computador</a>`;
    $('form', root).noValidate = true;
  };
  const retry = () => {
    root.innerHTML = `<h1>${title}</h1><p>O servidor não respondeu. Confira sua internet e tente de novo.</p><button class="btn big" data-act="retry">Tentar de novo</button>
      <a class="btn alt" href="#computador">Jogar contra o computador</a><button class="plain" data-act="change">Usar outro servidor</button>`;
  };
  const connect = async () => {
    root.innerHTML = `<h1>${title}</h1><div class="seek"><div class="pulse"></div><p role="status">Conectando… Se ninguém jogou há pouco, o servidor leva cerca de um minuto para acordar.</p></div><a class="btn alt" href="#computador">Jogar contra o computador</a>`;
    const ok = await wake();
    if (dead) return;
    if (ok) enter(); else retry();
  };
  root.onclick = e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'retry') connect();
    if (act === 'change') form();
  };
  root.onsubmit = async e => {
    e.preventDefault();
    const b = $('form .btn', root), err = $('.err', root);
    b.disabled = true; b.textContent = 'Conectando…'; err.textContent = '';
    const r = await ask('setServer', $('#srv', root).value.trim(), location.hash.slice(1));
    if (!dead && r.error) { err.textContent = r.error; b.disabled = false; b.textContent = 'Conectar'; }
  };
  if (!native.getServer()) form(); else if (failed && !waking) retry(); else connect();
  return { destroy() { dead = true; } };
}
