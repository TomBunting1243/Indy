# Indy for Obsidian

> **Public Beta 2 (1.0.2):** Library is now Indy. Screenshots may show its previous name. Keep the plugin ID `jack-library`, existing notes, folder paths and hotkeys.

Indy is a plugin for Obsidian that lets you search for **movies, television shows, video games and books**, add them to your vault as detailed Markdown notes and organize them into a library.

[Installation](#installation) · [Documentation](#documentation) · [Features](#features) · [Sources](#sources) · [Roadmap](#roadmap) · [Contributing](#contributing) · [A note on AI](#a-note-on-ai)

![Searching TMDB for Little Women. The preview shows Greta Gerwig’s 2019 film and the option to add it to the queue.](docs/images/setup-movie.png)

Indy is built around three components:

| Component | What you can do |
| --- | --- |
| **1. [Create and update notes](https://github.com/TomBunting1243/Indy/wiki/Add-media)** | Search a catalog, choose a result and save its metadata and artwork from the search interface. Turn on **Markdown only for new media notes** if all you want is properties and ordinary Markdown. You can still update a title or log activity from the command palette. |
| **2. [Browse and organize your library with custom Bases](https://github.com/TomBunting1243/Indy/wiki/Indy-views-in-Bases)** | Use six custom views for Obsidian Bases to browse covers, reorder a queue, rank your favourite films of the year or edit several notes without leaving the Base. |
| **3. [Use custom widgets for interactive media notes](https://github.com/TomBunting1243/Indy/wiki/Page-actions)** | Put controls and live views directly in your media and index notes. Log a rewatch, check off an episode, save a passage from a book or pick up a game where you left off, all within the note backed by properties. |

The interactive sections are written in TypeScript. You can [arrange them visually](https://github.com/TomBunting1243/Indy/wiki/Note-templates) to customize your media note templates.

## Features

- **[Build your collection.](https://github.com/TomBunting1243/Indy/wiki/Add-media)** Search by title, paste a catalog link or match a list of titles. If you want to import your current collection, review changes before refreshing existing notes.
- **[Track what you watch, read and play.](https://github.com/TomBunting1243/Indy/wiki/Timeline)** Keep your history organized with separate dates, grades and notes for rewatches, rereads and playthroughs. Record individual TV episodes and reading/gaming sessions.
- **[Search your collection.](https://github.com/TomBunting1243/Indy/wiki/Search)** Select a director, year or score on a note to search your library. Export a supported search to an Obsidian Base to see new matches later, or copy the current results into a new playlist you can reorder.
- **[Write in your notes.](https://github.com/TomBunting1243/Indy/wiki/Reviews)** Add a quick note, write a review or annotate a book passage. Search reviews across collections and use Highlights to turn a passage and your comments into a separate note.
- **[Build your own layouts.](https://github.com/TomBunting1243/Indy/wiki/Note-templates)** Set a default for each kind of note. Preview the changes on selected older notes and skip conflicts. Routine updates preserve your writing and hand-arranged sections.

![A movie note with artwork, watch history, grade and controls for logging a rewatch.](docs/images/movies-header.png)

<details>
<summary><strong>Full feature list, including each Base view and interactive page</strong></summary>

- **[Catalog search and import](https://github.com/TomBunting1243/Indy/wiki/Add-media)**
  - [Search TMDB for movies and TV shows](https://github.com/TomBunting1243/Indy/wiki/Add-media#search-and-filter).
  - [Search Open Library or Google Books by title or author](https://github.com/TomBunting1243/Indy/wiki/Add-media#add-book).
  - [Search IGDB for games and compare releases and platforms](https://github.com/TomBunting1243/Indy/wiki/Add-media#add-game).
  - [Browse suggestions](https://github.com/TomBunting1243/Indy/wiki/Add-media#catalog-controls) with **Discover** on TMDB or **Discover recent releases** on IGDB.
  - Check **[Coming soon](https://github.com/TomBunting1243/Indy/wiki/Add-media#catalog-controls)** for movies, TV shows and games with catalog release dates in the next six months.
  - [Paste a supported TMDB, IMDb, Letterboxd, Goodreads, Open Library, Google Books, IGDB or Steam link](https://github.com/TomBunting1243/Indy/wiki/Links-and-title-cards#catalog-urls-and-ids) into Add to find and preview the item before saving.
  - [Preview artwork, credits, release dates and descriptions](https://github.com/TomBunting1243/Indy/wiki/Add-media#select-and-preview) before saving.
  - Open **[Details…](https://github.com/TomBunting1243/Indy/wiki/Add-media#select-and-preview)** on a selected movie to check the cast and synopsis, add a Quick note and choose playlists.
  - [Check for existing notes](https://github.com/TomBunting1243/Indy/wiki/Add-media#after-adding) and distinguish remakes, adaptations and editions.
  - [Add a title directly to a queue, backlog or another supported status](https://github.com/TomBunting1243/Indy/wiki/Add-media#commands-and-destinations).
  - [Paste a list of titles, review matches](https://github.com/TomBunting1243/Indy/wiki/Add-from-a-list#review-the-matches), replace individual matches and skip duplicates.
  - [Add a pasted list to a playlist](https://github.com/TomBunting1243/Indy/wiki/Add-from-a-list#status-and-playlist) in supported movie and book folders.
  - [Create a title manually](https://github.com/TomBunting1243/Indy/wiki/Add-media#add-without-lookup) without a catalog lookup.
- **[Markdown notes and properties](https://github.com/TomBunting1243/Indy/wiki/Properties-and-Markdown-blocks)**
  - [Create one to four standard collection folders](https://github.com/TomBunting1243/Indy/wiki/Media-folders#set-up-your-library) in one step or choose existing folders. Optionally link catalog services and create Home and collection pages.
  - Choose a vault folder for each media type and [preview which notes Indy recognizes](https://github.com/TomBunting1243/Indy/wiki/Media-folders#preview-collection).
  - Save titles as editable Markdown files with [Obsidian properties](https://github.com/TomBunting1243/Indy/wiki/Properties-and-Markdown-blocks#reading-the-properties).
  - Save new media notes as [ordinary Markdown and properties without plugin blocks](https://github.com/TomBunting1243/Indy/wiki/Folio-appearance#hide-controls-or-save-markdown-only).
  - Choose whether to [write your personal letter grade in the body](https://github.com/TomBunting1243/Indy/wiki/Properties-and-Markdown-blocks#letter-grades-in-markdown) of Markdown-only media notes.
  - [Use existing title notes](https://github.com/TomBunting1243/Indy/wiki/Media-folders#choose-a-folder) alongside newly imported files.
  - Edit properties, [write reviews and add your own headings, links and notes](https://github.com/TomBunting1243/Indy/wiki/Properties-and-Markdown-blocks#writing-and-generated-sections).
- **[Metadata and artwork](https://github.com/TomBunting1243/Indy/wiki/Update-info)**
  - [Preview changes to an existing title](https://github.com/TomBunting1243/Indy/wiki/Update-info) before refreshing its metadata.
  - [Correct a movie match](https://github.com/TomBunting1243/Indy/wiki/Update-info#change-a-movie-match) or [link a book to an Open Library record](https://github.com/TomBunting1243/Indy/wiki/Update-info#book-editions).
  - Display saved [Rotten Tomatoes scores](https://github.com/TomBunting1243/Indy/wiki/Metadata-services#ratings-and-box-office) and filter your collection by score.
  - [Refresh TV series details, season guides and episode information](https://github.com/TomBunting1243/Indy/wiki/Update-info#update-series-and-update-season). Optionally [check TMDB for new episodes each day](https://github.com/TomBunting1243/Indy/wiki/TV#new-episodes).
  - [Recalculate release phases](https://github.com/TomBunting1243/Indy/wiki/Update-info#sync-release-dates) from saved dates for movies, shows and games.
  - [Choose movie and TV posters and banners, season posters and game covers](https://github.com/TomBunting1243/Indy/wiki/Posters-banners-and-screenshots#change-poster-and-change-banner).
  - [Embed movie stills from TMDB](https://github.com/TomBunting1243/Indy/wiki/Posters-banners-and-screenshots#browse-stills) and [save selected game screenshots](https://github.com/TomBunting1243/Indy/wiki/Posters-banners-and-screenshots#choose-screenshots) as local attachments.
  - [Preview and save selected sections of a Wikipedia article](https://github.com/TomBunting1243/Indy/wiki/Update-info#from-wikipedia) in a title note.
- **[Interactive Indy pages](https://github.com/TomBunting1243/Indy/wiki/Movies-TV-Books-and-Games)**
  - **[Indy home](https://github.com/TomBunting1243/Indy/wiki/Indy-home-and-Now)**
    - Switch the collection counts between **All** and **Not started**. Search all four collections from Home.
    - Resume a show, book or game. See the next unfinished title in playlists you follow.
    - Check new episodes and upcoming releases. Browse recent additions, finishes and the Highlighted lately shelf.
    - Compare finishes with the same point last year and see how many hours of film you watched.
    - Select a month to see what you finished or revisit the same month in past years.
  - **[Collection indexes](https://github.com/TomBunting1243/Indy/wiki/Movies-TV-Books-and-Games)**
    - Switch collections, search within one collection or select a section count to jump to its heading.
    - Browse the queue, backlog, favourites, playlists and completed titles.
    - Resume active shows, books and games at the top of new indexes. Movies opens without a second Queue preview.
    - Collapse counts and shelves independently. Each page remembers your choices on this device.
  - **[Movies](https://github.com/TomBunting1243/Indy/wiki/Movies-TV-Books-and-Games#read-the-shelves)**
    - Browse Queue and revisit films in Watched, including films you’ve queued again.
    - Add a film directly to the queue, backlog or index.
    - Use **[Have you seen these?](https://github.com/TomBunting1243/Indy/wiki/Catch-up#movies--have-you-seen-these)** to record when and where you watched imported films.
  - **[TV](https://github.com/TomBunting1243/Indy/wiki/TV)**
    - See active shows in Watching, ordered by recent activity.
    - Check watched and total episode counts, then open a show to continue.
    - Revisit inactive shows in [Waiting on you](https://github.com/TomBunting1243/Indy/wiki/Catch-up).
  - **[Books](https://github.com/TomBunting1243/Indy/wiki/Books)**
    - See reading progress bars based on the current page and the book’s page count.
    - Turn on **Wishlist for books and games** to separate books you want to borrow or buy from your backlog.
    - Open [Catch up](https://github.com/TomBunting1243/Indy/wiki/Catch-up) to fill in missing dates and grades for finished books.
  - **[Games](https://github.com/TomBunting1243/Indy/wiki/Games)**
    - Browse Playing, Queue and Backlog. Enable Wishlist to track games you want to get.
    - [Filter the backlog by estimated length](https://github.com/TomBunting1243/Indy/wiki/Movies-TV-Books-and-Games#games--backlog-by-length). Choose Evening, Weekend, A few weeks or Long.
    - Record an outcome for games with playtime but no result. Return to skipped games later.
  - **[Yearly recap](https://github.com/TomBunting1243/Indy/wiki/Indy-home-and-Now#your-year)**
    - Open a recap such as **Your 2026** and switch to earlier or later years with recorded finishes.
    - Compare finish totals by collection and find your busiest month. See your first and last titles after two finishes.
    - See a top pick per collection from your graded finishes. `Year Rank` takes priority only for titles released in the recap year.
    - Search that year’s reviews for a favourite line and save it on the recap with a link to the source.
  - **[Reviews](https://github.com/TomBunting1243/Indy/wiki/Reviews)**
    - Search review text across all four collections and combine media, grade and year filters.
    - Include quick notes and TV episode reviews, or browse full reviews alone.
    - Expand a review, open its original note or follow the link to Highlights.
  - **[Highlights](https://github.com/TomBunting1243/Indy/wiki/Reviews#highlights)**
    - Search your annotations on book highlights by text, year or topic.
    - Show only questions or open the source book.
    - Turn an annotation and its highlight into a separate Markdown note, or reopen the linked note.
  - **[Theaters](https://github.com/TomBunting1243/Indy/wiki/People-and-theaters#theaters)**
    - Choose **Add theater…** during a watch, search by name or city and create a linked venue note.
    - Compare visits with distinct films and check the latest visit for each movie.
    - Open a map for a saved address or log a watch with the theater already selected.
- **[Indy sidebar and activity views](https://github.com/TomBunting1243/Indy/wiki/Timeline)**
  - **[Now](https://github.com/TomBunting1243/Indy/wiki/Indy-home-and-Now#now)**
    - Open the sidebar from the ribbon to see the first five titles across all four queues.
    - Open a queued title, review recent changes or undo a supported edit from the current session.
  - **[Timeline](https://github.com/TomBunting1243/Indy/wiki/Timeline)**
    - Browse dated activity across collections and filter by year and medium.
    - Compare the number of entries with the number of distinct titles.
    - Open an entry to inspect that title’s history and return to the filtered timeline.
  - **[Title history](https://github.com/TomBunting1243/Indy/wiki/Timeline#view-title-history)**
    - Search for a title or start from the current note.
    - Review watches, episodes, reading sessions or playthroughs with the dates and details you recorded.
  - **[Waiting on you](https://github.com/TomBunting1243/Indy/wiki/Catch-up)**
    - Find shows and games with no activity date or more than 30 days since their last activity.
    - Continue a title, mark it finished, return it to the backlog, drop it or decide later.
  - **[Saved items](https://github.com/TomBunting1243/Indy/wiki/Save-or-export-search#saved-items)**
    - Find a saved search or playlist by name, details or query text.
    - Run a saved search against your current library and narrow the results by title or file path.
    - Open a playlist or copy the current results into a new playlist in the same order.
- **[Interactive title notes](https://github.com/TomBunting1243/Indy/wiki/Page-actions)**
  - View artwork, credits, release details, status, grade and progress in the [note header](https://github.com/TomBunting1243/Indy/wiki/Page-actions#media-header).
  - [Start the next action directly](https://github.com/TomBunting1243/Indy/wiki/Page-actions#page-actions-and-more) from a movie, show, season, episode, book or game.
  - Change status, set a grade or mark a favourite with [Quick actions](https://github.com/TomBunting1243/Indy/wiki/Page-actions#quick-actions).
  - [Capture a quick note](https://github.com/TomBunting1243/Indy/wiki/Page-actions#quick-note) or edit a review separately from the activity log.
  - Type `@` in the editor to [find and insert a title link](https://github.com/TomBunting1243/Indy/wiki/Links-and-title-cards#link-a-title-in-the-editor).
  - [Open a title card from a link under the cursor](https://github.com/TomBunting1243/Indy/wiki/Links-and-title-cards#show-card-for-link-under-cursor).
  - [Follow links to catalog entries](https://github.com/TomBunting1243/Indy/wiki/Folio-appearance#header-links), reviews and reference sites.
  - [Open actions from file menus](https://github.com/TomBunting1243/Indy/wiki/Links-and-title-cards#file-menu) and supported links.
  - Use the same note in [Reading view and Live Preview](https://github.com/TomBunting1243/Indy/wiki/Folio-appearance).
- **[Search and discovery](https://github.com/TomBunting1243/Indy/wiki/Search)**
  - [Search your whole library](https://github.com/TomBunting1243/Indy/wiki/Search#indy-search) or narrow the search to one media type.
  - [Filter by title, creator, genre, year, decade, status, grade, favourite or playlist](https://github.com/TomBunting1243/Indy/wiki/Search-syntax#fields-in-all-four-collections).
  - Use [media-specific filters](https://github.com/TomBunting1243/Indy/wiki/Search-syntax) for cast, runtime, scores, networks, page count, platforms and playtime.
  - [Sort results and group them by a property](https://github.com/TomBunting1243/Indy/wiki/Search#sort-group-and-copy).
  - [Combine filters, exclude matches and search within year or number ranges](https://github.com/TomBunting1243/Indy/wiki/Search-syntax#operators).
  - Select a name, year, runtime or score in a title header to [open a filtered library search](https://github.com/TomBunting1243/Indy/wiki/Search#search-from-a-title-note).
  - [Save a named search](https://github.com/TomBunting1243/Indy/wiki/Save-or-export-search#saved-items), reopen it with current results and refine its filters.
  - [Export supported searches to an Obsidian Base or embed a view in a note](https://github.com/TomBunting1243/Indy/wiki/Save-or-export-search#use-in-a-note).
  - Browse related titles in [Connections](https://github.com/TomBunting1243/Indy/wiki/Connections) by creator, franchise, year and other shared details.
  - [Switch Connections between cards and a table](https://github.com/TomBunting1243/Indy/wiki/Connections#layout-and-order). [Pin titles or hide suggestions](https://github.com/TomBunting1243/Indy/wiki/Connections#pin-or-hide-a-title) on eligible movies, shows and games.
  - See provider recommendations under [More like this](https://github.com/TomBunting1243/Indy/wiki/Connections#more-like-this) on eligible completed movies, shows and games.
- **[Playlists](https://github.com/TomBunting1243/Indy/wiki/Playlists)**
  - [Create playlists](https://github.com/TomBunting1243/Indy/wiki/Playlists#new-playlist) of movies, whole TV shows, books or games.
  - [Copy the current results of a search or saved search into a playlist](https://github.com/TomBunting1243/Indy/wiki/Save-or-export-search#create-playlist) once.
  - [Preview the playlist name, file path, title count and order](https://github.com/TomBunting1243/Indy/wiki/Playlists#create-from-search-or-pasted-text) before creating it.
  - [Create a playlist from Quick actions or a title note](https://github.com/TomBunting1243/Indy/wiki/Playlists#add-from-a-title-note) with that title as the first item.
  - [Add titles from a playlist](https://github.com/TomBunting1243/Indy/wiki/Playlists#add-titles-from-the-playlist) or link a title to an existing playlist from its note.
  - [Reorder titles and remove members](https://github.com/TomBunting1243/Indy/wiki/Playlists#move-or-remove-a-member) from editable playlists while keeping the title notes.
  - [Follow a playlist on Home](https://github.com/TomBunting1243/Indy/wiki/Indy-home-and-Now#continue-and-recent-activity) to see its next unfinished title.
  - [Copy a playlist as a title list](https://github.com/TomBunting1243/Indy/wiki/Playlists#more), with or without grades.
  - [Write a Quick note on a playlist](https://github.com/TomBunting1243/Indy/wiki/Playlists#playlist-header), mark it complete or reopen it without changing any title’s status.
- **[Custom views for Obsidian Bases](https://github.com/TomBunting1243/Indy/wiki/Indy-views-in-Bases)**
  - **[Indy posters](https://github.com/TomBunting1243/Indy/wiki/Indy-views-in-Bases#indy-posters)**
    - Browse a cover grid with title, year and a detail of your choice.
    - Choose the property shown as a badge. Show or hide progress bars and favourite hearts.
    - Put downloaded games first or keep the Base’s sort order.
    - Edit a title from its poster or select several titles to change them together.
  - **[Indy up next](https://github.com/TomBunting1243/Indy/wiki/Indy-views-in-Bases#indy-up-next)**
    - See queue positions, next steps and reading progress, with unranked titles listed separately.
    - Drag a title, use the keyboard or choose a move from the row menu to reorder an eligible queue.
    - Tidy queue positions or use **Playlist order** to keep the Base’s sort order and hide move controls.
  - **[Indy watch timeline](https://github.com/TomBunting1243/Indy/wiki/Indy-views-in-Bases#indy-watch-timeline)**
    - Browse activity by month, newest first, including repeat watches and rereads.
    - Choose a date property for each media type and a separate one for TV episodes.
    - Jump to a month in an ungrouped timeline or expand Undated to see entries without usable dates.
  - **[Indy chart](https://github.com/TomBunting1243/Indy/wiki/Indy-views-in-Bases#indy-chart)**
    - Count notes, total a numeric property or calculate an average.
    - Group by one property, split by another and group dates by month or year.
    - Read values in the built-in table or use the optional Charts plugin for bars, horizontal bars and lines.
  - **[Indy best of the year](https://github.com/TomBunting1243/Indy/wiki/Indy-views-in-Bases#indy-best-of-the-year)**
    - Filter a Base to a year and compare ranked and unranked titles.
    - Insert a title by grade, move it to a specific place or remove its rank.
    - Tidy ties and gaps, save the order in `Year Rank` and undo a ranking change.
  - **[Indy upcoming releases](https://github.com/TomBunting1243/Indy/wiki/Indy-views-in-Bases#indy-upcoming-releases)**
    - Browse releases from today onward in a calendar and an agenda.
    - Select a date to highlight its titles, jump to the next release or expand No date yet.
    - Choose a date property or use `First Aired` for TV and `Release Date` for other titles.
- **[Movie tracking](https://github.com/TomBunting1243/Indy/wiki/Movies)**
  - [Log first watches and rewatches](https://github.com/TomBunting1243/Indy/wiki/Movies#log-watch-and-log-rewatch) with dates, grades and viewing notes.
  - [Record a service, format or theater](https://github.com/TomBunting1243/Indy/wiki/Movies#watched-on). Reuse recent names or forget a suggestion.
  - [Log a watch from a theater note](https://github.com/TomBunting1243/Indy/wiki/People-and-theaters#theaters) and browse films you’ve seen there.
  - Keep a film review alongside [separate notes for each viewing](https://github.com/TomBunting1243/Indy/wiki/Movies#where-viewings-are-saved).
  - [Review previously imported films](https://github.com/TomBunting1243/Indy/wiki/Catch-up#movies--have-you-seen-these) and mark which ones you’ve seen.
- **[TV tracking](https://github.com/TomBunting1243/Indy/wiki/TV)**
  - [Browse shows, season guides and individual episode notes](https://github.com/TomBunting1243/Indy/wiki/TV#show-and-season-notes).
  - [Find the next unwatched episode](https://github.com/TomBunting1243/Indy/wiki/TV#log-one-episode) and continue watching.
  - [Mark episodes watched or unwatched and correct a saved date](https://github.com/TomBunting1243/Indy/wiki/TV#change-a-date-or-mark-unwatched) on an episode note.
  - [Grade and favourite individual episodes](https://github.com/TomBunting1243/Indy/wiki/TV#episode-actions) in a season guide.
  - [Cycle a show’s status](https://github.com/TomBunting1243/Indy/wiki/TV#show-and-season-notes) and resume watching.
  - [Review individual episodes](https://github.com/TomBunting1243/Indy/wiki/TV#review-episode) and grade seasons.
  - [Mark an entire season watched](https://github.com/TomBunting1243/Indy/wiki/TV#mark-season-watched), [finished or abandoned](https://github.com/TomBunting1243/Indy/wiki/TV#finish-a-show-or-season).
  - [Edit show and season dates](https://github.com/TomBunting1243/Indy/wiki/TV#dates-and-history) and [check for newly aired episodes](https://github.com/TomBunting1243/Indy/wiki/TV#new-episodes).
- **[Book tracking](https://github.com/TomBunting1243/Indy/wiki/Books)**
  - [Record the current page, reading progress and dated reading notes](https://github.com/TomBunting1243/Indy/wiki/Books#status-and-progress).
  - [Log a finish, correct a finish date or start a reread](https://github.com/TomBunting1243/Indy/wiki/Books#log-finished-edit-finish-and-read-again).
  - Keep [separate grades and dates for successive reads](https://github.com/TomBunting1243/Indy/wiki/Books#log-finished-edit-finish-and-read-again).
  - [Save a passage with an optional annotation and turn it into a separate note](https://github.com/TomBunting1243/Indy/wiki/Books#make-a-note-from-a-highlight).
  - [Fill in missing finish dates and grades](https://github.com/TomBunting1243/Indy/wiki/Catch-up) for completed books.
- **[Game tracking](https://github.com/TomBunting1243/Indy/wiki/Games)**
  - Track the [primary platform, download status and estimated length](https://github.com/TomBunting1243/Indy/wiki/Games#platform-downloaded-and-length).
  - [Start a playthrough](https://github.com/TomBunting1243/Indy/wiki/Games#status-and-starting-a-playthrough), [log dated sessions](https://github.com/TomBunting1243/Indy/wiki/Games#log-session) and track hours played.
  - [Edit playthrough dates, finish, abandon or discard a run](https://github.com/TomBunting1243/Indy/wiki/Games#edit-dates-abandon-or-discard).
  - Play a game again and [keep previous playthroughs](https://github.com/TomBunting1243/Indy/wiki/Games#playthroughs-and-session-journal).
  - [Sort games with recorded playtime](https://github.com/TomBunting1243/Indy/wiki/Catch-up) that still need a status.
- **[History and bulk actions](https://github.com/TomBunting1243/Indy/wiki/Timeline)**
  - [Log activity from anywhere in the vault](https://github.com/TomBunting1243/Indy/wiki/Timeline#log).
  - [Review one title’s history](https://github.com/TomBunting1243/Indy/wiki/Timeline#view-title-history) or browse activity across the library.
  - [Revisit shows and games that have been inactive](https://github.com/TomBunting1243/Indy/wiki/Catch-up) for a while.
  - [Change status, add to a queue or toggle favourites for multiple titles](https://github.com/TomBunting1243/Indy/wiki/Select-and-reorder-titles#select-several-titles) at once.
  - [Add a selection of movies, books or games to a compatible playlist](https://github.com/TomBunting1243/Indy/wiki/Select-and-reorder-titles#select-several-titles).
  - [Copy selected titles with or without grades](https://github.com/TomBunting1243/Indy/wiki/Select-and-reorder-titles#select-several-titles).
  - [Reorder queues](https://github.com/TomBunting1243/Indy/wiki/Select-and-reorder-titles#move-a-queue-row) and tidy their positions.
  - Review recent changes and [undo supported edits](https://github.com/TomBunting1243/Indy/wiki/Recent-changes#which-changes-can-i-undo), including batches.
- **[Visual note templates](https://github.com/TomBunting1243/Indy/wiki/Note-templates)**
  - [Arrange sections in media notes and collection indexes](https://github.com/TomBunting1243/Indy/wiki/Note-templates#arrange).
  - [Show or hide Quick note and Summary](https://github.com/TomBunting1243/Indy/wiki/Note-templates#arrange) at the top of a note.
  - [Include your own Markdown](https://github.com/TomBunting1243/Indy/wiki/Note-templates#add-writing) in new notes.
  - [Set a default layout](https://github.com/TomBunting1243/Indy/wiki/Note-templates#preview-and-save) for future notes of each type.
  - [Select existing notes, compare before and after](https://github.com/TomBunting1243/Indy/wiki/Note-templates#choose-existing-notes), and skip conflicts.
  - [Keep hand-arranged sections in place](https://github.com/TomBunting1243/Indy/wiki/Update-info#what-happens-to-my-writing-and-layout) during routine updates.
- **[Commands and display settings](https://github.com/TomBunting1243/Indy/wiki/Indy-settings)**
  - Search [Page actions](https://github.com/TomBunting1243/Indy/wiki/Page-actions#page-actions-and-more) for commands available on the open note, including in Source mode.
  - [Open supported Indy actions](https://github.com/TomBunting1243/Indy/wiki/Links-and-title-cards#obsidian-uri-actions) through `obsidian://jack-library` links.
  - [Use direct commands](https://github.com/TomBunting1243/Indy/wiki/Command-palette#note-actions) and assign Obsidian hotkeys with note controls hidden.
  - Choose the shortcuts in **[Jump to section](https://github.com/TomBunting1243/Indy/wiki/Folio-appearance#jump-to-section)** and put them in order.
  - Enable [up to 44 collection section commands](https://github.com/TomBunting1243/Indy/wiki/Indy-settings#collection-section-commands), including **Games: Playlists** and **Movies: Search**, depending on the headings present. The five main Open commands are available by default.
  - Use the default **[Obsidian](https://github.com/TomBunting1243/Indy/wiki/Indy-settings#appearance)** appearance or switch to **Apple**. Turn off animations on this device.
  - [Choose whether to show titles and use text or icons in note headers](https://github.com/TomBunting1243/Indy/wiki/Indy-settings#media-pages).
  - [Choose which header links appear](https://github.com/TomBunting1243/Indy/wiki/Folio-appearance#header-links) for each media type.
  - [Show automatic headers and widgets independently of interactive Indy blocks](https://github.com/TomBunting1243/Indy/wiki/Folio-appearance#hide-controls-or-save-markdown-only).
  - [Prefill a first finish with today or the title’s release date](https://github.com/TomBunting1243/Indy/wiki/Indy-settings#notes-and-logging). Adjust the day or week with the date arrows.
- **[Maintenance and integrations](https://github.com/TomBunting1243/Indy/wiki/Checkup)**
  - [Run Checkup](https://github.com/TomBunting1243/Indy/wiki/Checkup#what-each-check-looks-for) to find possible duplicates, missing artwork and unusual grades.
  - [Dismiss Checkup findings](https://github.com/TomBunting1243/Indy/wiki/Checkup#skip-dismiss-or-bring-back-a-finding) and revisit them later.
  - [Compare duplicates, keep both copies or redirect links](https://github.com/TomBunting1243/Indy/wiki/Checkup#duplicates) before moving an eligible duplicate to Trash.
  - Review suggested repairs and [recover unsaved drafts](https://github.com/TomBunting1243/Indy/wiki/Recent-changes#keep-an-unsaved-draft) where available.
  - [Move an eligible title note to Trash](https://github.com/TomBunting1243/Indy/wiki/Page-actions#page-actions-and-more) after confirmation.
  - [Set the metadata cache duration](https://github.com/TomBunting1243/Indy/wiki/Network-requests-and-storage#cache-lifetime) and [manage service credentials per device](https://github.com/TomBunting1243/Indy/wiki/Metadata-services).

</details>

## Sources

| What you’re looking up | Source | What you need |
| --- | --- | --- |
| Movies, TV shows, seasons, episodes, cast and artwork | [TMDB](https://www.themoviedb.org/) | A TMDB account and one [TMDB API key](https://github.com/TomBunting1243/Indy/wiki/Metadata-services#movies-and-tv) for both Movies and TV |
| Video games, platforms, covers and screenshots | [IGDB](https://www.igdb.com/) | A Twitch account and [client ID and client secret](https://github.com/TomBunting1243/Indy/wiki/Metadata-services#games) from the same application |
| Book editions | [Google Books](https://books.google.com/) | Optional. Create a Google Cloud project and link its Books API key to search Google Books first. |
| Books and covers | [Open Library](https://openlibrary.org/) | No account or API key. Indy starts at most [one catalog request per second](https://github.com/TomBunting1243/Indy/wiki/Metadata-services#books). |
| Background articles | [Wikipedia](https://www.wikipedia.org/) and [Wikidata](https://www.wikidata.org/) | No API key |
| Movie theaters | [OpenStreetMap](https://www.openstreetmap.org/copyright) via Nominatim and Overpass | No API key |

You can link an existing Obsidian secret or enter a new key during setup. Link credentials on each device where you use the catalog.

Catalog searches can send what you type to the provider. Pasting a Letterboxd or Goodreads link can load that page. Opening a note can fetch artwork, articles or recommendations. Automatic checks for new TV episodes are off by default. [See which requests Indy makes and what it saves locally.](https://github.com/TomBunting1243/Indy/wiki/Network-requests-and-storage)

## Installation

**The upcoming beta** requires Obsidian 1.13.4 or later. On iPhone and iPad, use **iOS 16.4 or later** or **iPadOS 16.4 or later**. On Android, keep Android System WebView up to date.

**Public Beta 2 (1.0.2)** requires Obsidian 1.11.4 or later. Install Indy in each vault where you want to use it.

**With BRAT**

1. Install and enable [BRAT](https://github.com/TfTHacker/obsidian42-brat) from **Settings → Community plugins → Browse**.
2. In **Settings → BRAT**, select **+** beside **Beta plugin list** (**Add beta plugin**).
3. Enter `TomBunting1243/Indy` in **Repository**, then press Tab or tap outside the field. No GitHub token is needed.
4. Choose **Latest version** to follow updates or **1.0.2 (Prerelease)** to stay on this beta. Select **Add plugin**.
5. If **Enable after installing the plugin** is off, enable **Indy** in **Settings → Community plugins**.

**Manual installation**

1. Open [Public Beta 2 (1.0.2)](https://github.com/TomBunting1243/Indy/releases/tag/1.0.2). Under **Assets**, download `main.js`, `manifest.json` and `styles.css` from that release.
2. In your vault, create `.obsidian/plugins/jack-library/`. If you use a custom configuration folder, substitute its name for `.obsidian`.
3. Put all three files directly inside `jack-library`. Restart Obsidian.
4. Open **Settings → Community plugins**, turn on community plugins if prompted and enable **Indy**.

On first enable, try the offline **Practice** flow or choose **Skip to setup**. Then choose the collections you want, select their folders and connect your catalogs. You can create the collection pages together or skip them. To reopen setup, run **Indy: Set up collections**.

**Already using Indy?** In **Settings → Indy → About → Version**, check for `1.0.2 · build 4f5d533b`. If you see an older build, [reinstall Public Beta 2](https://github.com/TomBunting1243/Indy/wiki/Install-or-update-Indy#reinstall-public-beta-2). [Back up your installation](https://github.com/TomBunting1243/Indy/wiki/Install-or-update-Indy#update-an-existing-installation) and keep the `jack-library` folder. Use one updater for Indy in each vault. Indy reuses your settings, and Obsidian keeps hotkeys for commands whose IDs haven’t changed. To use hotkeys for individual collection sections, turn on **Settings → Indy → Collections → Collection section commands**.

## Documentation

The [Indy wiki](https://github.com/TomBunting1243/Indy/wiki) walks you through setup and your first import. It’s a rough, AI-assisted draft. One of my first priorities is to rewrite it myself. If a step is wrong or a screenshot is out of date, please open an issue and tell me which page you were on.

- [Set up folders](https://github.com/TomBunting1243/Indy/wiki/Media-folders) and [get your API keys](https://github.com/TomBunting1243/Indy/wiki/Metadata-services)
- [Add a title](https://github.com/TomBunting1243/Indy/wiki/Add-media), [import a list](https://github.com/TomBunting1243/Indy/wiki/Add-from-a-list) or [update existing notes](https://github.com/TomBunting1243/Indy/wiki/Update-info)
- [Search syntax](https://github.com/TomBunting1243/Indy/wiki/Search-syntax), [saved searches](https://github.com/TomBunting1243/Indy/wiki/Save-or-export-search) and [playlists](https://github.com/TomBunting1243/Indy/wiki/Playlists)
- [Custom Base views](https://github.com/TomBunting1243/Indy/wiki/Indy-views-in-Bases), [note templates](https://github.com/TomBunting1243/Indy/wiki/Note-templates) and [appearance](https://github.com/TomBunting1243/Indy/wiki/Folio-appearance)
- [Commands](https://github.com/TomBunting1243/Indy/wiki/Command-palette), [settings](https://github.com/TomBunting1243/Indy/wiki/Indy-settings) and [properties](https://github.com/TomBunting1243/Indy/wiki/Properties-and-Markdown-blocks)
- [Try the Friday Night example vault](https://github.com/TomBunting1243/Indy/wiki/Example-vault) or [troubleshoot a problem](https://github.com/TomBunting1243/Indy/wiki/Indy-troubleshooting)

## Roadmap

### My immediate priorities

- **Write all of the documentation myself. **To get this plugin out for public beta, I relied on AI to draft documentation. The artificial syntax and some of the organization decisions really bug me, so I would like to rebuild the whole thing from the ground up.
- **Add custom template syntax.** I want to let you place individual properties anywhere in your text using a syntax inspired by Templater and Media DB. The current visual editor works at the section level, but the next step here is allowing full customization so you can build your wholly custom templates.
- **Make more of Indy customizable.** Start with status names, frontmatter properties and the controls each widget displays. There is Much More work to be done.

### Features I’ve Built for Myself and Would Like to Allow You To Use.

- **Plex, Radarr and Sonarr.** Browse and manage a Plex library from a note, queue a download, watch its progress and start playback in Plex or Infuse.
- **People and Company Notes. **Rich and dynamic notes for people and associated organizations, including directors, game development studios, authors, consoles, publishing companies and more.
- **Readwise Integration.** Sync book highlights and reading progress automatically.
- **More media types.** Keep notes on podcasts, YouTube videos and articles.

### Things I want to add

- **Sync game libraries and progress with Steam, PlayStation Network and Xbox.**
- **Give every interactive widget its own customization options.**
- **Use one Add interface to search across media types.**

## Contributing

**Notice something wrong?** Open an issue with the steps to reproduce it, what you expected and what happened. Please include your Obsidian version, platform and Indy build from **Settings → Indy → About**. For anything that could expose a key or damage a vault, [follow the private reporting instructions](SECURITY.md).

**Have a feature request?** Open an issue and tell me what you’d like to do in your vault. If it makes sense for Indy, I’ll add it to the roadmap.

**Want to fix or add something yourself?** I’m always looking for help. [Build and test the plugin](CONTRIBUTING.md), then open a pull request. I’ll read every one.

## A note on AI

I do not know how to code. My technical skills, such as they are, are entirely self-taught. Every line of code in this plugin was generated by large language models from Google, Anthropic and OpenAI. The vast majority was written by Anthropic’s Opus family of models, with a pivotal final week of development led by OpenAI’s GPT-6.3 Astra.

I can give you a lot of qualifiers. I can tell you that I made the final call on every product, design and architectural decision. I’ve been working on Indy for months, and on [similar, simpler media tracking tools for years](https://www.reddit.com/r/shortcuts/comments/aepuo5/consumer_a_easy_shortcut_for_creating_smart_and/). I’ve used [Obsidian since the beta](https://www.reddit.com/r/ObsidianMD/comments/qp9ffe/comment/hjshubu/), and I’ve spent a lot of time studying its API and how other plugins work.

My professional background is in digital media and research. I’m very familiar with the fear, trepidation and skepticism that many people justifiably feel about generative AI. Ultimately, I built Indy for myself because the tool I wanted didn’t exist. I tried really hard to solve a problem I had.

I hope that putting the code here and continuing to work on it gives you a chance to audit it, ask questions, take it apart and adapt whatever you find useful for your own vault.

## Credits

Thank you to the Obsidian team and the plugin developers whose work I’ve learned from over the years. [Tasks](https://github.com/obsidian-tasks-group/obsidian-tasks), [Dataview](https://github.com/blacksmithgu/obsidian-dataview) and [Media DB](https://github.com/mProjectsCode/obsidian-media-db-plugin) were especially useful references for figuring out how to organize a sprawl of information into somewhat coherent documentation.

Indy uses [Lucide](https://lucide.dev/) icons and the [YAML](https://eemeli.org/yaml/) parser. Theater data © OpenStreetMap contributors. This product uses the TMDB API but is not endorsed or certified by TMDB.

[MIT license](LICENSE) · [Credits and third-party licenses](NOTICES.md) · [Release notes](CHANGELOG.md)
