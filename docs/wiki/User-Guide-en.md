# User guide

[한국어](User-Guide-ko)

## Add a NAS

Click **Add NAS** at the bottom left and choose how to connect.

| Connect using | Example | When to use it |
|---|---|---|
| https | `nas.example.com`, `mynas.synology.me:5001` | The default. Without a port, the app checks 443 and 5001 for DSM |
| http | `192.168.0.10` | Only on your home or office network. Not encrypted |
| QuickConnect | `mynas` | When no port is open. From outside it may go through the Synology relay, which can be slow |

You can also paste the DSM address you use in your browser.

If the certificate isn't publicly trusted, the app asks you to check it. Approve it only if it is your NAS. The app asks again if the certificate changes.

**OTP:** If the account uses 2-factor authentication, turn on **Use OTP** and enter the 6-digit code. With **Don't ask again on this device** on, you won't be asked next time.

## Work with files

- Drop files on the window or click **Upload**. If a name already exists, the app asks what to do.
- **Copy** or **Cut**, then **Paste** in another folder.
- Open drives and folders under **This computer** on the left. You can copy and move between a NAS and this computer.
- Moving deletes the originals only after everything has been transferred. Skipped files stay where they were.
- Copying directly from one NAS to another isn't supported yet. Copy to this computer first.
- Files deleted from a NAS can be recovered only if that shared folder's recycle bin is on.

Downloads go to the computer's default download folder. In Settings > Files you can choose another folder or be asked each time.

Use the eye and document buttons above the file list to show or hide hidden items and file extensions. Point to a button to see what it does.

Open **Transfers** at the bottom right to see progress, cancel or try again.

## Favorites

Right-click a folder and choose **Add to favorites**, or open it and click the star in the address bar. Click the star button next to Refresh to open the list. Right-click a favorite there to reorder or remove it.

## Search

Choose the scope next to the search box.

- **This folder:** names in the folder you are viewing
- **This NAS**, **All NAS:** includes subfolders

When a NAS first connects, the app builds an index of file names. A spinning icon in the search box shows that this is in progress. The index is stored only on this computer, and file contents are not searched.

## Open files

Double-click a video, song, photo, PDF or text file to open it in the app. Word, Excel and similar documents open as read-only copies in your default app. Changes aren't saved to the NAS, so save your copy and upload it again.

## Previews

Select one file to see a preview in the details pane on the right.

| File | What you see |
|---|---|
| Image | Thumbnail |
| Video | A frame, resolution, codec, frame rate and sound format |
| Music | Cover art and tags such as title, artist and album |
| PDF | The document |
| docx, pptx, hwp, hwpx, odt, odp, text | The beginning of the text |
| xlsx, ods | The beginning of the first sheet |

Older Office documents (doc, xls, ppt) and password-protected documents have no preview. Turn the pane on or off with the pane button above the file list. It is hidden when the window is 1080 pixels wide or less, until you click the button.

## Keyboard shortcuts

| Action | Windows | Mac |
|---|---|---|
| Copy, cut, paste | Ctrl+C, X, V | ⌘C, X, V |
| Select all | Ctrl+A | ⌘A |
| Rename | F2 | F2 |
| Delete | Delete | ⌘⌫ |
| Back, forward | Alt+←, Alt+→ | ⌘[, ⌘] |
| Parent folder | Alt+↑, Backspace | ⌘↑ |
| New tab, close tab | Ctrl+T, Ctrl+W | ⌘T, ⌘W |
| Refresh | F5, Ctrl+R | F5, ⌘R |
| Settings | | ⌘, |

## Troubleshooting

**Files are listed but won't open or download.** Go to Settings > NAS, click **Diagnose**, and paste the result into a [new issue](https://github.com/zardkim/nas-drive/issues). It contains no addresses, accounts or file names.

**Can't connect.** First check that DSM opens in a browser at the same address.

**"The NAS has blocked this computer".** DSM blocks a computer after several wrong passwords. Check the block list under Security in DSM Control Panel.
