import {ink, light, tint, vector} from './setup-guide-vector';

const blue = 'var(--color-blue)';
const cyan = 'var(--color-cyan)';
const vermilion = tint('var(--color-red)', 68, 'var(--color-orange)');
const gold = tint('var(--color-yellow)', 58, 'var(--color-orange)');
const paper = tint(gold, 16, light);
const navy = tint(blue, 25, ink);

export function drawSeaArt(svg: SVGSVGElement, medium: 'movie' | 'game'): void {
    if (medium === 'movie') sanFranciscoBay(svg);
    else lighthouseCoast(svg);
}

function sanFranciscoBay(svg: SVGSVGElement) {
    const {path, rect, circle, line, group} = vector(svg);
    const dusk = tint(vermilion, 60, navy);
    const amber = tint('var(--color-orange)', 62, 'var(--color-yellow)');
    const bay = tint(blue, 53, ink);
    rect(0, 0, 900, 330, vermilion);
    path('M0 0H900V31L555 21 202 53 0 47Z', dusk, {opacity: .24});
    circle(456, 114, 67, amber);
    path('M0 90L151 80 242 86 107 90ZM204 61L362 57 411 61ZM489 88L680 74 758 80Z', vermilion);
    path('M0 131L268 121 576 125 381 128 900 104V217H0Z', amber, {opacity: .38});
    path('M0 125L109 103 175 131 225 126 290 158 352 146 434 187 525 166 584 137 653 152 773 104 900 92V220H0Z', dusk);
    path('M0 111L46 123 81 117 157 166 254 180 319 207H0ZM900 122L829 138 784 163 698 186 553 211H900Z', navy);

    const fog = vector(group({class: 'ls-sea-fog', opacity: .47}));
    fog.path('M-30 111Q12 98 85 105Q135 94 196 109Q232 107 278 116H-30ZM544 108Q591 98 645 101Q677 87 737 93Q790 79 862 97L941 100V106Z', paper);
    fog.path('M100 124L167 118 323 122 376 126ZM682 116L773 112 855 116Z', paper);

    // The far shore, with narrow shafts of sunset between the towers.
    path('M512 208V191H544V179H561V185H573V157H590V169H604V147H611V133H615V127H624V133H627V147H632V182H641V134H662V161H679V149H702V189H718V165H732V208Z', navy);
    path('M573 157H578V181H573ZM611 133H615V175H611ZM641 134H646V168H641Z', vermilion);
    let lights = '';
    for (let i = 0; i < 94; i++) {
        const x = 543 + (i * 37) % 306;
        lights += `M${x} ${194 + (i * 17) % 11}h3v2h-3Z`;
    }
    for (const x of [581, 621, 650, 656, 688]) {
        for (let y = 164; y < 190; y += 7) lights += `M${x} ${y}h3v3h-3Z`;
    }
    path(lights, gold);

    // Two offset cables share the same parabolic span as the suspension rods.
    for (const offset of [0, 26]) {
        const start = 307 + offset;
        const drop = offset ? 10 : 0;
        let cables = `M${start - 460} ${17 + drop}q230 182 460 0 230 182 460 0 230 182 460 0`;
        for (let i = -15; i <= 29; i++) {
            const u = ((i + 20) % 20) / 20;
            cables += `M${start + i * 23} ${17 + drop + 364 * u * (1 - u)}V${132 + (start + i * 23) * 11 / 900 + drop * .7}`;
        }
        path(cables, 'none', {stroke: navy, 'stroke-width': offset ? 1.6 : 2.2});
    }
    path('M0 131L900 142V154L0 140Z', navy);
    line(0, 135, 900, 146, dusk, 2);
    for (const x of [307, 767]) {
        path(`M${x - 6} 8h12l3 205h-19Zm27 11h10l5 194h-17Z`, ink);
        for (const y of [30, 63, 98, 130, 161]) {
            path(`M${x} ${y}l26 6v8l-26 -6Z`, ink);
        }
        rect(x - 11, 187, 49, 27, ink);
        rect(x + 4, 12, 2, 165, dusk);
        circle(x, 8, 2.4, gold);
    }
    path('M353 78q8 -2 15 3q3 -8 15 -9q-11 5 -14 13ZM528 66q8 -3 13 2q4 -7 14 -7q-9 3 -13 11Z', ink);

    rect(0, 208, 900, 122, navy);
    path('M0 212L358 208 813 216 658 219 900 227 218 232 380 226ZM0 258L280 242 155 255 328 252 0 275ZM900 244L611 259 744 262 526 287 900 271Z', bay);
    path('M301 212L458 208 600 214 477 218 574 226 348 234 438 240 297 245 461 250 400 255 507 259 365 271 458 269 403 282 493 274 475 268 540 265 472 253 590 244 503 237 611 230Z', vermilion);
    path('M0 295L343 269 225 289 420 280 261 315 596 274 547 296 900 278V330H0Z', ink);
    const reflection = vector(group({class: 'ls-sea-reflection'}));
    reflection.path('M277 249L361 246 339 250ZM458 247L515 243 505 247ZM359 289L416 285 396 290ZM457 301L558 287 510 299Z', gold);
    reflection.path('M158 224L272 220 207 224ZM548 254L645 247 609 253ZM651 233L750 231 723 235ZM266 270L351 263 325 268Z', paper);
    ferry(group({class: 'ls-sea-ferry'}), bay);
}

function ferry(parent: SVGGElement, bay: string) {
    const {path, rect, circle, line} = vector(parent);
    path('M215 233L380 226 356 232 544 224 581 230 484 236 532 239 368 243 415 237 278 242 334 235Z', paper);

    // Upper wheelhouse, signal pennant, funnel and two illuminated decks.
    line(460, 149, 460, 184, ink, 3);
    path('M459 150L436 155 459 158Z', paper);
    path('M403 190L395 165H417L424 190Z', vermilion);
    path('M395 165H417L419 172H397Z', ink);
    path('M379 206V186H439V170H485L493 186H512L520 206Z', paper);
    path('M435 168H489V173H435ZM448 177H461V184H448ZM465 177H483L486 184H465Z', navy);
    rect(373, 186, 145, 4, navy);
    rect(367, 201, 158, 11, paper);
    for (let i = 0; i < 12; i++) {
        rect(385 + i * 10.5, 193, 7, 7, ink);
        rect(386 + i * 10.5, 194, 5, 5, i % 4 === 1 ? bay : gold);
    }
    path('M358 207L483 209 547 199 525 227 374 227Z', ink);
    path('M368 220L532 218 525 227H374Z', vermilion);
    for (let x = 385; x <= 510; x += 15) circle(x, 214, 2, paper);
    path('M513 231L544 218 541 223 570 220 544 229 600 232Z', light);
    path('M170 243L239 237 216 242ZM251 230L326 226 311 230ZM313 247L375 243 345 247Z', light);
}

function lighthouseCoast(svg: SVGSVGElement) {
    const {rect, path, group} = vector(svg);
    const sky = tint(cyan, 70, light);
    const foam = tint(cyan, 20, light);
    const sea = tint(cyan, 63, blue);
    const rock = tint(cyan, 34, ink);
    const moss = tint('var(--color-green)', 72, cyan);
    svg.setAttribute('shape-rendering', 'crispEdges');
    rect(0, 0, 900, 330, sky);
    rect(0, 140, 900, 58, foam, {opacity: .32});
    // A stepped disc, broken at the horizon by a bank of clouds.
    path('M390 70H420V75H430V80H440V90H445V100H450V130H445V140H440V150H430V155H420V160H390V155H380V150H370V140H365V130H360V100H365V90H370V80H380V75H390Z', gold);
    path('M0 90H55V75H70V65H110V80H140V90H185V100H0ZM240 140H300V130H330V120H365V130H380V140H415V145H240ZM570 110H625V95H660V85H705V95H735V110H810V120H570ZM755 60H825V50H850V40H900V70H755Z', paper);
    path('M0 160H65V145H110V155H150V175H210V165H270V180H305V190H0ZM555 175H635V155H680V145H715V165H755V150H845V130H900V195H555Z', rock, {opacity: .35});
    path('M310 80h10v5h5v-5h10v5h-5v5h-15v-5h-5ZM345 60h5v5h5v-5h5v5h-5v5h-5v-5h-5ZM565 135h10v5h5v-5h10v5h-5v5h-15v-5h-5Z', navy);
    rect(0, 190, 900, 140, sea);
    rect(0, 245, 900, 85, tint(blue, 73, cyan));
    let glints = '';
    for (let i = 0; i < 54; i++) {
        glints += `M${(i * 145) % 900} ${195 + (i * 35) % 130}h${10 + (i % 5) * 5}v5h-${10 + (i % 5) * 5}Z`;
    }
    path(glints, foam, {opacity: .6});
    path('M350 190H455V195H390V200H435V205H370V210H315V215H395V220H365V225H425V230H380V235H335V230H350V225H315V220H285V210H345V205H360V200H350ZM320 250H375V255H320ZM290 265H340V270H290ZM250 285H320V290H250Z', paper);
    // Three wave crests catch the light in sequence, on a five-unit grid.
    for (const [x, y] of [[240, 235], [375, 260], [320, 200]]) {
        path(`M${x} ${y}h10v-10h5v10h10v5h-10v10h-5v-10h-10Z`, light, {class: 'ls-sea-spark'});
    }
    path('M0 125H75V140H115V155H135V185H165V205H200V235H0ZM900 105H810V135H780V165H740V185H720V210H900Z', rock);
    path('M0 115H75V130H115V145H135V160H100V150H60V140H0ZM900 95H810V125H780V150H805V140H830V125H900Z', moss);
    path('M0 195H70V210H100V225H130V245H0ZM900 145H850V165H820V195H790V215H900Z', navy);

    // Pines and a hillside path frame the keeper's cottage.
    for (const [x, y] of [[90, 135], [585, 210], [620, 220], [825, 135]]) {
        path(`M${x} ${y}v-15h-15v-10h5v-10h5v-10h5v-10h5v10h5v10h5v10h5v10h-15v15Z`, rock);
    }
    // Beacon and stepped masonry. The light spreads into the wide crop.
    const beacon = vector(group({class: 'ls-sea-beacon'}));
    beacon.path('M480 100L180 45V110L480 110Z', paper, {opacity: .69});
    beacon.path('M480 100L780 55V100L480 110Z', paper, {opacity: .25});
    beacon.path('M480 105L180 60V70Z', light, {opacity: .66});
    rect(480, 55, 5, 30, ink);
    path('M480 55H455V60H445V70H460V65H480Z', vermilion);
    rect(460, 90, 45, 30, navy);
    rect(465, 95, 35, 20, gold);
    rect(475, 95, 15, 20, light);
    path('M455 85H465V80H475V75H490V80H500V85H510V95H455Z', vermilion);
    path('M460 120H505V155H510V185H515V215H450V185H455V155H460Z', paper);
    rect(460, 140, 45, 15, vermilion);
    rect(455, 175, 55, 15, vermilion);
    path('M490 120H505V155H510V185H515V215H495V175H490Z', navy, {opacity: .22});
    path('M450 115H515V125H450ZM470 160H480V170H470ZM470 195H485V215H470Z', navy);
    path('M520 185H565V210H520Z', paper);
    path('M515 180H525V175H535V170H550V175H560V180H570V190H515Z', vermilion);
    rect(540, 195, 10, 15, navy);
    path('M390 270H415V245H435V220H450V210H575V200H600V215H655V235H700V255H760V245H900V330H390Z', navy);
    path('M390 270H415V245H435V220H450V210H495V235H475V265H445V290H390ZM525 240H550V270H535V290H515V305H490V275H505V255H525ZM620 235H660V255H645V280H630V300H610V260H620Z', rock);
    path('M415 245H435V220H450V210H575V200H600V215H655V235H600V225H535V235H475V230H450V245H435V255H415Z', moss);
    path('M540 210H550V215H575V220H555V225H535V220H545V215H540Z', paper);
    path('M435 220H450V210H545V215H465V220H455V225H435ZM575 200H600V205H575Z', gold);
    path('M0 280H75V270H120V285H155V300H205V320H240V330H0ZM345 315H365V305H390V290H420V310H445V330H345ZM670 300H725V285H750V275H790V260H830V235H900V330H670Z', ink);
    path('M340 275H380V265H400V275H415V280H355V285H340ZM225 305H290V310H225ZM560 275H570V265H575V275H585V280H575V290H570V280H560Z', foam);
}
