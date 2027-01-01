/** The declarative API calls getSettingDefinitions for indexing as well as rendering.
 * A definition cycle is inert until a real row render callback mounts it. */
export interface SettingsDefinitionCycle {
    readonly owner: symbol;
    readonly order: number;
}

type Cleanup = () => void;

/** Distinct for each mounted generation, even if a host reuses a definition cycle after hide. */
export type SettingsRenderGeneration = symbol;
interface RowBinding {
    release?: Cleanup;
}
interface ActiveCycle<Chunk, Id extends string> {
    readonly token: SettingsDefinitionCycle;
    readonly generation: SettingsRenderGeneration;
    retired: boolean;
    readonly rows: Map<Id, RowBinding>;
    pending?: Promise<Chunk>;
}

interface RowMount<Chunk> {
    /** A mount must still belong to its host row/document. No active-window lookup. */
    ownsSlot: () => boolean;
    render: (chunk: Chunk, current: () => boolean, generation: SettingsRenderGeneration) => void | Cleanup;
    unavailable: (error: unknown) => void;
}

/** An unexposed lifecycle seam for 1.13 native row render callbacks. It does not
 * know about settings, persistence, DOM, or the native tab's search index. */
export class NativeSettingsRowOwner<Chunk, Id extends string> {
    private readonly identity = Symbol('native-settings');
    private sequence = 0;
    private mountedOrder = 0;
    private active?: ActiveCycle<Chunk, Id>;
    private disposed = false;
    private hiding = false;

    constructor(private readonly readLoaded: () => Chunk | null,
        private readonly load: () => Promise<Chunk>,
        private readonly cleanupFailed: () => void = () => {},
        private readonly retireGeneration: (generation: SettingsRenderGeneration) => void = () => {}) {}

    /** May be called repeatedly during indexing; never loads a chunk or retires live rows. */
    definitionCycle(): SettingsDefinitionCycle {
        return Object.freeze({owner: this.identity, order: ++this.sequence});
    }

    mount(token: SettingsDefinitionCycle, id: Id, mount: RowMount<Chunk>): Cleanup {
        const noop = () => {};
        if (this.disposed || this.hiding || token.owner !== this.identity || !this.owns(mount)) return noop;
        const previous = this.active;
        if (token.order < this.mountedOrder) return noop;
        this.mountedOrder = token.order;
        const cycle: ActiveCycle<Chunk, Id> = previous?.token === token ? previous : {token, generation: Symbol('settings-render'), retired: false, rows: new Map<Id, RowBinding>()};
        if (cycle !== previous) {
            this.active = cycle;
            if (previous) this.retire(previous);
            if (this.disposed || this.active !== cycle) return noop;
        }
        const entry: RowBinding = {};
        const prior = cycle.rows.get(id);
        cycle.rows.set(id, entry);
        if (prior) this.release(prior);
        const current = () => !this.disposed && this.active === cycle && cycle.rows.get(id) === entry && this.owns(mount);
        const unavailable = (error: unknown) => {
            if (!current()) return;
            try { mount.unavailable(error); }
            catch { this.reportCleanupFailure(); }
        };
        const render = (chunk: Chunk) => {
            if (!current()) return;
            try {
                const cleanup = mount.render(chunk, current, cycle.generation);
                if (cleanup) {
                    // A synchronous render can cause a replacement/teardown.
                    // In that case its cleanup still belongs to the retired row.
                    if (current()) entry.release = cleanup;
                    else this.runCleanup(cleanup);
                }
            } catch (error) { unavailable(error); }
        };
        const cleanup = () => {
            if (cycle.rows.get(id) !== entry) return;
            cycle.rows.delete(id);
            const last = cycle.rows.size === 0;
            if (this.active === cycle && last) this.active = undefined;
            this.release(entry);
            if (last) this.retire(cycle);
        };
        if (!current()) { cleanup(); return noop; }
        try {
            const loaded = this.readLoaded();
            if (loaded !== null) render(loaded);
            else {
                // Each rendered cycle owns a single request; cancelled before
                // the microtask starts means no otherwise-unused lazy load.
                cycle.pending ??= Promise.resolve().then(() => {
                    if (this.disposed || this.active !== cycle || cycle.rows.size === 0) throw new Error('Settings render retired');
                    return this.load();
                });
                void cycle.pending.then(render, unavailable);
            }
        } catch (error) { unavailable(error); }
        return cleanup;
    }

    /** Hiding retires every mounted row. Reopening the same definitions is allowed. */
    hide(): void {
        if (this.hiding) return;
        this.hiding = true;
        try {
            const previous = this.active;
            this.active = undefined;
            this.mountedOrder = 0;
            if (previous) this.retire(previous);
        } finally { this.hiding = false; }
    }

    /** Plugin unload is terminal even if a native host fails to run row cleanup. */
    dispose(): void {
        this.disposed = true;
        this.hide();
    }

    private owns(mount: RowMount<Chunk>): boolean {
        try { return mount.ownsSlot(); }
        catch { return false; }
    }

    private retire(cycle: ActiveCycle<Chunk, Id>): void {
        if (cycle.retired) return;
        cycle.retired = true;
        const entries = [...cycle.rows.values()];
        cycle.rows.clear();
        for (const entry of entries) this.release(entry);
        this.runCleanup(() => this.retireGeneration(cycle.generation));
    }

    private release(entry: RowBinding): void {
        const cleanup = entry.release;
        entry.release = undefined;
        if (cleanup) this.runCleanup(cleanup);
    }

    private runCleanup(cleanup: Cleanup): void {
        try { cleanup(); }
        catch { this.reportCleanupFailure(); }
    }

    private reportCleanupFailure(): void {
        try { this.cleanupFailed(); }
        catch { /* Cleanup trouble must not prevent other owned rows from retiring. */ }
    }
}
