Pocket Editor is a phone code editor for this repo. Open `phone-editor.html` in Chrome on the phone. Paste the GitHub token once. Edit a file, tap Play to preview, then tap Save to push.

# buffy-apps
Small phone HTML apps to open and preview in the Spck editor on the phone. No live links needed.

`studio/` holds Glade Studio. To open it, open `studio/index.html` and press Play.
## Buffy Clipboard

### Android app (APK) - version 1.1.1

Folder: `android/`. A real signed Android app. It installs like a normal app and shows in the Android Share menu for images, text and files (single or multiple).

- Download: https://github.com/michaellearns30-ship-it/buffy-apps/releases/download/v3/buffy-clipboard-v1.1.1.apk
- Install: open the link on the phone, allow "install unknown apps" for Chrome or Files if asked, tap Install. It installs over 1.1.0 and keeps the saved items.
- After you share a screenshot to it, the app offers to delete the original from Gallery. It asks you first, then Android shows its own confirm box (Android 11 and newer). It never deletes without your yes.
- New in 1.1.1: the app now writes a log line the moment a share reaches it, before any matching. It records the raw share link (app, path, doc id, name) or says no share came in. Long-press the version number to see or copy it.
- Delete match: if the share is not a standard Gallery link (as on OnePlus / OxygenOS), the app tries the link's numeric id or file path, then Gallery files with the same name or the exact same size, and checks the picture bytes are identical before it offers to delete. Only one clear match is offered. Otherwise it keeps the copy and shows the old notice.
- If Android asks to let Buffy Clipboard read photos, tap **ALLOW ALL**, not limited access. Limited access cannot see the whole Gallery, so the app cannot find the original screenshot.
- Sharing the screenshot from the Gallery app works. If the OnePlus screenshot preview toolbar share passes no link the app can match, the log will show it; use Gallery share or **Add screenshot or file** inside the app instead.
- Same list as the web version: newest first, tap to view, Copy, Save, Delete, and **Add screenshot or file** as a fallback. Items stay on the phone only. Free, no account.
- Build notes, keystore and signing details: `android/BUILD.md`. A keystore backup is also in Google Drive folder **Apps and code**.
- You are responsible for what you save and share.

### Web version (still works)

Folder: `clipboard/`. It is a small web app you install on the phone so it appears in the Android Share menu.

- Link: https://michaellearns30-ship-it.github.io/buffy-apps/clipboard/
- Files: `clipboard/index.html` (the whole app: page, styles, code), `clipboard/sw.js` (service worker: catches shared items), `clipboard/manifest.webmanifest` (app name and Share menu target), and three PNG icons.
- To install: open the link in Chrome on Android, tap **Install**, or use the Chrome menu (three dots) then **Add to Home screen** then **Install**. A plain shortcut does not appear in the Share menu; an installed app does. Open it once after install.
- To use: open a screenshot, tap **Share**, pick **Buffy Clipboard**. Share text or files the same way. Tap **Add screenshot or file** to pick one inside the app.
- List is newest first. Tap an item to view it. **Copy** puts an image or text on the system clipboard. **Save** downloads a copy to Downloads. **Delete** removes the item from the app.
- If a shared screenshot arrives empty: Chrome 153 to 155 on Android had a bug that dropped shared files. Update Chrome, uninstall the old app icon, then install it fresh from the link so it gets a new fixed WebAPK shell. **Add** still works as a fallback.
- Storage: items stay in this browser on this phone (IndexedDB). Free, no account, private, no upload. Clearing Chrome site data or uninstalling the app removes them.
- Limits: a web app cannot see or delete pictures in the phone Gallery. It cannot auto-delete the original screenshot. That needs a native Android app (APK) with photo access. Files other than images and text cannot be put on the clipboard; use Save for them.
- You are responsible for what you save and share.
