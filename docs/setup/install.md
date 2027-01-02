# Install or update Indy

> **Public Beta 2 (1.0.2):** Library is now Indy. Screenshots may show its previous name. Keep the plugin ID `jack-library`, existing notes, folder paths and hotkeys.

**Public Beta 2 (1.0.2)** requires Obsidian 1.11.4 or later. Install it in each vault where you want to use it. The plugin is named Indy (Library in Public Beta 1). Its folder name is `jack-library`.

**The upcoming beta** requires Obsidian 1.13.4 or later. On iPhone and iPad, it also requires **iOS 16.4 or later** or **iPadOS 16.4 or later**. Indy uses [WebKit’s Compression Streams API](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/) to load features such as **Add from a list**. Updating Obsidian alone won’t add this capability to an older Apple device.

On iPhone or iPad, check **Settings → General → Software Update**. On Android, update Android System WebView. On desktop, install the latest version of Obsidian. Restart Obsidian after updating.

If Indy is already installed, [back up and update the existing installation](#update-an-existing-installation).

## Install with BRAT

1. Install and enable [BRAT](https://github.com/TfTHacker/obsidian42-brat) from **Settings → Community plugins → Browse**.
2. In **Settings → BRAT**, select **+** beside **Beta plugin list** (**Add beta plugin**).
3. Enter `TomBunting1243/Indy` in **Repository**, then press Tab or tap outside the field. No GitHub token is needed.
4. Choose **Latest version** to follow updates or **1.0.2 (Prerelease)** to stay on this beta. Select **Add plugin**.
5. If **Enable after installing the plugin** is off, enable **Indy** in **Settings → Community plugins**.

BRAT lists the repository under **Beta plugin list**. **Tracked version: latest** follows releases, including pre-releases. **Tracked version: 1.0.2 (frozen)** stays on this version until you choose a different one with **Change version and update settings**.

## Install from a GitHub release

1. In Obsidian, open **Settings → About** and check the app version. Under **Settings → Community plugins**, select **Turn on community plugins** if Obsidian is in Restricted mode. [Community plugins](https://help.obsidian.md/Extending+Obsidian/Community+plugins) run code with access to your vault.
2. Open [Public Beta 2 (1.0.2)](https://github.com/TomBunting1243/Indy/releases/tag/1.0.2). Under **Assets**, download `main.js`, `manifest.json` and `styles.css` from the same release. GitHub’s **Source code** archives contain the development files.
3. In the vault folder, open `.obsidian/plugins`. On macOS, press Command-Shift-period to show hidden files in Finder. On Windows, turn on **View → Show → Hidden items** in File Explorer. If you changed the vault’s [configuration folder](https://help.obsidian.md/data-storage), use that folder in place of `.obsidian`.
4. Create `plugins` if it’s missing. Inside it, create `jack-library`. Place the three downloads directly inside it.

```text
.obsidian/
  plugins/
    jack-library/
      main.js
      manifest.json
      styles.css
```

5. Restart Obsidian. Open **Settings → Community plugins** and switch on **Indy** under installed plugins.
6. On first enable in a fresh vault, Indy opens [**Add movie** for offline practice](folders.md#how-indy-works) first. Choose **Skip to setup** to go straight to folders, or **Set up collections** after saving a sample. On a phone, tap **Set up**. Close practice with **×** to leave without setting up folders.

To practice again, run **Indy: Open handbook** and choose **Try adding Vertigo**.

When Indy can create all four standard folders, all four collections start checked. Clear any you want to skip or choose **Use existing or custom folders…**. If setup offers **Start a library** and **Use existing notes**, choose the path that fits your vault. Choose **Not now** or press Escape before saving folder choices to leave collections unassigned.

Continue with [folder selection and the first catalog search](../README.md#2-choose-a-media-folder).

![First setup with Movies, TV, Books and Games selected, a link to existing or custom folders and the Markdown only option](../images/install-enabled.png)

### A second computer or mobile device

The plugin files belong to the vault. If your sync service transfers the plugin folder and enabled plugin list, let it finish before opening the vault on the second device. Otherwise copy the same three files to the same folder on that device. For a mobile vault whose file manager hides the configuration folder, install from a computer that syncs the vault and [include community plugins in sync](https://help.obsidian.md/sync/settings).

Check **Settings → Community plugins → Indy** on each device. In **Settings → Indy → Metadata services**, [check or link the keys](services.md#link-a-key-in-obsidian) for Movies, TV or Games. Indy saves each link on that device. Books use Open Library without a key; link a Google Books key to search Google Books first. Appearance, animation preferences and recent service or format suggestions are also local.

**Check for new TV episodes** starts off. If you sync plugin settings, other devices with a TMDB key and access to the TV folder can also run [daily checks](privacy.md#requests-that-can-run-automatically) when you turn it on.

## Reinstall Public Beta 2

Open **Settings → Indy → About → Version**. Public Beta 2 reads `1.0.2 · build 4f5d533b`. If you see that build, you already have Public Beta 2. Follow these steps only if you want Public Beta 2 and see a different build.

Finish your edits, let sync complete and back up the vault, including its configuration folder. Keep `data.json` and your hotkeys in place.

- **BRAT** — In **Settings → BRAT → Beta plugin list**, choose **Change version and update settings** beside `TomBunting1243/Indy`. If you track **Latest version**, select **1.0.2 (Prerelease)**, then return to **Latest version** before pressing **Change version** once. To stay pinned to 1.0.2, do the reverse.
- **Manual installation** — Disable **Indy**. Download all three files from [Public Beta 2](https://github.com/TomBunting1243/Indy/releases/tag/1.0.2) and replace only `main.js`, `manifest.json` and `styles.css` in `.obsidian/plugins/jack-library/`. Restart Obsidian and enable **Indy**.

Check the build again after sync finishes on each device. If BRAT still shows the earlier build, use the manual steps above.

## Reinstall Public Beta 1

If you specifically need the older beta, pin BRAT to 1.0.0 or use the three matching files from [Public Beta 1](https://github.com/TomBunting1243/Indy/releases/tag/1.0.0). It appears as Library with `1.0.0 · build 78ceb678`; keep your existing `jack-library` folder. Back up your vault before downgrading.

## Update an existing installation

Keep one installation in the `jack-library` folder so Indy can reuse your settings and Obsidian can retain hotkeys for commands with the same IDs. Use only one updater for that folder. If you switch update methods, remove Indy from the previous updater’s list first.

1. Finish or cancel any open edits. Let sync finish. Make a backup of the vault, including the configuration folder, before updating.
2. Switch **Indy** (named **Library** in Public Beta 1) off under **Settings → Community plugins**. Keep the current `jack-library` folder in place. Copy its `main.js`, `manifest.json` and `styles.css` together to a folder outside the vault.
3. If BRAT tracks **Latest version**, select **Check and update plugin** beside `TomBunting1243/Indy` in **Settings → BRAT**. For a frozen version, use **Change version and update settings** to choose another release. If you update manually, replace only `main.js`, `manifest.json` and `styles.css` from the same release. Leave `data.json` and the vault’s `hotkeys.json` in place.
4. Restart Obsidian, enable **Indy** and confirm the installed version under **Settings → Indy → About → Version**. Check **Settings → Indy → Collections → Media folders**, any saved [note templates](../customize/templates.md) and **Settings → Hotkeys**. Open an existing title and run **Indy: Page actions…**.

If you assigned hotkeys to individual collection sections, turn on **Settings → Indy → Collections → Collection section commands**. This switch starts off. To put new books and games on a wishlist, enable **Wishlist for books and games** in the same group. Existing Wishlist entries keep their status with the switch off. Check for **Using a saved key on this device** under **Metadata services** and [unlink any key](services.md#change-or-unlink-a-key) you no longer want Indy to use.

Installing an update leaves existing notes in place. Older book notes keep their saved identifiers and links. [Update info](../import/updates.md#book-editions) uses saved catalog identifiers; Google-owned notes update against the exact saved Google Books volume. To change an existing note’s section order, preview it in [Note templates](../customize/templates.md).

## If Indy doesn’t appear

| Symptom | Check |
| --- | --- |
| No Indy entry | Check the active vault and the folder tree above. Look for a nested `jack-library/jack-library` folder or filenames such as `main.js.txt`. Restart Obsidian after correcting them. |
| **Failed to load plugin** | Check the minimum app version. Replace all three files together from one release and restart. |
| An older version still appears | If you want Public Beta 2, open **Settings → Indy → About → Version** and compare the running build with the [current Public Beta 2 build](#reinstall-public-beta-2). If it differs, reinstall all three release files and restart Obsidian. |
| No media commands | Enable Indy and the **Command palette** core plugin. Search for `Indy:`. Title actions require a recognized title in a selected folder. |

### Restore a previous build

Disable Indy. Restore the three files from the previous version as a set. If you need to revert settings you changed after upgrading, restore the corresponding `data.json` from your backup before enabling the previous build. Restart Obsidian and check the settings again.

Restoring plugin files leaves later note edits intact. Use [Recent changes and Undo](../help/undo.md) for an eligible edit in the current session before disabling Indy. Otherwise compare the affected notes with the backup and restore only the versions you need.

### Disable or remove Indy

Before disabling Indy, [unlink service keys](services.md#change-or-unlink-a-key) on each device if you want to disconnect them. This leaves the secrets in Obsidian.

Disable **Indy** to stop its commands, custom views and embedded controls. The Markdown files, properties and downloaded images remain in the vault. Plain text stays readable. Indy blocks can appear as code, and Bases that use Indy layouts need another view. Back up plugin settings before using **Uninstall**.

[Set up Indy](../README.md) · [Troubleshoot](../help/troubleshooting.md)
