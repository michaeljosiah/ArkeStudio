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
    // Approved as design, not shipped (owner, 2026-12-21): on the Stage a person is a plain block, with no limbs and no
    // stride. A video model copies whatever a blockout shows — given a jointed figure it walked as stiffly as
    // the figure — and a blockout is there to fix the camera, never to act. The Stage ships the jointed figure
    // and Greybox's capsules; these two rewrites draw the proposal in the review builds only.
    const once=(code,needle,replacement)=>{
      if(code.split(needle).length!==2)throw Error('Recheck the Stage figure at '+needle);
      return code.replace(needle,replacement);
    };
    b.onLoad({filter:/[\\/]scene-workspace[\\/]stage-mannequin\.ts$/},args=>{
      let code=readFileSync(args.path,'utf8');
      code=once(code,'export function mannequin(','function jointedFigure(');
      code=once(code,'export function poseMannequin(','function poseJointed(');
      return {loader:'ts',contents:code+`
// Width, height, depth and centre height of the block each posture stands for; the joints stay, unseen,
// so a look or a reach authored on the shot still resolves.
const BLOCKS = { stand: [0.46, 1.74, 0.3, 0.87, 0], sit: [0.46, 0.84, 0.46, 0.87, 0], crouch: [0.46, 0.95, 0.46, 0.475, 0], lie: [0.46, 0.3, 1.74, 0.15, -0.8] };
export function mannequin(colour: number, ghost: boolean): Mannequin {
  const figure = jointedFigure(colour, ghost);
  const drawn: Mesh[] = [];
  figure.root.traverse((object) => { if ((object as Mesh).isMesh) drawn.push(object as Mesh); });
  for (const mesh of drawn) mesh.removeFromParent();
  const fade = ghost ? { transparent: true, opacity: 0.18 } : {};
  const block = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: colour, roughness: 0.55, metalness: 0.02, ...fade }));
  // One mark along the top of the face it looks out of: a block has no front of its own, and the lens and a
  // video model both need to see which way a person faces.
  const front = new Mesh(new BoxGeometry(1, 0.035, 0.02), new MeshStandardMaterial({ color: new Color(colour).multiplyScalar(0.4), roughness: 0.5, ...fade }));
  front.position.set(0, 0.4825, 0.505);
  block.add(front);
  block.castShadow = !ghost; block.receiveShadow = !ghost;
  figure.root.add(block);
  figure.root.userData["block"] = block;
  return figure;
}
export function poseMannequin(figure: Mannequin, pose: StagePose, _walking: number | null): void {
  poseJointed(figure, pose, null);
  const [w, h, d, y, z] = BLOCKS[pose === "sit" ? "sit" : pose === "crouch" ? "crouch" : pose === "lie" || pose === "fall" ? "lie" : "stand"];
  const block = figure.root.userData["block"] as Mesh;
  block.scale.set(w, h, d);
  block.position.set(0, y, z);
}
`};
    });
    b.onLoad({filter:/[\\/]scene-workspace[\\/]stage-viewport\.ts$/},args=>{
      const code=once(readFileSync(args.path,'utf8'),'function figure(colour: number, ghost: boolean, pose: "sit" | "lie" | null): Group {','function capsuleFigure(colour: number, ghost: boolean, pose: "sit" | "lie" | null): Group {');
      return {loader:'ts',contents:code+`
function figure(colour: number, ghost: boolean, pose: "sit" | "lie" | null): Group {
  const [w, h, d, y, z] = pose === "sit" ? [0.46, 0.84, 0.46, 0.87, 0] : pose === "lie" ? [0.46, 0.3, 1.74, 0.15, -0.8] : [0.46, 1.74, 0.3, 0.87, 0];
  const fade = { transparent: ghost, opacity: ghost ? 0.18 : 1 };
  const group = new Group();
  const block = new Mesh(new BoxGeometry(w, h, d), new MeshStandardMaterial({ color: colour, roughness: 0.78, metalness: 0, ...fade }));
  block.position.set(0, y, z);
  const front = new Mesh(new BoxGeometry(w, 0.035 * h, 0.012), new MeshStandardMaterial({ color: new Color(colour).multiplyScalar(0.4), roughness: 0.5, ...fade }));
  front.position.set(0, y + h / 2 - 0.0175 * h, z + d / 2 + 0.006);
  group.add(block, front);
  for (const mesh of [block, front]) { mesh.castShadow = !ghost; mesh.receiveShadow = !ghost; }
  return group;
}
`};
    });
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
