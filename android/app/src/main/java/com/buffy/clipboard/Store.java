package com.buffy.clipboard;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** Local storage for Buffy Clipboard. Items live only in this app's private folder. */
public final class Store {
    private static final String TAG = "BuffyClipboard";
    private static Store instance;

    private final Context ctx;
    private final File dir;
    private final File indexFile;
    private final List<Item> items = new ArrayList<>();
    private boolean loaded = false;

    public static class Item {
        public String id;
        public String kind;      // image | text | file
        public String name;
        public String mime;
        public long size;
        public String text;
        public long created;
        public String sourceUri; // MediaStore image uri of the original, if known

        public Item copy() {
            Item o = new Item();
            o.id = id;
            o.kind = kind;
            o.name = name;
            o.mime = mime;
            o.size = size;
            o.text = text;
            o.created = created;
            o.sourceUri = sourceUri;
            return o;
        }
    }

    private Store(Context c) {
        ctx = c.getApplicationContext();
        dir = new File(ctx.getFilesDir(), "items");
        if (!dir.exists()) dir.mkdirs();
        indexFile = new File(ctx.getFilesDir(), "items.json");
    }

    public static synchronized Store get(Context c) {
        if (instance == null) instance = new Store(c);
        return instance;
    }

    private void ensureLoaded() {
        if (loaded) return;
        loaded = true;
        if (!indexFile.exists()) return;
        try {
            String s = new String(readBytes(indexFile), StandardCharsets.UTF_8);
            JSONArray arr = new JSONArray(s);
            items.clear();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                Item it = new Item();
                it.id = o.optString("id", "");
                it.kind = o.optString("kind", "file");
                it.name = o.isNull("name") ? null : o.optString("name", null);
                it.mime = o.isNull("mime") ? null : o.optString("mime", null);
                it.size = o.optLong("size", 0);
                it.text = o.isNull("text") ? null : o.optString("text", null);
                it.created = o.optLong("created", 0);
                it.sourceUri = o.isNull("sourceUri") ? null : o.optString("sourceUri", null);
                if (it.id == null || it.id.isEmpty()) continue;
                if (!"text".equals(it.kind) && !new File(dir, it.id).exists()) continue;
                items.add(it);
            }
            sort();
        } catch (Exception e) {
            Log.w(TAG, "Could not read the item index", e);
        }
    }

    private void sort() {
        Collections.sort(items, new Comparator<Item>() {
            @Override public int compare(Item a, Item b) {
                return Long.compare(b.created, a.created);
            }
        });
    }

    private void writeIndex() throws IOException {
        JSONArray arr = new JSONArray();
        try {
            for (Item it : items) {
                JSONObject o = new JSONObject();
                o.put("id", it.id);
                o.put("kind", it.kind);
                o.put("name", it.name == null ? JSONObject.NULL : it.name);
                o.put("mime", it.mime == null ? JSONObject.NULL : it.mime);
                o.put("size", it.size);
                o.put("text", it.text == null ? JSONObject.NULL : it.text);
                o.put("created", it.created);
                o.put("sourceUri", it.sourceUri == null ? JSONObject.NULL : it.sourceUri);
                arr.put(o);
            }
        } catch (Exception e) {
            throw new IOException("Could not build the index", e);
        }
        File tmp = new File(ctx.getFilesDir(), "items.json.tmp");
        FileOutputStream fos = new FileOutputStream(tmp);
        try {
            fos.write(arr.toString().getBytes(StandardCharsets.UTF_8));
            fos.flush();
            try { fos.getFD().sync(); } catch (Exception ignored) { }
        } finally {
            fos.close();
        }
        if (indexFile.exists() && !indexFile.delete()) {
            // fall through: rename may still work on some file systems
        }
        if (!tmp.renameTo(indexFile)) {
            copyFile(tmp, indexFile);
            tmp.delete();
        }
    }

    private static void copyFile(File src, File dst) throws IOException {
        InputStream in = new FileInputStream(src);
        FileOutputStream out = new FileOutputStream(dst);
        try {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
        } finally {
            in.close();
            out.close();
        }
    }

    private static byte[] readBytes(File f) throws IOException {
        FileInputStream in = new FileInputStream(f);
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toByteArray();
        } finally {
            in.close();
        }
    }

    public static String newId() {
        return Long.toString(System.currentTimeMillis(), 36) + "-" + UUID.randomUUID().toString().substring(0, 6);
    }

    public static boolean isImage(String mime, String name) {
        if (mime != null && mime.toLowerCase().startsWith("image/")) return true;
        String n = name == null ? "" : name.toLowerCase();
        return n.endsWith(".png") || n.endsWith(".jpg") || n.endsWith(".jpeg") || n.endsWith(".webp")
                || n.endsWith(".gif") || n.endsWith(".bmp") || n.endsWith(".heic") || n.endsWith(".heif");
    }

    public synchronized List<Item> all() {
        ensureLoaded();
        sort();
        List<Item> out = new ArrayList<>(items.size());
        for (Item it : items) out.add(it.copy());
        return out;
    }

    public synchronized Item find(String id) {
        ensureLoaded();
        for (Item it : items) if (it.id.equals(id)) return it.copy();
        return null;
    }

    public File fileOf(String id) {
        return new File(dir, id);
    }

    public synchronized Item addFromStream(InputStream in, String name, String mime, String caption, String sourceUri, long created) throws IOException {
        ensureLoaded();
        String id = newId();
        File f = new File(dir, id);
        FileOutputStream out = new FileOutputStream(f);
        long size = 0;
        try {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                size += n;
            }
            out.flush();
        } catch (IOException e) {
            out.close();
            f.delete();
            throw e;
        } finally {
            try { out.close(); } catch (Exception ignored) { }
        }
        Item it = new Item();
        it.id = id;
        it.kind = isImage(mime, name) ? "image" : "file";
        it.name = name;
        it.mime = mime;
        it.size = size;
        it.text = caption == null ? "" : caption;
        it.created = created;
        it.sourceUri = sourceUri;
        items.add(it);
        try {
            writeIndex();
        } catch (IOException e) {
            items.remove(it);
            f.delete();
            throw e;
        }
        return it.copy();
    }

    public synchronized Item addText(String body, long created) throws IOException {
        ensureLoaded();
        Item it = new Item();
        it.id = newId();
        it.kind = "text";
        it.text = body;
        it.size = body == null ? 0 : body.getBytes(StandardCharsets.UTF_8).length;
        it.created = created;
        items.add(it);
        try {
            writeIndex();
        } catch (IOException e) {
            items.remove(it);
            throw e;
        }
        return it.copy();
    }

    public synchronized void remove(String id) {
        ensureLoaded();
        Item target = null;
        for (Item it : items) if (it.id.equals(id)) { target = it; break; }
        if (target == null) return;
        items.remove(target);
        if (!"text".equals(target.kind)) new File(dir, target.id).delete();
        try { writeIndex(); } catch (IOException e) { Log.w(TAG, "Could not write the index", e); }
    }

    public synchronized void setSource(String id, String sourceUri) {
        ensureLoaded();
        for (Item it : items) {
            if (it.id.equals(id)) {
                it.sourceUri = sourceUri;
                try { writeIndex(); } catch (IOException e) { Log.w(TAG, "Could not write the index", e); }
                return;
            }
        }
    }

    public synchronized void clearSource(String id) {
        ensureLoaded();
        for (Item it : items) {
            if (it.id.equals(id)) {
                it.sourceUri = null;
                try { writeIndex(); } catch (IOException e) { Log.w(TAG, "Could not write the index", e); }
                return;
            }
        }
    }
}
