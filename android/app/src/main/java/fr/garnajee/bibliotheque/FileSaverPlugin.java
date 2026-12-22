package fr.garnajee.bibliotheque;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedOutputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Saves a file chosen by the user (Storage Access Framework, no storage permission needed).
 * The data comes in base64 chunks (open, write..., close) so memory stays bounded whatever the file size,
 * and everything is written on a background thread. One save at a time.
 */
@CapacitorPlugin(name = "FileSaver")
public class FileSaverPlugin extends Plugin {

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private OutputStream out; // only touched on the io thread
    private Uri uri;

    @PluginMethod
    public void open(PluginCall call) {
        String name = call.getString("name", "export");
        String mime = call.getString("mime", "application/octet-stream");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime);
        intent.putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(call, intent, "onPicked");
    }

    @ActivityCallback
    private void onPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            JSObject r = new JSObject();
            r.put("cancelled", true);
            call.resolve(r);
            return;
        }
        Uri target = data.getData();
        io.execute(() -> {
            try {
                closeQuietly();
                uri = target;
                // "wt": truncate when an existing file is overwritten.
                out = new BufferedOutputStream(getContext().getContentResolver().openOutputStream(target, "wt"), 64 * 1024);
                JSObject r = new JSObject();
                r.put("cancelled", false);
                call.resolve(r);
            } catch (Exception e) {
                call.reject(describe(e));
            }
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        String b64 = call.getString("data");
        io.execute(() -> {
            try {
                if (out == null) throw new IllegalStateException("no file open");
                out.write(Base64.decode(b64 == null ? "" : b64, Base64.NO_WRAP));
                call.resolve();
            } catch (Exception e) {
                closeQuietly();
                call.reject(describe(e));
            }
        });
    }

    /** abort=true removes the partial file (best effort). */
    @PluginMethod
    public void close(PluginCall call) {
        boolean abort = Boolean.TRUE.equals(call.getBoolean("abort", false));
        io.execute(() -> {
            Uri u = uri;
            try {
                if (out != null) out.close();
                out = null;
                uri = null;
                if (abort && u != null) {
                    try { android.provider.DocumentsContract.deleteDocument(getContext().getContentResolver(), u); } catch (Exception ignored) { }
                }
                call.resolve();
            } catch (Exception e) {
                out = null;
                uri = null;
                call.reject(describe(e));
            }
        });
    }

    private void closeQuietly() {
        try { if (out != null) out.close(); } catch (Exception ignored) { }
        out = null;
        uri = null;
    }

    private static String describe(Exception e) {
        return e.getClass().getSimpleName() + (e.getMessage() != null ? ": " + e.getMessage() : "");
    }
}
