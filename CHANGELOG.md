# Release notes

## 1.0.2 · Public Beta 2 patch

### Improvements

- Year rankings keep the same rows and artwork during refreshes and rank changes. Dragging no longer redraws the entire ranking.

### Bug fixes

- Fixed a bug that prevented moving ranked movies, TV shows, books and games. The existing rank checks and Undo remain in place. Undo no longer flashes a false Tidy ranks banner while Obsidian reads the restored ranks. ([#54](https://github.com/TomBunting1243/Indy/pull/54), [#56](https://github.com/TomBunting1243/Indy/pull/56))

## 1.0.1 · Public Beta 2

**Happy Holidays everyone!** I’ve been very grateful for the initial response to Library. This is the first update since Public Beta 1, and the plugin has a new name: **Indy**. The plugin ID stays `jack-library`, so existing installations can update without resetting settings, moving notes or losing hotkeys. The [documentation is now on the GitHub wiki](https://github.com/TomBunting1243/Indy/wiki). ([#51](https://github.com/TomBunting1243/Indy/pull/51), [#52](https://github.com/TomBunting1243/Indy/pull/52))

### New features

- **First cut on better onboarding.** Indy opens an interactive Practice sheet when first enabled in a new vault. Add Hitchcock’s *Vertigo* to a sample queue, open its note, change its status and log a watch. Search the other three media types to try TV, books and games. Practice uses sample data and artwork; it does not change your vault or require keys. ([#36](https://github.com/TomBunting1243/Indy/pull/36), [#38](https://github.com/TomBunting1243/Indy/pull/38))

- **Google Books support**. Link your Google Books API key and title searches use Google first. Open Library remains available without a key and serves as a fallback if Google is temporarily unavailable or rate-limited. Updates to Google-owned notes use the saved volume ID rather than guessing another edition. ([#4](https://github.com/TomBunting1243/Indy/pull/4), [#6](https://github.com/TomBunting1243/Indy/pull/6))

- **Clearer download rules.** Choose **Download current poster** on an existing title to save supported catalog artwork locally. Or enable **Download posters for new titles** during setup or in **Settings → Indy → Metadata services**. Supported images go in an Artwork folder beside the note. The default remains an online link for sources that supply a supported poster; failed downloads leave the original reference alone. Indy does not download Google Books cover images or save its descriptions. Turning automatic downloads off does not delete files. ([#5](https://github.com/TomBunting1243/Indy/pull/5), [#8](https://github.com/TomBunting1243/Indy/pull/8))

- **Search by people.** Type the name of a director, actor, author or game developer to find their work and see applicable credit filters. Indy searches saved credits in your collection; Add also searches the supported online catalogs. ([#43](https://github.com/TomBunting1243/Indy/pull/43), [#44](https://github.com/TomBunting1243/Indy/pull/44))

### Improvements

- The margins interface is now called **Highlights**. Use one view to find all your book annotations, filter questions and open the original passage or linked note. ([#33](https://github.com/TomBunting1243/Indy/pull/33), [#34](https://github.com/TomBunting1243/Indy/pull/34))

- **Dramatically improved history view**. On narrow screens, Back returns to your previous filters, selection and position. Home separates cover and list layouts; inspect a queue, narrow TV activity by season or drill into a year’s chart. Search results retain their filters while you save a search, export to a Base or copy titles to a playlist. Book matching prioritizes the exact edition. ([#35](https://github.com/TomBunting1243/Indy/pull/35), [#38](https://github.com/TomBunting1243/Indy/pull/38))

- **New movie notes put viewing history above Details**. Recognizable stock history tables at the bottom of older notes can move when you explicitly log a viewing; uncertain or custom layouts stay where they are. ([#3](https://github.com/TomBunting1243/Indy/pull/3))

- **Add and Log confirmations now briefly animate a checkmark beside the existing saved count**. Open and Undo remain in the confirmation; reduce motion for a static check. Supported mobile devices may also vibrate briefly. ([#9](https://github.com/TomBunting1243/Indy/pull/9))

- **Undo integrates with Obsidian’s Undo queue where available**. Links respect the requested tab, split or window. ([#32](https://github.com/TomBunting1243/Indy/pull/32))

- Cleaned up redundant hover labels while keeping accessible control names and useful icon hints. ([#1](https://github.com/TomBunting1243/Indy/pull/1))

- Indy now shares a rate limit and cooldown across Open Library searches and related requests. ([#4](https://github.com/TomBunting1243/Indy/pull/4))

- Local covers no longer wait for an entire queue of remote thumbnails. Connections appears while background book indexing finishes; recommendations already fetched in this session can be reused by another pane. ([#25](https://github.com/TomBunting1243/Indy/pull/25), [#29](https://github.com/TomBunting1243/Indy/pull/29), [#30](https://github.com/TomBunting1243/Indy/pull/30))

- Catalog searches avoid requesting unnecessary fields and stop obsolete work after you change the query, close a review or switch a Coming Soon search. This includes book edition lookups, artwork, pasted lists and game matching. ([#22](https://github.com/TomBunting1243/Indy/pull/22), [#23](https://github.com/TomBunting1243/Indy/pull/23), [#24](https://github.com/TomBunting1243/Indy/pull/24), [#26](https://github.com/TomBunting1243/Indy/pull/26), [#27](https://github.com/TomBunting1243/Indy/pull/27), [#31](https://github.com/TomBunting1243/Indy/pull/31))

- Improved playlist sorting, timeline grouping, people and company link resolution, single-file index updates, reference rendering and the TV dashboard. Pending height measurements are canceled after a view closes. ([#12](https://github.com/TomBunting1243/Indy/pull/12), [#13](https://github.com/TomBunting1243/Indy/pull/13), [#14](https://github.com/TomBunting1243/Indy/pull/14), [#15](https://github.com/TomBunting1243/Indy/pull/15), [#16](https://github.com/TomBunting1243/Indy/pull/16), [#17](https://github.com/TomBunting1243/Indy/pull/17), [#18](https://github.com/TomBunting1243/Indy/pull/18), [#19](https://github.com/TomBunting1243/Indy/pull/19), [#20](https://github.com/TomBunting1243/Indy/pull/20), [#28](https://github.com/TomBunting1243/Indy/pull/28))

- Pure logic tests run without browser setup; local builds avoid a redundant TypeScript pass and offer a watch command. The contributor guide shows how to run a single test file. Tests wait for the actual action and check for missing results. CI now runs lint, build and five test groups in parallel. ([#10](https://github.com/TomBunting1243/Indy/pull/10), [#11](https://github.com/TomBunting1243/Indy/pull/11), [#21](https://github.com/TomBunting1243/Indy/pull/21), [#37](https://github.com/TomBunting1243/Indy/pull/37), [#39](https://github.com/TomBunting1243/Indy/pull/39))

### Bug fixes

- Older books without a Status property no longer prevent you from adding another book. Changing an existing book’s status preserves its review and other text. ([#2](https://github.com/TomBunting1243/Indy/pull/2), [#7](https://github.com/TomBunting1243/Indy/pull/7))

- Recent activity and yearly recaps now show the grade recorded for each individual movie viewing, including rewatches on the same day. Ungraded viewings stay blank rather than borrowing a title’s current grade. ([#3](https://github.com/TomBunting1243/Indy/pull/3))

- Undo refuses to overwrite newer saved edits or unsaved drafts. Stale Add results and delayed People-note alias edits cannot authorize newer writes. ([#34](https://github.com/TomBunting1243/Indy/pull/34), [#38](https://github.com/TomBunting1243/Indy/pull/38))

- Quick note checks for unsaved Markdown edits before saving or undoing in supported note types. If a draft conflicts, compare it with the saved text before choosing whether to replace the note. Checkup keeps the existing rating unless you explicitly choose to clear it and confirm. A rejected game finish date keeps your review and session notes in the form. TV metadata updates no longer clear existing creator credits just because the catalog returns no usable names. ([#47](https://github.com/TomBunting1243/Indy/pull/47), [#48](https://github.com/TomBunting1243/Indy/pull/48), [#49](https://github.com/TomBunting1243/Indy/pull/49), [#50](https://github.com/TomBunting1243/Indy/pull/50))

- On phones, sheets better preserve keyboard focus, text selection, scrolling and Undo; long titles fit more reliably, including in landscape. Fixed artwork selection, Wikipedia section selection and the cache-size slider. ([#40](https://github.com/TomBunting1243/Indy/pull/40), [#41](https://github.com/TomBunting1243/Indy/pull/41))

- Reopening a book for a reread resets reading progress for the new read. ([#38](https://github.com/TomBunting1243/Indy/pull/38))

- Typing after an email address no longer scans the whole note for title suggestions; normal @ title suggestions still work. ([#46](https://github.com/TomBunting1243/Indy/pull/46))

### Updating an existing vault

Use the three matching release files together (`main.js`, `manifest.json` and `styles.css`) and keep the existing `data.json` and hotkeys. Back up the vault first. If you already use Indy, you can open Practice from the command palette without resetting your settings or creating sample notes.

## 1.0.0 · Public Beta 1

Requires Obsidian 1.11.4 or later. Check **Settings → Library → About → Version** for `build 78ceb678` (Indy was called Library in this beta). If you installed an earlier copy of 1.0.0, [reinstall Public Beta 1](docs/setup/install.md#reinstall-public-beta-1).

### Fixes for existing libraries

- Queue and ranking controls now recognize the standard collection folders without requiring a saved folder selection. After a confirmed save, transiently missing metadata no longer causes Indy to undo its own order change.
- Movie and Book completion timelines, Connections, and the existing-Movie theater picker recognize standard folders. Open theater pages refresh after relevant movie changes. Explicitly unassigned collections remain unassigned.

### Grades in Markdown-only notes

- Graded titles now show your personal letter grade in the note body as well as the `Rating` property. For property-only grades, turn off [**Write letter grade in Markdown**](docs/reference/settings.md#notes-and-logging). Changing the setting does not rewrite existing notes.

### Collection Search

- Search buttons on Movie, TV, Book and Game indexes now open the full search interface scoped to that collection, even without an embedded Search block. Existing section links still work.

### Adding and finishing titles

- On a phone, [Add media](docs/import/add.md#select-and-preview) keeps the destination and action side by side. Tap the selected title to preview it. Movie **Details…** shows credits, a synopsis and source links above **Quick note** and **Playlists**.
- On a phone, open **…** for list and poster views, sorting and saved searches. After a save, the controls collapse and **Open** and **Undo** remain available in the confirmation.
- [Add movie → Watched](docs/import/add.md#add-movie) uses the same date picker as **Log watch** on a movie note. Move a day or a week in either direction, enter a date or use a shortcut. The grade menu now includes D+ and D−.
- [Add TV → Finished](docs/import/add.md#add-tv) uses the show’s finish form. Choose a grade and a date for each show. You can still enter a phrase such as `two weeks ago`.
- On narrow screens the four date arrows stay together, with the date above them when space is tight. If a cover fails to load in a finish form, a media icon takes its place.
- **On release** is available for eligible first finishes on TV, book and game notes. It requires an exact date that fits the title’s history. Switching from a game session to finishing a playthrough keeps the displayed date in sync with the date that will be saved.
- [Folio appearance](docs/customize/appearance.md) defaults to **Obsidian** when no choice has been saved. Existing selections, including **Apple**, are preserved.

### Collections and notes

- [Set up collections](docs/setup/folders.md) when you first enable Indy. Create one to four standard folders together or use existing folders. Choose Markdown only, link optional services or create selected pages in one step. Run **Indy: Set up collections** to return.
- Search movie, TV, book and game catalogs. Review a match, choose the destination and save a Markdown note. Preview metadata updates before writing.
- Look up books on Open Library without a key. Enter your copy’s ISBN to check its page count, publisher and publication date. [Match a specific edition](docs/import/updates.md#find-an-edition-by-isbn) from an existing work.
- Use [Markdown and Properties](docs/reference/properties.md) on their own or add [Base views](docs/bases/bases.md) and [interactive notes](docs/notes/controls.md).
- [Arrange sections](docs/customize/templates.md) for new notes. Select existing files to preview layout changes and skip conflicts. Routine updates keep a hand-arranged order.
- Log activity, add reviews and update a title from [commands](docs/reference/commands.md), including when the page header is hidden.
- Record a [movie viewing](docs/notes/movies.md) with an optional service, format or linked theater. Reuse recent names on this device.
- New [collection indexes](docs/library/collections.md) keep one Queue section. TV, Books and Games show active titles above it. Existing layouts keep their saved sections.
- Turn on **Wishlist for books and games** under **Collections** to separate titles you want to get from your backlog. The switch starts off. Turning it off keeps existing entries.
- Turn on **Check for new TV episodes** to check TMDB daily. The switch starts off, including when a TMDB key is linked.
- Open Indy home, Movies, TV, Books and Games from the command palette. Enable [Collection section commands](docs/reference/settings.md#collection-section-commands) in **Settings → Indy** for 44 additional shortcuts, including **Games: Playlists** and **Movies: Search**.
- **No animations** reduces Indy’s motion independently of your device preference.

### Install or update

Use the three release assets together. [Installation and recovery](docs/setup/install.md) explains where to place them.

The plugin ID is `jack-library`. Back up the vault before updating and keep `data.json` in place so your settings carry over. Obsidian keeps hotkeys for commands with the same IDs. Use one installation and one updater per vault. If you assigned hotkeys to collection sections, turn on **Collection section commands** to use them. The switch defaults to off.

Earlier Google Books IDs, URLs and cover references remain in your notes. Indy uses Open Library for new book requests. A previously linked Google Books key stays unused.

The visual arranger controls sections. Placing individual properties in prose with template expressions is outside this release.
