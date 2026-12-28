package fr.garnajee.bibliotheque;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** Self updates: private streaming download, signature validation, then Android's installer session. */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    static final String RESULT_ACTION = "fr.garnajee.bibliotheque.UPDATE_INSTALL_RESULT";
    static final String PREFS = "bookcraft.appUpdater";
    private static final long MAX_BYTES = 30000000;
    private static WeakReference<AppUpdaterPlugin> active = new WeakReference<>(null);
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private volatile int requestedSessionId = -1;
    private final OkHttpClient client = new OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS)
        .callTimeout(3, TimeUnit.MINUTES).followSslRedirects(false).build();

    @Override public void load() {
        active = new WeakReference<>(this);
        io.execute(() -> {
            File[] files = updateDir().listFiles();
            if (files != null) for (File file : files) file.delete();
            SharedPreferences p = prefs(getContext());
            try {
                PackageInfo installed = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
                if (installed.versionName.equals(p.getString("version", ""))) finish(getContext(), "idle", "");
                else if (!downloading.get() && p.getString("phase", "idle").equals("downloading")) finish(getContext(), "error", "interrupted");
                else if (p.getInt("sessionId", -1) >= 0 && getContext().getPackageManager().getPackageInstaller().getSessionInfo(p.getInt("sessionId", -1)) == null)
                    finish(getContext(), "error", "interrupted");
            } catch (Exception ignored) { }
        });
    }

    @PluginMethod public void getState(PluginCall call) { call.resolve(state(getContext())); }

    @PluginMethod public void start(PluginCall call) {
        String url = call.getString("url", "");
        String version = call.getString("version", "");
        String sha256 = call.getString("sha256", "").replaceFirst("^sha256:", "");
        long expectedSize = call.getLong("size", 0L);
        Uri uri = Uri.parse(url);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || version.isEmpty()) {
            call.reject("A trusted HTTPS update URL and version are required"); return;
        }
        SharedPreferences p = prefs(getContext());
        if (version.equals(p.getString("version", "")) && url.equals(p.getString("url", "")) && p.getInt("sessionId", -1) >= 0) {
            call.resolve(state(getContext())); return;
        }
        if (!downloading.compareAndSet(false, true)) { call.resolve(state(getContext())); return; }
        abandon(getContext());
        p.edit().putString("version", version).putString("url", url).putString("phase", "downloading").putString("error", "")
            .putLong("bytes", 0).putLong("total", expectedSize).apply();
        publish(getContext());
        call.resolve(state(getContext()));
        io.execute(() -> download(url, version, sha256, expectedSize));
    }

    private void download(String url, String version, String expectedHash, long expectedSize) {
        File apk = new File(updateDir(), "update.apk");
        int sessionId = -1;
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long count = 0;
            long lastProgress = 0;
            try (Response response = client.newCall(new Request.Builder().url(url).header("Accept", "application/vnd.android.package-archive,application/octet-stream").build()).execute()) {
                ResponseBody body = response.body();
                if (!response.isSuccessful() || body == null || !response.request().url().isHttps()) throw new UpdateError("download");
                long total = body.contentLength();
                if (total > MAX_BYTES || expectedSize > MAX_BYTES) throw new UpdateError("tooLarge");
                try (InputStream input = body.byteStream(); OutputStream output = new FileOutputStream(apk)) {
                    byte[] buffer = new byte[64 * 1024];
                    int n;
                    while ((n = input.read(buffer)) != -1) {
                        if (Thread.currentThread().isInterrupted()) throw new UpdateError("interrupted");
                        count += n;
                        if (count > MAX_BYTES) throw new UpdateError("tooLarge");
                        output.write(buffer, 0, n);
                        digest.update(buffer, 0, n);
                        long now = android.os.SystemClock.elapsedRealtime();
                        if (now - lastProgress >= 250) {
                            lastProgress = now;
                            prefs(getContext()).edit().putLong("bytes", count).putLong("total", total > 0 ? total : expectedSize).apply();
                            publish(getContext());
                        }
                    }
                }
                if (count == 0 || (total > 0 && total != count) || (expectedSize > 0 && expectedSize != count)) throw new UpdateError("incomplete");
            }
            if (!expectedHash.isEmpty() && !hex(digest.digest()).equalsIgnoreCase(expectedHash)) throw new UpdateError("checksum");
            validateApk(apk, version);
            PackageInstaller installer = getContext().getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setAppPackageName(getContext().getPackageName());
            params.setSize(apk.length());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
                params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            sessionId = installer.createSession(params);
            try (PackageInstaller.Session session = installer.openSession(sessionId);
                 InputStream input = new FileInputStream(apk);
                 OutputStream output = session.openWrite("base.apk", 0, apk.length())) {
                byte[] buffer = new byte[64 * 1024];
                int n;
                while ((n = input.read(buffer)) != -1) output.write(buffer, 0, n);
                session.fsync(output);
            }
            prefs(getContext()).edit().putInt("sessionId", sessionId).putString("phase", "ready")
                .putLong("bytes", count).putLong("total", count).apply();
            // Only Android's temporary install session remains, never a file in Downloads.
            apk.delete();
            publish(getContext());
        } catch (Exception error) {
            if (sessionId >= 0) try { getContext().getPackageManager().getPackageInstaller().abandonSession(sessionId); } catch (Exception ignored) { }
            finish(getContext(), "error", error instanceof UpdateError ? error.getMessage() : "download");
        } finally {
            apk.delete();
            downloading.set(false);
        }
    }

    @SuppressWarnings("deprecation") private void validateApk(File apk, String expectedVersion) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo incoming = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        PackageInfo installed = pm.getPackageInfo(getContext().getPackageName(), flags);
        if (incoming == null || !installed.packageName.equals(incoming.packageName)) throw new UpdateError("package");
        Signature[] a = Build.VERSION.SDK_INT >= 28 && incoming.signingInfo != null ? incoming.signingInfo.getApkContentsSigners() : incoming.signatures;
        Signature[] b = Build.VERSION.SDK_INT >= 28 && installed.signingInfo != null ? installed.signingInfo.getApkContentsSigners() : installed.signatures;
        if (a == null || b == null || a.length == 0 || b.length == 0 || !new HashSet<>(Arrays.asList(a)).equals(new HashSet<>(Arrays.asList(b))))
            throw new UpdateError("signature");
        if (!expectedVersion.equals(incoming.versionName)) throw new UpdateError("version");
        long incomingCode = Build.VERSION.SDK_INT >= 28 ? incoming.getLongVersionCode() : incoming.versionCode;
        long installedCode = Build.VERSION.SDK_INT >= 28 ? installed.getLongVersionCode() : installed.versionCode;
        if (incomingCode <= installedCode) throw new UpdateError("version");
    }

    @PluginMethod public void install(PluginCall call) {
        int sessionId = prefs(getContext()).getInt("sessionId", -1);
        if (sessionId < 0) { call.reject("No update is ready"); return; }
        requestedSessionId = sessionId;
        call.resolve(state(getContext()));
        if (getActivity() == null || getActivity().isFinishing()) return;
        getActivity().runOnUiThread(() -> {
            if (!getContext().getPackageManager().canRequestPackageInstalls()) {
                prefs(getContext()).edit().putString("phase", "permission").apply();
                publish(getContext());
                getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())));
            } else io.execute(this::commit);
        });
    }

    private void commit() {
        SharedPreferences p = prefs(getContext());
        int sessionId = p.getInt("sessionId", -1);
        if (sessionId < 0 || sessionId != requestedSessionId || p.getString("phase", "").equals("installing")) return;
        try {
            p.edit().putString("phase", "installing").apply();
            publish(getContext());
            Intent result = new Intent(getContext(), UpdateInstallReceiver.class).setAction(RESULT_ACTION).putExtra("bookcraft.sessionId", sessionId);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
            PendingIntent pending = PendingIntent.getBroadcast(getContext(), sessionId, result, flags);
            try (PackageInstaller.Session session = getContext().getPackageManager().getPackageInstaller().openSession(sessionId)) {
                session.commit(pending.getIntentSender());
            }
        } catch (Exception error) { finish(getContext(), "error", "install"); }
    }

    @Override protected void handleOnResume() {
        if (requestedSessionId >= 0 && prefs(getContext()).getInt("sessionId", -1) == requestedSessionId
            && prefs(getContext()).getString("phase", "").equals("permission") && getContext().getPackageManager().canRequestPackageInstalls())
            io.execute(this::commit);
    }

    @Override protected void handleOnDestroy() {
        requestedSessionId = -1;
        active = new WeakReference<>(null);
        client.dispatcher().cancelAll();
        io.shutdownNow();
    }

    private File updateDir() { File dir = new File(getContext().getCacheDir(), "app-updater"); dir.mkdirs(); return dir; }
    static SharedPreferences prefs(Context context) { return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    static JSObject state(Context context) {
        SharedPreferences p = prefs(context);
        JSObject state = new JSObject();
        state.put("phase", p.getString("phase", "idle")); state.put("version", p.getString("version", ""));
        state.put("url", p.getString("url", ""));
        state.put("bytes", p.getLong("bytes", 0)); state.put("total", p.getLong("total", 0));
        state.put("error", p.getString("error", ""));
        return state;
    }
    static void publish(Context context) {
        AppUpdaterPlugin plugin = active.get();
        if (plugin != null) plugin.notifyListeners("state", state(context));
    }
    static void abandon(Context context) {
        int id = prefs(context).getInt("sessionId", -1);
        if (id >= 0) try { context.getPackageManager().getPackageInstaller().abandonSession(id); } catch (Exception ignored) { }
        prefs(context).edit().remove("sessionId").apply();
    }
    static void finish(Context context, String phase, String error) {
        abandon(context);
        prefs(context).edit().putString("phase", phase).putString("error", error).apply();
        publish(context);
    }
    private static String hex(byte[] value) {
        StringBuilder out = new StringBuilder();
        for (byte b : value) out.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
        return out.toString();
    }
    private static class UpdateError extends Exception { UpdateError(String code) { super(code); } }
}
