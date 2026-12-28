import {button} from './kit/button';
import {icon as kitIcon} from './kit/icon';
import {drawGuideArt} from './setup-guide-art';
import {createPractice, type GuideContext, type GuideMedium} from './setup-guide-model';

interface Chapter {
    title: string;
    compact: string;
    icon: string;
    scene: GuideMedium;
    steps: string[];
    more: string;
    details: string[];
    practice: string;
    tryIt: (ctx: GuideContext) => void;
}

const chapters: Chapter[] = [
    {
        title: 'Add your first movie', compact: 'Adding titles', icon: 'file-plus', scene: 'movie',
        steps: [
            'Search for *Vertigo* in Add movie.',
            'Choose Hitchcock’s 1958 film or Jeon Kye-soo’s 2019 film.',
            'Choose *Add to queue*, then *Open* to read the note.',
        ],
        practice: 'Try adding Vertigo',
        tryIt: ctx => ctx.go('add', 'movie', {add: createPractice().add}),
        more: 'How do I add my own movies?',
        details: [
            'Choose a Movies folder in *Library: Set up collections*. Run *Library: Add movie* and choose *Add without lookup* (*Manual* on smaller screens).',
            'For credits and artwork, link TMDB in *Settings → Library → Metadata services*. Searches can send text as you type.',
            'TV uses the same key. Games use IGDB. For books, Open Library needs no key.',
        ],
    },
    {
        title: 'Choose a status', compact: 'Status', icon: 'list-ordered', scene: 'game',
        steps: [
            'Open A Short Hike in Reading view.',
            'Select the status beside the title.',
            'Choose *Queue* to play it next or *Backlog* for later.',
        ],
        practice: 'Try changing a status',
        tryIt: ctx => ctx.go('note', 'game'),
        more: 'What other statuses can I use?',
        details: [
            '*Where is Wishlist?* Turn on *Wishlist for books and games* in Settings → Library → Collections.',
            'Choose *Start playing…* on the game note. The status changes to *In progress*. Find the game under *Playing* in Games.',
            'Choose *Finished* to record a finish. *End and move* marks the playthrough as abandoned.',
        ],
    },
    {
        title: 'Log an episode', compact: 'Activity', icon: 'calendar-days', scene: 'tv',
        steps: [
            'Open The Twilight Zone (1959).',
            'Use the button on the note to mark the next episode watched. If the show is finished, the note shows your history.',
            'Check the date and choose *Mark watched*.',
        ],
        practice: 'Try logging an episode',
        tryIt: ctx => ctx.go('note', 'tv'),
        more: 'How do I log movies, books and games?',
        details: [
            'Movie · Run *Library: Log viewing…* to record a date and grade.',
            'Book · Run *Library: Update progress…* and enter your current page.',
            'Game · During a playthrough, run *Library: Log session…*. Enter *0.5* hours for half an hour.',
        ],
    },
    {
        title: 'Save a game screenshot', compact: 'Artwork', icon: 'images', scene: 'game',
        steps: [
            'Open A Short Hike in Reading view.',
            'Open *…* beside the title and select *Choose screenshots…*.',
            'Pick an image and select *Use 1 screenshot* to save it in *Screenshots/* beside the note.',
        ],
        practice: 'Try choosing a screenshot',
        tryIt: ctx => ctx.go('note', 'game'),
        more: 'Where do posters and covers go?',
        details: [
            'Viewing an online image can contact its host. Use *Library: Page actions… → Download current poster* to keep a supported image in *Artwork/* beside the note.',
            'For future additions, enable *Download posters for new titles* in Settings → Library → Metadata services. Google Books covers and movie stills stay online.',
        ],
    },
    {
        title: 'Find titles again', compact: 'Search', icon: 'search', scene: 'book',
        steps: [
            'Run *Library: Search* in the command palette.',
            'Search for *The Hobbit* and open the book by J.R.R. Tolkien.',
            'Check the edition and your current page.',
        ],
        practice: 'Try finding The Hobbit',
        tryIt: ctx => ctx.go('search', undefined, {search: 'The Hobbit'}),
        more: 'How do I find my queue?',
        details: [
            'Run *Library: Open Now* for current and queued titles. In *Library: Search*, try *kind:movie,game status:Queue* for queued movies and games.',
            'Save a search to follow changing results. Use a playlist to keep a handpicked list in your own order.',
        ],
    },
    {
        title: 'Undo a change', compact: 'Undo', icon: 'undo-2', scene: 'book',
        steps: [
            'Open The Hobbit and choose *Update progress…*.',
            'Enter a different page and choose *Save*.',
            'Select *Undo* in the notice to restore your previous page.',
        ],
        practice: 'Try Undo',
        tryIt: ctx => ctx.go('note', 'book'),
        more: 'Why is Undo unavailable?',
        details: [
            'In your vault, *Library: Recent changes* lists eligible changes from this session on this device. Later edits can block Undo.',
        ],
    },
];

function writeLine(parent: HTMLElement, tag: 'li' | 'p', copy: string) {
    const line = parent.createEl(tag);
    copy.split('*').forEach((text, i) => {
        if (i % 2) line.createEl('strong', {text});
        else line.append(text);
    });
}

export function mountHandbook(parent: HTMLElement, ctx: GuideContext) {
    const root = parent.createDiv('ls-handbook');
    const layout = root.createDiv('ls-handbook__layout');
    const topics = layout.createDiv({cls: 'ls-handbook__topics', attr: {role: 'group', 'aria-label': 'Handbook topics'}});
    const picker = layout.createDiv('ls-handbook__picker');
    const select = picker.createEl('select', {cls: 'ls-handbook__select', attr: {'aria-label': 'Handbook topic'}});
    kitIcon(picker, 'chevrons-up-down', 'fd-icon ls-handbook__chevrons');
    const article = layout.createEl('article', {cls: 'ls-handbook__article'});
    const panorama = article.createDiv('ls-handbook__panorama');
    const heading = article.createEl('h3', {attr: {'aria-live': 'polite', 'aria-atomic': 'true'}});
    const content = article.createEl('ol', {cls: 'ls-handbook__copy'});
    const controls = chapters.map(({title, compact, icon}, index) => {
        select.createEl('option', {text: compact, attr: {value: title}});
        return button(topics, {label: title, icon, kind: 'quiet', signal: ctx.signal, onClick: () => display(index)});
    });
    const practice = button(article, {label: '', kind: 'link', chevron: true, signal: ctx.signal,
        onClick: () => chapters[select.selectedIndex].tryIt(ctx)});
    practice.addClass('ls-handbook__try');
    const details = article.createEl('details', {cls: 'ls-handbook__details'});
    const summary = details.createEl('summary');
    const extra = details.createDiv();
    select.addEventListener('change', () => display(select.selectedIndex), {signal: ctx.signal});

    let shown: number | undefined;
    function display(index: number) {
        if (shown === index) return;
        const chapter = chapters[index];
        select.selectedIndex = index;
        controls.forEach((control, i) => control.setAttr('aria-pressed', String(i === index)));
        heading.setText(chapter.title);
        panorama.empty();
        drawGuideArt(panorama, chapter.scene);
        content.empty();
        for (const step of chapter.steps) writeLine(content, 'li', step);
        details.open = false;
        summary.setText(chapter.more);
        extra.empty();
        for (const line of chapter.details) writeLine(extra, 'p', line);
        practice.querySelector('.fd-btn__label')?.setText(chapter.practice);
        ctx.state.handbookChapter = index;
        shown = index;
    }
    display(ctx.state.handbookChapter ?? 0);
}
