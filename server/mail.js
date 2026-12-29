import nodemailer from 'nodemailer';

/**
 * Envio de códigos: Brevo (API por https; serve onde SMTP é bloqueado, como no Render grátis) ou SMTP.
 * Sem nenhum dos dois, o código aparece no terminal: só para uso no seu computador.
 */
export function createMailer(env, fetcher = fetch) {
  if (env.BREVO_API_KEY) {
    return async (to, subject, textContent) => {
      const r = await fetcher('https://api.brevo.com/v3/smtp/email', {
        method: 'POST', signal: AbortSignal.timeout(15e3),
        headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sender: { name: 'Xeque', email: env.MAIL_FROM }, to: [{ email: to }], subject, textContent }),
      });
      if (!r.ok) throw new Error(`Brevo respondeu ${r.status}: ${(await r.text()).slice(0, 200)}`);
    };
  }
  if (env.SMTP_HOST) {
    const port = Number(env.SMTP_PORT || 587);
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST, port, secure: port === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
    return (to, subject, text) => transport.sendMail({ from: env.MAIL_FROM || env.SMTP_USER, to, subject, text });
  }
  return async (to, subject, text) => console.log(`\n[e-mail não enviado: envio não configurado]\nPara: ${to}\n${subject}\n${text}\n`);
}
