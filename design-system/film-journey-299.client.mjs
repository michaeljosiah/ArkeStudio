// Build the existing Studio UI in an isolated document. No coordinator, preload or world.
import { build } from 'esbuild';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clientStyles, urlAssets } from '../scripts/lib/client-page.mjs';

export async function clientDocument({entry,plugins=[],standalone=false}={}){
  const root=fileURLToPath(new URL('../',import.meta.url));
  const source=join(root,'packages/client/src');
  const workspace={name:'this-worktree',setup(b){
    b.onResolve({filter:/^@arke-studio\/[a-z-]+$/},args=>{
      const path=join(root,'packages',args.path.slice(13),'src/index.ts');
      return existsSync(path)?{path}:null;
    });
    // Replace transport for world media only. Component code and production styles are unchanged.
    b.onLoad({filter:/[\\/]client[\\/]src[\\/]lib[\\/]media\.ts$/},args=>({
      loader:'ts',contents:readFileSync(args.path,'utf8').replace('const clean = relPath','return window.fixtureMedia(relPath); const clean = relPath')
    }));
  }};
  // Read one catalogue row at build time. Provider dependencies stay out of the browser.
  const catalog=await build({entryPoints:[join(root,'packages/providers/src/manifest-data.ts')],
    bundle:true,platform:'node',format:'cjs',write:false,plugins:[workspace]});
  const {createRequire}=await import('node:module');
  const metadata=join(root,'.dev/film-journey-299.catalog.cjs');
  writeFileSync(metadata,catalog.outputFiles[0].text);
  const voiceFixture=createRequire(import.meta.url)(metadata).SHIPPED_MANIFEST.models.find(m=>m.id==='eleven_v4');
  if(!voiceFixture)throw Error('The review voice is missing from the model catalogue');
  const result=await build({
    stdin:{resolveDir:source,loader:'tsx',contents:(await clientStyles())+'\n'+(entry??readFileSync(new URL('film-journey-299.fixture.tsx',import.meta.url),'utf8'))},
    bundle:true,write:false,platform:'browser',format:'esm',jsx:'automatic',minify:true,
    define:{voiceFixture:JSON.stringify(voiceFixture),'import.meta.env':'{}','process.env.NODE_ENV':'"production"'},
    external:['/*.webp','/*.png'],loader:{'.woff':'dataurl','.woff2':'dataurl'},outfile:'client.js',
    plugins:[...plugins,workspace,urlAssets],logLevel:'error'
  });
  const part=ext=>result.outputFiles.find(f=>f.path.endsWith(ext)).text;
  const html='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; media-src data: blob:; font-src data:; script-src \'unsafe-inline\' blob:; style-src \'unsafe-inline\'; worker-src blob:"><style>'+part('.css')+'</style></head><body><div id="root"></div><script type="module">'+part('.js').replace(/<\/script/gi,'<\\/script')+'</script></body></html>';
  if(standalone)return {css:part('.css'),js:part('.js')};
  return 'window.studioDocument='+JSON.stringify(html).replace(/<\/script/gi,'<\\/script')+';';
}
