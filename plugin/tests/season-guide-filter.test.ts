import {afterEach, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import type {Episode} from '../src/tv-model';
import {EpisodeWatch, mountEpisodeList, type TvPageDeps} from '../src/tv-page-widgets';
import {installObsidianDom} from './obsidian-mock';

installObsidianDom();
afterEach(() => document.body.replaceChildren());

function episode(n: number, watched = false): Episode {
    return {
        n, watched, title: `Episode ${n}`, aired: n === 5 ? '2999-01-01' : '2000-01-01',
        note: null, code: '', still: '', runtime: '', summary: 'Plot', reviewText: n === 1 ? 'Personal review' : '',
        grade: '', favorite: false, watchedDate: '', plays: 0,
    };
}

async function guide(initial = [episode(1, true), episode(2), episode(3, true), episode(4), episode(5)]) {
    const list = document.body.createDiv(), season = {path: 'Season.md'} as TFile;
    const watch = new EpisodeWatch(), write = vi.fn(async () => undefined);
    let data = initial;
    const deps: TvPageDeps = {
        app: {} as TvPageDeps['app'], watch, actions: () => ({onSeason: {watched: write}}),
        episodes: async () => data, progress: vi.fn(), cover: () => '', isMobile: () => false,
    };
    await mountEpisodeList(list, season, deps, initial.length);
    const row = (n: number) => list.querySelector<HTMLElement>(`[data-episode-number="${n}"]`)!;
    const segment = (value: string) => list.querySelector<HTMLButtonElement>(`[data-fd-value="${value}"]`)!;
    const visible = () => [...list.querySelectorAll<HTMLElement>('.library-ep-row:not([hidden])')].map(el => Number(el.dataset.episodeNumber));
    const refresh = async (next: Episode[]) => {data = next; watch.changed(season); await Promise.resolve();};
    return {list, season, write, row, segment, visible, refresh, initial};
}

it('filters the mounted rows in place, leaves other guides alone and never logs an episode', async () => {
    const g = await guide(), other = await guide(), original = g.row(1);
    const track = g.list.querySelector<HTMLElement>('.library-kit.fd-seg')!;
    expect(track?.querySelector('.fd-seg__thumb')).toBeTruthy();
    expect([...g.list.querySelectorAll('[role=radio]')].map(el => el.textContent)).toEqual(['All 5', 'Unwatched 3', 'Watched 2']);
    expect(g.visible()).toEqual([1, 2, 3, 4, 5]);
    g.segment('unwatched').click();
    expect(track.style.getPropertyValue('--fd-seg-i')).toBe('1');
    expect(track.querySelector('.is-on[aria-checked="true"]')).toBe(g.segment('unwatched'));
    expect(g.visible()).toEqual([2, 4, 5]);
    expect(g.row(2).querySelector('.library-ep-next')).not.toBeNull();
    expect(g.row(2).classList.contains('has-up-next')).toBe(true);
    expect(g.row(4).classList.contains('has-up-next')).toBe(false);
    expect(g.row(5).querySelector('button.library-ep-check')).toBeNull();
    g.segment('unwatched').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}));
    expect(document.activeElement).toBe(g.segment('watched'));
    expect(g.visible()).toEqual([1, 3]);
    expect(other.visible()).toEqual([1, 2, 3, 4, 5]);
    g.segment('all').click();
    expect(g.row(1)).toBe(original);
    expect(original.querySelector('.is-yours')?.textContent).toBe('Personal review');
    expect(g.visible()).toEqual([1, 2, 3, 4, 5]);
    expect(g.write).not.toHaveBeenCalled();
});

it('keeps the selected subset through a watch, metadata reversal, insertion and removal', async () => {
    const g = await guide(), filter = g.segment('unwatched');
    filter.click();
    const check = g.row(2).querySelector<HTMLButtonElement>('button.library-ep-check')!;
    check.focus();
    check.click();
    expect(g.write).toHaveBeenCalledWith(g.season, 2, true);
    expect(g.visible()).toEqual([2, 4, 5]);
    // Optimistic watch still owns the existing label; confirmed metadata rebuilds the next row.
    expect(g.row(2).classList.contains('has-up-next')).toBe(true);
    await g.refresh(g.initial.map(ep => ep.n === 2 ? episode(2, true) : ep));
    expect(document.activeElement).toBe(g.row(4));
    expect(g.visible()).toEqual([4, 5]);
    expect(g.row(2).classList.contains('has-up-next')).toBe(false);
    expect(g.row(4).classList.contains('has-up-next')).toBe(true);
    expect(g.segment('unwatched')).toBe(filter);
    expect(filter.textContent).toBe('Unwatched 2');
    await g.refresh(g.initial);
    expect(g.visible()).toEqual([2, 4, 5]);
    expect(g.row(2).classList.contains('has-up-next')).toBe(true);
    expect(g.row(4).classList.contains('has-up-next')).toBe(false);
    await g.refresh([...g.initial.filter(ep => ep.n !== 4), episode(6)]);
    expect(g.visible()).toEqual([2, 5, 6]);
    expect(document.activeElement).toBe(g.row(5));
    await g.refresh(g.initial.map(ep => episode(ep.n, true)));
    expect(g.list.querySelector('[role=radiogroup]')).toBeNull();
    expect(g.visible()).toEqual([1, 2, 3, 4, 5]);
    await g.refresh(g.initial);
    expect(g.segment('all').getAttribute('aria-checked')).toBe('true');
    expect(g.write).toHaveBeenCalledTimes(1);
});

it('keeps a failed action hidden when the reader has changed subsets during the request', async () => {
    const g = await guide();
    g.write.mockRejectedValueOnce(new Error('Cannot save'));
    g.row(2).querySelector<HTMLButtonElement>('button.library-ep-check')!.click();
    g.segment('watched').click();
    await Promise.resolve();
    expect(g.visible()).toEqual([1, 3]);
    expect(g.row(2).classList.contains('is-watched')).toBe(false);
    expect(g.segment('watched').textContent).toBe('Watched 2');
});

it('omits the filter for short and uniform guides and introduces it when useful', async () => {
    const g = await guide([episode(1, true), episode(2), episode(3)]);
    expect(g.list.querySelector('[role=radiogroup]')).toBeNull();
    await g.refresh([episode(1), episode(2), episode(3), episode(4)]);
    expect(g.list.querySelector('[role=radiogroup]')).toBeNull();
    await g.refresh([...g.initial, episode(4)]);
    expect(g.segment('all').textContent).toBe('All 4');
});

it('groups all three counts for narrow long seasons and updates at the 100-episode boundary', async () => {
    const episodes = Array.from({length: 113}, (_, i) => episode(i + 1, i < 2));
    const g = await guide(episodes);
    const track = g.list.querySelector<HTMLElement>('.fd-seg')!;
    expect(track.classList.contains('has-long-count')).toBe(true);
    expect([...track.querySelectorAll('[role=radio]')].map(el => el.textContent)).toEqual(['All 113', 'Unwatched 111', 'Watched 2']);
    expect([...track.querySelectorAll('.fd-seg__option > span')].map(el => el.textContent?.trim())).toEqual(['113', '111', '2']);
    const watched = g.segment('watched');
    watched.click();
    await g.refresh(episodes.slice(0, 99));
    expect(track.classList.contains('has-long-count')).toBe(false);
    await g.refresh(episodes.slice(0, 100));
    expect(track.classList.contains('has-long-count')).toBe(true);
    expect(g.segment('watched')).toBe(watched);
    expect(g.visible()).toEqual([1, 2]);
    expect(g.write).not.toHaveBeenCalled();
});
