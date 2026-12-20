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
| `src/main/search.ts` | Search index for each NAS (SQLite) |
| `src/main/media.ts`, `viewer.ts` | Video conversion and file viewing |
| `src/main/docs.ts` | Reads the beginning of documents for the details pane |
| `src/main/update.ts` | App updates |
| `src/main/store.ts`, `portable.ts` | Saved settings, export and import |
| `src/nas/synology.ts` | DSM File Station API |
| `src/nas/quickconnect.ts` | QuickConnect address lookup |
| `src/nas/local.ts` | Presents this computer in the same shape as a NAS |
| `src/shared/` | Types, themes and translations used by both sides |

## The common NAS interface

`NasProvider` in `src/nas/types.ts` defines list, create, rename, delete, copy, upload and download. To support another brand of NAS, implement this interface.

## Transfers

- An upload checks the file size first and fails if the file changes while it is being sent.
- A download is saved under a temporary name and renamed when complete.
- A move deletes the originals after everything has been transferred. Skipped files, and files changed in the meantime, are kept.

## Reading files

Different NAS setups and proxies block different kinds of request. The app tries the address (GET), the body (POST) and a cookie in that order, and remembers what works.

Video is played as it is when possible. Otherwise FFmpeg converts only the sound, or converts to H.264, while streaming. Conversion happens on this computer.

## Security

- The interface runs in a sandbox without access to Node. The main process checks that each request came from our own page and validates every value.
- Passwords and device tokens are encrypted with a key from the operating system's secure storage. They are never sent to the interface.
- If a certificate isn't publicly trusted, the app connects only when its fingerprint matches the one the user approved.
- Passwords in exported settings are locked with scrypt and AES-256-GCM.
- An update is installed only if its size and SHA-256 match the release.
