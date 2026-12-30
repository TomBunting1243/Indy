# Command palette

Open Obsidian’s **Command palette** and type `Indy:` to find a Indy command. Type part of a name to narrow the list. For example, `Indy: Open Movies` opens the Movies page. To assign a shortcut, search for the same name in **Settings → Hotkeys**.

![Obsidian’s command palette filtered to Indy commands](../images/commands-palette.png)

Public Beta 1 registers 58 commands by default. Turning on [Collection section commands](settings.md#collection-section-commands) brings the total to 102. The palette shows only the commands available in the current tab. If a title action is missing, open the title in its selected collection folder and check its status. Some commands require Indy to finish indexing.

[Navigation](#navigation) · [Add](#add) · [Collection sections](#collection-sections) · [Note actions](#note-actions) · [TV](#tv)

## Navigation

The five page commands use the locations below even when you choose different folders for title notes. **Create note** saves a missing page at the path shown in the confirmation. If an unrelated note already occupies that path, Indy leaves it unchanged. Open it in Obsidian’s file explorer to inspect it.

| Command | Page |
| --- | --- |
| **Indy: Open Indy home** | Opens `Library/Library.md`. |
| **Indy: Open Movies** | Opens `Library/Movies/Movies.md`. |
| **Indy: Open TV** | Opens `Library/TV/TV.md`. |
| **Indy: Open Books** | Opens `Library/Books/Books.md`. |
| **Indy: Open Games** | Opens `Library/Video Games/Video Games.md`. |

### Search and activity

| Command | Effect |
| --- | --- |
| **Indy: Open Now** | Opens **Now** in the right sidebar for current and queued titles. |
| **Indy: Search** | Opens search across collections. |
| **Indy: Browse saved searches and playlists** | Opens the browser for saved searches and playlists. |
| **Indy: Log…** | Opens a title picker with logging options for the selected title. |
| **Indy: View title history** | Opens a picker for one title’s activity history. |
| **Indy: View timeline** | Opens the timeline across titles, with year and collection filters. |
| **Indy: Show card for link under cursor** | Shows a preview card in the Markdown editor when the cursor is on a `[[wikilink]]` that resolves to a [title in a selected collection](links.md#show-card-for-link-under-cursor). |

### Setup and changes

| Command | Effect |
| --- | --- |
| **Indy: Set up collections** | Set up standard folders in a new vault. With collections configured, choose folders, link services or manage Home and collection pages. |
| **Indy: Open handbook** | In the unreleased source build, opens six [offline guides](../setup/folders.md#how-indy-works). Choose **Try adding Vertigo** in the first guide to practice without changing your vault. |
| **Indy: Checkup** | Opens the library checks once the index is ready. |
| **Indy: Recent changes** | Lists recent Indy changes and their available actions. |
| **Indy: Undo last change** | Runs Undo for the latest eligible Indy change, even if another note is open. **Nothing to undo** means no eligible entry remains. |

## Add

Choose a folder for the collection before adding a title. If Indy opens setup, save the folder choice and run the command again. A catalog search sends the query to the selected service. Adding a result creates a note in the configured collection. While an Add request is pending, the other single-title commands may disappear.

| Command | Starting selection |
| --- | --- |
| **Indy: Add media** | Opens the movie form with **Queue** selected. |
| **Indy: Add movie** | Starts a movie search with **Queue** selected. |
| **Indy: Add TV** | Starts a show search with **Watching** selected. |
| **Indy: Add book** | Starts a book search with **Queue** selected. |
| **Indy: Add game** | Starts a game search with **Backlog** selected. |
| **Indy: Add from a list…** | Opens an empty list with **Movies** selected. Choose the collection before matching and the status afterward. |

### Fixed destinations

These forms omit the destination selector. To change the destination, close the form and use the general Add command for that collection.

| Command | Destination on save |
| --- | --- |
| **Indy: Add movie to Queue** | Places the movie in **Queue**. |
| **Indy: Add movie to Backlog** | Places the movie in **Backlog**. |
| **Indy: Add movie to Index** | Places the movie in **Index**. |
| **Indy: Add movie to Watched** | Starts a viewing log for **Watched** (`Status: Completed`). |
| **Indy: Add show to Watching** | Places the show in **Watching**. |
| **Indy: Add show to Queue** | Places the show in **Queue**. |
| **Indy: Add show to Backlog** | Places the show in **Backlog**. |
| **Indy: Add show to Index** | Places the show in **Index**. |
| **Indy: Add show to Finished** | Adds the show to **Finished** (`Status: Completed`). |

## Collection sections

Turn on [Collection section commands](settings.md#collection-section-commands) under **Settings → Indy → Collections** to register the 44 shortcuts below. The switch is off by default. **Indy: Search** always searches across collections. **Indy: Movies: Search** opens Search on the Movies page.

Each shortcut needs an existing Indy collection page with the matching level-two heading. A page with just the same filename and headings does not qualify. In Reading view, the page scrolls to the section. In editing view, the cursor moves to the heading. **Search** focuses the collection search field when available.

With the default settings, the four new collection pages have 23 destinations across their status headings and **Search**. The other 21 shortcuts depend on optional headings for **Find**, **Wishlist**, **Upcoming**, **Favorites**, **Playlists** and **Finished playlists**. **Find** jumps to `## Find` on the page. To search, use **Search**. For example, the Books favorites shortcut appears when the Books page contains `## Favorites`. A heading inside an embedded note does not count.

**Wishlist for books and games** is off by default. Turn it on under **Settings → Indy → Collections** to offer **Wishlist** in Add and **Set status…** for books and games. Existing notes keep their status when you turn it off. With section commands enabled, each Wishlist shortcut appears when Indy finds a single `## Wishlist` heading on that collection page, even with Wishlist off. See [Index pages](../customize/templates.md#index-pages) for how to add the section to an existing page.

| Destination | Commands that jump there |
| --- | --- |
| Find | **Indy: Movies: Find** · **Indy: TV: Find** · **Indy: Books: Find** · **Indy: Games: Find** |
| Watching | **Indy: TV: Watching** |
| Reading | **Indy: Books: Reading** |
| Playing | **Indy: Games: Playing** |
| Queue | **Indy: Movies: Queue** · **Indy: TV: Queue** · **Indy: Books: Queue** · **Indy: Games: Queue** |
| Backlog | **Indy: Movies: Backlog** · **Indy: TV: Backlog** · **Indy: Books: Backlog** · **Indy: Games: Backlog** |
| Wishlist | **Indy: Books: Wishlist** · **Indy: Games: Wishlist** |
| Index | **Indy: Movies: Index** · **Indy: TV: Index** · **Indy: Books: Index** · **Indy: Games: Index** |
| Upcoming | **Indy: Movies: Upcoming** · **Indy: TV: Upcoming** · **Indy: Books: Upcoming** · **Indy: Games: Upcoming** |
| Watched | **Indy: Movies: Watched** |
| Finished | **Indy: TV: Finished** · **Indy: Books: Finished** · **Indy: Games: Finished** |
| Favorites | **Indy: Movies: Favorites** · **Indy: TV: Favorites** · **Indy: Books: Favorites** · **Indy: Games: Favorites** |
| Playlists | **Indy: Movies: Playlists** · **Indy: TV: Playlists** · **Indy: Books: Playlists** · **Indy: Games: Playlists** |
| Finished playlists | **Indy: Movies: Finished playlists** · **Indy: TV: Finished playlists** · **Indy: Games: Finished playlists** |
| Search | **Indy: Movies: Search** · **Indy: TV: Search** · **Indy: Books: Search** · **Indy: Games: Search** |

In Markdown, the TV playlist shortcuts target `## Playlists` and `## Finished playlists`. Collection search targets `## Lenses`. If that heading is absent, Indy also recognizes a single `## Search` above the collection’s standard search block.

## Note actions

Open a movie, show, season, episode, book or game in its selected folder. The palette checks the note’s type, location and current status. A collection page has its own [section shortcuts](#collection-sections). Putting a title or playlist property on an unrelated note does not enable personal commands.

![Command palette filtered to Indy Quick note and Quick actions](../images/commands-active-note.png)

| Command | Availability and effect |
| --- | --- |
| **Indy: Jump to section** | In Reading view, choose a section of the active movie, show, season, episode, book or game. |
| **Indy: Quick actions…** | Opens a sheet of actions for the active title or an eligible playlist. |
| **Indy: Page actions…** | Opens a picker of actions for the active title, including in Source mode. Other eligible notes need a visible page menu. |
| **Indy: Set status…** | Lists available statuses. During a [game playthrough](../notes/games.md), **In progress** leaves the run unchanged, **Finished** opens **Finish playthrough** and moving to another status asks for confirmation. **End and move** records the playthrough as abandoned. |
| **Indy: Grade…** | Sets a grade on a completed title, a watched episode or an already graded title. A title with a grade also offers **Clear grade**. |
| **Indy: Toggle favourite** | Immediately switches the note’s `Favorite` flag on or off. |
| **Indy: Quick note…** | Opens the short note editor for a supported title or playlist. For example, a movie playlist belongs directly in the selected Movies folder’s `Playlists` subfolder. |
| **Indy: Edit review…** | Opens the review editor for a movie, game or book in its collection folder. |
| **Indy: Add to playlist…** | [Add the title to an existing playlist or create one](../library/playlists.md#add-from-a-title-note). For TV, select the show. |
| **Indy: Update info…** | Opens catalog updates for a movie, book or game. Use the series or season commands for TV. |

### Movies, books and games

| Command | Availability and effect |
| --- | --- |
| **Indy: Log viewing…** | Opens the viewing log for the current movie, including repeat viewings. |
| **Indy: Add book highlight** | Opens the highlight form for the current book. |
| **Indy: Update progress…** | Opens the reading progress form for a book that is still unfinished. |
| **Indy: Log or edit finish…** | Edits a finished book’s completion record. Also records a first finish from **Reading** or **Queue** when there is no earlier finish, reread or completion count above zero. |
| **Indy: Log session…** | Opens the session form for a game with `Status: In Progress` (**Playing**). |

## TV

Open the show for series actions, the season for its episode list or an episode note for a single watch. Indy uses the links between these notes to identify the episode. A missing or ambiguous link can prevent a change. **Cycle TV status** and **Mark season abandoned** require the standard `Library/TV` folder to be selected.

| Command | Availability and effect |
| --- | --- |
| **Indy: Continue watching** | From a show, opens the next unwatched episode without logging it. |
| **Indy: Log next episode…** | On a show with a next episode available to log, opens the watch date picker. **Mark watched** saves the watch. |
| **Indy: Cycle TV status** | Immediately advances the show’s status through **Watching** → **Queue** → **Backlog** → **Index** → **Watching**. Other statuses go to **Watching**. |
| **Indy: Edit TV dates…** | Opens start and finish dates for a show or season. |
| **Indy: Review episode** | Opens an episode review from its note or lets you choose an episode from a season. |
| **Indy: Review next episode** | On a show, looks first for a watched episode without a grade, then for the next unwatched episode. On an unfinished season, selects the first aired episode still unwatched. |
| **Indy: Mark season watched…** | On an unfinished season, opens a form for dates and grade. Saving completes the season and marks remaining aired episodes watched. |
| **Indy: Mark season abandoned** | Immediately changes the season’s status to **Abandoned** and preserves recorded watches. |
| **Indy: Mark episode watched** | On an unwatched episode note, records a watch dated today. |
| **Indy: Mark episode unwatched** | On a watched episode note, clears the watch and its date. |
| **Indy: Update series** | Checks the catalog for changes to the show and its existing notes. New seasons can appear in the results without creating notes. |
| **Indy: Update season** | Checks the catalog for updates to the selected season and its episode guide. |

## Related controls

[Add titles](../import/add.md) · [Use note controls](../notes/controls.md) · [Undo a change](../help/undo.md)
