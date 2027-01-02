# Architecture

[한국어](Architecture-ko)

```text
Interface (src/renderer)  --  preload  --  Main process (src/main)  --  NAS access (src/nas)  --  DSM
        React              fixed list       connections, transfers,       File Station API,
                           of requests      index, playback, updates      this computer
```

| Path | Contents |
|---|---|
| `src/renderer/` | The interface. It never connects to a NAS itself |
| `src/preload/` | The list of requests the interface can make |
| `src/main/main.ts` | Windows, menus, tray, and request handling |
| `src/main/connections.ts` | Sign-in and status for each NAS |
| `src/main/jobs.ts`, `transfer.ts` | Transfer list, uploads and downloads |
| `src/main/search.ts` | Search index for each NAS (SQLite). A trigram full-text index (FTS5) on names finds terms of three or more characters directly |
| `src/main/finder.ts` | Searches the index in worker threads, so the main process doesn't stall. The build embeds it in main as a string |
| `src/main/media.ts`, `viewer.ts` | Video conversion and file viewing |
| `src/main/docs.ts` | Reads the beginning of documents for the details pane |
| `src/main/update.ts` | App updates |
| `src/main/store.ts`, `portable.ts` | Saved settings, export and import |
| `src/main/mdns.ts` | Finding Synology NAS on the same network (mDNS, Bonjour) |
| `src/nas/synology.ts` | DSM File Station API |
| `src/nas/quickconnect.ts` | QuickConnect address lookup |
| `src/nas/cloud.ts`, `oauth.ts` | What the clouds share (token refresh, name conflicts, chunked uploads, path-to-ID lookup) and browser sign-in (OAuth, PKCE) |
| `src/nas/onedrive.ts`, `gdrive.ts`, `dropbox.ts`, `box.ts` | OneDrive (Microsoft Graph), Google Drive (Drive API v3), Dropbox (API v2), Box (API 2.0) |
| `src/nas/local.ts` | Presents this computer in the same shape as a NAS |
| `src/shared/` | Types, themes and translations used by both sides |

## The common NAS interface

`NasProvider` in `src/nas/types.ts` defines list, create, rename, delete, copy, upload and download. To support another brand of NAS or another cloud, implement this interface. The clouds implement it too, so copying, transfers, search and previews work the same as for a NAS.

## Transfers

- An upload checks the file size first and fails if the file changes while it is being sent.
- A download is saved under a temporary name and renamed when complete.
- A move deletes the originals after everything has been transferred. Skipped files, and files changed in the meantime, are kept.

## Reading files

Different NAS setups and proxies block different kinds of request. The app tries the address (GET), the body (POST) and a cookie in that order, and remembers what works.

Video is played as it is when possible. Otherwise FFmpeg converts only the sound, or converts to H.264, while streaming. Conversion happens on this computer.

## Stored data

Everything is in the app's user data folder. There is no server or account.

| File | Contents | Protection |
|---|---|---|
| `config.json`, `config.json.bak` | Settings, NAS list, favorites | Only passwords and device tokens are encrypted. Both files have the same contents, and one restores the other if it is damaged |
| `index/<NAS>.db` | Search index (SQLite): paths, sizes, dates | Not encrypted. File contents aren't stored. Deleted when you remove the NAS or switch it to another account |

The index can always be rebuilt, so it is discarded and recreated if it is damaged or its format changes.

## Shared interface components

They are in `src/renderer/ui.tsx`, and new screens should use them: `IconButton`, `Segmented`, `Check`, `Dialog`, `Modal`, `PagesDialog` (settings and help), `Row`, `Toggle`, `Empty`, `Notice`, `PopupMenu`, `useMedia`. Use `readHead` in `text.ts` to read the beginning of a text file.

Help is in `src/renderer/Help.tsx`. If you add a toolbar button, describe it there too, or the app test fails. Retake the pictures with `npm run screenshots`.

## Security

- The interface runs in a sandbox without access to Node. The main process checks that each request came from our own page and validates every value.
- Passwords and device tokens are encrypted with a key from the operating system's secure storage. They are never sent to the interface.
- If a certificate isn't publicly trusted, the app connects only when its fingerprint matches the one the user approved.
- Passwords in exported settings are locked with scrypt and AES-256-GCM.
- FFmpeg is built from official sources with only what the app needs. It supports only file, pipe, http and tcp, and contains no libraries that can't be redistributed.
- FFmpeg gets a one-time address that opens only the file being played. It reads real video, music and image formats, not playlist formats.
- The installed app can't be used as a Node runtime or debugger, and won't start if `app.asar` was changed (`electronFuses` in `electron-builder.yml`).
- On Windows, copies opened in a default app are marked as coming from the internet, so Office blocks their macros.
- An update is installed only if its size and SHA-256 match the release.
