# NAS Drive

[한국어](README.md) | **English**

A Windows and Mac app for using several Synology NAS and your own computer in one window, like File Explorer or Finder.

![A home NAS and an office NAS open together](docs/images/main-en.png)

## What it does

- **Several NAS in one window:** Each NAS has its own icon color and tab. If one goes offline, work on the others continues.
- **File operations:** Upload, download, copy, move, rename and delete. Open your computer's drives too, and move files to and from a NAS.
- **Open without downloading:** Videos, music, photos, PDFs and text. Videos that can't play as they are get converted during playback.
- **Preview:** Select a file to see the photo or a video frame, codecs, music tags, or the beginning of a document on the right. See what's inside an archive without extracting it.
- **Two panes:** Like Total Commander, split the list to see two NAS units side by side, and copy or move across with F5 and F6.
- **Fast search:** File names are indexed in advance, so you can search every NAS at once.
- **Find duplicates:** Uses the index to find files with the same name and size across all drives, so you can clean them up. Results are saved, so you can load them later and continue.
- **Favorites:** Keep the folders you use most and open them from the star button at the top.
- **Ways to connect:** IP address, domain, DDNS or QuickConnect. 2-factor authentication (OTP) is supported.
- **Clouds:** Sign in to personal OneDrive, Google Drive and Dropbox accounts and a Box developer account in your browser to add them like a NAS, and copy between them and your NAS or computer.
- **Looks:** Windows 11 and Mac styles, light and dark, Korean and English.

| Search every NAS | View photos |
|---|---|
| ![Search results](docs/images/search-en.png) | ![Photo viewer](docs/images/viewer-en.png) |
| **Mac style, dark** | **Settings** |
| ![Tile view](docs/images/mac-dark-en.png) | ![Settings](docs/images/settings-en.png) |

## Requirements

- Windows 10/11 (x64) or macOS (Apple Silicon or Intel)
- A Synology NAS running DSM 7 or later, and an account that can use File Station

## Install

Download from the [release page](https://github.com/zardkim/nas-drive/releases/latest).

| Computer | File |
|---|---|
| Windows | `x64.exe` (or `x64.zip` to run without installing) |
| Mac, Apple Silicon | `mac-arm64.dmg` |
| Mac, Intel | `mac-x64.dmg` |

The app isn't signed with a paid certificate, so you'll see a warning the first time.

- **Windows:** Click "More info", then "Run anyway".
- **Mac:** Move the app to Applications, then run this once in Terminal:

```bash
xattr -cr "/Applications/NAS Drive.app"
```

The app tells you when a new version is out and updates when you click.

## Privacy

- Passwords are encrypted with the operating system's secure storage and kept only on your computer. The NAS session kept for a quick connection at the next start is encrypted the same way and deleted once it's used.
- For clouds, the app never sees your password. Only the token received after signing in and the client secret are stored, encrypted the same way.
- The app connects to the NAS you add, GitHub to check for updates, Synology's servers when you use QuickConnect, and the service's servers (Microsoft, Google, Dropbox, Box) when you add a cloud. **Find NAS on the network** sends an mDNS query only within your local network.
- No usage data is collected.

## Documentation

- Help inside the app: press F1 or the question mark button in the address bar
- User guide and developer docs: [Wiki](https://github.com/zardkim/nas-drive/wiki)
- [Changelog](CHANGELOG.md) (Korean and English)
- [Report a problem](https://github.com/zardkim/nas-drive/issues)

Licenses for the open source software in the app are listed under **Settings > About**. Video playback uses [FFmpeg](https://ffmpeg.org) (GPL), a separate program included with the app.

NAS Drive is a personal project and is not affiliated with Synology Inc., Microsoft, Google, Dropbox or Box. Their names and logos are trademarks of their owners and are used only to identify each service.
