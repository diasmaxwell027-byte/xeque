# Xeque

Xadrez online em português: contas, partidas ao vivo, robôs e revisão com o Stockfish 19.

## Rodar no computador

Precisa do [Node.js](https://nodejs.org) 22.13 ou mais novo.

```
npm install
npm start
```

Abra http://localhost:3000. Sem configurar nada, já funciona: o código de confirmação do e-mail aparece no terminal.
Para jogar contra si mesmo e testar o modo online, crie duas contas, uma em cada navegador (ou janela anônima).

Para configurar, copie `.env.example` para `.env` e preencha.

## Login com Google

1. Abra https://console.cloud.google.com/apis/credentials e crie um projeto.
2. Configure a tela de consentimento (tipo externo) e publique.
3. Crie um **ID do cliente OAuth**, tipo **Aplicativo da Web**.
4. Em **Origens JavaScript autorizadas**, coloque o endereço do site. Para testar: `http://localhost` e `http://localhost:3000`.
5. Copie o ID para `GOOGLE_CLIENT_ID` no `.env` e reinicie. Não é preciso chave secreta.

## Códigos por e-mail

Preencha `SMTP_*` e `MAIL_FROM`. Com Gmail: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, seu endereço em `SMTP_USER`
e uma [senha de app](https://myaccount.google.com/apppasswords) em `SMTP_PASS`.

Em hospedagens que bloqueiam SMTP, como o Render grátis, use o [Brevo](https://www.brevo.com): `BREVO_API_KEY` e, em `MAIL_FROM`, o remetente confirmado lá. Sem nenhum dos dois, na internet o cadastro por e-mail fica desligado e só o Google aparece.

## Colocar na internet

### Grátis: Render + Neon

1. No [Neon](https://neon.com), crie um projeto (região US East) e copie a *connection string* (começa com `postgresql://`).
2. No [Render](https://dashboard.render.com), escolha **New > Blueprint**, conecte este repositório e preencha `DATABASE_URL` com esse texto e `GOOGLE_CLIENT_ID` com o ID do Google. O arquivo `render.yaml` cuida do resto.
3. No Google Cloud, coloque o endereço `https://...onrender.com` em **Origens JavaScript autorizadas**.

No plano grátis, o servidor dorme após 15 minutos sem uso e leva cerca de um minuto para acordar. As contas ficam no Neon e não se perdem.

### Outras hospedagens

Serve qualquer uma que rode Node ou Docker e aceite WebSocket. Defina:

- `PUBLIC_URL=https://seu-endereco` (cookies seguros e checagem de origem)
- `TRUST_PROXY=1` se houver um proxy na frente, o que é comum
- `DATABASE_URL` de um Postgres, ou `DB_DIR` apontando para um disco permanente (no Docker já é `/data/pg`)

Use uma única instância: as partidas em andamento ficam na memória, e reiniciar o servidor encerra as que estiverem abertas. As terminadas ficam no banco.

## Aplicativo Android

O APK leva o jogo dentro dele: robôs, revisão e análise funcionam sem internet. Ao abrir, ele se conecta sozinho ao servidor assim que ele responde. Para login e partidas online, toque em **Online** e digite o endereço do seu servidor. Endereços `http://` só são aceitos na rede local (por exemplo `http://192.168.0.10:3000`).

Para compilar (Android SDK 36 e Java 17 ou mais novo), abra a pasta `android/` no Android Studio ou use o Gradle 8.13+:

```
npm install
cd android
gradle assembleRelease -PserverUrl=https://seu-site.com
```

`-PserverUrl` é opcional e já deixa o app ligado ao seu servidor. O APK sai em `app/build/outputs/apk/release/`.

**Assinatura:** coloque `xeque.jks` e `keystore.properties` dentro de `android/`. Guarde esses dois arquivos: sem eles não dá para atualizar o app em quem já instalou. Não publique nem envie para ninguém.

**Login com Google no app:** além do ID "Aplicativo da Web" do servidor, crie no mesmo projeto do Google Cloud outro ID do tipo **Android**, com o pacote `app.xeque.xadrez` e o SHA-1 da sua assinatura. O da chave entregue com o APK é:

`3C:24:81:06:39:F5:BC:6A:22:0F:66:10:90:77:62:05:08:15:98:63`

## Como funciona

- `server/`: contas, banco SQLite e partidas. O servidor confere cada lance, conta os relógios e calcula o Elo (K 32 nas 30 primeiras, depois 16).
- `public/`: interface em JavaScript puro, sem etapa de build.
- O Stockfish roda no navegador de cada jogador. O padrão é a versão compacta; em Ajustes dá para usar a completa (95 MB).
- `npm test` roda os testes.

## Licença

GPL-3.0 ou posterior, porque inclui o [Stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0). Se você distribuir o site ou o app, ofereça também este código.
Fonte: Nunito (OFL). Peças: Colin M. L. Burnett, via [Chessground](https://github.com/lichess-org/chessground) (GPL-3.0). Regras: [chess.js](https://github.com/jhlywa/chess.js) (BSD-2).
