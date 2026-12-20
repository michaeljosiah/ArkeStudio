// Turn 299 is a review proposal. Registration in the design master awaits the owner's decision.
// node design-system/film-journey-299.mjs [--portable]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { screens } from './film-player-298.app.mjs';
const at = name => new URL(name, import.meta.url);
const read = name => readFileSync(at(name), 'utf8');
const tokens = '_ds/specone-design-system-b87656f3-7e74-4657-8cc8-d1409352969e/tokens';
const portable = process.argv.includes('--portable');
const data = (name, mime) => 'data:' + mime + ';base64,' + readFileSync(at(name)).toString('base64');
const styles = [...['fonts','colors','typography','spacing','effects'].map(n => tokens+'/'+n+'.css'),
  'film-player-298.app.css', 'film-journey-299.css'];
const css = styles.map(name => {
  if (!portable) return '<link rel="stylesheet" href="'+name+'">';
  const sheet = read(name).replace(/url\("([^"]+\.woff2)"\)/g, (_, file) =>
    'url("'+data(tokens+'/'+file,'font/woff2')+'")');
  return '<style>'+sheet+'</style>';
}).join('\n');

// Reuse the captured client chrome. The Studio outside Overview is context only.
const source = screens.publish.html;
const boundary = source.indexOf('<div class="fy-prodwrap">');
if (boundary < 0) throw Error('The production rail has moved');
const shell = source.slice(0,boundary)
  .replace('aria-current="page" class="fy-prodrail__item fy-prodrail__item--active"', 'class="fy-prodrail__item"')
  .replace(/<a class="fy-prodrail__item">(?=(?:(?!<\/a>).)*>Overview<)/, '<a aria-current="page" class="fy-prodrail__item fy-prodrail__item--active">')
  .replace(/<div class="fy-prodrail__scenes [\s\S]*?<\/div>/, '<div class="fy-prodrail__scenes fy-prodrail__scenes--production"></div>')
  .replace(/<span class="fy-prodrail__count">(?!chat)[^<]*<\/span>/g,'')
  .replace('video · 4s cut','Film · 3 scenes')
  .replace('class="fy-titlebar ', 'inert class="fy-titlebar ')
  .replace('class="fy-prodrail"', 'inert class="fy-prodrail"');
if (!shell.includes('aria-current="page"')) throw Error('Missing Overview');
const js = read('film-journey-299.js');
const script = portable ? '<script>'+js.replace(/assets\/[\w-]+\.jpg/g, file => data(file,'image/jpeg'))+'</script>'
  : '<script src="film-journey-299.js"></script>';
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Turn 299 · Ade &amp; Ife · Film overview</title>
${css}</head><body>
<div class="app298 fj299">${shell}<div class="fy-prodwrap"><main id="journey"></main></div></div></div></div>
<nav id="review" aria-label="Prototype controls">
  <strong>299 <span>· Design review</span></strong>
  <button id="prev" aria-label="Previous example">←</button><select id="example" aria-label="Review example"></select>
  <button id="next" aria-label="Next example">→</button>
  <button id="guide">Walkthrough</button><button id="theme" aria-label="Switch light and dark appearance">Dark</button>
</nav>
<dialog aria-labelledby="detail-title"></dialog>
${script}</body></html>`;
if (portable) mkdirSync(at('../.dev/'),{recursive:true});
writeFileSync(at((portable?'../.dev/':'')+'film-journey-299.review.html'),html);
