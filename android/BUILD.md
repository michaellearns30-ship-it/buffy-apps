# Buffy Clipboard Android app (APK)

Version: **1.1.1** (versionCode 3)
Package: `com.buffy.clipboard`
Min Android: 8.0 (API 26). Built against Android 15 (API 35).

Download (latest release):
https://github.com/michaellearns30-ship-it/buffy-apps/releases/download/v3/buffy-clipboard-v1.1.1.apk

Changes in 1.1.1:

- Share log at entry: every `onCreate` and `onNewIntent` logs first, before parsing or matching. A share logs action, type, flags, `EXTRA_STREAM` class and each URI (scheme, authority, path, docid or last segment, display name if readable), every ClipData item, `data`, and `text`. A normal launch logs `NO_SHARE`. The line is written straight to `filesDir/share-sources.log` and synced to disk at once. Later matching results (`result=...`, including `resolve-error`) go in the same log.
- Share URI extraction now accepts `EXTRA_STREAM` as Uri, String, list or array, then ClipData, then `data`, then a `content://` or `file://` link in `EXTRA_TEXT`.
- Delete matching order: numeric id at the end of the share link (bytes checked), file path or `raw:`/`primary:` docid through the `DATA` column, then Gallery rows with the same display name OR the same exact byte size. Every candidate is opened and compared byte for byte with the saved copy. A delete offer is shown only when exactly one candidate matches.
- Android 14+ photo access: manifest adds `READ_MEDIA_VISUAL_USER_SELECTED` and the app requests it together with `READ_MEDIA_IMAGES`. Before the system prompt the app shows its own dialog telling the user to tap **ALLOW ALL**. Limited access is detected and logged as `permission-limited`, and the app shows the cannot-delete notice (limited access cannot see the whole Gallery).
- Errors while resolving a source are caught and logged as `result=resolve-error...`.
- Version 1.0.0 and 1.1.0 items stay after install over the old app.

Changes in 1.1.0:

- Delete-original fallback: if the share does not hand over a MediaStore image URI, the app looks up the original in Gallery by display name and size, checks that the bytes are identical, and then offers the same delete flow.
- More share URI shapes handled: any `media` authority `/images/` URI, `com.android.providers.media.documents` docid `image:<id>`, document URIs translated with `MediaStore.getMediaUri` (Android 10+), and `file://` or other providers through the Gallery lookup.
- Share source log in app-private storage (`share-sources.log`); long-press the version number in the app header to view and copy it.
- Version 1.0.0 items stay after install over the old app.

## Signing key (keep safe)

Updates MUST be signed with the same key, or Android will not install them over the old app.

- Keystore: `android/keystore/buffy-clipboard-release.jks`
- Backup copy: Google Drive folder **Apps and code**
- Alias: `buffy-clipboard`
- Passwords: `android/keystore/keystore.properties` (same folder as the keystore)
- Keystore created: 2026-12-15, valid until 2054-05-02
- Certificate SHA-256: `00:9C:FF:4B:37:E8:B8:43:02:18:66:00:7A:3D:84:F9:C9:73:4A:D6:11:9D:0B:88:88:8C:3E:DA:C3:4E:04:E8:93`
- Certificate SHA-1: `BC:7A:E8:04:E7:BC:B6:CB:7B:D1:A7:96:13:CA:96:0E:5B:A4:06:8A`

Note: this is a public GitHub repository. Anyone can read the keystore and its password. The key is only for this free app.

## Build

Needs JDK 17 and Android SDK with platform `android-35` and build-tools `35.0.0`.
No Gradle, no AndroidX. Only Android framework APIs.

```sh
export JAVA_HOME=/path/to/jdk17
export ANDROID_HOME=/path/to/android-sdk
cd android
bash build.sh
```

If `app/src/main/java/com/buffy/clipboard/MainActivity.java` is missing, `build.sh` first runs `restore-source.sh` to recreate it from the compressed parts in the repo.

The script runs aapt2, javac, d8, zipalign and apksigner, then checks the signature.
Output: `android/buffy-clipboard-v1.1.1.apk`.

## Source layout

- `app/src/main/AndroidManifest.xml`: app entry, Share menu targets (ACTION_SEND and ACTION_SEND_MULTIPLE, `*/*`), clipboard file provider.
- `app/src/main/java/com/buffy/clipboard/MainActivity.java`: UI, share import, source lookup, share log, viewer, Copy, Save, Delete, delete-original flow, file picker. In the repo it is stored compressed as `MainActivity.java.gz.b64.part0` ... `part3` (about 5 KB of base64 each, concatenated in name order). Run `./restore-source.sh` to rebuild the `.java` file, or just run `bash build.sh` (it restores it automatically when missing).
- `app/src/main/java/com/buffy/clipboard/Store.java`: items saved in app-private storage (`filesDir/items/` and `filesDir/items.json`).
- `app/src/main/java/com/buffy/clipboard/ClipProvider.java`: read-only `content://com.buffy.clipboard.files/<id>` for image Copy.
- `app/src/main/res/`: app name, dark theme, launcher icons.

## Behaviour notes

- Share menu: images, text and files, single or multiple. New items land at the top of the list.
- Delete original: after an image is shared in, the app offers to delete the original from Gallery. It first shows its own confirm box, then Android shows its own delete confirmation (Android 11+). Nothing is deleted without the user tapping through both. On Android 8 to 10 the app asks for storage permission and deletes directly.
- How the app finds the original (fallback for non-standard share URIs):
  1. Direct shapes: a `media` authority URI with `/images/` in the path and a numeric last segment, or a `com.android.providers.media.documents` docid `image:<id>`. These need no lookup.
  2. Translation: for any other `content://` document URI, `MediaStore.getMediaUri()` (Android 10+) is tried. If it returns a MediaStore image URI, that URI is used. No new permission is needed.
  3. Gallery lookup (any other share source, for example a Gallery or system provider with its own authority, or `file://`):
     - a numeric id at the end of the share link is tried as a MediaStore image id and its bytes are compared;
     - a file path or `raw:` / `primary:` docid is matched through the `DATA` column and bytes compared;
     - then `MediaStore.Images` rows with the same `DISPLAY_NAME` or the same exact `SIZE` are collected, each candidate is opened, and its bytes are compared with the saved copy. V1 volumes are resolved with `VOLUME_NAME` (Android 10+).
     Delete is offered only when exactly one candidate is byte-identical. Zero or several matches means no delete offer.
  4. Photo read permission (lookup only): on Android 14+ the app requests `READ_MEDIA_IMAGES` and `READ_MEDIA_VISUAL_USER_SELECTED` together; on Android 13 only `READ_MEDIA_IMAGES`; on Android 10 to 12 `READ_EXTERNAL_STORAGE`. Before the system prompt the app shows its own dialog telling the user to tap **ALLOW ALL**. If the user picks limited access, or says no, the saved copy stays and the app shows the usual "cannot delete the original" notice; the log says `permission-limited` or `permission-denied`.
  5. Share source log: the raw intent is written to app-private `share-sources.log` at the moment `onCreate` or `onNewIntent` gets it (before parsing): action, type, flags, `EXTRA_STREAM` class and each URI (scheme, authority, path, docid/last segment, name if readable), ClipData items, `data`, `text`; a plain launch logs `NO_SHARE`. Matching results (for example `result=lookup(nameRows=0,sizeRows=1,same=1)` or `result=permission-limited`) follow as separate lines. Long-press the version number in the app header to view and copy it.
- Save writes to Downloads (MediaStore). Add uses the system file picker.
- Permissions: `READ_MEDIA_IMAGES` and `READ_MEDIA_VISUAL_USER_SELECTED` (requested only for the Gallery lookup above), `READ_EXTERNAL_STORAGE` (Android 12 and older, same use), `WRITE_EXTERNAL_STORAGE` (Android 8 to 9, delete original only). No internet permission.
- No account. No analytics. Items stay in app-private storage; uninstalling removes them.

## Tested and not tested (1.1.1)

Tested on an Android 15 emulator with a test provider app that shares `content://<other app>.files/share/img` (a private-provider share shape):

- Plain launch logs `NO_SHARE`; a share logs `SHARE` with action, type, flags, `EXTRA_STREAM` class and URI, ClipData item and display name before any permission prompt.
- First share with no photo permission shows the app dialog, then the Android prompt with ALLOW ALL; choosing limited access logs `permission-limited` and shows the cannot-delete notice.
- Next share with limited access asks again; tapping ALLOW ALL makes `READ_MEDIA_IMAGES` granted, lookup runs, a display name that does not match any Gallery row plus a unique exact byte size gives `nameRows=0,sizeRows=1,same=1`, and the delete offer appears.
- Delete original → Android delete box → ALLOW removes the Gallery row; KEEP ORIGINAL leaves it. Duplicate identical copies (3 rows with same bytes) give no delete offer.
- Earlier 1.1.0 emulator tests also covered a doc-image share, deny, zero match and ambiguous match.

Not tested on a real OnePlus 12 or OxygenOS: the real screenshot preview toolbar share shape, the real Gallery app share, and the real system dialogs on that phone. If the log shows the share carries no readable image link or no byte-identical Gallery row exists, delete cannot be offered; sharing from the Gallery app or using **Add screenshot or file** inside Buffy Clipboard is the known-working way.
