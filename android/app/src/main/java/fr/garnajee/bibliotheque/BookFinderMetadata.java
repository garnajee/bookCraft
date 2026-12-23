package fr.garnajee.bibliotheque;

import android.text.Html;
import java.text.Normalizer;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

/** Reads inert Flight JSON records, using Android's existing JSON implementation. No script evaluation. */
final class BookFinderMetadata {
    private static final Pattern SCRIPT = Pattern.compile("<script\\b[^>]*>([\\s\\S]*?)</script\\s*>", Pattern.CASE_INSENSITIVE);
    private static final Pattern PUSH = Pattern.compile("\\bself\\.__next_f\\.push\\(([\\s\\S]*)\\)\\s*;?\\s*$");
    private static final Pattern RECORD = Pattern.compile("^[0-9a-f]+:([\\[{].*)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern DATE = Pattern.compile("(?:,\\s*)?(\\d{4}(?:-\\d{2}(?:-\\d{2})?)?)\\s*$");
    private static final Pattern PAGES = Pattern.compile("\\bpages?\\s*[:.]?\\s*(\\d{1,5})\\b", Pattern.CASE_INSENSITIVE);

    static JSONObject parse(String html, String isbn) throws Exception {
        StringBuilder flight = new StringBuilder();
        Matcher scripts = SCRIPT.matcher(html);
        while (scripts.find()) {
            Matcher push = PUSH.matcher(scripts.group(1));
            if (!push.find()) continue;
            try {
                JSONArray chunk = new JSONArray(push.group(1));
                if (chunk.optInt(0, -1) == 1 && chunk.opt(1) instanceof String) flight.append(chunk.getString(1));
            } catch (Exception ignored) { }
        }
        JSONObject book = null;
        JSONObject header = new JSONObject();
        List<JSONObject> offers = new ArrayList<>();
        for (String line : flight.toString().split("\n")) {
            Matcher record = RECORD.matcher(line);
            if (!record.matches()) continue;
            Object root;
            try { root = new JSONTokener(record.group(1)).nextValue(); } catch (Exception ignored) { continue; }
            ArrayDeque<Object> stack = new ArrayDeque<>();
            stack.push(root);
            while (!stack.isEmpty()) {
                Object item = stack.pop();
                if (item instanceof JSONArray) {
                    JSONArray array = (JSONArray) item;
                    JSONObject props = array.optJSONObject(3);
                    if ("$".equals(array.optString(0)) && props != null) {
                        if (props.optString("itemType").matches("https?://schema\\.org/Book")) {
                            JSONObject candidate = readBook(array);
                            if (isbn.equals(candidate.optString("isbn"))) book = candidate;
                        }
                        readHeader(props, header);
                    }
                    for (int i = array.length() - 1; i >= 0; i--) {
                        Object child = array.opt(i);
                        if (child instanceof JSONArray || child instanceof JSONObject) stack.push(child);
                    }
                } else if (item instanceof JSONObject) {
                    JSONObject object = (JSONObject) item;
                    JSONObject results = object.optJSONObject("searchResults");
                    if (results != null) for (String key : new String[]{"newOffers", "usedOffers", "allOffers"}) {
                        JSONArray found = results.optJSONArray(key);
                        if (found != null) for (int i = 0; i < found.length(); i++) {
                            JSONObject offer = found.optJSONObject(i);
                            if (offer != null && isbn.equals(offer.optString("isbn13"))) offers.add(offer);
                        }
                    }
                    java.util.Iterator<String> keys = object.keys();
                    while (keys.hasNext()) {
                        Object child = object.opt(keys.next());
                        if (child instanceof JSONArray || child instanceof JSONObject) stack.push(child);
                    }
                }
            }
        }
        if (book == null || book.optString("title").isEmpty()) return null;
        for (String key : new String[]{"publisher", "publishedDate", "format", "language"})
            if (!book.has(key) && header.has(key)) book.put(key, header.get(key));
        for (JSONObject offer : offers) {
            if (!norm(offer.optString("title")).equals(norm(book.optString("title")))) continue;
            putMissing(book, "publisher", plain(offer.optString("publisher")));
            putMissing(book, "format", plain(offer.optString("bindingText")));
            putMissing(book, "language", language(offer.optString("language")));
            String date = offer.optString("publicationDateText");
            putMissing(book, "publishedDate", date.matches("^\\d{4}-\\d{2}-\\d{2}.*") ? date.substring(0, 10) : offer.optString("publicationYear"));
            if (!book.has("authors") && !offer.optString("authors").isEmpty()) book.put("authors", new JSONArray().put(plain(offer.optString("authors"))));
            Matcher pages = PAGES.matcher(plain(offer.optString("description")));
            if (!book.has("pages") && pages.find() && Integer.parseInt(pages.group(1)) > 0 && Integer.parseInt(pages.group(1)) < 20000)
                book.put("pages", pages.group(1));
        }
        String cover = "https://pictures.abebooks.com/isbn/" + isbn + ".jpg";
        book.put("isbn", isbn); book.put("source", "bookfinder"); book.put("sourceId", isbn);
        book.put("cover", cover); book.put("covers", new JSONArray().put(cover));
        return book;
    }

    private static JSONObject readBook(JSONArray root) throws Exception {
        JSONObject book = new JSONObject();
        JSONArray authors = new JSONArray();
        ArrayDeque<JSONArray> stack = new ArrayDeque<>();
        stack.push(root);
        while (!stack.isEmpty()) {
            JSONArray node = stack.pop();
            JSONObject props = node.optJSONObject(3);
            if (props != null) {
                String key = props.optString("itemProp");
                String value = plain(props.optString("content"));
                if (!value.isEmpty()) {
                    if (key.equals("isbn")) book.put("isbn", value.replaceAll("[^0-9]", ""));
                    if (key.equals("name") && !book.has("title")) book.put("title", value);
                    if (key.equals("author")) authors.put(value);
                    if (key.equals("datePublished")) book.put("publishedDate", value);
                    if (key.equals("publisher")) book.put("publisher", value);
                }
                Object children = props.opt("children");
                if (children instanceof JSONArray) stack.push((JSONArray) children);
            }
            for (int i = node.length() - 1; i >= 0; i--) if (node.opt(i) instanceof JSONArray) stack.push(node.getJSONArray(i));
        }
        if (authors.length() > 0) book.put("authors", authors);
        return book;
    }

    private static void readHeader(JSONObject props, JSONObject header) throws Exception {
        JSONArray children = props.optJSONArray("children");
        if (children == null || children.length() < 2) return;
        JSONArray first = children.optJSONArray(0);
        if (first == null || !"span".equals(first.optString(1))) return;
        String label = norm(text(first, 0));
        StringBuilder rest = new StringBuilder();
        for (int i = 1; i < children.length(); i++) rest.append(text(children.opt(i), 0));
        String value = plain(rest.toString());
        if (value.isEmpty()) return;
        if (label.equals("editeur") || label.equals("publisher")) {
            Matcher date = DATE.matcher(value);
            if (date.find()) { putMissing(header, "publisher", value.substring(0, date.start()).replaceAll("[,\\s]+$", "")); putMissing(header, "publishedDate", date.group(1)); }
            else putMissing(header, "publisher", value);
        } else if (label.equals("edition") || label.equals("binding") || label.equals("format")) putMissing(header, "format", value);
        else if (label.equals("langue") || label.equals("language")) putMissing(header, "language", language(value));
    }

    private static String text(Object value, int depth) {
        if (depth > 80 || value == null || value == JSONObject.NULL) return "";
        if (value instanceof String) return ((String) value).startsWith("$") ? "" : (String) value;
        if (value instanceof JSONArray) {
            JSONArray a = (JSONArray) value;
            if ("$".equals(a.optString(0)) && a.optJSONObject(3) != null) {
                JSONObject props = a.optJSONObject(3);
                JSONObject inner = props.optJSONObject("dangerouslySetInnerHTML");
                return inner != null ? plain(inner.optString("__html")) : text(props.opt("children"), depth + 1);
            }
            StringBuilder out = new StringBuilder();
            for (int i = 0; i < a.length(); i++) out.append(text(a.opt(i), depth + 1));
            return out.toString();
        }
        return value instanceof Number ? value.toString() : "";
    }
    private static void putMissing(JSONObject out, String key, String value) throws Exception { if (!out.has(key) && value != null && !value.isEmpty()) out.put(key, value); }
    private static String plain(String value) { return Html.fromHtml(value == null ? "" : value, Html.FROM_HTML_MODE_LEGACY).toString().replaceAll("\\s+", " ").trim(); }
    private static String norm(String value) { return Normalizer.normalize(plain(value), Normalizer.Form.NFKD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT).replace("œ", "oe").replaceAll("[^\\p{L}\\p{N}]+", " ").trim(); }
    private static String language(String value) {
        switch (norm(value)) {
            case "fr": case "french": case "francais": return "fr";
            case "en": case "english": case "anglais": return "en";
            case "de": case "german": case "allemand": return "de";
            case "es": case "spanish": case "espagnol": return "es";
            case "it": case "italian": case "italien": return "it";
            default: return "";
        }
    }
}
