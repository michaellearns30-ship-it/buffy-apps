# Buffy Clipboard Android app (APK)

Version: **1.1.0** (versionCode 2)
Package: `com.buffy.clipboard`
Min Android: 8.0 (API 26). Built against Android 15 (API 35).

Download (latest release):
https://github.com/michaellearns30-ship-it/buffy-apps/releases/download/v2/buffy-clipboard-v1.1.0.apk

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
Output: `android/buffy-clipboard-v1.1.0.apk`.

## Source layout

- `app/src/main/AndroidManifest.xml`: app entry, Share menu targets (ACTION_SEND and ACTION_SEND_MULTIPLE, `*/*`), clipboard file provider.
- `app/src/main/java/com/buffy/clipboard/MainActivity.java`: UI, share import, source lookup, share log, viewer, Copy, Save, Delete, delete-original flow, file picker. In the repo it is stored compressed as `MainActivity.java.gz.b64.part0` ... `part8`. Run `./restore-source.sh` to rebuild the `.java` file, or just run `bash build.sh` (it restores it automatically when missing).
- `app/src/main/java/com/buffy/clipboard/Store.java`: items saved in app-private storage (`filesDir/items/` and `filesDir/items.json`).
- `app/src/main/java/com/buffy/clipboard/ClipProvider.java`: read-only `content://com.buffy.clipboard.files/<id>` for image Copy.
- `app/src/main/res/`: app name, dark theme, launcher icons.

## Behaviour notes

- Share menu: images, text and files, single or multiple. New items land at the top of the list.
- Delete original: after an image is shared in, the app offers to delete the original from Gallery. It first shows its own confirm box, then Android shows its own delete confirmation (Android 11+). Nothing is deleted without the user tapping through both. On Android 8 to 10 the app asks for storage permission and deletes directly.
- How the app finds the original (fallback for non-standard share URIs):
  1. Direct shapes: a `media` authority URI with `/images/` in the path, or a `com.android.providers.media.documents` docid `image:<id>`. These need no lookup.
  2. Translation: for any other `content://` document URI, `MediaStore.getMediaUri()` (Android 10+) is tried. If it returns a MediaStore image URI, that URI is used. No new permission is needed.
  3. Gallery lookup: for any other share source (for example a Gallery or system provider with its own authority, or `file://`), the app queries `MediaStore.Images` for rows with the same `DISPLAY_NAME`. It keeps rows whose `SIZE` matches (or is unknown), opens each candidate and compares the bytes with the saved copy. It offers delete only when exactly one candidate has identical bytes. Zero or several matches means no delete offer.
  4. On Android 13+ the lookup asks for the photo read permission (`READ_MEDIA_IMAGES`; `READ_EXTERNAL_STORAGE` on Android 10 to 12) only when step 3 is needed. If the user says no, the saved copy stays and the app shows the usual "cannot delete the original" notice.
  5. Share source log: every shared image source is written to app-private `share-sources.log` (scheme, authority, path, docid, mime, name, size, result). Long-press the version number in the app header to view and copy it. This shows what OnePlus / OxygenOS sends.
- Save writes to Downloads (MediaStore). Add uses the system file picker.
- Permissions: `READ_MEDIA_IMAGES` (requested only for the Gallery lookup above), `READ_EXTERNAL_STORAGE` (Android 12 and older, same use), `WRITE_EXTERNAL_STORAGE` (Android 8 to 9, delete original only). No internet permission.
- No account. No analytics. Items stay in app-private storage; uninstalling removes them.
