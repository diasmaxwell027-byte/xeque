package app.xeque.xadrez;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/** Mostra o Xeque: do servidor escolhido, ou a cópia que vem dentro do app (funciona sem internet). */
public class MainActivity extends Activity {
    // Endereço fictício (.invalid nunca existe na internet): os pedidos são atendidos pelos arquivos do app.
    private static final String LOCAL_HOST = "app.xeque.invalid";
    private static final String LOCAL = "https://" + LOCAL_HOST + "/";
    private static final Map<String, String> MIME = Map.of("html", "text/html", "js", "text/javascript", "css", "text/css",
            "svg", "image/svg+xml", "wasm", "application/wasm", "woff2", "font/woff2", "txt", "text/plain");

    private WebView web;
    private SharedPreferences prefs;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("xeque", MODE_PRIVATE);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.deep));
        FrameLayout root = new FrameLayout(this);
        root.addView(web);
        root.setOnApplyWindowInsetsListener(this::fitInsets);
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new Client());
        web.addJavascriptInterface(new Bridge(), "XequeApp");
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);

        warnOldWebView();
        web.loadUrl(LOCAL); // abre na hora; a página chama wake() e passa para o servidor quando ele responder
    }

    @SuppressWarnings("deprecation")
    private WindowInsets fitInsets(View v, WindowInsets in) {
        if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        }
        v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
        return in.consumeSystemWindowInsets();
    }

    private void goBack() { if (web.canGoBack()) web.goBack(); else moveTaskToBack(true); }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() { goBack(); }

    @Override
    protected void onDestroy() { web.destroy(); super.onDestroy(); }

    /** A página usa recursos do Chromium 108 ou mais novo; o WebView é atualizado pela Play Store. */
    private void warnOldWebView() {
        android.content.pm.PackageInfo p = WebView.getCurrentWebViewPackage();
        try {
            if (p != null && Integer.parseInt(p.versionName.split("\\.")[0]) < 108)
                Toast.makeText(this, "Atualize o \"Android System WebView\" na Play Store para o Xeque funcionar bem.", Toast.LENGTH_LONG).show();
        } catch (NumberFormatException ignored) { }
    }

    private String server() { return prefs.getString("server", BuildConfig.SERVER_URL); }

    private void openFresh(String url) {
        web.loadUrl(url);
        web.postDelayed(web::clearHistory, 1500); // "voltar" não deve cair no modo anterior
    }

    private void reply(String type, String key, Object value) {
        try {
            String json = new JSONObject().put("type", type).put(key, value).toString();
            runOnUiThread(() -> web.evaluateJavascript("dispatchEvent(new CustomEvent('xeque-native',{detail:" + json + "}))", null));
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }

    /** Completa e confere o endereço. http só vale na rede local; fora dela, exige https. */
    static String normalize(String text) {
        String t = text.trim();
        if (!t.contains("://")) t = (isPrivate(t.split("[:/]")[0]) ? "http://" : "https://") + t;
        Uri u = Uri.parse(t);
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(), host = u.getHost();
        if (host == null || host.isEmpty() || u.getUserInfo() != null) return null;
        if (!scheme.equals("https") && !(scheme.equals("http") && isPrivate(host))) return null;
        return scheme + "://" + host.toLowerCase() + (u.getPort() > 0 ? ":" + u.getPort() : "");
    }
    static boolean isPrivate(String host) {
        return host.equals("localhost") || host.matches("(10|127)(\\.\\d{1,3}){3}|192\\.168(\\.\\d{1,3}){2}|172\\.(1[6-9]|2\\d|3[01])(\\.\\d{1,3}){2}");
    }

    private static boolean isXeque(String server) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(server + "/api/me").openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(60000); // hospedagens gratuitas demoram para acordar
            c.setInstanceFollowRedirects(false);
            if (c.getResponseCode() != 200) return false;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            try (InputStream in = c.getInputStream()) { for (int n; out.size() < 65536 && (n = in.read(buf)) > 0; ) out.write(buf, 0, n); }
            return new JSONObject(out.toString("UTF-8")).has("googleClientId");
        } catch (IOException | JSONException e) {
            return false;
        } finally { if (c != null) c.disconnect(); }
    }

    /** Funções que a página pode chamar (window.XequeApp). */
    private class Bridge {
        @JavascriptInterface
        public String getServer() { return server(); }

        @JavascriptInterface
        public void setServer(String text, String hash) {
            String url = normalize(text);
            if (url == null) { reply("setServer", "error", "Endereço inválido. Use https://, ou http:// só na sua rede local."); return; }
            new Thread(() -> {
                if (!isXeque(url)) { reply("setServer", "error", "Não encontrei um servidor do Xeque nesse endereço."); return; }
                prefs.edit().putString("server", url).apply();
                runOnUiThread(() -> openFresh(url + "/#" + Uri.encode(hash)));
            }).start();
        }

        /** Espera o servidor responder; hospedagens gratuitas levam cerca de um minuto para acordar. */
        @JavascriptInterface
        public void wake() {
            String url = server();
            new Thread(() -> {
                long end = System.currentTimeMillis() + 90000;
                boolean ready;
                while (!(ready = isXeque(url)) && System.currentTimeMillis() < end) {
                    try { Thread.sleep(3000); } catch (InterruptedException e) { break; }
                }
                reply("wake", "ready", ready);
            }).start();
        }

        @JavascriptInterface
        public void openServer(String hash) { runOnUiThread(() -> openFresh(server() + "/#" + Uri.encode(hash))); }

        @JavascriptInterface
        public void clearServer() {
            prefs.edit().putString("server", "").apply();
            runOnUiThread(() -> openFresh(LOCAL));
        }

        @JavascriptInterface
        public void google(String clientId) { runOnUiThread(() -> googleSignIn(clientId)); }
    }

    private void googleSignIn(String clientId) {
        GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(new GetSignInWithGoogleOption.Builder(clientId).build()).build();
        CredentialManager.create(this).getCredentialAsync(this, request, new CancellationSignal(), getMainExecutor(),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse r) {
                        if (GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(r.getCredential().getType()))
                            reply("google", "credential", GoogleIdTokenCredential.createFrom(r.getCredential().getData()).getIdToken());
                        else reply("google", "error", "O Google devolveu um tipo de conta desconhecido.");
                    }
                    @Override
                    public void onError(GetCredentialException e) {
                        reply("google", "error", e instanceof GetCredentialCancellationException ? "" : "Não foi possível entrar com o Google neste aparelho.");
                    }
                });
    }

    private class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!LOCAL_HOST.equals(u.getHost())) return null;
            String path = u.getPath() == null || u.getPath().equals("/") ? "/index.html" : u.getPath();
            String type = MIME.getOrDefault(path.substring(path.lastIndexOf('.') + 1), "application/octet-stream");
            try {
                return new WebResourceResponse(type, type.startsWith("text") || type.contains("svg") ? "utf-8" : null, getAssets().open("www" + path));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Map.of(), new ByteArrayInputStream("".getBytes(StandardCharsets.UTF_8)));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            String server = server();
            if (LOCAL_HOST.equals(u.getHost())) return false;
            if (!server.isEmpty() && (u.getScheme() + "://" + u.getEncodedAuthority()).equals(server)) return false;
            if (r.isForMainFrame() && ("https".equals(u.getScheme()) || "http".equals(u.getScheme()))) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) { }
            }
            return true;
        }

        private void fallBack(WebResourceRequest r) {
            if (!r.isForMainFrame() || LOCAL_HOST.equals(r.getUrl().getHost())) return;
            Toast.makeText(MainActivity.this, "Sem conexão com o servidor. Abrindo o modo sem internet.", Toast.LENGTH_LONG).show();
            openFresh(LOCAL);
        }
        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { fallBack(r); }
        @Override
        public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) { fallBack(r); }

        @Override
        public void doUpdateVisitedHistory(WebView v, String url, boolean reload) {
            // Mantém a tela acesa enquanto há um tabuleiro aberto.
            boolean board = url.contains("#partida") || url.contains("#computador") || url.contains("#online");
            if (board) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }

        @Override
        public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { recreate(); return true; }
    }
}
