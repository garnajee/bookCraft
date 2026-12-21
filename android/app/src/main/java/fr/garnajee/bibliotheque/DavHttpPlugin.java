package fr.garnajee.bibliotheque;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Iterator;
import java.util.concurrent.TimeUnit;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Native HTTP for WebDAV/Nextcloud: any method (PROPFIND, MKCOL…), no browser CORS restriction.
 * The WebView cannot reach servers that do not send CORS headers (Nextcloud by default).
 */
@CapacitorPlugin(name = "DavHttp")
public class DavHttpPlugin extends Plugin {

    private final OkHttpClient client = new OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build();

    @PluginMethod
    public void request(PluginCall call) {
        String url = call.getString("url");
        String method = call.getString("method", "GET").toUpperCase();
        JSObject headers = call.getObject("headers", new JSObject());
        String bodyB64 = call.getString("body");
        if (url == null) {
            call.reject("url required");
            return;
        }
        new Thread(() -> {
            try {
                Request.Builder rb = new Request.Builder().url(url);
                String contentType = "application/octet-stream";
                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String v = headers.getString(k);
                    if (v == null) continue;
                    if (k.equalsIgnoreCase("Content-Type")) contentType = v;
                    rb.header(k, v);
                }
                RequestBody body = null;
                if (bodyB64 != null) {
                    body = RequestBody.create(Base64.decode(bodyB64, Base64.NO_WRAP), MediaType.parse(contentType));
                } else if (method.equals("PUT") || method.equals("POST") || method.equals("PROPFIND") || method.equals("PROPPATCH")) {
                    body = RequestBody.create(new byte[0], MediaType.parse(contentType));
                }
                rb.method(method, body);
                try (Response res = client.newCall(rb.build()).execute()) {
                    JSObject out = new JSObject();
                    out.put("status", res.code());
                    JSObject h = new JSObject();
                    for (String name : res.headers().names()) h.put(name.toLowerCase(), res.header(name));
                    out.put("headers", h);
                    ResponseBody rbody = res.body();
                    byte[] bytes = rbody != null ? rbody.bytes() : new byte[0];
                    out.put("body", Base64.encodeToString(bytes, Base64.NO_WRAP));
                    call.resolve(out);
                }
            } catch (Exception e) {
                call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
            }
        }).start();
    }
}
