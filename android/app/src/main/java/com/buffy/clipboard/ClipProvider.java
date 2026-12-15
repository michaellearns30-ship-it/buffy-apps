package com.buffy.clipboard;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/** Lets another app read an item's file when it is pasted from the clipboard. */
public class ClipProvider extends ContentProvider {
    public static final String AUTHORITY = "com.buffy.clipboard.files";

    public static Uri uriFor(String id) {
        return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(id).build();
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public String getType(Uri uri) {
        String id = uri.getLastPathSegment();
        Store.Item it = Store.get(getContext()).find(id);
        if (it != null && it.mime != null && !it.mime.isEmpty()) return it.mime;
        return "application/octet-stream";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        String id = uri.getLastPathSegment();
        Store.Item it = Store.get(getContext()).find(id);
        if (it == null) return null;
        String[] cols = projection != null ? projection : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor c = new MatrixCursor(cols, 1);
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) row[i] = it.name != null && !it.name.isEmpty() ? it.name : it.id;
            else if (OpenableColumns.SIZE.equals(cols[i])) row[i] = it.size;
            else row[i] = null;
        }
        c.addRow(row);
        return c;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        String id = uri.getLastPathSegment();
        Store.Item it = Store.get(getContext()).find(id);
        if (it == null || "text".equals(it.kind)) throw new FileNotFoundException("No file for " + id);
        File f = Store.get(getContext()).fileOf(id);
        if (!f.exists()) throw new FileNotFoundException("Missing file");
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
