import {type App, SecretComponent, type Setting, SettingGroup} from "obsidian";
import {explicitLink, linkSecret, type SecretId} from "./keys";
import {availableMetadataStore} from "./settings-resource-capability";
import type {MetadataCredentialId} from "./settings-metadata-model";
import type {Medium} from "./media-lens-schemas";
import {METADATA_CREDENTIALS, metadataCredentialRow, SETTINGS_ROWS as rows} from "./settings-catalog";

const guidedMedia: Partial<Record<SecretId, readonly Medium[]>> = {
    "jack-library-google-books": ["book"],
    "jack-library-tmdb": ["movie", "tv"],
    "jack-library-igdb-client-id": ["game"],
    "jack-library-igdb-client-secret": ["game"],
};

/** This snapshot is captured only when a real metadata row mounts, once per
 * render generation. It contains no secret values. */
export function captureMetadataServices(app: App) {
    const store = availableMetadataStore(app);
    // The public SecretStorage interface doesn't guarantee a capability probe.
    // Use one snapshot for the explanation and every row in this render.
    let encrypted: boolean | undefined;
    try {
        encrypted = store && (store as typeof store & {isEncryptionAvailable?: () => boolean}).isEncryptionAvailable?.();
    } catch {
        // Obsidian can still manage secrets without reporting its backing store.
    }
    const status = encrypted === true ? 'in keychain' : encrypted === false ? 'in memory only' : 'set';
    return {store, encrypted, status};
}
export type MetadataMountSnapshot = ReturnType<typeof captureMetadataServices>;

export function mountMetadataStorage(setting: Setting, snapshot: MetadataMountSnapshot): void {
    const {store, encrypted} = snapshot;
    if (!store) {
        setting.setName(rows.keyStorage.name).setDesc("Obsidian can’t open its key controls. Update Obsidian to enter keys.");
        return;
    }
    const storage = encrypted === true
        ? "Obsidian keeps keys in the encrypted keychain."
        : encrypted === false
            ? "Encryption is unavailable. Obsidian keeps keys in memory only."
            : "Obsidian manages your keys.";
    setting.setName(rows.keyStorage.name).setDesc(storage + " Indy saves only the secret ID on this device. Links take effect immediately. Unlink stops Indy from using the key here and leaves it in Obsidian.");
}

export function mountMetadataCredential(setting: Setting, app: App, snapshot: MetadataMountSnapshot,
    id: MetadataCredentialId, current: () => boolean): () => void {
    const secret = METADATA_CREDENTIALS.find(row => row.id === id);
    if (!secret) throw new Error("Unknown metadata credential");
    const {store, status} = snapshot;
    let released = false, unlinkButton: HTMLButtonElement | undefined;
    const release = () => {
        released = true;
        if (unlinkButton) unlinkButton.onclick = null;
    };
    setting.setName(secret.label);
    setting.descEl?.setAttribute("aria-live", "polite");
    const service = metadataCredentialRow(secret.id).desc ?? secret.service;
    const describe = (message: string) => setting.setDesc(service + " · " + message);
    const failed = () => describe("Couldn’t check the key. Reopen Settings → Indy to check the link.");
    if (!store) { failed(); return release; }
    try {
        let link = explicitLink(app, secret.id);
        setting.addComponent(el => {
            el.addClass("library-key-controls");
            const picker = el.createDiv("library-key-picker");
            const control = new SecretComponent(app, picker).setValue(link ?? (secret.id === "jack-library-google-books" ? "" : secret.id));
            const unlink = unlinkButton = el.createEl("button", {cls: "library-key-unlink", text: "Unlink", type: "button",
                attr: {"aria-label": "Unlink " + secret.label}});
            let restoring = false;
            const active = () => !released && !restoring && current();
            const sync = (focus = false) => {
                const button = picker.querySelector<HTMLElement>('button, [role="button"], [tabindex="0"]');
                button?.setAttribute("aria-label", "Link " + secret.label);
                if (focus) button?.focus({preventScroll: true});
                const selected = link ?? (secret.id === "jack-library-google-books" ? "" : secret.id);
                try {
                    const set = !!selected && !!store.getSecret(selected)?.trim();
                    unlink.hidden = !set && !link;
                    describe(set ? link == null ? "Using a saved key on this device" : status : "not set");
                } catch { unlink.hidden = !link; failed(); }
            };
            const restore = (focus: boolean) => {
                restoring = true;
                try {
                    control.setValue(link ?? (secret.id === "jack-library-google-books" ? "" : secret.id));
                    sync(focus);
                } finally { restoring = false; }
            };
            const change = (next: string, fromButton = false) => {
                if (!active() || (fromButton && unlink.hidden)) return;
                try {
                    linkSecret(app, secret.id, next);
                    link = next;
                    if (fromButton) restore(true);
                    else sync();
                } catch {
                    try {
                        link = explicitLink(app, secret.id);
                        restore(fromButton && link === "");
                    } catch { /* No confirmed selection to restore. */ }
                    describe("Couldn’t confirm the change. Reopen Settings to check.");
                }
            };
            sync();
            unlink.onclick = () => change("", true);
            return control.onChange(next => change(next ?? ""));
        });
    } catch { failed(); }
    return release;
}

export function mountKeylessService(setting: Setting, id: 'openLibrary' | 'wikipedia'): void {
    const {name, desc} = rows[id];
    setting.setName(name).setDesc(desc);
}

/** Guided setup, distinct from declarative Settings. Only assigned
 * credential controls and their existing storage explanation belong here. */
export function metadataServices(parent: HTMLElement, app: App, current: () => boolean,
    setup: {assigned?: readonly Medium[]}) {
    const group = new SettingGroup(parent);
    const snapshot = captureMetadataServices(app);
    if (snapshot.store) {
        for (const secret of METADATA_CREDENTIALS) {
            if (setup.assigned && !setup.assigned.some(medium => guidedMedia[secret.id]?.includes(medium))) continue;
            group.addSetting(setting => {
                mountMetadataCredential(setting, app, snapshot, secret.id, () => current() && parent.contains(setting.settingEl));
            });
        }
    }
    group.addSetting(setting => mountMetadataStorage(setting, snapshot));
}
