package fr.garnajee.bibliotheque;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Explicit, non-exported callback from Android's PackageInstaller. */
public class UpdateInstallReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (!AppUpdaterPlugin.RESULT_ACTION.equals(intent.getAction())) return;
        int id = intent.getIntExtra("bookcraft.sessionId", -1);
        if (id < 0 || id != AppUpdaterPlugin.prefs(context).getInt("sessionId", -1)) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm == null) { AppUpdaterPlugin.finish(context, "error", "install"); return; }
            try {
                AppUpdaterPlugin.prefs(context).edit().putString("phase", "confirmation").apply();
                AppUpdaterPlugin.publish(context);
                context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (Exception error) { AppUpdaterPlugin.finish(context, "error", "install"); }
        } else {
            AppUpdaterPlugin.finish(context, status == PackageInstaller.STATUS_SUCCESS ? "installed" : "error",
                status == PackageInstaller.STATUS_FAILURE_ABORTED ? "cancelled" : status == PackageInstaller.STATUS_SUCCESS ? "" : "install");
        }
    }
}
