# User guide

[한국어](User-Guide-ko)

## Add a NAS

![The Add drive window](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/connect-en.png)

Click **Add drive** at the bottom left, choose **Synology NAS** as the type, and choose how to connect.

| Connect using | Example | When to use it |
|---|---|---|
| https | `nas.example.com`, `mynas.synology.me:5001` | The default. Without a port, the app checks 443 and 5001 for DSM |
| http | `192.168.0.10` | Only on your home or office network. Not encrypted |
| QuickConnect | `mynas` | When no port is open. From outside it may go through the Synology relay, which can be slow |

You can also paste the DSM address you use in your browser.

Click **Find NAS on the network** to list Synology NAS on the same network. Choose one to fill in the address. It only appears when **Bonjour service discovery** is turned on in DSM under **Control Panel > File Services > Advanced**. Windows Firewall may ask for permission the first time.

If the certificate isn't publicly trusted, the app asks you to check it. Approve it only if it is your NAS. The app asks again if the certificate changes.

**OTP:** If the account uses 2-factor authentication, turn on **Use OTP** and enter the 6-digit code. With **Don't ask again on this device** on, you won't be asked next time.

## Connect a cloud

![The Add drive window with Cloud chosen](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/cloud-en.png)

Add personal OneDrive, Google Drive and Dropbox accounts and a Box developer account like a NAS. Work or school accounts aren't supported. Browsing, uploading and downloading, drag and drop, and copying between them and your NAS or computer all work.

This app isn't registered with any cloud company. The first time, register your own app with the service you want to use and enter the values you get. For every service, the redirect URI is `http://localhost:53980/`. In the app's Help, click this address to copy it to the clipboard.

| Service | Values to enter |
|---|---|
| OneDrive | Client ID |
| Google Drive | Client ID, client secret |
| Dropbox | App key |
| Box | Client ID, client secret |

**Add it**

1. In **Add drive**, choose **Cloud** as the type, then the service. Click the question mark next to the service to open its registration steps in the app's Help.
2. Enter the values of your app. When you add another account of the same service, they're filled in for you. For Google Drive, click **Import from the JSON file downloaded from Google** to fill in both from the `client_secret_*.json` file you got when creating the client.
3. Click **Sign in with browser** to open your default browser. Sign in and allow access, and you'll come back to the app with the account in the list on the left.

- The app never sees your password. Only the token received after signing in and the client secret are stored, encrypted, on this computer.
- If you get signed out, the list shows **Sign-in required**. Click the name to sign in again.
- Deleted files can be restored from each service's trash.
- OneDrive shortcuts to shared items added to My files and the Personal Vault aren't shown.
- With nothing selected, the info pane shows free and total space. For a NAS, it's the volume of the shared folder you're in.
- Google Docs, Sheets and Slides are downloaded as Word, Excel and PowerPoint files. Other items such as Google Forms aren't shown.
- Exporting NAS settings includes clouds too. If you turn on **Include passwords and sign-in information** and lock the file with a password, sign-in information is included so you don't have to sign in again on the other computer. Otherwise, sign in again.
- OneDrive and Box replace their sign-in information each time it is used. If you use an exported one on another computer, you may have to sign in again on the original one.
- While you sign in, the app waits for the browser on port 53980 of this computer. If another program is using that port, you can't sign in.

### Register an app for OneDrive

1. In [Microsoft Entra app registrations](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade) or [Azure portal app registrations](https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade), choose **New registration**. If it doesn't open with a personal account, you may need to create a free Azure account first.
2. For **Supported account types**, choose **Personal Microsoft accounts only**.
3. For **Redirect URI**, choose **Public client/native (mobile & desktop)** and enter `http://localhost:53980/`.
4. Copy the **Application (client) ID** from the Overview page. You don't need a client secret.

### Register an app for Google Drive

1. In the Google Cloud Console, create a [new project](https://console.cloud.google.com/projectcreate) and enable the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com).
2. In [Branding](https://console.cloud.google.com/auth/branding) of **Google Auth Platform**, choose **External** for the audience and enter an app name and your email. Then click **Publish app** in [Audience](https://console.cloud.google.com/auth/audience) to move it to **In production**. If you leave it in **Testing**, you must sign in again every 7 days.
3. In [Clients](https://console.cloud.google.com/auth/clients), choose **Create client** and set the application type to **Desktop app**. You don't need a redirect URI.
4. Copy the **Client ID** and **Client secret**.
5. If Google says the app isn't verified when you sign in, choose **Advanced > Go to the app (unsafe)**. It's your own app, so this is fine.

### Register an app for Dropbox

1. In [Dropbox Create app](https://www.dropbox.com/developers/apps/create), choose **Scoped access** and **Full Dropbox**.
2. On the **Permissions** tab, turn on `files.metadata.read`, `files.content.read` and `files.content.write`, then click **Submit**. Do this before you sign in.
3. On the **Settings** tab, enter `http://localhost:53980/` in **Redirect URIs** and click **Add**.
4. Copy the **App key**. You don't need the App secret.

### Register an app for Box

With a Box personal account you can't create an app or sign in. Create a free developer account and use it both to register the app and to sign in to NAS Drive. Files in your personal account aren't shown.

1. Sign up at [Create a developer account](https://account.box.com/signup/developer). You may need an email different from your personal account.
2. Signed in with the developer account, in the [Box Developer Console](https://app.box.com/developers/console), choose **Create New App > Custom App** and choose **User Authentication (OAuth 2.0)**.
3. On the **Configuration** tab, enter `http://localhost:53980/` as the **Redirect URI**.
4. Under **Application Scopes**, turn on **Write all files and folders stored in Box** and save.
5. Copy the **Client ID** and **Client Secret** from **OAuth 2.0 Credentials** on the same tab.
6. When you sign in from NAS Drive, use the developer account, not your personal one. If the browser is signed in with your personal account, sign out and try again.

## Window and toolbars

Press F1 in the app to see the same help.

![The whole window with numbers](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/screen-en.png)

1. **Tabs:** Each NAS and folder opens in its own tab. The background is the color you chose for that NAS.
2. **Address bar:** Navigation, refresh, favorites, current location and search.
3. **NAS list:** Browse the folders of each NAS and of this computer. Right-click a name to reconnect or edit the connection. When the app starts, it connects to every drive you added, and retries ones that are offline at growing intervals (2 seconds up to 2 minutes). It reconnects right away after waking from sleep or when the network comes back.
4. **Toolbar:** File actions such as new folder, upload and download, plus the view modes.
5. **Files:** Click a heading to change the sort order. Drop files from your computer here to upload them.
6. **Info pane:** Shows a preview and details of the selected file. Drag its left edge to change the width.
7. **Status bar:** Shows the number of items and transfers in progress.
8. **Transfers button:** Opens the progress of uploads and downloads.

### Address bar

![The left part of the address bar with numbers](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/address-en.png)

| No. | Button | What it does | Shortcut |
|---|---|---|---|
| 1 | **Collapse sidebar** | Collapses the drive list on the left to icons only. Click again to expand it. | Ctrl+B / ⌘B |
| 2 | **Back** | Goes to the folder you were in before. | Alt+← / ⌘[ |
| 3 | **Forward** | Goes to the folder you were in before going back. | Alt+→ / ⌘] |
| 4 | **Up** | Goes to the folder one level up. | Alt+↑ / ⌘↑ |
| 5 | **Refresh** | Reads the folder again. The icon turns into a check mark when done. | F5 |
| 6 | **Favorites list** | Opens your saved folders. Right-click one to reorder or remove it. |  |
| 7 | **Current location** | The path of the folder. Click a name in the middle to go to that folder. |  |
| 8 | **Favorites** | Adds or removes the current folder as a favorite. |  |
| 9 | **Copy path** | Copies the path of the folder. |  |

![The right part of the address bar with numbers](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/address2-en.png)

| No. | Button | What it does | Shortcut |
|---|---|---|---|
| 1 | **Run search** | Searches the index. You can also press Enter. | Enter |
| 2 | **Search** | Type part of a name. This NAS and All NAS search when you press Enter; This folder filters as you type. Press Esc to clear. |  |
| 3 | **Search scope** | Choose this folder, this NAS or all NAS. |  |
| 4 | **Tools** | Opens tools such as Find duplicates. |  |
| 5 | **Help** | Opens the help page in the app. | F1 |
| 6 | **Settings** | Changes the look, file actions, index, NAS and updates. |  |

### Toolbar

![The toolbar with numbers](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/commands-en.png)

| No. | Button | What it does | Shortcut |
|---|---|---|---|
| 1 | **New folder** | Creates one inside the current folder. |  |
| 2 | **Upload** | Choose files on your computer to upload. For a folder, right-click an empty area and choose Upload folder. |  |
| 3 | **Download** | Saves the selected files and folders to your computer. |  |
| 4 | **Copy** | Copies the selected items. Cut is in the right-click menu. | Ctrl+C / ⌘C |
| 5 | **Paste** | Puts copied or cut items into this folder. | Ctrl+V / ⌘V |
| 6 | **Rename** | Renames the one selected item. | F2 |
| 7 | **Delete** | Deletes the selected items. If the NAS recycle bin is off, this can't be undone. | Delete / ⌘⌫ |
| 8 | **Show hidden items** | Shows or hides names starting with a dot (.) and the internal folders of the NAS. |  |
| 9 | **Show file extensions** | Shows or hides endings such as .jpg in names. |  |
| 10 | **Two panes** | Splits the list into a left and a right pane. Click again to go back to one. |  |
| 11 | **Show preview pane** | Turns the info pane on the right on or off. |  |
| 12 | **Details** | Shows names, dates, types and sizes as a list. |  |
| 13 | **Tiles** | Shows large icons. |  |

In two-pane mode, **Copy across** (F5) and **Move across** (F6) buttons are added.

### Tab bar

| Button | What it does | Shortcut |
|---|---|---|
| **New tab** | Opens the current folder in one more tab. | Ctrl+T / ⌘T |
| **Close tab** | Shown when there are two or more tabs. | Ctrl+W / ⌘W |
| **Scroll tabs** | Shown on both sides when there are too many tabs to fit. |  |

## Work with files

- Drop files on the window or click **Upload**. If a name already exists, the app asks what to do.
- **Copy** or **Cut**, then **Paste** in another folder.
- You can also drag items onto a folder, a folder in the sidebar or a tab. Within the same NAS they're moved; to another NAS or this computer they're copied. Hold Shift when dropping to move, or Ctrl (Option on Mac) to copy.
- Open drives and folders under **This computer** on the left. You can copy and move between a NAS and this computer.
- Moving deletes the originals only after everything has been transferred. Skipped files stay where they were.
- You can also copy or move from one NAS to another. Files pass through this computer without being saved to its disk, so the speed is limited by the slower of the two connections.
- Files deleted from a NAS can be recovered only if that shared folder's recycle bin is on.

### Two panes

Like Total Commander, split the list in two to see two NAS units side by side.

![Two NAS units open in the left and right panes](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/split-en.png)

- Click **Two panes** at the right of the toolbar to split the list. Click it again to go back to one pane.
- Each pane browses its own drive and folder. The pane you click becomes the active one and its header is highlighted. The address bar, toolbar, sidebar and details pane work on it. Press Tab to switch panes.
- **Copy across** (F5) and **Move across** (F6) send the selected items to the folder open in the other pane. The app asks first. You can also drag items onto the other pane.
- Click the drive name in a pane's header to choose a drive or favorite for that pane. Click a folder name in the path to go there, or the arrow at the end to go into a folder inside.
- With nothing selected, F5 still refreshes.
- Drag the divider to resize; double-click it to split evenly. Two-pane mode and the right pane's location are kept for next time.

Downloads go to the computer's default download folder. In Settings > Files you can choose another folder or be asked each time.

Use the eye and document buttons above the file list to show or hide hidden items and file extensions. Point to a button to see what it does.

Open **Transfers** at the bottom right to see progress, cancel or try again.

![The open transfer list](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/transfers-en.png)

| Button | What it does | Shortcut |
|---|---|---|
| **Cancel** | Stops a waiting or running transfer. |  |
| **Show in folder** | Opens the folder that holds the downloaded file. |  |
| **Try again** | Continues a failed transfer. A finished download is downloaded again. |  |
| **Clear from list** | Removes it from the list only. |  |
| **Cancel all** | Stops all waiting and running transfers. |  |
| **Clear finished** | Clears all finished, failed and canceled items. |  |

## Favorites

![The open favorites list](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/favorites-en.png)

Right-click a folder and choose **Add to favorites**, or open it and click the star in the address bar. Click the star button next to Refresh to open the list. Right-click a favorite there to reorder or remove it.

## Search

![Results from all NAS](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/search-en.png)

Choose the scope next to the search box.

- **This folder:** names in the folder you are viewing
- **This NAS**, **All NAS:** includes subfolders. Type and press **Enter** or click the magnifier to search. It doesn't search on every keystroke, so you don't wait even with many files.

When a NAS first connects, the app builds an index of file names. A spinning icon in the search box shows that this is in progress. The index is stored only on this computer, and file contents are not searched. Indexes older than a day are rebuilt one drive at a time, starting about a minute after the app starts. Folders you've opened are remembered and shown first the next time, then replaced when the NAS answers. The status bar shows **Showing the last list. Refreshing** while this happens.

## Find duplicates

Click **Tools** at the right of the address bar and choose **Find duplicates**. It uses the search index, so it doesn't ask the NAS again. It's fast even with many drives and files, and it finds copies across drives.

- **Treat files as the same when:** name and size match, or only size matches
- **Skip files smaller than:** from 100 KB to 1 GB. The default is 1 MB
- **Drives to search:** drives without an index are skipped. Click **Build index** next to them.

Groups that free the most space come first. **Select all but the oldest** selects every file except the oldest one in each group, and **Delete n selected** deletes them. File contents aren't compared, so open the location with the folder button and check before you delete.

Results are saved automatically. Reopening the tool shows the latest result, and you can pick earlier ones under **Saved results**. Deleted files are removed from the saved result too, so if there are too many to clean up at once, load it later and continue. The 20 most recent results are kept; **Delete this result** removes one.

## Open files

![A photo opened in the viewer](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/viewer-en.png)

| Button | What it does | Shortcut |
|---|---|---|
| **Previous file, Next file** | Shows the file of the same kind before or after this one. | ←, → |
| **Download** | Saves the file to your computer. |  |
| **Close** | Returns to the list. | Esc |
| **Play** | Plays or pauses. | Space |
| **Position** | Drag or click the bar to jump to a position. |  |
| **Mute, Volume** | Turns the sound off or changes its level. |  |
| **Full screen** | Fills the screen with the video. | F |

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

### Archives

![The contents of an archive in the details pane](https://raw.githubusercontent.com/zardkim/nas-drive/main/docs/images/archive-en.png)

Select a zip, tar, tar.gz or gz file to see how many files it holds, its unpacked size and its top items, without extracting it. Double-click it or click **Show details** to browse all its folders. For zip files only the list at the end of the file is downloaded, so even large archives appear quickly, and names from zip files made on Korean Windows display correctly. The contents of 7z, rar, egg and alz files can't be shown, so download them to open.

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
| Collapse or expand the sidebar | Ctrl+B | ⌘B |
| Refresh | F5, Ctrl+R | F5, ⌘R |
| Switch panes (two-pane mode) | Tab | Tab |
| Copy or move to the other pane (two-pane mode) | F5, F6 | F5, F6 |
| Settings | | ⌘, |
| Help | F1 | F1 |

## Troubleshooting

**Files are listed but won't open or download.** Go to Settings > NAS, click **Diagnose**, and paste the result into a [new issue](https://github.com/zardkim/nas-drive/issues). It contains no addresses, accounts or file names.

**Can't connect.** First check that DSM opens in a browser at the same address.

**"The NAS has blocked this computer".** DSM blocks a computer after several wrong passwords. Check the block list under Security in DSM Control Panel.
