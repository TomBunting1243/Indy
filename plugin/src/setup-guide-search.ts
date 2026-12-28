import {setIcon} from 'obsidian';
import {displayStatus} from './display-format';
import {statusTone} from './editor-media';
import {field} from './kit/field';
import {drawGuideCover} from './setup-guide-images';
import {guideMedia, matchesGuideExample, type GuideContext, type GuideExample} from './setup-guide-model';

let searchSequence = 0;

// Mirror LibraryEditorSuggest's search rows without its vault index or image resolver.
function renderResult(row: HTMLElement, item: GuideExample) {
    const {medium, title, year, creator, status} = item;
    const cover = row.createDiv({cls: 'library-editor-suggest-cover', attr: {'aria-hidden': 'true'}});
    if (item.manual || item.id.startsWith('manual-')) setIcon(cover, {movie: 'film', tv: 'tv', book: 'book', game: 'gamepad-2'}[medium]);
    else drawGuideCover(cover, medium, item.id === 'alternate');

    const body = row.createDiv('library-editor-suggest-body');
    const name = body.createDiv({cls: 'library-editor-suggest-title', text: title});
    if (year) name.createSpan({cls: 'library-editor-suggest-year', text: ' ' + year});
    const meta = body.createDiv({cls: 'library-editor-suggest-meta', text: guideMedia[medium] + ' · '});
    const word = status === 'Finished' ? 'Completed' : status;
    meta.createSpan({cls: 'library-editor-suggest-status is-' + statusTone(word), text: displayStatus(word, medium) || 'No status'});
    if (medium === 'movie') {
        row.addClass('library-search-film');
        if (creator) meta.append(' · ' + creator);
    }
}

export function mountGuideSearch(parent: HTMLElement, ctx: GuideContext) {
    const {state, signal} = ctx;
    ctx.hint('Open a title to see its note.');
    const root = parent.createDiv('ls-workflow-search library-kit library-search library-ui');
    const input = field(root, {
        name: 'Search your library', placeholder: 'Search your library, or try kind:book',
        icon: 'search', signal, onInput: filter,
    });
    const id = 'ls-workflow-results-' + ++searchSequence;
    const list = root.createDiv({cls: 'suggestion', attr: {id, role: 'listbox', 'aria-label': 'Matching titles'}});
    const empty = root.createDiv({cls: 'library-editor-suggest-empty', attr: {role: 'status'}});
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-controls', id);
    input.setAttribute('aria-autocomplete', 'list');
    input.autocomplete = 'off';
    input.spellcheck = false;
    let results: GuideExample[] = [];
    let selected = -1;

    function select(index: number, scroll = false) {
        const row = list.children[index];
        if (!row) return;
        const previous = list.children[selected];
        previous?.classList.remove('is-selected');
        previous?.setAttribute('aria-selected', 'false');
        selected = index;
        row.classList.add('is-selected');
        row.setAttribute('aria-selected', 'true');
        input.setAttribute('aria-activedescendant', row.id);
        if (scroll) row.scrollIntoView?.({block: 'nearest'});
    }

    function filter(query: string) {
        state.search = query;
        results = state.items.filter(item => item.inLibrary && matchesGuideExample(item, query));
        selected = -1;
        input.removeAttribute('aria-activedescendant');
        list.replaceChildren();
        list.hidden = results.length === 0;
        input.setAttribute('aria-expanded', String(!list.hidden));
        empty.hidden = !list.hidden;
        empty.textContent = list.hidden ? 'No matching titles.' : '';
        results.forEach((item, index) => {
            const row = list.createDiv({
                cls: 'suggestion-item library-editor-suggest-row',
                attr: {id: id + '-' + index, role: 'option', 'aria-selected': 'false'},
            });
            renderResult(row, item);
        });
        select(0);
    }

    function open(index: number) {
        const item = results[index];
        if (item?.inLibrary) ctx.go('note', item.id);
    }

    function rowIndex(event: MouseEvent) {
        const path = event.composedPath();
        return Array.from(list.children).findIndex(child => path.includes(child));
    }
    list.addEventListener('mousemove', event => {
        const index = rowIndex(event);
        if (index !== selected) select(index);
    }, {signal});
    list.addEventListener('click', event => open(rowIndex(event)), {signal});
    input.addEventListener('keydown', event => {
        if (event.isComposing || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
        if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        // The setup dialog handles Escape in capture. Also support an isolated practice host.
        if (event.key === 'Escape') {
            if (!event.repeat) ctx.back();
        } else if (event.key === 'Enter') {
            if (!event.repeat) open(selected);
        } else if (results.length) {
            select((selected + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length, true);
        }
    }, {signal});
    input.value = state.search;
    filter(state.search);
    input.focus({preventScroll: true});
}
