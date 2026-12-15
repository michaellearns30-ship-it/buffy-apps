# Buffy Clipboard Android app (APK)

Version: **1.0.0** (versionCode 1)
Package: `com.buffy.clipboard`
Min Android: 8.0 (API 26). Built against Android 15 (API 35).

Download (latest release):
https://github.com/michaellearns30-ship-it/buffy-apps/releases/download/v1/buffy-clipboard-v1.0.0.apk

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
Output: `android/buffy-clipboard-v1.0.0.apk`.

## Source layout

- `app/src/main/AndroidManifest.xml`: app entry, Share menu targets (ACTION_SEND and ACTION_SEND_MULTIPLE, `*/*`), clipboard file provider.
- `app/src/main/java/com/buffy/clipboard/MainActivity.java`: UI, share import, viewer, Copy, Save, Delete, delete-original flow, file picker. In the repo it is stored compressed as `MainActivity.java.gz.b64.part0` ... `part7`. Run `./restore-source.sh` to rebuild the `.java` file, or just run `bash build.sh` (it restores it automatically when missing).
- `app/src/main/java/com/buffy/clipboard/Store.java`: items saved in app-private storage (`filesDir/items/` and `filesDir/items.json`).
- `app/src/main/java/com/buffy/clipboard/ClipProvider.java`: read-only `content://com.buffy.clipboard.files/<id>` for image Copy.
- `app/src/main/res/`: app name, dark theme, launcher icons.

## Behaviour notes

- Share menu: images, text and files, single or multiple. New items land at the top of the list.
- Delete original: after an image is shared in, the app offers to delete the original from Gallery. It first shows its own confirm box, then Android shows its own delete confirmation (Android 11+). Nothing is deleted without the user tapping through both. On Android 8 to 10 the app asks for storage permission and deletes directly.
- Save writes to Downloads (MediaStore). Add uses the system file picker.
- No internet permission. No account. No analytics. Items stay in app-private storage; uninstalling removes them.
