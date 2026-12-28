import type {Command, Plugin} from 'obsidian';
import {expect, it, vi} from 'vitest';
import {createMockApp} from './obsidian-mock';
import {bindMovieCustomization, defaultMovieCustomization, refreshMovieCustomization} from '../src/movie-customization';
import {MediaCommandController} from '../src/media-commands';
import {registerLibraryMediaCommands} from '../src/library-media-commands';
import {registerHubSectionCommands} from '../src/hub-section-commands';
import {openLibrary} from '../src/library-nav';

vi.mock('../src/library-nav', () => ({openLibrary: vi.fn(async () => {})}));

it('renames targeted Movie commands on hydration and Undo while preserving ids, targets, and headings', async () => {
    const {app} = createMockApp(), config = defaultMovieCustomization();
    const unbind = bindMovieCustomization(app, () => config);
    const registered = new Map<string, Command>(), cleanup: Array<() => void> = [];
    const removeCommand = vi.fn((id: string) => registered.delete(id));
    const plugin = {app, register: (fn: () => void) => cleanup.push(fn), removeCommand,
        addCommand(command: Command) {
            const id = command.id;
            if (registered.has(id)) throw Error('Duplicate command ' + id);
            command.name = 'Library: ' + command.name;
            command.id = 'jack-library:' + id;
            registered.set(id, command);
            return command;
        }} as unknown as Plugin;
    const add = vi.fn(), failed = vi.fn();
    const controller = new MediaCommandController({app, ready: async () => true,
        compat: {create: async () => ({app, user: {mediaAddLens: add}} as never)}});
    try {
        registerLibraryMediaCommands(plugin, () => controller, () => true, async () => {}, failed);
        const enable = registerHubSectionCommands(plugin, app);
        enable(true);
        const id = 'add-movie-to-queue', jump = 'hub-movie-queue';
        expect(registered.get(id)?.name).toBe('Library: Add movie to Queue');
        config.labels.Queue = 'Friday night';
        refreshMovieCustomization(app);
        expect(registered.get(id)?.name).toBe('Library: Add movie to Friday night');
        expect(registered.get(jump)?.name).toBe('Library: Movies: Friday night');
        expect(registered.get('add-show-to-queue')?.name).toBe('Library: Add show to Queue');
        expect(removeCommand).toHaveBeenCalledTimes(2);
        expect(registered.get(id)?.checkCallback?.(false)).toBe(true);
        await vi.waitFor(() => expect(add).toHaveBeenCalledWith(expect.anything(), {medium: 'movie', targetStatus: 'Queue'}));
        expect(failed).not.toHaveBeenCalled();
        registered.get(jump)?.callback?.();
        expect(openLibrary).toHaveBeenCalledWith(app, 'Library/Movies/Movies.md', expect.objectContaining({heading: 'Queue'}), expect.any(Function));
        config.labels.Queue = 'Queue';
        refreshMovieCustomization(app);
        expect(registered.get(id)?.name).toBe('Library: Add movie to Queue');
        enable(false);
        config.labels.Queue = 'Watch next';
        refreshMovieCustomization(app);
        expect(registered.has(jump)).toBe(false);
        expect(registered.get(id)?.name).toBe('Library: Add movie to Watch next');
        cleanup.splice(0).forEach(release => release());
        config.labels.Queue = 'Later';
        refreshMovieCustomization(app);
        expect(registered.get(id)?.name).toBe('Library: Add movie to Watch next');
    } finally {cleanup.forEach(release => release()); controller.dispose(); unbind();}
});
