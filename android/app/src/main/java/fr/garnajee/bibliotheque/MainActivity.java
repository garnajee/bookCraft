package fr.garnajee.bibliotheque;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Native WebDAV requests (Nextcloud without CORS headers).
        registerPlugin(DavHttpPlugin.class);
        // Save files with the system file picker (exports, backups).
        registerPlugin(FileSaverPlugin.class);
        registerPlugin(BookFinderPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
