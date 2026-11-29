// Turn 289 · Your agents: the frames. The Settings dialog is the app's own, taken by
// your-agents-289.capture.mjs on Remote access (the sheet, the rail, the X, the version at the
// rail's foot, the worlds page behind the scrim), and patched here only where the turn changes it:
// the rail gains Your agents after Remote access, chosen, and the pane is the new page, built from
// the markup Remote access's own parts render (FactRow, fy-default, Button, Select, its sections
// and rows). 289d is not the app: a terminal, drawn with tokens.
import { screens, receipt } from './your-agents-289.app.mjs';

export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
function swap(html, from, to, what) {
  if (!html.includes(from)) throw new Error(`the captured dialog has no ${what}; run your-agents-289.capture.mjs again and look at what changed`);
  if (html.indexOf(from) !== html.lastIndexOf(from)) throw new Error(`the captured dialog has more than one ${what}`);
  return html.replace(from, () => to);
}

// The client's own glyph (icons.tsx ChevronDown at 12), as Select renders it.
const CHEVRON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>';

// ---------- The page's parts, as the client's components render them ----------
const fact = (what, control, state) => `<div class="fy-fact"><div class="fy-fact__what">${esc(what)}</div><div class="fy-fact__is">${control}${state === undefined ? '' : `<span class="fy-fact__state">${esc(state)}</span>`}</div></div>`;
const button = (label, { variant = 'secondary', size = 'default', title } = {}) => `<button type="button" class="ui-btn ui-btn--${variant} ui-btn--${size}"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</button>`;
// A connect line: the command as a read-only mono field and Copy, together the 300px control.
const connect = (client, id) => `<div class="fy-default ya289-connect"><input class="fy-fact__input" readonly aria-label="${esc(client)} connect line" value="arke connect ${esc(id)}">${button('Copy', { size: 'sm', title: `Copies arke connect ${id}` })}</div>`;
const remember = `<span class="ui-select fy-default"><select class="ui-select__control" aria-label="Remember approved agents for" style="width: 300px; flex: 0 0 auto;"><option value="90" data-s-on="">90 days</option></select>${CHEVRON}</span>`;
const CLIENTS = [['Claude Code', 'claude-code'], ['Claude Desktop', null], ['Codex', 'codex'], ['OpenCode', 'opencode']];
const rows = (states, folded) => CLIENTS.map(([client, id]) => fact(client,
  id ? connect(client, id) : `<div class="fy-default">${button('Get the bundle', { title: 'Opens Claude Desktop’s extension installer' })}</div>`,
  states[client] ?? 'not connected')).join('')
  + fact('Guide', `${folded ? '<button type="button" class="fy-fact__link" aria-expanded="false">What connecting does</button>' : ''}<a class="fy-fact__link" target="_blank" rel="noreferrer">Agent guide ↗</a>`)
  + fact('Remember agents', remember, 'new approvals');

const section = (heading, body) => `<section><h2>${esc(heading)}</h2>${body}</section>`;
const row = (label, ...controls) => `<div class="remote-access__row"><span>${esc(label)}</span>${controls.join('')}</div>`;
const NONE = section('Paired agents', '<p>No paired agents.</p>');
const WAITING = section('Waiting for approval', `<div class="remote-access__row"><span>Claude Code · maren</span><strong class="remote-access__code">K7QP-2M</strong>${button('Approve Claude Code', { variant: 'primary', title: 'Check the code matches your terminal' })}${button('Reject')}</div>`);
const PAIRED = section('Paired agents',
  row('Claude Code · last used 2 min ago · until 27 Feb', button('Revoke Claude Code'))
  + row('Codex · last used yesterday · never expires', button('Revoke Codex'))
  + button('Revoke all', { title: 'Closes every agent’s connection' }));
// Newest first. An answer under 300 ms is flagged: the dot and the line in the warning colour.
export const DECISIONS = [
  ['14:02 · Claude Code · approved in Claude Code · Generate 4 shots · $1.84'],
  ['13:58 · Claude Code · approved in Arke · Clone a voice · Ade'],
  ['13:41 · Codex · approved in Codex · Rename a scene · answered in 120 ms', 'warn'],
];
const RECENT = section('Recent decisions', `<div class="ya289-log">${DECISIONS.map(([line, tone]) =>
  `<div class="ya289-log__line${tone ? ' ya289-log__line--' + tone : ''}"${tone ? ' title="Answered in under 300 ms"' : ''}><span class="fy-set__dot${tone ? ' fy-set__dot--' + tone : ''}"></span><span class="fy-fact__mono">${esc(line)}</span></div>`).join('')}</div>`);

// What the page is for, in plain words (the owner, 2026-11-29: make clear what it allows and why
// connect, say MCP). Open until an agent is paired; then folded, as Remote access folds its
// Tailscale setup, so the page a paired person returns to is the list.
export const LEAD = 'Use Arke from your own AI agent. MCP is the standard way AI apps use other apps.';
export const POINTS = [
  ['Read', 'Your characters, canon, scenes and productions.'],
  ['Make', 'Writing, shots, pictures, voices and video.'],
  ['You decide', 'Every change and every cost asks you first.'],
];
const INTRO = `<div class="ya289-intro"><p class="ya289-intro__lead">${esc(LEAD)}</p><div class="ya289-intro__points">${POINTS.map(([head, line]) =>
  `<div class="ya289-intro__point"><strong>${esc(head)}</strong><span>${esc(line)}</span></div>`).join('')}</div></div>`;
// Folded into the Guide row rather than a line of its own: a paired person's page keeps its height.
const FOLDED = '';

const pane = (states, intro, ...sections) => `<div class="fy-set fy-set--general remote-access your-agents" data-screen="settings-your-agents"><h1 class="fy-pane__name">Your agents</h1>${intro}${rows(states, intro === FOLDED)}${sections.join('')}</div>`;

// The captured dialog with the rail's one new item chosen and the pane replaced.
function inDialog(paneMarkup) {
  let html = screens.remote.html;
  html = swap(html, '<a aria-current="page" class="fy-settings__tab fy-settings__tab--active">Remote access</a>',
    '<a class="fy-settings__tab">Remote access</a><a aria-current="page" class="fy-settings__tab fy-settings__tab--active">Your agents</a>', 'Remote access in the rail');
  const start = '<div class="fy-set fy-set--general remote-access" data-screen="settings-remote-access">';
  const end = '</div></div><button class="ui-iconbtn fy-tip fy-settings__close"';
  const from = html.indexOf(start), to = html.indexOf(end);
  if (from < 0 || to < from || html.indexOf(start, from + 1) >= 0) throw new Error('the captured dialog has no single Remote access pane');
  return html.slice(0, from) + paneMarkup + html.slice(to + '</div>'.length);
}

// ---------- 289d · the terminal ----------
const VERSION = receipt.version;
const T = (cls, text) => `<span class="ya289-t--${cls}">${esc(text)}</span>`;
export const TERMINAL = [
  T('prompt', 'PS C:\\Users\\maren> ') + T('cmd', 'arke connect claude-code'),
  T('dim', `Arke Studio ${VERSION} · running · The Undersong`),
  'Pairing code  ' + T('code', 'K7QP-2M'),
  'Approve it in Arke Studio › Settings › Your agents',
  T('ok', '✓') + ' Approved · Claude Code · until 27 Feb 2027',
  T('ok', '✓') + ' Added to Claude Code · ' + T('dim', 'claude mcp add arke -- arke mcp'),
  'Open Claude Code and ask: ' + T('cmd', 'what can you do in Arke?'),
];
const terminal = `<div class="app289 ya289f-d"><div class="ya289-term" role="img" aria-label="A terminal running arke connect claude-code"><div class="ya289-term__bar"><span class="ya289-term__tab">Windows PowerShell</span><span class="ya289-term__ctl">—&#8195;☐&#8195;✕</span></div><div class="ya289-term__body">${TERMINAL.map(line => `<div class="ya289-term__line">${line}</div>`).join('')}<div class="ya289-term__line">${T('prompt', 'PS C:\\Users\\maren> ')}<span class="ya289-term__caret"></span></div></div></div></div>`;

export const FRAMES = [
  ['a', 'Nothing connected yet. Settings gains Your agents after Remote access: what connecting with MCP lets an agent do, in plain words; a row a client, its connect line and Copy, or Claude Desktop’s bundle; the guide; how long approvals last.', 1360, 850,
    `<div class="app289 ya289f-a">${inDialog(pane({}, INTRO, NONE))}</div>`],
  ['b', 'A request arrives. Claude Code is waiting: its request with the code the terminal shows, Approve Claude Code and Reject.', 1360, 850,
    `<div class="app289 ya289f-b">${inDialog(pane({ 'Claude Code': 'waiting' }, INTRO, WAITING, NONE))}</div>`],
  ['c', 'Connected. The explanation folds to one line; Claude Code and Codex paired, each with Revoke, then Revoke all; the last decisions, newest first, one answered too fast to have been read.', 1360, 850,
    `<div class="app289 ya289f-c">${inDialog(pane({ 'Claude Code': 'connected', Codex: 'connected' }, FOLDED, PAIRED, RECENT))}</div>`],
  ['d', 'The terminal. One run of arke connect claude-code: the same code as the page, approved, then written into Claude Code’s config.', 1360, 850, terminal],
];
