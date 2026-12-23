package fr.garnajee.bibliotheque;

import static org.junit.Assert.*;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class BookFinderMetadataTest {
    private String fixture() throws Exception {
        try (InputStream input = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open("bookfinder-isbn.html");
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int n;
            while ((n = input.read(buffer)) != -1) out.write(buffer, 0, n);
            return out.toString("UTF-8");
        }
    }

    @Test public void actualBookFinderDataIsCompactJson() throws Exception {
        JSONObject data = BookFinderMetadata.parse(fixture(), "9782207188897");
        assertNotNull(data);
        assertEquals("DENOEL", data.getString("publisher"));
        assertEquals("2026-12-02", data.getString("publishedDate"));
        assertEquals("352", data.getString("pages"));
        assertEquals("fr", data.getString("language"));
        assertEquals("Vidal, Frédéric", data.getJSONArray("authors").getString(0));
        assertEquals(1, data.getJSONArray("authors").length());
        assertFalse(data.has("description"));
        assertTrue(data.toString().getBytes("UTF-8").length < 1024);
    }

    @Test public void unrelatedEditionsAndChallengePagesAreRejected() throws Exception {
        assertNull(BookFinderMetadata.parse(fixture(), "9782070360024"));
        assertNull(BookFinderMetadata.parse("<html>Challenge</html>", "9782207188897"));
    }

    @Test public void invalidIsbnNeverTriggersNetworkWork() {
        assertTrue(BookFinderPlugin.validIsbn("9782207188897"));
        assertFalse(BookFinderPlugin.validIsbn("9782207188898"));
        assertFalse(BookFinderPlugin.validIsbn("../../etc/passwd"));
    }
}
