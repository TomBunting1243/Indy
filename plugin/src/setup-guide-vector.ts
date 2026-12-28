// Keep the print's light and shadow values stable when the reader changes theme.
export const ink = 'oklch(from var(--text-normal) 0.16 0.02 h)';
export const light = 'oklch(from var(--background-primary) 0.99 0.006 h)';

export function tint(color: string, percent = 90, base = 'var(--text-normal)'): string {
    return `color-mix(in srgb, ${color} ${percent}%, ${base})`;
}

type Attributes = Record<string, string | number>;

export function vector(parent: Element) {
    function add<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Attributes) {
        const node = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
        parent.appendChild(node);
        return node;
    }
    return {
        add,
        path: (d: string, fill: string, attrs?: Attributes) => add('path', { d, fill, ...attrs }),
        circle: (cx: number, cy: number, r: number, fill: string, attrs?: Attributes) =>
            add('circle', { cx, cy, r, fill, ...attrs }),
        rect: (x: number, y: number, width: number, height: number, fill: string, attrs?: Attributes) =>
            add('rect', { x, y, width, height, fill, ...attrs }),
        line: (x1: number, y1: number, x2: number, y2: number, stroke: string, width = 1, attrs?: Attributes) =>
            add('line', { x1, y1, x2, y2, stroke, 'stroke-width': width, ...attrs }),
        group: (attrs: Attributes = {}) => add('g', attrs),
    };
}
