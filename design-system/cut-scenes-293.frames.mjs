// Turn 293 · the Cut by scene: the frames. Every screen is the app's own, taken by
// cut-scenes-293.capture.mjs (the Cut with the whole film laid out; the Cut with the creek alone on its
// timeline, which is what a scene opens to; the Cut with nothing laid out; the creek's own page), and
// patched here only where the turn changes it: a scene picker in the Cut's title, a scene strip over the
// picture track, the scene's neighbours and its own panel when a scene is open, and Open in Cut on a
// scene's page. The sample is the night of Na Love or Juju's second chapter, seven scenes.
import { screens } from './cut-scenes-293.app.mjs';

export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
function swap(html, from, to, what) {
  const hit = typeof from === 'string' ? html.includes(from) : from.test(html);
  if (!hit) throw new Error(`the captured page has no ${what}; run cut-scenes-293.capture.mjs again and look at what changed`);
  if (typeof from === 'string' && html.indexOf(from) !== html.lastIndexOf(from)) throw new Error(`the captured page has more than one ${what}`);
  return html.replace(from, typeof to === 'function' ? to : () => to);
}

// The client's own glyphs (icons.tsx), as the captured markup carries them.
const svg = (paths, px, stroke = '1.75') => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const CHEVRON = svg('<path d="m6 9 6 6 6-6"></path>', 12);
const PLAY = svg('<polygon points="6 3 20 12 6 21 6 3"></polygon>', 12);
const FILM = svg('<rect width="18" height="18" x="3" y="3" rx="2"></rect><path d="M7 3v18"></path><path d="M3 7.5h4"></path><path d="M3 12h18"></path><path d="M3 16.5h4"></path><path d="M17 3v18"></path><path d="M17 7.5h4"></path><path d="M17 16.5h4"></path>', 12);
const TICK = svg('<path d="M20 6 9 17l-5-5"></path>', 12, '2.25');

// ---------- The sample: the seven scenes, as the capture laid them out ----------
const SCENES = [
  { n: 1, title: 'The Oniru junction', still: 'junction', shots: [4.4, 11.3] },
  { n: 2, title: 'The Falomo suya stand', still: 'suya', shots: [18.6] },
  { n: 3, title: 'Arrival at the creek', still: 'arrival', shots: [7.0] },
  { n: 4, title: 'The creek', still: 'creek-01', shots: [20.33, 9.5, 14.0, 19.7, 11.8, 15.0, 11.3, 10.6, 28.07, 15.5, 20.03] },
  { n: 5, title: 'The bridge', still: 'bridge', shots: [15.1] },
  { n: 6, title: 'The drop', still: 'drop', shots: [16.0] },
  { n: 7, title: 'Home', still: 'home', shots: [20.4] },
];
const CREEK_TITLES = ['This is better', 'Too much?', 'The burnt ones', 'Do you cook?', 'Proper ofada?', 'Your mother taught a boy', 'So you really cook', 'As the club?', 'Is Ade your whole name?', 'He died when I was seventeen', 'Wait'];
const length = scene => scene.shots.reduce((sum, sec) => sum + sec, 0);
const clock = sec => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
const FILM_SEC = SCENES.reduce((sum, scene) => sum + length(scene), 0);
const CREEK = SCENES[3];
const CREEK_AT = SCENES.slice(0, 3).reduce((sum, scene) => sum + length(scene), 0);
const SHOTS = SCENES.reduce((sum, scene) => sum + scene.shots.length, 0);
// The figures the turn states, counted rather than typed twice.
if (clock(FILM_SEC) !== '4:29' || clock(length(CREEK)) !== '2:56' || clock(CREEK_AT) !== '0:41' || SHOTS !== 18) throw new Error('the sample is a 4:29 film of 18 shots, the creek 2:56 from 0:41');
const still = name => `assets/cut-scenes-293-${name}.jpg`;

// ---------- The Cut's title: a scene picker ----------
const TITLE = /<div class="fy-cuthead__title"><h1>The cut<\/h1><span class="fy-cuthead__meta">[^<]*<\/span><\/div>/;
// The title is the picker. The head's presses leave it about 150 px once Import media keeps only its
// icon, as the Library's own upload press does: the scene's name goes in the title, the way back to the
// whole film in the line under it.
const filmTitle = (open = false) => `<div class="fy-cuthead__title cs293-title"><button type="button" class="cs293-pick" aria-haspopup="menu" aria-expanded="${open}"><h1>The cut</h1>${CHEVRON}</button><span class="fy-cuthead__meta">Whole film · ${clock(FILM_SEC)} · ${SCENES.length} scenes</span></div>`;
const sceneTitle = (scene, meta) => `<div class="fy-cuthead__title cs293-title"><button type="button" class="cs293-pick" aria-haspopup="menu" aria-expanded="false"><h1>${scene.n} · ${esc(scene.title)}</h1>${CHEVRON}</button><span class="fy-cuthead__meta"><button type="button" class="cs293-up">The cut</button> · ${meta}</span></div>`;
const IMPORT = /<button type="button" class="fy-tlbtn fy-tlbtn--text fy-cut-import">(<svg[\s\S]*?<\/svg>)Import media<\/button>/;
const iconImport = html => swap(html, IMPORT, (whole, icon) => `<button type="button" class="fy-tlbtn fy-cut-import cs293-import" aria-label="Import media" title="Import media">${icon}</button>`, 'Import media');

// The picker, open: the whole film, then each scene with its picture, its length and its shots.
const MENU = `<div class="cs293-menu" role="menu" aria-label="Scenes" style="left:404px;top:92px">`
  + `<button type="button" role="menuitem" class="cs293-menu__row cs293-menu__row--film"><span class="cs293-menu__mark">${TICK}</span><span class="cs293-menu__name">Whole film</span><span class="cs293-menu__meta fy-mono">${clock(FILM_SEC)} · ${SHOTS} shots</span></button>`
  + `<div class="cs293-menu__rule"></div>`
  + SCENES.map(scene => `<button type="button" role="menuitem" class="cs293-menu__row${scene.n === 4 ? ' cs293-menu__row--hover' : ''}"><img alt="" src="${still(scene.still)}"><span class="cs293-menu__name"><b>${scene.n}</b>${esc(scene.title)}</span><span class="cs293-menu__meta fy-mono">${clock(length(scene))} · ${scene.shots.length} shot${scene.shots.length === 1 ? '' : 's'}</span></button>`).join('')
  + `</div>`;

// ---------- The scene strip: the bands, each a scene with its picture, its name and length ----------
const BAND = /<div class="fy-scenes__band" style="([^"]*)"><span>SC (\d)<\/span><\/div>/g;
const strip = (html, on = 0) => html.replace('<div class="fy-scenes fy-scenes--framed">', '<div class="fy-scenes fy-scenes--framed cs293-strip">')
  .replace(BAND, (whole, style, n) => {
    const scene = SCENES[Number(n) - 1];
    return `<button type="button" class="fy-scenes__band cs293-band${scene.n === on ? ' cs293-band--on' : ''}" style="${style}" title="${scene.n} · ${esc(scene.title)}"><img alt="" src="${still(scene.still)}"><span class="cs293-band__name"><b>${scene.n}</b>${esc(scene.title)}</span><span class="cs293-band__len fy-mono">${clock(length(scene))}</span></button>`;
  });

// ---------- A scene open in the Cut: its neighbours at the ends, its own panel ----------
const CAPS = /<div class="fy-scenes fy-scenes--framed"><div class="fy-scenes__band"[^>]*><span>SC 4<\/span><\/div><\/div>/;
const caps = `<div class="fy-scenes fy-scenes--framed cs293-caps"><button type="button" class="cs293-cap cs293-cap--in"><img alt="" src="${still('arrival')}">‹ 3 · Arrival at the creek</button><span class="cs293-caps__here">4 · The creek</span><button type="button" class="cs293-cap cs293-cap--out">5 · The bridge ›<img alt="" src="${still('bridge')}"></button></div>`;
const row = (label, value, dot) => `<div class="fy-cutinspect__row"><span>${esc(label)}</span><strong>${dot ? `<span class="fy-dot fy-dot--${dot}"></span>` : ''}${esc(value)}</strong></div>`;
const scenePanel = (rows, actions) => `<div class="fy-cutinspect__eyebrow">SCENE 4</div><h2>The creek</h2><div class="fy-cutinspect__rows cs293-scene">${rows}</div><div class="cs293-scene-actions">${actions}</div><div class="fy-cutinspect__eyebrow cs293-film-eyebrow">THE FILM</div>`;
const PANEL = scenePanel(row('Length', `${clock(length(CREEK))} · from ${clock(CREEK_AT)}`) + row('Shots', '11 of 11 placed', 'ok') + row('Set-ups', '6 · none twice in a row', 'ok')
  + row('In', 'cut from 3 · Arrival') + row('Out', 'dissolve to 5 · The bridge') + row('Room', 'The creek at night'),
  '<button type="button" class="ui-btn ui-btn--secondary ui-btn--sm">Open scene page</button><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm">Lay out again</button>');
// Not laid out: what the scene will be, and where it will go.
const PANEL_PLANNED = scenePanel(row('Length', `${clock(length(CREEK))} planned`) + row('Shots', '0 of 11 placed', 'warn') + row('Set-ups', '6 · none twice in a row', 'ok')
  + row('Goes', 'between 3 and 5') + row('Room', 'The creek at night'),
  '<button type="button" class="ui-btn ui-btn--secondary ui-btn--sm">Open scene page</button>');
const panel = (html, content = PANEL) => swap(html, '<div class="fy-cutinspect__eyebrow">CUT</div><h2>Na Love or Juju: The Film</h2>', content, 'inspector heading');
const watchScene = html => swap(html, `${PLAY}Watch from top</button>`, `${PLAY}Watch scene</button>`, 'Watch from top');
const sceneFoot = (html, note = '') => swap(swap(html, /<span class="fy-mono">\d+ of 18 shots placed · 0 gaps<\/span>/, `<span class="fy-mono">11 of 11 shots placed · 0 gaps</span>${note}`, 'shots placed'),
  /<span class="fy-driftchip" role="status">.*?<\/span>(?=<\/div><\/section>)/, '', 'story shots not in the cut');

// ---------- The frames ----------
const S = screens;
const wrap = (scope, html, cls = '') => `<div class="app293 cs293${cls ? ' ' + cls : ''}">${html}</div>`;

// 293a · the whole film, every scene a band with its picture
const filmHtml = strip(swap(S.film.html, TITLE, filmTitle(), 'Cut title'));
// 293b · the picker open on the creek
const pickHtml = strip(swap(S.film.html, TITLE, filmTitle(true), 'Cut title'), 4) + MENU;
// 293c · the creek open in the Cut
const sceneHtml = sceneFoot(panel(watchScene(swap(swap(S.scene.html, TITLE, sceneTitle(CREEK, `${clock(length(CREEK))} · 11 shots · from ${clock(CREEK_AT)}`), 'Cut title'), CAPS, caps, 'scene band'))));
// 293d · a trim inside the scene, and what it does to the film
const trimmed = sceneFoot(panel(watchScene(swap(swap(swap(S.scene.html, TITLE, sceneTitle(CREEK, `2:55 · 11 shots · from ${clock(CREEK_AT)}`), 'Cut title'), CAPS, caps, 'scene band'),
  /class="fy-cutseg fy-pictclip fy-cutseg--pick" data-in-sec="0" data-clip="cl_sh-13" aria-pressed="false"/, 'class="fy-cutseg fy-pictclip fy-cutseg--pick cs293-sel" data-in-sec="0" data-clip="cl_sh-13" aria-pressed="true"', 'Is Ade your whole name? clip'))),
  '<span class="cs293-ripple fy-mono">Scenes 5–7 move up 1.4 s · film 4:27</span>');
const trimHtml = swap(trimmed, /(<span class="fy-cutseg__tag">Is Ade your whole name\?<\/span>)/, (tag) => `${tag}<span class="cs293-trimtag fy-mono">−1.4 s</span>`, 'Is Ade your whole name? tag');
// 293e · a scene set up but not laid out: its shots wait as ghosts, one press lays them out
let at = 0;
const ghosts = CREEK.shots.map((sec, i) => { const box = `<span class="cs293-ghost" style="left:${(at / length(CREEK) * 100).toFixed(4)}%;width:${(sec / length(CREEK) * 100).toFixed(4)}%"><img alt="" src="${still('creek-' + String(i + 1).padStart(2, '0'))}"><span class="cs293-ghost__tag">${esc(CREEK_TITLES[i])}</span></span>`; at += sec; return box; }).join('');
let emptyHtml = swap(S.empty.html, TITLE, sceneTitle(CREEK, `${clock(length(CREEK))} planned · not laid out`), 'Cut title');
emptyHtml = swap(emptyHtml, /<strong[^>]*>This cut starts empty\.<\/strong><span class="fy-cutnotice__hint">Add to the Library and place, or ask Arke\.<\/span><span class="fy-h1row__push"><\/span><button type="button">Add to the library<\/button>/,
  '<strong>The creek is not on the timeline yet.</strong><span class="fy-cutnotice__hint">11 shots, a take accepted for each.</span><span class="fy-h1row__push"></span><button type="button" class="ui-btn ui-btn--primary ui-btn--sm cs293-layout">Lay out 11 shots</button>', 'empty notice');
emptyHtml = swap(emptyHtml, '<span class="fy-track__empty">drop a picture here, or add from the Library</span>', ghosts, 'empty picture lane');
emptyHtml = swap(emptyHtml, '<span class="fy-mono">0 of 18 shots placed · 0 gaps</span>', '<span class="fy-mono">0 of 11 shots placed</span>', 'shots placed');
emptyHtml = panel(swap(emptyHtml, /<span class="fy-driftchip" role="status">.*?<\/span>(?=<\/div><\/section>)/, '', 'story shots not in the cut'), PANEL_PLANNED);
// 293f · the creek's own page: Open in Cut beside Review scene
const pageHtml = swap(S.page.html, '<div class="fy-sw__actions"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm">Review scene</button>',
  `<div class="fy-sw__actions"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm cs293-open">${FILM}Open in Cut</button><button type="button" class="ui-btn ui-btn--outline ui-btn--sm">Review scene</button>`, 'scene actions');

export const FRAMES = [
  ['a', 'The whole film, each scene a band', 1360, 850, wrap('', iconImport(filmHtml), 'cs293-a')],
  ['b', 'Choosing a scene', 1360, 850, wrap('', iconImport(pickHtml), 'cs293-b')],
  ['c', 'The creek, open in the Cut', 1360, 850, wrap('', iconImport(sceneHtml), 'cs293-c')],
  ['d', 'A trim inside the scene', 1360, 850, wrap('', iconImport(trimHtml), 'cs293-d')],
  ['e', 'A scene not yet laid out', 1360, 850, wrap('', iconImport(emptyHtml), 'cs293-e')],
  ['f', 'From the scene’s page', 1360, 850, wrap('', pageHtml, 'cs293-f')],
];
