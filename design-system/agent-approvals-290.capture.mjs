// Turn 290 · World Chat on a paired agent's own thread, and the cards an agent's thread holds,
// taken from the app itself as turn 289 took Settings. The real App, its real stylesheets and the
// client's test fixture run in an owned headless Chrome; no author world and no installed app is
// opened. Two takes: `thread`, the App on the agent's thread at the desk, holding one pending card
// (the screen 290d to 290f draw the setup card into), and `cards`, ConversationPermissionCard alone
// in a page 420 wide (an authored change, a generation with its price), so the approval window's
// cards are the markup and the rules the client really gives a card at the window's width.
//   node design-system/agent-approvals-290.capture.mjs [--look]
// --look writes the PNGs and an outline only (to .dev/agent-approvals-290/). Without it, it also writes
// agent-approvals-290.app.mjs (the markup) and agent-approvals-290.app.css (the client's rules that match
// it, scoped to .app290, with each @media settled for the desk).
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openChrome, until } from '../scripts/lib/chrome.mjs';
import { clientStyles, urlAssets } from '../scripts/lib/client-page.mjs';

const here = fileURLToPath(new URL('./', import.meta.url));
const root = resolve(here, '..');
const out = join(root, '.dev/agent-approvals-290');
await mkdir(out, { recursive: true });
const look = process.argv.includes('--look');
// The rail's foot is the app's version; the fixture's is a test string, so the release's is put in.
const VERSION = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

// As 288: in a worktree @arke-studio/* would resolve to the main checkout's packages.
const workspace = { name: 'this-tree', setup(b) {
  b.onResolve({ filter: /^@arke-studio\/[a-z-]+$/ }, args => {
    const entry = join(root, 'packages', args.path.slice('@arke-studio/'.length), 'src/index.ts');
    return existsSync(entry) && !args.path.endsWith('/engine') ? { path: entry } : null;
  });
} };
const absent = new Set();
const missing = { name: 'missing-packages', setup(b) {
  const need = createRequire(join(root, 'packages/client/src/main.tsx'));
  b.onResolve({ filter: /^(pdfjs-dist|@fontsource\/)/ }, args => {
    try { need.resolve(args.path.replace(/\?url$/, '')); return null; } catch { absent.add(args.path.split('/').slice(0, args.path.startsWith('@') ? 2 : 1).join('/')); }
    return { path: args.path, namespace: args.path.endsWith('.css') ? 'missing-css' : 'missing-js' };
  });
  b.onLoad({ filter: /.*/, namespace: 'missing-css' }, () => ({ contents: '', loader: 'css' }));
  b.onLoad({ filter: /.*/, namespace: 'missing-js' }, () => ({ contents: 'export const getDocument = () => { throw new Error("pdfjs-dist is not installed"); }; export const GlobalWorkerOptions = {}; export class TextLayer {} export default "";', loader: 'js' }));
} };

await build({
  stdin: { resolveDir: join(root, 'packages/client/src'), loader: 'tsx', contents: `
import React from 'react'; import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom'; import { MemoryRouter } from 'react-router';
import { App } from './App'; import { ConversationPermissionCard } from './components/conversation'; import { __setStateForTest, __setBridgeForTest, __connectionStatusForTest } from './lib/store';
import { chatArtifactsFixture } from '../test/chat-artifacts-fixture';
${await clientStyles()}
const AT = '2026-11-30T14:02:00Z';
// The paired client and its thread (contracts' AgentThreadOrigin): the row carries it, so the
// history shows Your agent, the head shows it, and the composer is locked.
const AGENT = { clientId: '00000000-0000-4000-8000-0000000000a1', name: 'Claude Code', kind: 'claude-code' };
const THREAD = 'cv_01J8F3K2QW9VZX4N7M0RTYB6A0';
// One card, in the shape the coordinator projects it (contracts' ConversationActionCard).
const card = (n, worldId, actionKind, authorityKind, shown, more = {}) => ({ actionId: 'act_01J8F3K2QW9VZX4N7M0RTYB6A' + n, conversationId: THREAD, turnId: 'turn_01J8F3K2QW9VZX4N7M0RTYB6A' + n,
  worldId, productionId: 'saltlight', actorId: 'local-user', scope: 'production', actionKind, authorityKind, cardFamily: shown.body.family, targets: [], payloadDigest: 'a'.repeat(64),
  baseObservations: [], dependencies: [], createdAt: AT, authority: { kind: authorityKind, id: 'prepared-' + n }, authorityRevision: 2, previewDigest: 'b'.repeat(64),
  shown: { affectedTargets: [], ripples: [], ...shown }, status: 'pending', preparedAt: AT, availableDecisions: ['approve', 'deny'], ...more });
// The scene edit's card as world-chat/actions.ts projects it (sceneProjection), on the fixture's scene 4.
const rename = worldId => card(1, worldId, 'world-chat-scene-edit', 'scene-store', { title: 'Rename the scene', consequence: 'Changes the scene title and versions the scene.', permissionReason: 'authored-change',
  body: { family: 'authored-diff', fields: [{ label: 'Title', before: 'The verse rises', after: 'The verse rises early' }], conflicts: [], openChoices: [] } });
// A production generation card as actions.ts titles it, on the fixture's one video model, with its quote.
const generate = worldId => card(2, worldId, 'world-chat-production-take-generation', 'job-queue', { title: 'Generate production takes',
  consequence: 'Dispatches the quoted image or video jobs and files immutable candidates on the named shots.', ripples: ['Results await a separate take-review decision; selections remain unchanged.'], permissionReason: 'spend-and-compute',
  body: { family: 'generation', medium: 'video', purpose: 'Production generation', prompt: '1. Maren at the rail, listening. Slow push-in.\\n\\n2. The lamps answer. Static wide.\\n\\n3. The water takes the verse. Low angle.\\n\\n4. The Vigil holds. Static wide.',
    references: [], provider: 'fal', model: 'seedance-2.0', quantity: 4, dimensions: '16:9 · 1080p', output: 'Candidates on shots 12 to 15', cost: '$1.84', estimatedMicroUsd: 1840000 } });
// What stands where the setup card will be drawn, and never reaches the master: a card of the
// setting family, which no group approval covers, so the thread's group head is the one a setup
// card would have (no Approve all). Its kind and words are placeholders, not the app's.
const held = worldId => card(4, worldId, 'world-chat-setting', 'settings', { title: 'Setup', consequence: 'Setup', permissionReason: 'settings-change',
  body: { family: 'setting', setting: 'Setup', current: null, proposed: 'Setup', consequences: [] } });
const TAKES = { thread: [held] };
const fixture = () => { const state = chatArtifactsFixture(); state.app.version = ${JSON.stringify(VERSION)}; return state; };
const bridgeIn = () => { const bridge = { platform: 'test', appVersion: ${JSON.stringify(VERSION)}, connect() {}, subscribe() { return () => {}; }, send() {}, coordinatorHttpBase: () => location.origin };
  window.arke = bridge; __setBridgeForTest(bridge); };
// The approval window's cards: ConversationPermissionCard alone, as the window will hold it, in a
// page as wide as the window, so the client's own narrow rules are the ones that reach it.
window.mountCards = async (dark = false) => {
  renderer?.unmount(); document.documentElement.classList.toggle('dark', dark); bridgeIn();
  const state = fixture(), worldId = state.world.meta.worldId;
  __setStateForTest(state); __connectionStatusForTest('open');
  renderer = createRoot(document.getElementById('root'));
  flushSync(() => renderer.render(<MemoryRouter><div data-cards290="">{[rename, generate].map(make => make(worldId)).map(action =>
    <ConversationPermissionCard key={action.actionId} action={action} conversationSeq={12} />)}</div></MemoryRouter>)); await window.settle();
};
let renderer;
window.settle = async () => { await new Promise(r => setTimeout(r, 600)); await document.fonts.ready;
  for (const a of document.getAnimations()) { if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish(); else { a.pause(); a.currentTime = 0; } } };
window.mountAt = async (take, dark = false) => {
  renderer?.unmount(); document.documentElement.classList.toggle('dark', dark); bridgeIn();
  const state = fixture();
  const world = state.world, worldId = world.meta.worldId;
  world.conversations = [{ id: THREAD, title: AGENT.name, status: 'open', updatedAt: AT, pointCount: 0, openProposalCount: 0, notCarried: [], agent: AGENT }, ...world.conversations];
  state.worldChat = { conversationId: THREAD, status: 'open', initiative: 'collaborate', seq: 12, hasMore: false, attachments: [], runStatus: null, runStartedAt: null, retrievalUnavailable: false,
    messages: [], points: [], agent: AGENT, actions: TAKES[take].map(make => make(worldId)) };
  __setStateForTest(state); __connectionStatusForTest('open');
  renderer = createRoot(document.getElementById('root'));
  flushSync(() => renderer.render(<MemoryRouter initialEntries={['/w/' + worldId + '/chat/' + THREAD]}><App /></MemoryRouter>)); await window.settle();
};
` },
  bundle: true, platform: 'browser', format: 'esm', define: { 'import.meta.env': '{}' }, external: ['/*.webp', '/*.png'], loader: { '.woff': 'file', '.woff2': 'file' },
  outfile: join(out, 'view.js'), plugins: [missing, urlAssets, workspace], logLevel: 'error',
});
if (absent.size) console.log(`Not installed, built as empty modules: ${[...absent].join(', ')}`);
await writeFile(join(out, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="view.css"></head><body><div id="root"></div><script type="module" src="view.js"></script></body></html>');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const server = createServer(async (request, response) => {
  try {
    const file = resolve(out, decodeURIComponent(new URL(request.url, 'http://localhost').pathname).slice(1) || 'index.html');
    const inside = relative(out, file);
    if (inside.startsWith('..') || isAbsolute(inside)) throw new Error('outside');
    response.setHeader('Content-Type', TYPES[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream');
    response.end(await readFile(file));
  } catch { response.writeHead(404).end(); }
});
await new Promise(ready => server.listen(0, '127.0.0.1', ready));
const origin = `http://127.0.0.1:${server.address().port}`;

// 289's reader of the page's markup and rules, unchanged: every child of the body beside #root is
// taken too, so a layer portalled there comes with the page.
const SNAP = String.raw`
window.cssTree = async () => {
  if (window.cssTreeMade) return window.cssTreeMade;
  let id = 0; const odd = [];
  const parse = (text, i, depth) => {
    const rules = [];
    for (;;) {
      for (;;) { while (i < text.length && /\s/.test(text[i])) i++; if (text.startsWith('/*', i)) { i = text.indexOf('*/', i) + 2; continue; } break; }
      if (i >= text.length) return [rules, i];
      if (text[i] === '}') return [rules, i + 1];
      let j = i, round = 0;
      for (; j < text.length; j++) { const c = text[j]; if (c === '"' || c === "'") { j = text.indexOf(c, j + 1); continue; } if (c === '(' || c === '[') round++; else if (c === ')' || c === ']') round--; else if ((c === '{' || c === ';') && round === 0) break; }
      const prelude = text.slice(i, j).trim();
      if (text[j] === ';') { i = j + 1; continue; }
      const at = /^@([a-z-]+)/.exec(prelude)?.[1];
      if (at === 'media' || at === 'supports' || at === 'container' || at === 'layer' || at === 'scope') {
        const [children, end] = parse(text, j + 1, depth + 1);
        rules.push({ at, condition: prelude.slice(at.length + 1).trim(), children }); i = end; continue;
      }
      let k = j + 1, curly = 1, nested = false;
      for (; k < text.length && curly > 0; k++) { const c = text[k]; if (c === '"' || c === "'") { k = text.indexOf(c, k + 1); continue; } if (text.startsWith('/*', k)) { k = text.indexOf('*/', k) + 1; continue; } if (c === '{') { curly++; nested = true; } else if (c === '}') curly--; }
      if (!at) { if (nested) odd.push('nested: ' + prelude.slice(0, 80)); rules.push({ id: id++, selector: prelude, body: text.slice(j + 1, k - 1).trim() }); }
      i = k;
    }
  };
  const tree = [];
  for (const sheet of document.styleSheets) { if (!sheet.href) continue; tree.push(...parse(await (await fetch(sheet.href)).text(), 0, 0)[0]); }
  return (window.cssTreeMade = { tree, odd });
};
const DYNAMIC = /:(hover|active|focus|focus-visible|focus-within|target|visited)\b/;
const splitList = text => { const parts = []; let depth = 0, from = 0; for (let i = 0; i < text.length; i++) { const c = text[i]; if (c === '(' || c === '[') depth++; else if (c === ')' || c === ']') depth--; else if (c === ',' && depth === 0) { parts.push(text.slice(from, i).trim()); from = i + 1; } } parts.push(text.slice(from).trim()); return parts; };
const holds = rule => rule.at === 'media' ? matchMedia(rule.condition).matches : rule.at === 'supports' ? CSS.supports(rule.condition) : true;
window.layers = () => [...document.body.children].filter(el => el.id !== 'root' && !/^(SCRIPT|STYLE|LINK)$/.test(el.tagName) && (el.tagName !== 'DIALOG' || el.open));
window.snapRules = async () => {
  const root = document.getElementById('root'); const kept = [];
  const hits = selector => { const test = selector.replace(/::?(before|after|placeholder|selection|marker|backdrop|file-selector-button|first-line|first-letter|-webkit-[a-z-]+|-moz-[a-z-]+)(\([^)]*\))?/g, '').trim() || '*';
    try { return document.documentElement.matches(test) || document.body.matches(test) || root.matches(test) || root.querySelector(test) !== null || window.layers().some(l => l.matches(test) || l.querySelector(test) !== null); } catch { return true; } };
  const walk = rules => { for (const rule of rules) { if (rule.children) { if (holds(rule)) walk(rule.children); } else if (splitList(rule.selector).some(s => !DYNAMIC.test(s) && hits(s))) kept.push(rule.id); } };
  walk((await window.cssTree()).tree);
  return kept;
};
window.snapCss = async (keptList, scope, vw, vh) => {
  const kept = new Set(keptList); const out = []; const { tree, odd } = await window.cssTree(); const strange = [...odd];
  const S = '.' + scope;
  const scoped = selector => {
    let s = selector.replace(/:disabled\b/g, '[data-s-off]').replace(/:enabled\b/g, ':not([data-s-off])').replace(/:checked\b/g, '[data-s-on]').replace(/\[open\]/g, '[data-s-open]');
    let dark = false, weight = '';
    for (;;) {
      const m = /^(html|body|:root|#root)?((?:\.dark|\.light)?)((?:\[[^\]]*\])*)(\s*>\s*|\s+|$)/.exec(s);
      if (!m || (m[1] === undefined && m[2] === '')) break;
      if (m[2] === '.dark') dark = true;
      if (m[1] === '#root') weight += ':is(#_,*)'; else if (m[1] === ':root') weight += ':is(._,*)'; else if (m[1]) weight += ':is(q,*)';
      weight += ':is(._,*)'.repeat((m[3].match(/\[/g) ?? []).length);
      s = s.slice(m[0].length);
      if (s === '') break;
    }
    const root = (dark ? '.dark ' : '') + S + weight;
    if (s === '') return root;
    if (/^(::|:(before|after)\b)/.test(s)) return root + s;
    return root + ' ' + s;
  };
  const units = text => text.replace(/(-?\d*\.?\d+)(dvh|svh|lvh|vh)\b/g, (_, n) => (Number(n) * vh / 100) + 'px').replace(/(-?\d*\.?\d+)(dvw|svw|lvw|vw)\b/g, (_, n) => (Number(n) * vw / 100) + 'px');
  const walk = (rules, sink) => { for (const rule of rules) {
    if (rule.children) {
      if (!holds(rule)) continue;
      if (rule.at === 'container') { const inner = []; walk(rule.children, inner); if (inner.length) sink.push('@container ' + rule.condition + '{' + inner.join('') + '}'); }
      else walk(rule.children, sink);
    } else if (kept.has(rule.id) && rule.body) {
      sink.push([...new Set(splitList(rule.selector).filter(s => !DYNAMIC.test(s)).map(scoped))].join(',') + '{' + units(rule.body) + '}');
    }
  } };
  walk(tree, out);
  return { css: out.join('\n'), odd: [...new Set(strange)].slice(0, 40) };
};
window.snapDom = () => {
  const root = document.getElementById('root');
  const layers = window.layers();
  const all = selector => [root, ...layers].flatMap(source => [...(source !== root && source.matches(selector) ? [source] : []), ...source.querySelectorAll(selector)]);
  const marks = [];
  all('*').forEach(el => {
    if (el.matches(':disabled')) marks.push([el, 'data-s-off']);
    if (el.matches(':checked')) marks.push([el, 'data-s-on']);
    if (el.hasAttribute('open')) marks.push([el, 'data-s-open']);
  });
  for (const [el, name] of marks) el.setAttribute(name, '');
  all('input').forEach(el => { if (el.type !== 'checkbox' && el.type !== 'radio' && el.type !== 'file') el.setAttribute('value', el.value); });
  const selectEls = all('select');
  const selects = selectEls.map(el => el.selectedIndex);
  const selectWidths = selectEls.map(el => el.getBoundingClientRect().width);
  const clone = root.cloneNode(true);
  for (const layer of layers) {
    if (layer.tagName === 'DIALOG') { const backdrop = document.createElement('div'); const s = getComputedStyle(layer, '::backdrop');
      backdrop.className = 'app290-backdrop'; backdrop.setAttribute('style', 'position:fixed;inset:0;background-color:' + s.backgroundColor + ';background-image:' + s.backgroundImage); clone.append(backdrop); }
    clone.append(layer.cloneNode(true));
  }
  for (const [el, name] of marks) el.removeAttribute(name);
  clone.querySelectorAll('select').forEach((el, i) => { const chosen = el.options[selects[i]]; if (chosen) { [...el.options].forEach(o => { if (o !== chosen) o.remove(); }); } el.style.width = selectWidths[i].toFixed(1) + 'px'; el.style.flex = 'none'; });
  clone.querySelectorAll('script,style,link,[hidden],dialog:not([open])').forEach(el => el.remove());
  clone.querySelectorAll('*').forEach(el => { for (const name of ['id', 'for', 'href', 'aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'data-testid', 'data-discover', 'disabled', 'checked', 'open', 'tabindex', 'draggable', 'loading']) el.removeAttribute(name); });
  return { html: clone.innerHTML };
};
window.outline = () => { const lines = []; const walk = (el, depth) => { if (depth > 14) return; const r = el.getBoundingClientRect(); const cls = typeof el.className === 'string' ? el.className.split(' ').slice(0, 3).join('.') : '';
  const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue.trim()).join(' ').slice(0, 50);
  if (r.width > 0 && (cls || own)) lines.push(' '.repeat(depth) + el.tagName.toLowerCase() + (cls ? '.' + cls : '') + ' [' + Math.round(r.x) + ',' + Math.round(r.y) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ']' + (own ? ' "' + own + '"' : ''));
  for (const child of el.children) walk(child, depth + 1); }; walk(document.getElementById('root'), 0); for (const l of window.layers()) walk(l, 0); return lines.join('\n'); };
`;

// Parts of the client the turn draws with that these two takes do not show: put into the thread
// for a moment while its rules are read, so their rules come with the page's, and gone before its
// markup is taken. Each is the client's own markup: the card's parts as ConversationActionBody
// renders them for its other families (a list, a line, a fresh record's row, a notice), a
// disabled Approve, the icon button, the badge and the house link.
const KIT = `<article class="fy-actioncard" data-status="pending"><div class="fy-actioncard__head"><div><h3>a</h3></div><span class="fy-actioncard__status">a</span></div><p class="fy-actioncard__consequence">a</p><div class="fy-actioncard__body"><strong>a</strong><ul><li>a</li></ul><div class="fy-actioncard__line"><strong>a</strong><span>a</span></div><div class="fy-actioncard__record"><h4>a</h4><div class="fy-actioncard__change fy-actioncard__change--new"><strong>a</strong><span>a</span></div></div><p>a</p></div><p class="fy-actioncard__notice">a</p><div class="fy-actioncard__actions"><button type="button" class="ui-btn ui-btn--primary ui-btn--default" disabled>a</button><button type="button" class="ui-btn ui-btn--ghost ui-btn--default">a</button></div></article><button type="button" class="ui-iconbtn fy-tip" aria-label="a" data-tip="a">a</button><span class="ui-badge ui-badge--outline">a</span><button type="button" class="fy-fact__link">a</button><span class="fy-mono">a</span><button type="button" class="ui-btn ui-btn--secondary ui-btn--sm">a</button><button type="button" class="ui-btn ui-btn--outline ui-btn--default">a</button>`;
// The approval window's own chrome is new; it is drawn with these parts of the client's, read at
// the window's width beside its cards.
const KIT_WINDOW = `<button type="button" class="ui-iconbtn fy-tip" aria-label="a" data-tip="a">a</button><button type="button" class="ui-iconbtn fy-tip" aria-label="a" data-tip="a" disabled>a</button><span class="ui-badge ui-badge--outline">a</span><button type="button" class="fy-fact__link">a</button><span class="fy-mono">a</span><button type="button" class="ui-btn ui-btn--primary ui-btn--default" disabled>a</button>`;
const SCREENS = [
  // The agent's thread as it ships, one pending card on it: the screen the setup card is drawn into.
  { name: 'thread', take: 'thread', kit: ['.fy-chat__transcript', KIT] },
];
const SIZE = [1360, 850, 'app290'];
// The approval window: 420 wide. Its height is its content's; 640 only settles a viewport unit.
const WINDOW = [420, 640, 'win290'];
const kitIn = kit => `(() => { const into = document.querySelector(${JSON.stringify(kit?.[0] ?? '')}); if (!into) return false; const box = document.createElement('div'); box.setAttribute('data-kit290', ''); box.style.cssText = 'position:absolute;left:-9999px;top:0'; box.innerHTML = ${JSON.stringify(kit?.[1] ?? '')}; into.append(box); return true; })()`;
const kitOut = `document.querySelector('[data-kit290]')?.remove()`;

const browser = await openChrome({ args: ['--hide-scrollbars'] });
const snapshots = {}; const report = [];
let css = '', cssWindow = '';
try {
  const { cdp, evaluate: js } = browser;
  await cdp('Page.enable');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const [width, height, scope] = SIZE;
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: origin + '/' });
  await until(() => js('typeof mountAt === "function"'));
  await js(SNAP + ';true');
  const keptAll = new Set();
  for (const { name, take, kit } of SCREENS) {
    let dom;
    const route = '/w/<world>/chat/<the agent’s thread>';
    for (const dark of [true, false]) {
      await js(`mountAt(${JSON.stringify(take)}, ${dark})`);
      await until(() => js(`!!document.querySelector('.fy-chat__transcript .fy-actioncard')`), { what: 'the agent’s thread and its card' });
      await js('window.settle()');
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(out, `app-${name}-${dark ? 'dark' : 'light'}.png`), Buffer.from(data, 'base64'));
      if (!dark) await writeFile(join(out, `app-${name}.outline.txt`), await js('outline()'));
      if (!dark) await writeFile(join(out, `app-${name}.type.txt`), await js(`[...document.querySelectorAll('h1, h3, .ui-btn, .ui-badge, .fy-actioncard__status, .fy-actioncard__consequence, .fy-actioncard__change > *, .fy-actioncard__line > *, .fy-generation-card__prompt, .fy-actioncard summary')].map(el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return [el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0], el.textContent.trim().slice(0, 24), Math.round(r.x * 10) / 10 + ',' + Math.round(r.y * 10) / 10 + ' ' + Math.round(r.width * 10) / 10 + 'x' + Math.round(r.height * 10) / 10, s.fontFamily.split(',')[0], s.fontWeight, s.fontSize, s.color].join(' | '); }).join('\\n')`));
      if (kit) { const placed = await js(kitIn(kit)); if (!placed) report.push({ name, kit: 'no ' + kit[0] }); }
      for (const id of await js('snapRules()')) keptAll.add(id);
      await js(kitOut);
      if (!dark) dom = await js('snapDom()');
    }
    snapshots[name] = { width, height, scope, route, html: dom.html };
    report.push({ name, route, bytes: dom.html.length });
  }
  const made = await js(`snapCss(${JSON.stringify([...keptAll])}, ${JSON.stringify(scope)}, ${width}, ${height})`);
  css = made.css;
  report.push({ scope, rules: keptAll.size, bytes: made.css.length, odd: made.odd });

  // The window's cards, in a page the window's width: which @media holds is asked of this viewport.
  const [winWidth, winHeight, winScope] = WINDOW;
  await cdp('Emulation.setDeviceMetricsOverride', { width: winWidth, height: winHeight, deviceScaleFactor: 1, mobile: false });
  const keptWindow = new Set(); let cards;
  for (const dark of [true, false]) {
    await js(`mountCards(${dark})`);
    await until(() => js(`document.querySelectorAll('#root .fy-actioncard').length === 2`), { what: 'the window’s two cards' });
    await js('window.settle()');
    const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(out, `app-cards-${dark ? 'dark' : 'light'}.png`), Buffer.from(data, 'base64'));
    if (!dark) await writeFile(join(out, 'app-cards.outline.txt'), await js('outline()'));
    if (!(await js(kitIn(['[data-cards290]', KIT_WINDOW])))) report.push({ name: 'cards', kit: 'no [data-cards290]' });
    for (const id of await js('snapRules()')) keptWindow.add(id);
    await js(kitOut);
    if (!dark) cards = await js('snapDom()');
  }
  snapshots.cards = { width: winWidth, height: winHeight, scope: winScope, route: 'ConversationPermissionCard alone, 420 wide', html: cards.html };
  const madeWindow = await js(`snapCss(${JSON.stringify([...keptWindow])}, ${JSON.stringify(winScope)}, ${winWidth}, ${winHeight})`);
  cssWindow = madeWindow.css;
  report.push({ name: 'cards', bytes: cards.html.length, scope: winScope, rules: keptWindow.size, cssBytes: madeWindow.css.length, odd: madeWindow.odd });
} finally { await browser.close(); await new Promise(closed => server.close(closed)); }

console.log(JSON.stringify(report, null, 1));
if (look) process.exit(0);

// As 288: a control that carries its size inline has it written as the token that holds it.
const TOKEN_PX = { 11: '--text-2xs', 12: '--text-xs', 13: '--text-sm', 14: '--text-base', 15: '--text-md', 18: '--text-lg', 20: '--text-xl', 24: '--text-2xl', 30: '--text-3xl', 36: '--text-4xl', 48: '--text-5xl' };
const tokens = html => html.replace(/\b(font(?:-size)?\s*:\s*(?:[0-9]{3}\s+)?)([0-9]+(?:\.[0-9]+)?)px/g, (whole, lead, px) => {
  if (!TOKEN_PX[px]) throw new Error(`an inline ${px}px font size has no token: ${whole}`);
  return `${lead}var(${TOKEN_PX[px]})`;
});
// In the master a viewport unit is the master's window, so one a part carries inline is settled
// for its take's page here, as snapCss settles the rules'.
const viewport = (html, vw, vh) => html.replace(/style="([^"]*)"/g, (whole, style) => `style="${style
  .replace(/(-?\d*\.?\d+)(dvh|svh|lvh|vh)\b/g, (_, n) => (Number(n) * vh / 100) + 'px')
  .replace(/(-?\d*\.?\d+)(dvw|svw|lvw|vw)\b/g, (_, n) => (Number(n) * vw / 100) + 'px')}"`);
// A picture the page draws from the client's public folder is kept beside the master, copied once.
const pictures = html => html.replace(/src="\.\/worlds\/([a-z0-9-]+\.(?:webp|png|jpg))"/g, (whole, file) => {
  const kept = join(here, 'assets', file);
  if (!existsSync(kept)) copyFileSync(join(root, 'packages/client/public/worlds', file), kept);
  return `src="assets/${file}"`;
});
for (const snap of Object.values(snapshots)) snap.html = tokens(pictures(viewport(snap.html, snap.width, snap.height)));
const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const head = `// Written by agent-approvals-290.capture.mjs: do not edit. The app's own World Chat on a paired agent's thread, at commit ${commit},\n// rendered from the client's test fixture; markup only, styled by agent-approvals-290.app.css.\n`;
await writeFile(join(here, 'agent-approvals-290.app.mjs'), head + `export const receipt = ${JSON.stringify({ commit, version: VERSION, client: 'packages/client/src', screens: Object.fromEntries(Object.entries(snapshots).map(([name, s]) => [name, { route: s.route, width: s.width, height: s.height }])) }, null, 1)};\nexport const screens = ${JSON.stringify(Object.fromEntries(Object.entries(snapshots).map(([name, s]) => [name, { width: s.width, height: s.height, scope: s.scope, html: s.html }])))};\n`);
const frame = (scope, width, height) => `.${scope}:is(#_,*):is(#_,*){position:relative;box-sizing:border-box;width:${width}px;height:${height}px;min-height:0;margin:0;overflow:hidden;contain:layout paint;text-align:left}\n.${scope},.${scope} *,.${scope} *::before,.${scope} *::after{animation:none!important;transition:none!important}\n`;
await writeFile(join(here, 'agent-approvals-290.app.css'), `/* Written by agent-approvals-290.capture.mjs: do not edit. The client's own rules at commit ${commit} that match\n   the agent's thread and the cards turn 290 draws with, scoped so they reach nothing else in the master.\n   Under .app290, each @media is settled for the desk (1360 × 850); viewport units are the frame's. */\n` + css + '\n' + frame(SIZE[2], SIZE[0], SIZE[1])
  + `/* The approval window's cards and the parts its chrome is drawn with, under .win290: each @media settled\n   for a page 420 wide, the window's width. The scope's root is the frame, a 1360 × 850 desktop the window sits on. */\n` + cssWindow + '\n' + frame(WINDOW[2], SIZE[0], SIZE[1]));
console.log('Wrote agent-approvals-290.app.mjs and agent-approvals-290.app.css');
