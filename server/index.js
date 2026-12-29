import { createApp } from './app.js';

const { server, close } = await createApp(process.env);
const port = Number(process.env.PORT || 3000);
server.listen(port, () => {
  console.log(`Xeque no ar: http://localhost:${port}`);
  if (!process.env.GOOGLE_CLIENT_ID) console.log('- Login com Google desligado: defina GOOGLE_CLIENT_ID no .env');
  if (!process.env.SMTP_HOST && !process.env.BREVO_API_KEY) console.log('- Envio de e-mail desligado: no seu computador, os códigos de e-mail aparecem aqui no terminal');
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => close().then(() => process.exit(0)));
