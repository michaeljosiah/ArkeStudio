// Turn 290 · Approving an agent's cards in Arke: the frames. Two things are the app's own, taken by
// agent-approvals-290.capture.mjs: the cards the approval window shows (ConversationPermissionCard
// rendered alone in a page 420 wide, so they are the card as the client draws it at the window's
// width), and World Chat on a paired agent's thread (the shell, the history, the head with its
// Your agent badge, the locked composer). Two things are new and built here from the client's
// parts: the window's chrome around its card (290a to 290c) and the setup card (290d to 290f),
// which takes the place of the one card the captured thread held.
import { screens } from './agent-approvals-290.app.mjs';

export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

// ---------- The client's own parts ----------
// icons.tsx's glyphs as `icon()` renders them.
const glyph = (paths, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const X = glyph('<path d="M18 6 6 18"></path><path d="m6 6 12 12"></path>');
const LEFT = glyph('<path d="m15 18-6-6 6-6"></path>');
const RIGHT = glyph('<path d="m9 18 6-6-6-6"></path>');
// ui.tsx's IconButton: the label is its accessible name and its tip.
const iconButton = (label, icon, { off = false, cls = '' } = {}) => `<button type="button" class="ui-iconbtn fy-tip${cls ? ' ' + cls : ''}" aria-label="${esc(label)}" data-tip="${esc(label)}"${off ? ' data-s-off="" aria-disabled="true"' : ''}>${icon}</button>`;
const BADGE = '<span class="ui-badge ui-badge--outline">Your agent</span>';

// ---------- 290a to 290c · the approval window ----------
// The captured cards, in the order the capture rendered them.
function articles(html) {
  const found = [];
  for (let from = 0; ;) {
    const start = html.indexOf('<article', from); if (start < 0) break;
    const end = html.indexOf('</article>', start); if (end < 0) throw new Error('a captured card does not close');
    found.push(html.slice(start, end + '</article>'.length)); from = end;
  }
  return found;
}
const CARDS = articles(screens.cards.html);
const cardCalled = title => {
  const card = CARDS.filter(html => html.includes(`<h3>${title}</h3>`));
  if (card.length !== 1) throw new Error(`the capture holds ${card.length} cards called ${title}; run agent-approvals-290.capture.mjs again and look at what changed`);
  for (const label of ['Approve', 'Deny']) if (!card[0].includes(`>${label}</button>`)) throw new Error(`the captured card ${title} has no ${label}`);
  return card[0];
};
const RENAME = cardCalled('Rename the scene');
const GENERATE = cardCalled('Generate production takes');

export const CLIENT = 'Claude Code';
// The window: a head naming the client, the card whole, the way to its thread. `count` is [this, of].
const approvalWindow = (card, count) => `<div class="aa290-win" role="dialog" aria-label="${esc(CLIENT)} is waiting in Arke Studio"><div class="aa290-win__head"><strong class="aa290-win__client">${esc(CLIENT)}</strong>${BADGE}${count
  ? `<span class="aa290-win__turn">${iconButton('Previous card', LEFT, { off: count[0] === 1 })}<span class="fy-mono aa290-win__count">${count[0]} of ${count[1]}</span>${iconButton('Next card', RIGHT, { off: count[0] === count[1] })}</span>` : ''}${iconButton('Decide later', X, { cls: 'aa290-win__later' })}</div>${card}<div class="aa290-win__foot"><button type="button" class="fy-fact__link" title="Opens ${esc(CLIENT)}’s thread in Arke Studio">Open in Arke</button></div></div>`;
// A desktop the window sits on: a neutral field and a strip where the taskbar is. Not Windows, and not the app.
const desk = (letter, window) => `<div class="win290 aa290f-desk aa290f-${letter}"><div class="aa290-desk__bar"></div>${window}</div>`;

// ---------- 290d to 290f · the setup card, on the agent's thread ----------
// settings-parts.tsx's sizeMb, the figure every setup surface already prints.
export const sizeMb = mb => mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
// What the catalogue holds for each component (coordinator setup/catalogue.ts, comfyui/setup.ts
// and providers' krea2-recipe.ts, at the commit the capture names): its name, its download, its
// peak on disk where that differs. A licence is not in the catalogue; these are upstream's. The
// keys are this file's own, not the catalogue's ids.
export const COMPONENTS = {
  'comfyui-runtime': { name: 'ComfyUI', version: 'v0.38.0', sizeMb: 1995, installedMb: 8200, licence: 'GPL-3.0', from: 'github.com/Comfy-Org/ComfyUI' },
  'krea2-weights': { name: 'Krea 2 · weights', sizeMb: 12533 + 5000 + 243, licence: 'Krea 2 Community License', from: 'huggingface.co/Comfy-Org/Krea-2' },
};
const fact = (label, value, blocked = false) => `<div class="fy-actioncard__change fy-actioncard__change--new${blocked ? ' aa290-row--blocked' : ''}"><strong>${esc(label)}</strong><span>${esc(value)}</span></div>`;
// One card: the closure dependencies first, its sizes, the machine, the licences. `blocked` names the fact that refuses it.
function setupCard({ title, closure, volume, freeMb, needs, machine, blocked }) {
  const parts = closure.map(id => COMPONENTS[id]);
  const downloadMb = parts.reduce((sum, part) => sum + part.sizeMb, 0);
  const diskMb = parts.reduce((sum, part) => sum + (part.installedMb ?? part.sizeMb), 0);
  const short = freeMb < diskMb;
  if (short !== (blocked?.fact === 'disk')) throw new Error(`${title}: ${sizeMb(freeMb)} free against ${sizeMb(diskMb)} does not match the drawn state`);
  const rows = [
    ...parts.map((part, i) => fact(i === 0 ? 'Adds' : '', [part.name, part.version, sizeMb(part.sizeMb)].filter(Boolean).join(' · '))),
    fact('Download', sizeMb(downloadMb)),
    fact('On disk', sizeMb(diskMb)),
    fact('Free', `${sizeMb(freeMb)} on ${volume}${short ? ` · ${sizeMb(diskMb - freeMb)} short` : ''}`, short),
    fact('Needs', needs),
    fact('This PC', machine, blocked?.fact === 'hardware'),
    ...parts.map((part, i) => fact(i === 0 ? 'Licence' : '', `${part.licence} · ${part.from}`)),
  ];
  const approve = `<button type="button" class="ui-btn ui-btn--primary ui-btn--default"${blocked ? ` data-s-off="" aria-disabled="true" title="${esc(blocked.title)}"` : ''}>Approve</button>`;
  return `<article class="fy-actioncard aa290-setup" data-status="pending" aria-label="${esc(title)}, Needs your decision"><div class="fy-actioncard__head"><div><h3>${esc(title)}</h3></div><span class="fy-actioncard__status">Needs your decision</span></div><div class="fy-actioncard__body"><div class="fy-actioncard__record">${rows.join('')}</div></div><div class="fy-actioncard__actions">${approve}<button type="button" class="ui-btn ui-btn--ghost ui-btn--default">Deny</button></div></article>`;
}
// The captured thread with its one card replaced.
function onThread(card) {
  const html = screens.thread.html;
  const start = html.indexOf('<article'), end = html.indexOf('</article>');
  if (start < 0 || end < start || html.indexOf('<article', start + 1) >= 0) throw new Error('the captured thread does not hold exactly one card; run agent-approvals-290.capture.mjs again and look at what changed');
  for (const part of ['<h1 class="fy-story__h1">Claude Code</h1>', BADGE, 'title="Your agent writes here"']) if (!html.includes(part)) throw new Error(`the captured thread has no ${part}`);
  return html.slice(0, start) + card + html.slice(end + '</article>'.length);
}
const thread = (letter, card) => `<div class="app290 aa290f-${letter}">${onThread(card)}</div>`;

const D = 212 * 1024;
export const FRAMES = [
  ['a', 'One card waiting. A window 420 wide, bottom right of the screen, above other windows: the client and Your agent, the card whole with its Approve and Deny, Open in Arke, and an X that is Decide later.', 1360, 850,
    desk('a', approvalWindow(RENAME))],
  ['b', 'A card that costs money. The same window holding a generation card: what is asked for, the model, how many, the price, Approve and Deny.', 1360, 850,
    desk('b', approvalWindow(GENERATE))],
  ['c', 'Several waiting. The window shows the first with 1 of 3, Previous card and Next card.', 1360, 850,
    desk('c', approvalWindow(RENAME, [1, 3]))],
  ['d', 'The setup card, on the agent’s thread in World Chat. Install ComfyUI: what it adds, the download, the size on disk, the space free, the hardware and this PC, the licence and where it comes from.', 1360, 850,
    thread('d', setupCard({ title: 'Install ComfyUI', closure: ['comfyui-runtime'], volume: 'D:', freeMb: D, needs: 'NVIDIA GPU', machine: 'RTX 4070 · 12 GB' }))],
  ['e', 'The same card when it cannot run. Too little space: the Free row in the warning colour, Approve off with the reason as its title, Deny still there.', 1360, 850,
    thread('e', setupCard({ title: 'Install ComfyUI', closure: ['comfyui-runtime'], volume: 'D:', freeMb: 5222, needs: 'NVIDIA GPU', machine: 'RTX 4070 · 12 GB', blocked: { fact: 'disk', title: 'Not enough space on D:' } }))],
  ['f', 'A component that brings another. Krea 2’s weights need ComfyUI, so the card adds both, dependencies first, with the sums, what the weights need of the machine and a licence line each.', 1360, 850,
    thread('f', setupCard({ title: 'Install Krea 2 · weights', closure: ['comfyui-runtime', 'krea2-weights'], volume: 'D:', freeMb: D, needs: 'NVIDIA GPU · 10 GB · 30 GB RAM', machine: 'RTX 4070 · 12 GB · 32 GB RAM' }))],
];
