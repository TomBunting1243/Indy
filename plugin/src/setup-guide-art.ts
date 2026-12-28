import {drawSeaArt} from './setup-guide-sea';
import {ink, light, tint, vector} from './setup-guide-vector';

const blue = 'var(--color-blue)';
const purple = 'var(--color-purple, var(--color-blue))';
const red = 'var(--color-red)';
const orange = 'var(--color-orange)';
const gold = 'var(--color-yellow)';
const green = 'var(--color-green)';
const teal = 'var(--color-cyan)';

export function drawGuideArt(parent: HTMLElement, medium: 'movie' | 'game' | 'tv' | 'book'): SVGSVGElement {
    const svg = vector(parent).add('svg', {
        class: 'ls-guide__art', 'aria-hidden': 'true', focusable: 'false',
        viewBox: '0 0 900 330', preserveAspectRatio: 'xMidYMid slice', width: '100%', height: '100%',
    });
    if (medium === 'tv') drawRadioSky(svg);
    else if (medium === 'book') drawHillside(svg);
    else drawSeaArt(svg, medium);
    return svg;
}

function drawRadioSky(svg: SVGSVGElement) {
    const {rect, path, circle, line, group} = vector(svg);
    const violet = tint(purple, 64, blue);
    const night = tint(violet, 17, ink);
    const dusk = tint(violet, 44, ink);
    const fog = tint(red, 30, violet);
    const glow = tint(gold, 59, orange);
    const lamp = tint(gold, 54, light);

    rect(0, 0, 900, 330, tint(violet, 56, ink));
    path('M0 58Q38 27 103 57T243 71Q314 55 358 76T519 73Q581 43 688 74T900 40V330H0Z', tint(fog, 70, ink));
    path('M0 144Q55 145 154 113T348 119Q422 145 546 105T755 116T900 91V330H0Z', fog);
    path('M0 181L304 146L211 165L600 124L561 142L900 122V265H0Z', tint(orange, 28, fog));
    // A sliver of moon and stars break through the bands of low cloud.
    path('M622 17A32 32 0 1 0 665 58A37 37 0 0 1 622 17Z', lamp);
    path('M576 73Q599 63 644 68T732 74L636 80Z', fog);
    for (const [x, y, size] of [[163, 43, 5], [243, 94, 3], [326, 24, 4], [516, 56, 5], [707, 39, 3], [845, 76, 6]]) {
        path('M0 -2Q0 0 1.4 0Q0 0 0 2Q0 0 -1.4 0Q0 0 0 -2Z', lamp, {transform: `translate(${x} ${y}) scale(${size})`});
    }
    const signal = vector(group({class: 'ls-guide__signal', stroke: glow}));
    for (const r of [16, 30, 48, 72, 104, 144]) {
        signal.circle(438, 83, r, 'none', {'stroke-width': 5, opacity: 0});
        circle(438, 83, r, 'none', {stroke: lamp, 'stroke-width': r < 60 ? 2 : 1.3, opacity: 0.9 - r / 200});
    }

    // Batch the windows into a single ink pass per tier.
    function skyline(heights: number[], color: string, spacing: number, opacity: number) {
        let roofs = '';
        let windows = '';
        heights.forEach((y, i) => {
            const x = i * spacing - 8;
            roofs += `M${x} 330V${y}h9v-7h12v7h${spacing - 20}V330Z`;
            for (let row = 0; row < 9; row++) {
                for (let col = 0; col < 4; col++) {
                    if ((i * 13 + row * 5 + col * 7 + row * col) % 11 < 3) {
                        windows += `M${x + 6 + col * spacing / 5} ${y + 9 + row * 13}h${spacing / 9}v5h-${spacing / 9}Z`;
                    }
                }
            }
        });
        path(roofs, color);
        path(windows, lamp, {opacity});
    }
    skyline([86, 140, 127, 110, 146, 165, 138, 170, 183, 214, 205, 180, 147, 119, 171, 110, 150, 102, 132], dusk, 48, 0.38);
    skyline([178, 119, 208, 158, 213, 192, 268, 242, 220, 172, 200, 134, 189, 158], night, 66, 0.7);
    path('M56 121V96H72V80H110V96H126V121ZM88 81V30H93V81ZM748 136V92L778 79L808 92V136Z', night);
    path('M741 92L778 74L815 92ZM748 104H808V109H748Z', ink);
    line(91, 26, 91, 38, red, 4);
    path('M0 90Q170 243 397 168M0 101Q170 256 397 168M510 187Q709 238 900 67', 'none', {stroke: night, 'stroke-width': 2});

    // Lattice mast, the three-quarter view of the studio and its reflection.
    path('M424 149L438 84L452 149M427 135L446 120L434 106L442 106L430 120L449 135Z', 'none', {stroke: ink, 'stroke-width': 3});
    circle(438, 83, 10, orange, {opacity: 0.42});
    circle(438, 83, 5, lamp);
    path('M351 229L487 209L551 234L625 256V330H296V242Z', ink);
    path('M296 242L476 204L625 256L477 237Z', dusk);
    path('M386 156L476 141L513 155V220L477 233L386 220Z', night);
    path('M392 164L475 152V213L392 207Z', glow);
    path('M392 176L475 167V200L392 200Z', lamp);
    path('M482 154L507 163V207L482 213ZM396 226L474 238L548 248L419 243Z', orange);
    path('M378 154L476 135L523 152V160L476 149L378 164ZM407 158H411V211H407ZM464 151H468V214H464ZM492 152H496V214H492Z', ink);
    path('M378 154L476 135L523 152', 'none', {stroke: glow, 'stroke-width': 2});
    // The presenter and a suspended microphone in silhouette.
    circle(432, 184, 8, night);
    path('M417 205Q416 192 432 190L449 200H459V211L417 209ZM449 154V178H452V154ZM447 178H454V187H447Z', night);
    line(389, 211, 475, 219, ink, 5);
    path('M315 270L351 272M375 274L428 278M467 281L496 283M533 285L592 287M375 301L401 303M430 306L456 308', 'none', {stroke: dusk, 'stroke-width': 7});
    let rain = '';
    for (let i = 0; i < 142; i++) {
        rain += `M${i * 137 % 933} ${i * i * 3 % 347 - 22}l-9 21`;
    }
    path(rain, 'none', {stroke: light, opacity: 0.17, 'stroke-width': 1.2});
    path(rain, 'none', {class: 'ls-guide__shower', stroke: light, opacity: 0, 'stroke-width': 1.6});
}

function drawHillside(svg: SVGSVGElement) {
    const {rect, path, circle, line, group} = vector(svg);
    const paper = tint(gold, 21, light);
    const dawn = tint(orange, 48, paper);
    const pine = tint(teal, 47, green);
    const sage = tint(pine, 48, paper);
    const cedar = tint(pine, 66, ink);
    const shade = tint(pine, 32, ink);
    const poppy = tint(red, 86, orange);

    rect(0, 0, 900, 330, paper);
    circle(471, 108, 58, dawn);
    path('M12 78H318L219 69L154 73L116 63ZM533 91H841L731 75L677 86L605 83ZM378 99H471L419 94Z', light);
    path('M0 36L153 105L280 54L387 116L436 102L553 146L735 43L900 97V330H0Z', tint(sage, 60, paper));
    path('M0 138L151 60L255 118L320 96L450 153L583 90L675 123L825 55L900 88V330H0Z', sage);
    path('M371 65q8 -4 14 3q4 -8 13 -8M402 44q5 -3 10 2q2 -6 8 -6M574 57q6 -2 11 4q4 -7 11 -6', 'none', {class: 'ls-guide__swifts', stroke: cedar, 'stroke-width': 2});

    function forest(start: number, end: number, base: number, step: number, height: number, fill: string) {
        let trees = '';
        for (let x = start; x < end; x += step) {
            const h = height * (0.56 + (x * 71 % 43) / 96);
            const w = Math.round(step * 0.78);
            const y = Math.round(base - h);
            const crown = Math.round(h * 0.62);
            trees += `M${x} ${y}q${w} ${crown} ${w} ${crown + 9}L${x + w / 2} ${y + crown}L${x + w} ${base}h-${2 * w}L${x - w / 2} ${y + crown}l-${w / 2} 9Z`;
        }
        path(trees, fill);
    }
    forest(3, 904, 194, 13, 70, tint(pine, 69, paper));
    forest(6, 426, 201, 24, 125, cedar);
    forest(502, 900, 201, 24, 139, cedar);
    path('M0 179Q106 140 225 182T457 179Q565 162 678 192T900 157V330H0Z', tint(green, 61, paper));
    path('M0 206Q124 181 304 215T636 200T900 184V330H0Z', tint(pine, 85, paper));
    path('M0 222Q165 166 326 241T637 228T900 214V330H0Z', cedar);
    path('M456 188C559 201 461 210 431 219C339 250 592 254 399 330H512C610 251 378 244 461 224C551 206 516 193 456 188Z', light);

    // The turf rolls over the eaves. The path meets the door at the stone step.
    const turf = tint(green, 74, sage);
    const clay = tint(orange, 52, paper);
    const wood = tint(orange, 39, ink);
    path('M407 114C418 94 389 92 395 75S433 65 426 42C439 66 405 64 403 77S423 102 407 114Z', light,
        {class: 'ls-guide__smoke', opacity: 0.9});
    path('M400 110H415L417 153H397Z', wood);
    path('M400 111H409V146H397ZM396 103H418V111H396Z', tint(red, 67, orange));
    path('M395 104H419V108H395ZM401 121H415V124H401Z', clay);
    path('M308 202C375 188 358 115 443 113C536 110 510 166 593 183Q532 199 476 192L423 195Z', cedar);
    path('M317 199C379 175 360 113 445 110Q500 107 535 157Q469 126 417 145Q367 153 350 189Z', turf);
    path('M370 191Q399 133 453 134Q514 133 534 186Q489 194 370 191Z', clay);
    path('M369 188Q396 120 465 128Q519 132 543 186L526 177Q494 134 458 141Q406 137 369 188Z', shade);
    path('M354 171Q403 92 483 122Q515 132 542 172Q486 129 434 136Q390 141 354 171Z', tint(green, 66, cedar));
    path('M379 148Q408 120 445 120M458 121Q501 123 520 153M473 111l7 -9l-1 11l11 -7l-4 10', 'none', {stroke: sage, 'stroke-width': 3});
    for (const x of [405, 504]) {
        circle(x, 170, 11, wood);
        circle(x, 170, 8, paper);
        line(x, 161, x, 179, wood, 2);
        line(x - 9, 170, x + 9, 170, wood, 2);
    }
    circle(455, 167, 29, wood);
    circle(455, 167, 25, shade);
    circle(455, 168, 22, tint(green, 73, cedar));
    path('M443 151V185M451 147V189M459 147V189M467 151V185', 'none', {stroke: cedar, 'stroke-width': 1.5});
    circle(455, 168, 5, wood);
    circle(455, 167, 3.6, gold);
    path('M428 190H478L484 195H423ZM438 199H502L511 202H433Z', paper);
    path('M350 197Q352 164 381 182Q387 159 400 183Q420 167 431 193ZM483 191Q484 171 496 181Q514 168 524 182Q538 157 555 191Z', cedar);
    for (const [x, y] of [[370, 183], [378, 190], [393, 178], [409, 184], [496, 183], [511, 180], [533, 174], [542, 181]]) {
        circle(x, y, 3.6, poppy);
        circle(x, y, 1.3, gold);
    }
    path('M328 220l5 -9l1 8l10 -14l-5 15ZM530 233l2 -10l4 7l9 -8l-5 11ZM480 287l2 -16l7 10l13 -8l-8 14Z', shade);
    forest(16, 346, 250, 46, 230, shade);
    forest(582, 900, 250, 46, 230, shade);
    path('M0 194Q211 214 359 275L410 330H0ZM900 216Q605 183 510 330H900Z', shade);

    // Cut-paper fronds overlap the frame at both crop widths.
    for (const [x, y, scale] of [[20, 350, 1.55], [309, 355, 1], [586, 358, -1.05], [873, 367, -1.67]]) {
        const stem = group({transform: `translate(${x} ${y}) scale(${scale} ${Math.abs(scale)})`});
        const leaf = vector(x === 309 || x === 586 ? vector(stem).group({class: 'ls-guide__frond'}) : stem);
        leaf.path('M0 0Q59 -132 136 -118Q116 -77 62 -73Q104 -78 120 -54Q92 -24 37 -40L10 0Z', cedar);
        leaf.path('M17 -20Q-12 -107 28 -145Q55 -106 29 -55Q57 -98 91 -85Q83 -57 30 -40Z', sage);
        leaf.path('M0 0Q59 -95 121 -111M8 -3L107 -53M9 -5Q25 -48 26 -127M22 -46L78 -80', 'none', {stroke: shade, 'stroke-width': 2.5});
        leaf.path('M50 0Q93 -50 155 -26L134 -7ZM-10 -41Q-26 -107 -82 -118Q-86 -66 -10 -41Z', ink);
        for (const [cx, cy] of [[-17, -65], [-7, -76], [-19, -83]]) leaf.circle(cx, cy, 5, poppy);
    }
}
