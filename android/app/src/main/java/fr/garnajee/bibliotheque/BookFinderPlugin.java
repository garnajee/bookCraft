package fr.garnajee.bibliotheque;

import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import okhttp3.Cookie;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** Local, anonymous BookFinder session; no server or bundled browser engine is required. */
@CapacitorPlugin(name = "BookFinder")
public class BookFinderPlugin extends Plugin {
    private static final String ORIGIN = "https://www.bookfinder.com";
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile long blockedUntil;
    private volatile WebView renewalView;
    private volatile CountDownLatch renewalReady;
    private volatile AtomicBoolean renewalFinished;
    private volatile AtomicReference<Exception> renewalFailure;
    private Runnable renewalPoll;
    private volatile boolean paused;
    private String userAgent;
    private OkHttpClient client;

    @Override public void load() {
        userAgent = WebSettings.getDefaultUserAgent(getContext());
        CookieManager cookies = CookieManager.getInstance();
        client = new OkHttpClient.Builder()
            .connectTimeout(5, TimeUnit.SECONDS).readTimeout(5, TimeUnit.SECONDS)
            .callTimeout(6, TimeUnit.SECONDS).followRedirects(false)
            .cookieJar(new CookieJar() {
                public void saveFromResponse(HttpUrl url, List<Cookie> values) {
                    for (Cookie cookie : values) cookies.setCookie(url.toString(), cookie.toString());
                }
                public List<Cookie> loadForRequest(HttpUrl url) {
                    List<Cookie> out = new ArrayList<>();
                    String raw = cookies.getCookie(url.toString());
                    if (raw != null) for (String part : raw.split(";")) {
                        Cookie cookie = Cookie.parse(url, part.trim());
                        if (cookie != null) out.add(cookie);
                    }
                    return out;
                }
            }).build();
    }

    @PluginMethod public void lookup(PluginCall call) {
        String isbn = call.getString("isbn", "");
        String locale = call.getString("locale", "en-US");
        if (!validIsbn(isbn)) { call.reject("Invalid ISBN"); return; }
        boolean french = locale.toLowerCase(java.util.Locale.ROOT).startsWith("fr");
        String url = Uri.parse(ORIGIN + "/isbn/" + isbn + "/").buildUpon()
            .appendQueryParameter("isbn", isbn).appendQueryParameter("language", french ? "FR" : "EN")
            .appendQueryParameter("currency", french ? "EUR" : "USD")
            .appendQueryParameter("destination", french ? "FR" : "US")
            .appendQueryParameter("mode", "ADVANCED").build().toString();
        io.execute(() -> {
            if (paused) { cancelled(call); return; }
            if (System.currentTimeMillis() < blockedUntil) { unavailable(call); return; }
            try {
                JSObject result = fetch(url, french ? "fr-FR" : "en-US");
                int status = result.getInteger("status", 0);
                String action = result.getString("action", "");
                if ("captcha".equalsIgnoreCase(action) || status == 429) { unavailable(call); return; }
                if (status == 202 || status == 401 || status == 403 || "challenge".equalsIgnoreCase(action)) {
                    renew(url);
                    result = fetch(url, french ? "fr-FR" : "en-US");
                    status = result.getInteger("status", 0);
                    if (status == 202 || status == 401 || status == 403 || status == 429 || !result.getString("action", "").isEmpty()) {
                        unavailable(call); return;
                    }
                }
                if (status == 200) {
                    org.json.JSONObject record = BookFinderMetadata.parse(result.getString("text", ""), isbn);
                    result.put("status", record == null ? 404 : 200);
                    result.put("text", record == null ? "null" : record.toString());
                }
                call.resolve(result);
            } catch (Exception error) { if (paused) cancelled(call); else unavailable(call); }
        });
    }

    private JSObject fetch(String url, String locale) throws Exception {
        Request request = new Request.Builder().url(url).header("User-Agent", userAgent)
            .header("Accept", "text/html").header("Accept-Language", locale).build();
        try (Response response = client.newCall(request).execute()) {
            ResponseBody body = response.body();
            String html = "";
            if (body != null) {
                if (body.contentLength() > 2 * 1024 * 1024) throw new IllegalStateException("Response too large");
                try (InputStream input = body.byteStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                    byte[] buffer = new byte[16384];
                    int n;
                    while ((n = input.read(buffer)) != -1) {
                        if (out.size() + n > 2 * 1024 * 1024) throw new IllegalStateException("Response too large");
                        out.write(buffer, 0, n);
                    }
                    html = out.toString(StandardCharsets.UTF_8.name());
                }
            }
            JSObject result = new JSObject();
            result.put("status", response.code());
            result.put("action", response.header("x-amzn-waf-action", ""));
            result.put("text", html);
            JSObject headers = new JSObject();
            headers.put("x-amzn-waf-action", response.header("x-amzn-waf-action", ""));
            result.put("headers", headers);
            return result;
        }
    }

    private void renew(String url) throws Exception {
        CountDownLatch ready = new CountDownLatch(1);
        AtomicBoolean finished = new AtomicBoolean(false);
        AtomicReference<Exception> failure = new AtomicReference<>();
        renewalReady = ready;
        renewalFinished = finished;
        renewalFailure = failure;
        CookieManager cookies = CookieManager.getInstance();
        String previous = token(cookies.getCookie(ORIGIN));
        main.post(() -> {
            try {
                if (paused || finished.get()) { failure.set(new InterruptedException()); ready.countDown(); return; }
                // This WebView has no Capacitor/JavaScript bridge and no access to local files.
                WebView web = new WebView(getContext());
                renewalView = web;
                web.getSettings().setJavaScriptEnabled(true);
                web.getSettings().setDomStorageEnabled(true);
                web.getSettings().setAllowFileAccess(false);
                web.getSettings().setAllowContentAccess(false);
                web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
                web.getSettings().setUserAgentString(userAgent);
                web.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        String host = request.getUrl().getHost();
                        return request.isForMainFrame() && !("https".equals(request.getUrl().getScheme()) && "www.bookfinder.com".equals(host));
                    }
                });
                web.layout(0, 0, 1024, 768);
                web.loadUrl(url);
                Runnable poll = new Runnable() {
                    @Override public void run() {
                        if (finished.get()) return;
                        String current = token(cookies.getCookie(ORIGIN));
                        if (!current.isEmpty() && !current.equals(previous)) {
                            finished.set(true);
                            ready.countDown();
                        } else main.postDelayed(this, 200);
                    }
                };
                renewalPoll = poll;
                main.post(poll);
            } catch (Exception error) { failure.set(error); ready.countDown(); }
        });
        try {
            if (!ready.await(15, TimeUnit.SECONDS)) throw new IllegalStateException("Session renewal timed out");
            if (failure.get() != null) throw failure.get();
        } finally {
            finished.set(true);
            renewalReady = null;
            main.post(this::closeView);
        }
    }

    private void closeView() {
        if (renewalPoll != null) { main.removeCallbacks(renewalPoll); renewalPoll = null; }
        WebView web = renewalView;
        renewalView = null;
        if (web != null) { web.stopLoading(); web.destroy(); }
    }

    private void unavailable(PluginCall call) {
        blockedUntil = System.currentTimeMillis() + 300000;
        JSObject result = new JSObject();
        result.put("status", 202);
        result.put("text", "");
        JSObject headers = new JSObject();
        headers.put("x-amzn-waf-action", "challenge");
        result.put("headers", headers);
        call.resolve(result);
    }

    private void cancelled(PluginCall call) {
        JSObject result = new JSObject();
        result.put("status", 499); result.put("text", ""); result.put("cancelled", true);
        call.resolve(result);
    }

    @Override protected void handleOnPause() {
        paused = true;
        if (client != null) client.dispatcher().cancelAll();
        if (renewalFinished != null) renewalFinished.set(true);
        if (renewalFailure != null) renewalFailure.set(new InterruptedException());
        if (renewalReady != null) renewalReady.countDown();
        main.post(this::closeView);
    }

    @Override protected void handleOnResume() { paused = false; }

    private static String token(String raw) {
        if (raw != null) for (String part : raw.split(";")) if (part.trim().startsWith("aws-waf-token=")) return part.trim();
        return "";
    }

    static boolean validIsbn(String isbn) {
        if (isbn == null || !isbn.matches("[0-9]{13}")) return false;
        int sum = 0;
        for (int i = 0; i < 13; i++) sum += (isbn.charAt(i) - '0') * (i % 2 == 0 ? 1 : 3);
        return sum % 10 == 0;
    }

    @Override protected void handleOnDestroy() {
        handleOnPause();
        io.shutdownNow();
        main.post(this::closeView);
    }
}
