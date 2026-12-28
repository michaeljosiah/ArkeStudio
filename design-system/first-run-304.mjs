// Standalone design review. Compile the same frame, controls and type as Studio.
import { build } from 'esbuild';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { clientStyles, urlAssets } from '../scripts/lib/client-page.mjs';

const here = path => new URL(path, import.meta.url);
const read = path => readFileSync(here(path), 'utf8');
const poster = 'data:image/webp;base64,' + readFileSync(here('../packages/client/public/launch-creation.webp')).toString('base64');
// The artwork belongs to the controls. A blank world does not have a cast or key art yet.
const art = (file, type) => 'data:image/' + type + ';base64,' + readFileSync(here(file)).toString('base64');
const firstSteps = [
  art('assets/export-jpg/char-maren.jpg', 'jpeg'),
  art('../packages/client/public/doors/write.webp', 'webp'),
  art('../packages/client/public/doors/watch.webp', 'webp'),
];
const result = await build({
  stdin: { resolveDir: fileURLToPath(here('../packages/client/src')), loader: 'tsx',
    contents: (await clientStyles()) + '\n' + read('first-run-304.tsx') },
  bundle: true, write: false, platform: 'browser', format: 'esm', jsx: 'automatic', minify: true,
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"', firstStepArt: JSON.stringify(firstSteps) },
  external: ['/*.webp','/*.png'], loader: { '.woff':'dataurl', '.woff2':'dataurl' }, outfile:'review.js',
  plugins: [urlAssets, { name: 'still-launch', setup(builder) {
    // The proposed handoff carries the name into the existing form. Only the initial value changes.
    builder.onLoad({ filter: /screens[\\/]new-world\.tsx$/ }, () => {
      const source = read('../packages/client/src/screens/new-world.tsx');
      const initial = 'const [name, setName] = useState("");';
      if (!source.includes(initial)) throw Error('Check the new-world handoff');
      return {loader:'tsx',contents:source.replace(initial, 'const [name, setName] = useState(window.reviewTitle ?? "");')};
    });
    builder.onLoad({ filter: /screens[\\/]launch\.tsx$/ }, () => ({
      loader: 'tsx', contents: read('../packages/client/src/screens/launch.tsx')
        .replace('"./launch-creation.webp"', JSON.stringify(poster))
        .replace('const still = remote', 'const still = true || remote')
    }));
  }}]
});
const part = ext => result.outputFiles.find(f => f.path.endsWith(ext)).text;
const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>304 · A first world in Arke</title>' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; font-src data:; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'">' +
  '<style>' + part('.css') + read('first-run-304.css') + '</style></head><body><div id="root"></div><script type="module">' +
  part('.js').replace(/<\/script/gi, '<\\/script') + '</script></body></html>';
mkdirSync(here('../.dev/first-run-304/'), {recursive:true});
writeFileSync(here('../.dev/first-run-304/first-run-304.html'), html);
