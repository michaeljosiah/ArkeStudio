import { STAGE_CAMERA_NEAR, stageSpeedWarnings, sampleStageCamera, stageObjectAt, stageKeyOffset, stageWorldPoint, stageFigureAt, stagingFocalForFov, stagingFov, type StagePerformance, type StageObjectMotion, type StageInspectionFrame, type StageReferenceFrame, stageReferenceFrames } from "@arke-studio/contracts";
import {
  ConeGeometry,
  BoxGeometry,
  Color,
  CylinderGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  GridHelper,
  Group,
  HemisphereLight,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MOUSE,
  TOUCH,
  Object3D,
  OctahedronGeometry,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  RingGeometry,
  Scene,
  ShadowMaterial,
  SphereGeometry,
  Spherical,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  Box3,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { StageLookRig, type StagePlateView } from "./stage-look.js";
import { lookMannequin, mannequin, poseMannequin, reachMannequin, type Mannequin } from "./stage-mannequin.js";
import { stageBasePose, stageContactAt, stageLookAt, stagePoseHeight, type ResolvedShotStaging } from "@arke-studio/contracts";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { STAGE_FRAME_RATE, stageFrameCount, stageRigOffset, stageCameraScalar, expandStageSet, STAGE_CAST_COLOURS, type SceneAtmosphere, type StageLight, type StageLook, type StageRig, type StagingKey, type StagingSet } from "@arke-studio/contracts";

/**
 * The Stage viewport: one canvas, one renderer, two cameras, and the greybox previs of a shot
 * (the Stage guide, part 2). It owns three.js's per-frame mutable state and nothing else — the
 * React panel hands it a `StageData` snapshot and listens for the handful of events below; it
 * never reads application state.
 *
 * Ported from the design's `stage-viewport.js` with the four things the guide calls hard-won
 * kept exactly (camera-convention `lookAt` for the rig, `updateMatrixWorld` before every
 * raycast, LEFT taken off OrbitControls, a crash-proof loop) and three things the port fixes:
 * keys are sampled by their TIME rather than by index, so retiming a key on the track moves the
 * camera; a left drag on empty space orbits, which the prototype called and never defined; and
 * the lens is the production's aspect and the shot's real lens rather than a fixed 16:9 at 40°.
 */

export interface StageFigureData {
  sheetId: string;
  name: string;
  colour: number;
  x: number;
  z: number;
  pose: "sit" | "lie" | null;
  facing?: number;
  y?: number;
  height?: number;
  parent?: string;
  to: readonly [number, number] | null;
  /** The previous shot's continuity ghost, drawn translucent and untouchable. */
  ghost: readonly [number, number] | null;
}

export interface StageData {
  performances?: readonly StagePerformance[];
  objectMotions?: readonly StageObjectMotion[];
  cast: readonly StageFigureData[];
  sets: readonly StagingSet[];
  keys: readonly StagingKey[];
  /** Length of the shot, which is what the key times are measured against. */
  durationSec: number;
  active: number;
  mode: "look" | "camera";
  /** Playhead, seconds. */
  at: number;
  /** The lens: vertical field of view in degrees, and width over height. */
  fov: number;
  aspect: number;
  lensLabel: string;
  rig: StageRig | undefined;
  seed: number | undefined;
  rigIntensity: number | undefined;
  /** Greybox · Lit · Plate (issue 1825); absent is Greybox, the look the Stage always had. */
  look?: StageLook;
  lights?: readonly StageLight[];
  atmosphere?: SceneAtmosphere;
  plate?: StagePlateView | null;
  /**
   * A board (issue 1824, design turn 229g): this is the member at the playhead, the other members'
   * cameras stand where they open, numbered, and the lens preview says which cut it is showing.
   */
  board?: StageBoardView | null;
}

export interface StageBoardView {
  /** This member's number on the board. */
  number: number;
  rigs: ReadonlyArray<{ number: number; p: readonly [number, number, number]; l: readonly [number, number, number] }>;
  /** The lens preview's caption: the cut and the time on the board's clock. */
  caption: string;
}

export type StageSelection =
  | { kind: "rig" }
  | { kind: "aim" }
  | { kind: "cast"; sheetId: string }
  | { kind: "walkend"; sheetId: string }
  /** A set, by its position in the staging's list (turn 144: the inspector's list and the viewport hold one selection). */
  | { kind: "set"; index: number }
  | null;

export interface StageFrameSink {
  start(spec: { width: number; height: number; frameRate: number; frameCount: number }): Promise<string>;
  write(jobId: string, index: number, bytes: Uint8Array): Promise<void>;
  cancel(jobId: string): Promise<void>;
}

export interface StageEvents {
  /** The camera was moved at time `at`: insert-or-update a key there. `p` is relative to the key's anchor. */
  autokey(at: number, p: [number, number, number]): void;
  /** The aim target was moved at time `at`. */
  autoaim(at: number, l: [number, number, number]): void;
  castchange(sheetId: string, x: number, z: number): void;
  walkchange(sheetId: string, x: number, z: number): void;
  selchange(selection: StageSelection): void;
  /** A figure was double-clicked: lock the aim onto them. */
  trackpick(sheetId: string): void;
}

const PALETTE = [0x7a2e43, 0xb08c2e, 0x5f6b7a, 0x3f4a5a, 0x8a6a4f];
export function figureColour(index: number): number {
  return STAGE_CAST_COLOURS[index % STAGE_CAST_COLOURS.length]!;
}

const INK = 0x0a0a0a;
const aimMatrix = new Matrix4();
export { stagePathPoint } from "@arke-studio/contracts";

/** Orient a Group the way a CAMERA would: -Z toward the target. `Object3D.lookAt` aims +Z. */
function aimAt(group: Object3D, target: Vector3): void {
  aimMatrix.lookAt(group.position, target, Object3D.DEFAULT_UP);
  group.quaternion.setFromRotationMatrix(aimMatrix);
}
const v3 = (a: readonly [number, number, number]): Vector3 => new Vector3(a[0], a[1], a[2]);
const noPick = () => {};

function selectionRing(radius: number): Mesh {
  const ring = new Mesh(
    new RingGeometry(radius, radius + 0.035, 40),
    new MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.8, side: DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.raycast = noPick;
  return ring;
}

function segment(line: Line, a: Vector3, b: Vector3): void {
  const position = line.geometry.attributes["position"] as BufferAttribute;
  position.setXYZ(0, a.x, a.y, a.z);
  position.setXYZ(1, b.x, b.y, b.z);
  position.needsUpdate = true;
  line.geometry.computeBoundingSphere();
}

function lineBetween(a: Vector3, b: Vector3, material: LineBasicMaterial): Line {
  const line = new Line(new BufferGeometry().setFromPoints([a.clone(), b.clone()]), material);
  line.raycast = noPick;
  return line;
}

/** Render pass, contact shading and output, for a renderer drawing the Lit look (issue 1825). */
function stageComposer(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, width: number, height: number): { composer: EffectComposer; ao: GTAOPass } {
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(width, height);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, width, height);
  ao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1, thickness: 1, scale: 1.2 });
  ao.blendIntensity = 0.85;
  composer.addPass(ao);
  composer.addPass(new OutputPass());
  return { composer, ao };
}

/** A neutral capsule figure: head, torso, arms, legs. Greybox, never a render. */
function figure(colour: number, ghost: boolean, pose: "sit" | "lie" | null): Group {
  const group = new Group();
  const body = new Group();
  group.add(body);
  const skin = new MeshStandardMaterial({ color: 0x8c837a, roughness: 0.85, metalness: 0 });
  const cloth = new MeshStandardMaterial({ color: colour, roughness: 0.78, metalness: 0 });
  if (ghost) {
    for (const material of [skin, cloth]) {
      material.transparent = true;
      material.opacity = 0.18;
    }
  }
  const head = new Mesh(new SphereGeometry(0.14, 24, 18), skin);
  head.position.y = 1.62;
  body.add(head);
  // A nose (design turn 229 rule 3): a sphere has no front, and the lens and a video model both
  // need to see which way a figure faces.
  const nose = new Mesh(new ConeGeometry(0.035, 0.09, 12), new MeshStandardMaterial({ color: 0x15171c, roughness: 0.4, transparent: ghost, opacity: ghost ? 0.18 : 1 }));
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0, 0.16);
  head.add(nose);
  const torso = new Mesh(new CapsuleGeometry(0.17, 0.46, 6, 18), cloth);
  torso.position.y = 1.16;
  body.add(torso);
  for (const side of [-1, 1]) {
    const arm = new Mesh(new CapsuleGeometry(0.052, 0.48, 4, 12), skin);
    arm.position.set(side * 0.235, pose === "sit" ? 0.84 : 1.14, 0);
    body.add(arm);
    const leg = new Mesh(new CapsuleGeometry(0.075, 0.56, 4, 12), cloth);
    leg.position.set(side * 0.095, 0.44, 0);
    if (pose === "sit") {
      leg.rotation.x = Math.PI / 2;
      leg.position.set(side * 0.095, 0.42, 0.3);
    }
    body.add(leg);
  }
  if (pose === "sit") {
    head.position.y = 1.28;
    torso.position.y = 0.85;
  } else if (pose === "lie") {
    body.rotation.x = Math.PI / 2;
    body.position.set(0, 0.18, -0.8);
  }
  group.traverse((object) => {
    if ((object as Mesh).isMesh) {
      object.castShadow = !ghost;
      object.receiveShadow = !ghost;
    }
  });
  return group;
}

/** The camera body with a wireframe cone generated from the real lens. */
function rig(fov: number, aspect: number): Group {
  const group = new Group();
  const body = new Mesh(new BoxGeometry(0.3, 0.2, 0.38), new MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.5 }));
  group.add(body);
  const edge = new LineSegments(new EdgesGeometry(new BoxGeometry(0.3, 0.2, 0.38)), new LineBasicMaterial({ color: 0xffffff }));
  edge.raycast = noPick;
  group.add(edge);
  const d = 1.5;
  const h = d * Math.tan(MathUtils.degToRad(fov) / 2);
  const w = h * aspect;
  const corners = [
    [-w, h, -d],
    [w, h, -d],
    [w, -h, -d],
    [-w, -h, -d],
  ];
  const points: Vector3[] = [];
  for (const corner of corners) points.push(new Vector3(0, 0, 0), new Vector3(...(corner as [number, number, number])));
  for (let index = 0; index < 4; index += 1) {
    points.push(
      new Vector3(...(corners[index] as [number, number, number])),
      new Vector3(...(corners[(index + 1) % 4] as [number, number, number])),
    );
  }
  const frustum = new LineSegments(
    new BufferGeometry().setFromPoints(points),
    new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.85 }),
  );
  frustum.raycast = noPick;
  group.add(frustum);
  return group;
}

function aimMarker(): Group {
  const group = new Group();
  const ring = new Mesh(new TorusGeometry(0.17, 0.022, 10, 32), new MeshBasicMaterial({ color: INK }));
  ring.rotation.x = Math.PI / 2;
  group.add(ring);
  group.add(new Mesh(new SphereGeometry(0.05, 14, 10), new MeshBasicMaterial({ color: INK })));
  const stem = new Line(
    new BufferGeometry().setFromPoints([new Vector3(0, 0, 0), new Vector3(0, -1, 0)]),
    new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.3 }),
  );
  stem.raycast = noPick;
  group.add(stem);
  group.add(new Mesh(new SphereGeometry(0.28, 10, 8), new MeshBasicMaterial({ visible: false })));
  return group;
}

function selectionOf(tag: PickTag): StageSelection {
  if (tag.pick === "rig" || tag.pick === "aim") return { kind: tag.pick };
  if (tag.pick === "set") return { kind: "set", index: tag.index! };
  return { kind: tag.pick, sheetId: tag.sheetId! };
}

interface PickTag {
  pick: "rig" | "aim" | "cast" | "walkend" | "set";
  sheetId?: string;
  index?: number;
}

interface CamRefs {
  rig: Group;
  stem: Line;
  foot: Mesh;
  ring: Mesh | null;
  tether: Line | null;
}

interface AimRefs {
  marker: Group;
  sight: Line;
  ring: Mesh | null;
}

const PATH_POINTS = 60;

export class StageViewport {
  private readonly host: HTMLElement;
  private readonly events: StageEvents;
  private readonly scene = new Scene();
  private readonly renderer: WebGLRenderer;
  private readonly view = new PerspectiveCamera(38, 1, STAGE_CAMERA_NEAR, 200);
  private readonly shot: PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly transform: TransformControls;
  private readonly transformHelper: Object3D;
  private readonly proxy = new Object3D();
  private readonly castGroup = new Group();
  private readonly setGroup = new Group();
  private readonly rigGroup = new Group();
  private readonly ray = new Raycaster();
  private readonly pointer = new Vector2();
  private readonly overlay: HTMLDivElement;
  private readonly pip: HTMLDivElement;
  private readonly pipCaption: HTMLSpanElement;
  /** The focal length the lens is drawn at now, when a key sets one; null leaves the shot's lens. */
  private focalNow: number | null = null;
  private readonly gizmo: { scene: Scene; camera: OrthographicCamera; renderer: WebGLRenderer; knobs: Mesh[] };
  private readonly resize: ResizeObserver | null;
  private labels: Array<{ element: HTMLDivElement; object: Object3D; up: number }> = [];
  private walkers: Group[] = [];
  private aids: Object3D[] = [];
  private setMeshes: Mesh[] = [];
  private lookRig!: StageLookRig;
  private composer: { composer: EffectComposer; ao: GTAOPass; width: number; height: number } | null = null;
  private objectGroups = new Map<string, Group>();
  private boardRigs: Array<{ object: Object3D; number: number }> = [];
  /** A room's walls and ceiling, each with the way it faces out, for the overview's cutaway. */
  private cutaway: Array<{ parts: Object3D[]; normal: Vector3 | null; centre: Vector3 }> = [];
  private cam: CamRefs | null = null;
  private aim: AimRefs | null = null;
  private path: Line | null = null;
  private pathInputs = "";
  private pathNeedsCheck = true;
  private marks: Array<{ index: number; mesh: Mesh }> = [];
  private data: StageData;
  private samplingKeys: StagingKey[] = [];
  private structure = "";
  private selection: StageSelection = null;
  private framed = false;
  private proxyLive = false;
  private liveAim: Vector3 | null = null;
  private recordingAt: number | null = null;
  private pendingData: StageData | null = null;
  private raf = 0;
  private warned = false;
  private disposed = false;

  constructor(host: HTMLElement, data: StageData, events: StageEvents) {
    this.host = host;
    this.events = events;
    this.data = data;
    // Preserve the workspace's absolute fill; making it relative lets the canvas's intrinsic
    // aspect grow the host with window width and clip the camera view (issue 1064).
    if (window.getComputedStyle(host).position === "static") host.style.position = "relative";
    host.style.cursor = "grab";

    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.domElement.style.cssText = "display:block;width:100%;height:100%";
    host.appendChild(renderer.domElement);
    this.renderer = renderer;

    this.view.position.set(4.4, 3.1, 6.4);
    this.shot = new PerspectiveCamera(data.fov, data.aspect, STAGE_CAMERA_NEAR, 200);

    const controls = new OrbitControls(this.view, renderer.domElement);
    // LEFT must be null, not a preference: with LEFT bound to ROTATE, OrbitControls takes pointer
    // capture before any selection code runs, and stopPropagation cannot reach it.
    controls.mouseButtons = { LEFT: null, MIDDLE: MOUSE.ROTATE, RIGHT: MOUSE.PAN };
    controls.touches = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.target.set(0, 0.9, 0);
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 2.2;
    controls.maxDistance = 22;
    this.controls = controls;

    const hemisphere = new HemisphereLight(0xffffff, 0xc9c3b8, 1.5);
    this.scene.add(hemisphere);
    const key = new DirectionalLight(0xffffff, 1.9);
    key.position.set(4.5, 7.5, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.top = key.shadow.camera.right = 9;
    key.shadow.camera.bottom = key.shadow.camera.left = -9;
    key.shadow.bias = -0.0012;
    this.scene.add(key);
    const floor = new Mesh(new PlaneGeometry(60, 60), new ShadowMaterial({ opacity: 0.17 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const grid = new GridHelper(40, 40, 0x9a9187, 0xbdb6ac);
    (grid.material as LineBasicMaterial).transparent = true;
    (grid.material as LineBasicMaterial).opacity = 0.5;
    this.scene.add(grid);
    this.scene.add(this.castGroup, this.setGroup, this.rigGroup, this.proxy);
    // Greybox's own rig: shown only in Greybox; Lit and Plate bring their own sky and lights (issue 1825).
    this.lookRig = new StageLookRig(this.scene, [hemisphere, key, floor, grid], () => { if (!this.disposed) this.build(); });

    this.ray.params.Line.threshold = 0.02;

    const transform = new TransformControls(this.view, renderer.domElement);
    transform.setSize(0.72);
    transform.setSpace("world");
    transform.addEventListener("dragging-changed", (event) => {
      this.controls.enabled = !event.value;
      if (!event.value) this.commitProxy();
    });
    transform.addEventListener("objectChange", () => this.liveProxy());
    this.transform = transform;
    renderer.domElement.addEventListener("pointerdown", event => { transform.enabled = event.pointerType !== "touch"; }, true);
    this.transformHelper = transform.getHelper();
    this.transformHelper.visible = false;
    this.scene.add(this.transformHelper);

    const overlay = document.createElement("div");
    overlay.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden";
    host.appendChild(overlay);
    this.overlay = overlay;
    const pip = document.createElement("div");
    pip.className = "fy-swstage__pip";
    pip.style.cssText = "position:absolute;pointer-events:none;opacity:0";
    const caption = document.createElement("span");
    pip.appendChild(caption);
    overlay.appendChild(pip);
    this.pip = pip;
    this.pipCaption = caption;

    // Touch belongs to OrbitControls. The mouse's figure-drag path would otherwise steal its
    // pointer capture and turn a one-finger orbit into a move of authored blocking.
    const fingers = new Map<number, { x: number; y: number; moved: boolean; multi: boolean }>();
    let lastTap: { time: number; x: number; y: number } | null = null;
    let lastTouchAt = Number.NEGATIVE_INFINITY;
    renderer.domElement.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "touch") { if (event.button === 0) this.down(event); return; }
      lastTouchAt = performance.now();
      if (fingers.size) { for (const finger of fingers.values()) finger.multi = true; lastTap = null; }
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY, moved: false, multi: fingers.size > 0 });
    });
    renderer.domElement.addEventListener("pointermove", event => {
      const finger = fingers.get(event.pointerId);
      if (finger && Math.hypot(event.clientX - finger.x, event.clientY - finger.y) > 8) finger.moved = true;
    });
    renderer.domElement.addEventListener("pointercancel", event => { fingers.delete(event.pointerId); lastTap = null; });
    renderer.domElement.addEventListener("pointerup", event => {
      const finger = fingers.get(event.pointerId); fingers.delete(event.pointerId);
      if (!finger || finger.moved || finger.multi || this.recordingAt !== null) { lastTap = null; return; }
      const time = performance.now();
      if (lastTap && time - lastTap.time < 350 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 24) { this.track(event); lastTap = null; }
      else lastTap = { time, x: event.clientX, y: event.clientY };
    });
    renderer.domElement.addEventListener("contextmenu", (event) => event.preventDefault());
    renderer.domElement.addEventListener("dblclick", (event) => {
      // A recording reads the data the panel holds; a track picked mid-take would change the
      // active key under it and file a take of two stagings under one version.
      // Chromium follows two taps with a compatibility dblclick; the touch path already
      // followed this figure, so that synthetic mouse event must not author the move twice.
      if (this.recordingAt !== null || performance.now() - lastTouchAt < 500) return;
      this.track(event);
    });
    renderer.domElement.addEventListener("pointermove", (event) => {
      if (event.pointerType === "touch" || this.transform.dragging || this.data.mode === "camera") return;
      const hit = this.probe(event);
      host.style.cursor = hit === null ? "grab" : this.isSelected(hit) ? "grab" : "pointer";
    });

    this.gizmo = this.makeGizmo();
    this.resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.size());
    this.resize?.observe(host);

    this.build();
    this.size();
    this.loop();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resize?.disconnect();
    this.transform.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.gizmo.renderer.dispose();
    this.gizmo.renderer.forceContextLoss();
    this.host.replaceChildren();
  }

  /** New attributes from the panel. Geometry is rebuilt only when the structure changed. */
  set(data: StageData): void {
    if (this.recordingAt !== null) {
      this.pendingData = data;
      return;
    }
    const previous = this.data;
    this.data = data;
    this.pathNeedsCheck = true;
    if (data.fov !== this.shot.fov || data.aspect !== this.shot.aspect) {
      this.shot.fov = data.fov;
      this.shot.aspect = data.aspect;
      this.shot.updateProjectionMatrix();
    }
    const structure = JSON.stringify([data.cast, data.sets, data.keys, data.active, data.fov, data.aspect, data.look, data.lights, data.atmosphere, data.plate, data.board?.number, data.board?.rigs]);
    if (this.transform.dragging) return;
    if (structure !== this.structure) {
      const castChanged = previous.cast.map((c) => c.sheetId).join("|") !== data.cast.map((c) => c.sheetId).join("|");
      this.build();
      if (castChanged) {
        this.framed = false;
        this.frame();
      }
    } else if (data.mode !== previous.mode) {
      this.attachGizmo();
    }
  }

  /** Select from outside — the panel's readouts and the viewport agree on what is picked. */
  select(selection: StageSelection): void {
    this.selection = selection;
    if (this.recordingAt !== null) return;
    this.build();
  }

  private size(): void {
    const width = this.host.clientWidth || 1;
    const height = this.host.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.view.aspect = width / height;
    this.view.updateProjectionMatrix();
    if (this.framed) this.frame();
  }

  /** Fit the orbit camera around everything on stage. */
  frame(): void {
    const box = new Box3();
    for (const group of [this.castGroup, this.setGroup]) if (group.children.length > 0) box.expandByObject(group);
    if (this.cam !== null) box.expandByPoint(this.cam.rig.position);
    if (this.aim !== null) box.expandByPoint(this.aim.marker.position);
    if (box.isEmpty()) return;
    box.expandByScalar(0.6);
    const centre = box.getCenter(new Vector3());
    const size = box.getSize(new Vector3());
    const vertical = MathUtils.degToRad(this.view.fov);
    const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * this.view.aspect);
    const distance =
      Math.max(size.y / 2 / Math.tan(vertical / 2), size.x / 2 / Math.tan(horizontal / 2), size.z / 2 / Math.tan(horizontal / 2)) * 1.12;
    const direction = new Vector3(0.55, 0.9, 1).normalize();
    this.controls.target.set(centre.x, Math.max(0.85, centre.y * 0.72), centre.z);
    this.view.position.copy(this.controls.target).addScaledVector(direction, Math.max(3.2, distance));
    this.controls.maxDistance = Math.max(22, distance * 3);
    this.view.far = Math.max(200, distance * 8);
    this.view.updateProjectionMatrix();
    this.controls.update();
    this.framed = true;
  }

  private clear(group: Group): void {
    while (group.children.length > 0) {
      const child = group.children.pop()!;
      child.traverse((object) => {
        const mesh = object as Mesh;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material === undefined ? [] : [mesh.material];
        for (const material of materials) material.dispose();
      });
    }
  }

  private build(): void {
    const data = this.data;
    this.structure = JSON.stringify([data.cast, data.sets, data.keys, data.active, data.fov, data.aspect, data.look, data.lights, data.atmosphere, data.plate, data.board?.number, data.board?.rigs]);
    this.boardRigs = [];
    this.cutaway = [];
    this.clear(this.castGroup);
    this.clear(this.setGroup);
    this.clear(this.rigGroup);
    this.setMeshes = [];
    this.objectGroups.clear();
    this.walkers = [];
    this.aids = [];
    this.marks = [];
    this.cam = null;
    this.aim = null;
    this.path = null;
    this.pathInputs = "";
    this.pathNeedsCheck = true;
    this.lookRig.apply({ look: data.look ?? "greybox", lights: data.lights ?? [], atmosphere: data.atmosphere, plate: data.plate ?? null });

    // A kit item (issue 1819) is drawn as its parts; each part picks as the item it belongs to, and
    // only the first carries the floor label, so a room reads "lobby" once rather than per wall.
    for (const [index, item] of data.sets.entries()) for (const [partIndex, set] of expandStageSet(item).entries()) {
      const picked = this.selection?.kind === "set" && this.selection.index === index;
      let parent = this.setGroup;
      if (set.group) {
        let group = this.objectGroups.get(set.group);
        if (!group) { group = new Group(); this.objectGroups.set(set.group,group); this.setGroup.add(group); }
        parent = group;
      }
      let geometry: BufferGeometry = set.shape === "sphere" ? new SphereGeometry(0.5,16,12) : set.shape === "cylinder" ? new CylinderGeometry(0.5,0.5,1,16) : new BoxGeometry(1,1,1);
      if (set.shape === "mesh" && set.vertices && set.triangles) {
        geometry.dispose();
        geometry = new BufferGeometry();
        geometry.setAttribute("position",new Float32BufferAttribute(set.vertices.flat(),3));
        geometry.setIndex(set.triangles);
        geometry.computeVertexNormals();
      }
      const box = new Mesh(geometry, this.lookRig.material(item, set, data.aspect));
      box.scale.set(set.w, set.h, set.d);
      box.position.set(set.x, (set.y ?? 0) + set.h / 2, set.z);
      if (set.rotation) box.rotation.set(...set.rotation.map(v => v * Math.PI / 180) as [number, number, number]);
      box.receiveShadow = true;
      // Glass, leaves and lampshades are not solid in any look: they neither shadow nor block a sightline.
      box.castShadow = (set.solid ?? false) && (this.lookRig.look === "greybox" || (box.material as MeshStandardMaterial).opacity === undefined || (box.material as MeshStandardMaterial).opacity === 1);
      box.userData = { solid: set.solid ?? false, label: item.name, labelled: partIndex === 0 && item.kit?.kind !== "room", up: (item.kit ? item.h + (item.y ?? 0) - (set.y ?? 0) - set.h / 2 : set.h / 2) + 0.28, pick: "set", index } satisfies PickTag & Record<string, unknown>;
      parent.add(box);
      this.setMeshes.push(box);
      // The selected set is drawn in ink, as a selected figure's ring is: the list and the floor agree.
      const edges = new LineSegments(
        new EdgesGeometry(box.geometry),
        new LineBasicMaterial({ color: picked ? INK : 0x9a9187, transparent: true, opacity: picked ? 1 : 0.6 }),
      );
      edges.raycast = noPick;
      edges.position.copy(box.position);
      edges.rotation.copy(box.rotation);
      edges.scale.copy(box.scale);
      parent.add(edges);
      // A room's walls face out on their side; the ceiling faces up (design turn 229a: the overview
      // looks into the room, dollhouse-fashion, while every lens sees the walls).
      if (item.kit?.kind === "room") {
        const side = /\b(back|front|left|right) wall\b/.exec(set.name)?.[1];
        const turn = MathUtils.degToRad(item.rotation?.[1] ?? 0);
        const out = side === "back" ? [0, -1] : side === "front" ? [0, 1] : side === "left" ? [-1, 0] : side === "right" ? [1, 0] : null;
        const ceiling = /\bceiling\b/.test(set.name);
        if (out !== null || ceiling) {
          this.cutaway.push({
            parts: [box, edges],
            normal: out === null ? null : new Vector3(out[0]! * Math.cos(turn) + out[1]! * Math.sin(turn), 0, -out[0]! * Math.sin(turn) + out[1]! * Math.cos(turn)),
            centre: new Vector3(item.x, 0, item.z),
          });
        }
      }
    }

    if (this.lookRig.look !== "greybox") {
      const bounds = new Box3();
      for (const mesh of this.setMeshes) bounds.expandByObject(mesh);
      this.lookRig.fitShadow(bounds);
      this.lookRig.aimAt((name) => {
        const mesh = this.setMeshes.find((candidate) => candidate.userData["label"] === name);
        return mesh ? new Box3().setFromObject(mesh).getCenter(new Vector3()) : null;
      });
    }

    for (const member of data.cast) {
      const from = new Vector3(member.x, member.y ?? 0, member.z);
      const to = member.to === null ? null : new Vector3(member.to[0], 0, member.to[1]);
      const walker = new Group();
      if (this.lookRig.look === "greybox") {
        for (const pose of [null, "sit", "lie"] as const) {
          const body = figure(member.colour, false, pose);
          body.userData["pose"] = pose ?? "stand";
          body.visible = pose === member.pose;
          walker.add(body);
        }
      } else {
        // Lit and Plate draw the jointed figure (issue 1821); it is posed every frame in refresh().
        const jointed = mannequin(member.colour, false);
        walker.add(jointed.root);
        walker.userData["mannequin"] = jointed;
      }
      walker.scale.setScalar((member.height ?? 1.8) / 1.8);
      walker.position.copy(from);
      // The jointed figure rides on the walker's data: replacing that data without it would leave
      // refresh() posing capsules that are not there and hiding the figure that is.
      const jointedFigure = walker.userData["mannequin"] as Mannequin | undefined;
      walker.userData = { pick: "cast", sheetId: member.sheetId, name: member.name, from: from.clone(), to: to?.clone() ?? null, ...(jointedFigure ? { mannequin: jointedFigure } : {}) } satisfies PickTag & Record<string, unknown>;
      this.castGroup.add(walker);
      this.walkers.push(walker);
      if (this.isSelected({ kind: "cast", sheetId: member.sheetId })) {
        const ring = selectionRing(0.34);
        ring.position.set(from.x, 0.015, from.z);
        this.castGroup.add(ring);
        walker.userData["ring"] = ring;
        this.aids.push(ring);
      }
      if (to !== null) {
        const end = figure(member.colour, true, member.pose);
        end.position.copy(to);
        end.userData = { pick: "walkend", sheetId: member.sheetId } satisfies PickTag;
        this.castGroup.add(end);
        this.aids.push(end);
        if (this.isSelected({ kind: "walkend", sheetId: member.sheetId })) {
          const ring = selectionRing(0.34);
          ring.position.set(to.x, 0.015, to.z);
          this.castGroup.add(ring);
          this.aids.push(ring);
        }
        const direction = to.clone().sub(from);
        if (direction.length() > 0.05) {
          const unit = direction.clone().normalize();
          const tip = to.clone().sub(unit.clone().multiplyScalar(0.18));
          const side = new Vector3(-unit.z, 0, unit.x).multiplyScalar(0.12);
          const walk = new Line(
            new BufferGeometry().setFromPoints([
              from.clone().setY(0.02),
              to.clone().setY(0.02),
              tip.clone().setY(0.02).add(side),
              to.clone().setY(0.02),
              tip.clone().setY(0.02).sub(side),
              to.clone().setY(0.02),
            ]),
            new LineDashedMaterial({ color: 0x5f6b7a, dashSize: 0.18, gapSize: 0.1, transparent: true, opacity: 0.55 }),
          );
          walk.computeLineDistances();
          walk.raycast = noPick;
          this.castGroup.add(walk);
          this.aids.push(walk);
        }
      } else if (member.ghost !== null) {
        const ghost = figure(member.colour, true, member.pose);
        ghost.position.set(member.ghost[0], 0, member.ghost[1]);
        ghost.traverse((object) => {
          object.raycast = noPick;
        });
        this.castGroup.add(ghost);
        this.aids.push(ghost);
      }
    }

    const at = this.clampAt(data.at);
    if (data.keys.length > 0) {
      const position = this.sampleCam(at, at);
      const look = this.sampleAim(at, at);
      const motion = stageRigOffset(data.rig, data.seed, data.rigIntensity, at);
      position.add(v3(motion.position));
      const body = rig(data.fov, data.aspect);
      body.position.copy(position);
      aimAt(body, look);
      body.rotateX(motion.rotation[0]);
      body.rotateY(motion.rotation[1]);
      body.rotateZ(motion.rotation[2]);
      body.userData = { pick: "rig" } satisfies PickTag;
      // The lens IS the rig: a child at local origin, identity rotation, so they cannot diverge.
      body.add(this.shot);
      this.shot.position.set(0, 0, 0);
      this.shot.rotation.set(0, 0, 0);
      this.rigGroup.add(body);
      const stem = lineBetween(new Vector3(position.x, 0, position.z), position, new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.3 }));
      this.rigGroup.add(stem);
      const foot = new Mesh(new RingGeometry(0.06, 0.1, 18), new MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.45, side: DoubleSide }));
      foot.rotation.x = -Math.PI / 2;
      foot.position.set(position.x, 0.01, position.z);
      foot.raycast = noPick;
      this.rigGroup.add(foot);
      let ring: Mesh | null = null;
      if (this.isSelected({ kind: "rig" })) {
        ring = selectionRing(0.3);
        ring.position.set(position.x, 0.015, position.z);
        this.rigGroup.add(ring);
      }
      let tether: Line | null = null;
      const anchor = this.keyAt(at).anchor;
      const subject = anchor === undefined ? null : this.subjectAt(anchor, at);
      if (subject !== null) {
        tether = lineBetween(position, subject.clone().setY(1.1), new LineBasicMaterial({ color: 0x4a6e96, transparent: true, opacity: 0.4 }));
        this.rigGroup.add(tether);
      }
      this.cam = { rig: body, stem, foot, ring, tether };

      const marker = aimMarker();
      marker.position.copy(look);
      marker.userData = { pick: "aim" } satisfies PickTag;
      this.rigGroup.add(marker);
      let aimRing: Mesh | null = null;
      if (this.isSelected({ kind: "aim" })) {
        aimRing = selectionRing(0.26);
        aimRing.position.set(look.x, 0.015, look.z);
        this.rigGroup.add(aimRing);
      }
      const sight = lineBetween(position, look, new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.28 }));
      this.rigGroup.add(sight);
      this.aim = { marker, sight, ring: aimRing };
    }

    // The board's other cameras (issue 1824): where each opens, quieter than the live one and out
    // of every lens, so the overview reads as one set covered by numbered cameras.
    for (const other of data.board?.rigs ?? []) {
      const body = rig(data.fov, data.aspect);
      body.position.set(...other.p);
      aimAt(body, new Vector3(...other.l));
      body.traverse((object) => {
        object.raycast = noPick;
        const material = (object as Mesh).material as MeshStandardMaterial | LineBasicMaterial | undefined;
        if (material !== undefined && !Array.isArray(material)) { material.transparent = true; material.opacity = 0.45; }
      });
      this.rigGroup.add(body);
      const stem = lineBetween(new Vector3(other.p[0], 0, other.p[2]), new Vector3(...other.p), new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.2 }));
      stem.raycast = noPick;
      this.rigGroup.add(stem);
      this.boardRigs.push({ object: body, number: other.number });
    }

    if (data.keys.length > 1) {
      const line = new Line(
        new BufferGeometry().setAttribute("position", new Float32BufferAttribute(new Float32Array(PATH_POINTS * 3), 3)),
        new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.38 }),
      );
      line.raycast = noPick;
      this.rigGroup.add(line);
      this.path = line;
      data.keys.forEach((key, index) => {
        const on = index === data.active;
        const mesh = new Mesh(new OctahedronGeometry(on ? 0.075 : 0.055), new MeshBasicMaterial({ color: on ? INK : 0xffffff }));
        const edge = new LineSegments(
          new EdgesGeometry(new OctahedronGeometry(on ? 0.075 : 0.055)),
          new LineBasicMaterial({ color: INK, transparent: true, opacity: on ? 1 : 0.5 }),
        );
        mesh.add(edge);
        mesh.position.copy(this.keyWorld(key, at));
        mesh.raycast = noPick;
        edge.raycast = noPick;
        this.rigGroup.add(mesh);
        this.marks.push({ index, mesh });
      });
      this.drawPath();
    }

    this.buildLabels();
    this.attachGizmo();
    if (!this.framed && this.host.clientWidth > 0) this.frame();
  }

  private makeGizmo() {
    const mount = document.createElement("div");
    mount.className = "fy-swstage__gizmo";
    mount.style.cssText = "position:absolute;right:10px;bottom:10px;width:62px;height:62px;pointer-events:auto";
    this.host.appendChild(mount);
    const scene = new Scene();
    const camera = new OrthographicCamera(-1.6, 1.6, 1.6, -1.6, 0.1, 20);
    camera.position.set(0, 0, 5);
    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.style.cssText = "display:block;cursor:pointer;width:62px;height:62px";
    renderer.setSize(62, 62, false);
    mount.appendChild(renderer.domElement);
    const knobs: Mesh[] = [];
    const axes = [
      { v: new Vector3(1, 0, 0), c: 0xb4553f },
      { v: new Vector3(0, 1, 0), c: 0x5c8551 },
      { v: new Vector3(0, 0, 1), c: 0x4a6e96 },
    ];
    for (const axis of axes) {
      for (const sign of [1, -1]) {
        const at = axis.v.clone().multiplyScalar(sign * 1.05);
        scene.add(
          new Line(
            new BufferGeometry().setFromPoints([new Vector3(), at]),
            new LineBasicMaterial({ color: axis.c, transparent: true, opacity: sign > 0 ? 0.95 : 0.35 }),
          ),
        );
        const knob = new Mesh(new SphereGeometry(0.28, 16, 12), new MeshBasicMaterial({ color: axis.c, transparent: true, opacity: sign > 0 ? 1 : 0.4 }));
        knob.position.copy(at);
        knob.userData = { direction: axis.v.clone().multiplyScalar(sign) };
        scene.add(knob);
        knobs.push(knob);
      }
    }
    const ray = new Raycaster();
    const point = new Vector2();
    renderer.domElement.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
      const bounds = renderer.domElement.getBoundingClientRect();
      point.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
      ray.setFromCamera(point, camera);
      const hit = ray.intersectObjects(knobs)[0];
      if (hit === undefined) return;
      const distance = this.view.position.distanceTo(this.controls.target);
      const direction = hit.object.userData["direction"] as Vector3;
      this.view.position.copy(this.controls.target).addScaledVector(direction, distance);
      // Straight down has no stable up vector; a hair of z keeps the horizon predictable.
      if (Math.abs(direction.y) > 0.9) this.view.position.z += 0.001;
      this.controls.update();
    });
    return { scene, camera, renderer, knobs };
  }

  private canvasPoint(event: PointerEvent | MouseEvent): void {
    const bounds = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
    this.ray.setFromCamera(this.pointer, this.view);
  }

  /** World matrices refresh on render; a pick between a rebuild and the next frame needs them now. */
  private syncPick(): void {
    this.rigGroup.updateMatrixWorld(true);
    this.castGroup.updateMatrixWorld(true);
  }

  private tagOf(object: Object3D | null): (PickTag & { name?: string }) | null {
    let current: Object3D | null = object;
    while (current !== null && current.userData["pick"] === undefined) current = current.parent;
    return current === null ? null : (current.userData as PickTag & { name?: string });
  }

  private probe(event: PointerEvent): StageSelection {
    this.syncPick();
    this.canvasPoint(event);
    const hits = this.ray.intersectObjects([...this.rigGroup.children, ...this.castGroup.children, ...this.setGroup.children], true);
    for (const hit of hits) {
      const tag = this.tagOf(hit.object);
      if (tag === null) continue;
      return selectionOf(tag);
    }
    return null;
  }

  private isSelected(candidate: StageSelection): boolean {
    const current = this.selection;
    if (current === null || candidate === null || current.kind !== candidate.kind) return false;
    if (current.kind === "rig" || current.kind === "aim") return true;
    if (current.kind === "set") return current.index === (candidate as { index: number }).index;
    return current.sheetId === (candidate as { sheetId: string }).sheetId;
  }

  private down(event: PointerEvent): void {
    // While the playblast records, the scene is the one being filed: nothing may move it.
    if (this.recordingAt !== null) return;
    // A press on a gizmo arrow is the gizmo's: it hovers the axis before the press lands, and a
    // pick or an orbit started underneath it would fight the drag for the same pointer.
    if (this.transform.dragging || this.transform.axis !== null) return;
    if (this.data.mode === "camera") {
      this.lookAround(event);
      return;
    }
    this.syncPick();
    this.canvasPoint(event);
    const rigHits = this.ray.intersectObjects(this.rigGroup.children, true);
    // The aim marker wins ties against the rig body, then anything else in the rig group.
    const first = (list: typeof rigHits, want?: PickTag["pick"]) => {
      for (const hit of list) {
        const tag = this.tagOf(hit.object);
        if (tag !== null && (want === undefined || tag.pick === want)) return tag;
      }
      return null;
    };
    // Figures win over the set they stand in; a set is picked where nothing else is.
    const tag = first(rigHits, "aim") ?? first(rigHits) ?? first(this.ray.intersectObjects(this.castGroup.children, true))
      ?? first(this.ray.intersectObjects(this.setGroup.children, true));
    if (tag === null) {
      this.orbitDrag(event);
      return;
    }
    this.selection = selectionOf(tag);
    this.events.selchange(this.selection);
    this.build();
    // A set has no gizmo to drag, and a room's massing can cover most of the view: the press picks
    // it, and the same press moved orbits, as it did before sets could be picked at all.
    if (tag.pick === "set") this.orbitDrag(event);
  }

  /** A left drag on empty space orbits — by hand, since the left button is off OrbitControls. */
  private orbitDrag(event: PointerEvent): void {
    const startX = event.clientX;
    const startY = event.clientY;
    const width = this.renderer.domElement.clientWidth || 1;
    const offset = this.view.position.clone().sub(this.controls.target);
    const start = new Spherical().setFromVector3(offset);
    let moved = false;
    const move = (next: PointerEvent) => {
      const dx = next.clientX - startX;
      const dy = next.clientY - startY;
      if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      moved = true;
      const spherical = new Spherical(start.radius, start.phi, start.theta);
      spherical.theta = start.theta - (dx / width) * Math.PI * 1.6;
      spherical.phi = Math.max(0.08, Math.min(this.controls.maxPolarAngle, start.phi - (dy / width) * Math.PI));
      this.view.position.copy(this.controls.target).add(new Vector3().setFromSpherical(spherical));
      this.controls.update();
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      this.host.style.cursor = "grab";
    };
    this.host.style.cursor = "grabbing";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  /** Camera mode: drag to pan and tilt from where the camera stands, then write the aim key. */
  private lookAround(event: PointerEvent): void {
    if (this.data.keys.length === 0 || this.cam === null || this.aim === null) return;
    const at = this.clampAt(this.data.at);
    const position = this.sampleCam(at, at);
    const direction = this.sampleAim(at, at).sub(position);
    const length = direction.length() || 1;
    const startX = event.clientX;
    const startY = event.clientY;
    const width = this.renderer.domElement.clientWidth || 1;
    let moved = false;
    const move = (next: PointerEvent) => {
      const dx = next.clientX - startX;
      const dy = next.clientY - startY;
      if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      moved = true;
      this.proxyLive = true;
      const spherical = new Spherical().setFromVector3(direction);
      spherical.theta -= (dx / width) * Math.PI;
      spherical.phi = Math.max(0.12, Math.min(Math.PI - 0.12, spherical.phi + (dy / width) * Math.PI));
      spherical.radius = length;
      const aim = position.clone().add(new Vector3().setFromSpherical(spherical));
      aimAt(this.cam!.rig, aim);
      this.aim!.marker.position.copy(aim);
      this.liveAim = aim;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      this.host.style.cursor = "grab";
      this.proxyLive = false;
      if (!moved || this.liveAim === null) return;
      this.events.autoaim(at, this.relative(this.liveAim, at));
      this.liveAim = null;
    };
    this.host.style.cursor = "grabbing";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  private track(event: MouseEvent): void {
    this.syncPick();
    this.canvasPoint(event);
    for (const hit of this.ray.intersectObjects(this.castGroup.children, true)) {
      const tag = this.tagOf(hit.object);
      if (tag !== null && tag.pick === "cast" && tag.sheetId !== undefined) {
        this.events.trackpick(tag.sheetId);
        return;
      }
    }
  }

  private attachGizmo(): void {
    if (this.recordingAt !== null) {
      this.transform.detach();
      this.transformHelper.visible = false;
      return;
    }
    const selection = this.selection;
    if (selection === null || this.data.mode === "camera") {
      this.transform.detach();
      this.transformHelper.visible = false;
      return;
    }
    const at = this.clampAt(this.data.at);
    let position: Vector3 | null = null;
    if (selection.kind === "rig") position = this.sampleCam(at, at);
    else if (selection.kind === "aim") position = this.sampleAim(at, at);
    else if (selection.kind === "set") position = null; // a set is placed from its fields; there is no gizmo on it
    else {
      const walker = this.walkers.find((candidate) => candidate.userData["sheetId"] === selection.sheetId);
      if (walker !== undefined) {
        position = selection.kind === "cast" ? walker.position.clone() : ((walker.userData["to"] as Vector3 | null) ?? walker.position).clone();
      }
    }
    if (position === null) {
      this.transform.detach();
      this.transformHelper.visible = false;
      return;
    }
    this.proxy.position.copy(position);
    this.transform.attach(this.proxy);
    this.transformHelper.visible = true;
    // Figures stay on the floor; only the camera and its aim have a height to drag.
    this.transform.showY = selection.kind === "rig" || selection.kind === "aim";
  }

  private liveProxy(): void {
    const selection = this.selection;
    if (selection === null) return;
    const p = this.proxy.position;
    if (selection.kind === "cast" || selection.kind === "walkend") {
      p.y = 0;
      return;
    }
    p.y = Math.max(0.15, Math.min(9, p.y));
    this.proxyLive = true;
    if (selection.kind === "rig" && this.cam !== null && this.aim !== null) {
      this.cam.rig.position.copy(p);
      aimAt(this.cam.rig, this.aim.marker.position);
      segment(this.cam.stem, new Vector3(p.x, 0, p.z), p);
      this.cam.foot.position.set(p.x, 0.01, p.z);
      segment(this.aim.sight, p, this.aim.marker.position);
    } else if (selection.kind === "aim" && this.aim !== null) {
      this.aim.marker.position.copy(p);
      if (this.cam !== null) {
        aimAt(this.cam.rig, p);
        segment(this.aim.sight, this.cam.rig.position, p);
      }
    }
  }

  private commitProxy(): void {
    const selection = this.selection;
    if (selection === null) return;
    this.proxyLive = false;
    const at = this.clampAt(this.data.at);
    const p = this.proxy.position.clone();
    const rounded = (value: number) => Math.round(value * 100) / 100;
    if (selection.kind === "cast") {
      const member = this.data.cast.find(f=>f.sheetId===selection.sheetId);
      const local = member?.parent ? stageWorldPoint(p.toArray(),stageObjectAt(this.data.objectMotions,member.parent,at)) : p.toArray();
      this.events.castchange(selection.sheetId, rounded(local[0]), rounded(local[2]));
      return;
    }
    if (selection.kind === "walkend") {
      this.events.walkchange(selection.sheetId, rounded(p.x), rounded(p.z));
      return;
    }
    const relative = this.relative(p, at);
    if (selection.kind === "rig") this.events.autokey(at, relative);
    else this.events.autoaim(at, relative);
  }

  /** A world point expressed the way the key at `at` stores it: an offset, when anchored. */
  private relative(point: Vector3, at: number): [number, number, number] {
    return stageKeyOffset(this.resolved(),this.keyAt(at),point.toArray(),at,this.data.durationSec).map(v=>Math.round(v*100)/100) as [number,number,number];
  }

  private label(text: string, strong: boolean): HTMLDivElement {
    const element = document.createElement("div");
    element.className = strong ? "fy-swstage__label fy-swstage__label--camera" : "fy-swstage__label";
    element.style.cssText = "position:absolute;transform:translate(-50%,-50%);white-space:nowrap;opacity:0";
    element.textContent = text;
    this.overlay.appendChild(element);
    return element;
  }

  private buildLabels(): void {
    for (const entry of this.labels) entry.element.remove();
    this.labels = [];
    for (const walker of this.walkers) {
      const element = this.label(walker.userData["name"] as string, false);
      const member = this.data.cast.find((candidate) => candidate.sheetId === walker.userData["sheetId"]);
      if (member !== undefined) {
        element.style.setProperty("--fy-cast", `#${member.colour.toString(16).padStart(6, "0")}`);
        element.dataset["cast"] = "true";
      }
      this.labels.push({ element, object: walker, up: 1.95 });
    }
    for (const mesh of this.setMeshes) {
      if (mesh.userData["labelled"] === false) continue;
      this.labels.push({ element: this.label(mesh.userData["label"] as string, false), object: mesh, up: mesh.userData["up"] as number });
    }
    if (this.cam !== null) this.labels.push({ element: this.label(this.data.board ? String(this.data.board.number) : "CAMERA", true), object: this.cam.rig, up: 0.34 });
    for (const other of this.boardRigs) this.labels.push({ element: this.label(String(other.number), true), object: other.object, up: 0.34 });
  }

  private drawLabels(lens: boolean): void {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    const point = new Vector3();
    for (const entry of this.labels) {
      if (lens || entry.object.parent === null) {
        entry.element.style.opacity = "0";
        continue;
      }
      entry.object.getWorldPosition(point);
      point.y += entry.up;
      point.project(this.view);
      if (point.z > 1) {
        entry.element.style.opacity = "0";
        continue;
      }
      entry.element.style.opacity = "1";
      entry.element.style.left = `${((point.x * 0.5 + 0.5) * width).toFixed(1)}px`;
      entry.element.style.top = `${((-point.y * 0.5 + 0.5) * height).toFixed(1)}px`;
    }
  }

  private clampAt(at: number): number {
    return Math.max(0, Math.min(this.data.durationSec, at));
  }

  /** The key nearest the playhead — what a new key inherits its aim and anchor from. */
  private keyAt(at: number): StagingKey {
    const keys = this.data.keys;
    let best = keys[0]!;
    for (const key of keys) if (Math.abs(key.t - at) < Math.abs(best.t - at)) best = key;
    return best;
  }

  /** The pair of keys around `at` and the mix between them, by time, never by index. */
  private span(at: number): { a: StagingKey; b: StagingKey; index: number; k: number } {
    const keys = this.data.keys;
    if (keys.length === 1) return { a: keys[0]!, b: keys[0]!, index: 0, k: 0 };
    let index = 0;
    while (index < keys.length - 2 && keys[index + 1]!.t <= at) index += 1;
    const a = keys[index]!;
    const b = keys[index + 1]!;
    const k = b.t === a.t ? 0 : Math.max(0, Math.min(1, (at - a.t) / (b.t - a.t)));
    return { a, b, index, k };
  }

  /** Camera position at path time `s`, with anchored subjects evaluated at `clock`. */
  private sampleCam(s: number, clock: number): Vector3 { return new Vector3(...this.sampleCamera(s, clock).p); }
  private sampleAim(s: number, clock: number): Vector3 { return new Vector3(...this.sampleCamera(s, clock).l); }
  private resolved() {
    // The evaluator caches spatial curves by key-array identity. Keep that identity through
    // refresh/path/export samples, while accepting replaced keys and in-place key edits.
    if (this.samplingKeys.length !== this.data.keys.length || this.samplingKeys.some((key, i) => key !== this.data.keys[i])) {
      this.samplingKeys = [...this.data.keys];
    }
    return { version: 1, keys: this.samplingKeys, sets: [...this.data.sets], cast: this.data.cast.map(f => ({ ...f, pose: f.pose ?? undefined, to: f.to ? [...f.to] as [number,number] : undefined })), ...(this.data.performances ? { performances: [...this.data.performances] } : {}), ...(this.data.objectMotions ? { objectMotions: [...this.data.objectMotions] } : {}) };
  }
  private sampleCamera(at: number, clock: number) {
    return sampleStageCamera(this.resolved(),at,this.data.durationSec,clock);
  }

  private subjectAt(sheetId: string, at: number): Vector3 | null {
    const walker = this.walkers.find((candidate) => candidate.userData["sheetId"] === sheetId);
    if (walker === undefined) return this.objectGroups.has(sheetId) ? new Vector3(...stageObjectAt(this.data.objectMotions,sheetId,at).p) : null;
    const member = this.data.cast.find(f => f.sheetId === sheetId)!;
    const state = stageFigureAt({ ...member, pose: member.pose ?? undefined, to: member.to ? [...member.to] : undefined }, this.data.performances, at, this.data.durationSec, this.data.objectMotions);
    return new Vector3(state.x, state.y, state.z);
  }

  private keyWorld(key: StagingKey, at: number): Vector3 {
    return new Vector3(...sampleStageCamera({...this.resolved(),keys:[key]},at,this.data.durationSec).p);
  }

  private keyLook(key: StagingKey, at: number): Vector3 {
    return new Vector3(...sampleStageCamera({...this.resolved(),keys:[key]},at,this.data.durationSec).l);
  }

  /** The true animated path: anchored keys curve around their subject rather than joining dots. */
  private drawPath(): void {
    if (!this.pathNeedsCheck || this.path === null || this.data.keys.length < 2) return;
    const { durationSec, keys, cast, sets, performances, objectMotions } = this.data;
    // The trail samples the entire shot on its own clock. Only authored motion (including
    // moving cast and set anchors) or a new line can change it, never the playhead or orbit.
    const inputs = JSON.stringify([durationSec, keys, cast, sets.map(set => set.group), performances, objectMotions]);
    if (inputs === this.pathInputs) {
      this.pathNeedsCheck = false;
      return;
    }
    const position = this.path.geometry.attributes["position"] as BufferAttribute;
    for (let index = 0; index < PATH_POINTS; index += 1) {
      // Each sample resolves its anchor at ITS OWN time: a camera riding a walker crosses the
      // set with them, and a path clocked to the playhead would draw that ride as one point.
      const t = (index / (PATH_POINTS - 1)) * this.data.durationSec;
      const point = this.sampleCam(t, t);
      position.setXYZ(index, point.x, point.y, point.z);
    }
    position.needsUpdate = true;
    this.path.geometry.computeBoundingSphere();
    this.pathInputs = inputs;
    this.pathNeedsCheck = false;
  }

  /** The viewport's data in the shape the shared posing helpers read (issue 1821). */
  private posingStaging(): ResolvedShotStaging {
    const data = this.data;
    return {
      version: 1,
      keys: [...data.keys],
      cast: data.cast.map((member) => ({ sheetId: member.sheetId, x: member.x, z: member.z, ...(member.y === undefined ? {} : { y: member.y }), ...(member.height === undefined ? {} : { height: member.height }), ...(member.facing === undefined ? {} : { facing: member.facing }), ...(member.parent === undefined ? {} : { parent: member.parent }), ...(member.pose ? { pose: member.pose } : {}), ...(member.to ? { to: [...member.to] as [number, number] } : {}) })),
      sets: [...data.sets],
      ...(data.performances ? { performances: [...data.performances] } : {}),
      ...(data.objectMotions ? { objectMotions: [...data.objectMotions] } : {}),
    };
  }

  /** Per-frame: move what exists. No geometry is created here. */
  private refresh(at: number): void {
    if (this.proxyLive) return;
    for (const [name,group] of this.objectGroups) {
      const transform = stageObjectAt(this.data.objectMotions,name,at);
      group.position.set(...transform.p);
      group.rotation.set(...transform.rotation.map(v=>v*Math.PI/180) as [number,number,number]);
    }
    for (const walker of this.walkers) {
      const member = this.data.cast.find(f => f.sheetId === walker.userData["sheetId"])!;
      const state = stageFigureAt({ ...member, pose: member.pose ?? undefined, to: member.to ? [...member.to] : undefined }, this.data.performances, at, this.data.durationSec, this.data.objectMotions);
      walker.position.set(state.x, state.y, state.z);
      walker.rotation.y = state.facing * Math.PI / 180;
      const jointed = walker.userData["mannequin"] as Mannequin | undefined;
      if (jointed === undefined) {
        // Greybox's capsules show the nearest of their three postures (issue 1821).
        const base = stageBasePose(state.pose);
        for (const body of walker.children) body.visible = body.userData["pose"] === base;
      } else {
        const staging = this.posingStaging();
        const later = stageFigureAt({ ...member, pose: member.pose ?? undefined, to: member.to ? [...member.to] : undefined }, this.data.performances, Math.min(this.data.durationSec, at + 0.05), this.data.durationSec, this.data.objectMotions);
        const moving = Math.hypot(later.x - state.x, later.z - state.z) > 0.004;
        walker.updateWorldMatrix(true, false);
        poseMannequin(jointed, state.pose, moving ? Math.sin(at * Math.PI * 3.6) : null);
        const contact = stageContactAt(staging, member.sheetId, at, this.data.durationSec);
        if (contact !== null) {
          const point = new Vector3(...contact.point);
          if (contact.side === "both") {
            const across = new Vector3(Math.cos(walker.rotation.y), 0, -Math.sin(walker.rotation.y)).multiplyScalar(0.15);
            reachMannequin(jointed, "left", point.clone().add(across));
            reachMannequin(jointed, "right", point.clone().sub(across));
          } else reachMannequin(jointed, contact.side, point);
        }
        const look = stageLookAt(staging, member.sheetId, at, this.data.durationSec);
        if (look !== null) lookMannequin(jointed, new Vector3(...look));
      }
      const ring = walker.userData["ring"] as Mesh | undefined;
      ring?.position.set(state.x, 0.015, state.z);
    }
    if (this.cam !== null && this.data.keys.length > 0) {
      const position = this.sampleCam(at, at);
      const look = this.sampleAim(at, at);
      const motion = stageRigOffset(this.data.rig, this.data.seed, this.data.rigIntensity, at);
      position.add(v3(motion.position));
      this.cam.rig.position.copy(position);
      aimAt(this.cam.rig, look);
      this.cam.rig.rotateX(motion.rotation[0]);
      this.cam.rig.rotateY(motion.rotation[1]);
      const span = this.span(at);

      this.cam.rig.rotateZ(motion.rotation[2] + stageCameraScalar(this.data.keys, this.data.keys.map(key => key.roll ?? 0), at) * Math.PI / 180);
      const defaultFocal = stagingFocalForFov(this.data.fov,this.data.aspect);
      const focal = span.a.focalMm === undefined && span.b.focalMm === undefined ? null : stageCameraScalar(this.data.keys, this.data.keys.map(key => key.focalMm ?? defaultFocal), at);
      this.focalNow = focal;
      this.shot.fov = focal === null ? this.data.fov : stagingFov(`${focal}mm`, `${this.data.aspect}:1`);
      this.shot.updateProjectionMatrix();
      segment(this.cam.stem, new Vector3(position.x, 0, position.z), position);
      this.cam.foot.position.set(position.x, 0.01, position.z);
      this.cam.ring?.position.set(position.x, 0.015, position.z);
      if (this.cam.tether !== null) {
        const anchor = this.keyAt(at).anchor;
        const subject = anchor === undefined ? null : this.subjectAt(anchor, at);
        if (subject !== null) segment(this.cam.tether, position, subject.setY(1.1));
      }
      if (this.aim !== null) {
        this.aim.marker.position.copy(look);
        this.aim.ring?.position.set(look.x, 0.015, look.z);
        segment(this.aim.sight, position, look);
      }
    }
    for (const mark of this.marks) {
      const key = this.data.keys[mark.index];
      // A marker stands where its key is, at its key's time — never where the anchor is now.
      if (key !== undefined) mark.mesh.position.copy(this.keyWorld(key, key.t));
    }
    this.drawPath();
  }

  private loop(): void {
    if (this.disposed) return;
    try {
      this.frameBody();
    } catch (error) {
      if (!this.warned) {
        this.warned = true;
        console.warn("stage frame skipped", error);
      }
    } finally {
      this.raf = requestAnimationFrame(() => this.loop());
    }
  }

  private hideStaging(hidden: boolean, capture = this.recordingAt !== null): void {
    this.host.parentElement?.toggleAttribute("data-stage-capture", capture);
    this.rigGroup.visible = !hidden;
    for (const aid of this.aids) aid.visible = !hidden;
    this.transformHelper.visible = !hidden && this.transform.object !== undefined;
  }

  private letterbox(width: number, height: number): { w: number; h: number } {
    let w = width;
    let h = Math.round(width / this.data.aspect);
    if (h > height) {
      h = height;
      w = Math.round(height * this.data.aspect);
    }
    return { w, h };
  }

  /** The orbit view; Lit with soft shading draws contact shading through a composer sized to the canvas. */
  private renderView(): void {
    // The walls the orbit camera stands behind, and every ceiling, are cut away for this view only.
    const hidden: Object3D[] = [];
    for (const wall of this.cutaway) {
      const outside = wall.normal === null || this.view.position.clone().setY(0).sub(wall.centre).dot(wall.normal) > 0;
      if (!outside) continue;
      for (const part of wall.parts) if (part.visible) { part.visible = false; hidden.push(part); }
    }
    try {
      this.renderOrbit();
    } finally {
      for (const part of hidden) part.visible = true;
    }
  }

  private renderOrbit(): void {
    if (!this.lookRig.shading) {
      this.renderer.render(this.scene, this.view);
      return;
    }
    const ratio = this.renderer.getPixelRatio();
    const width = Math.max(1, Math.round(this.renderer.domElement.width / ratio));
    const height = Math.max(1, Math.round(this.renderer.domElement.height / ratio));
    if (this.composer === null || this.composer.width !== width || this.composer.height !== height) {
      this.composer?.composer.dispose();
      this.composer = { ...stageComposer(this.renderer, this.scene, this.view, width, height), width, height };
    }
    this.composer.composer.render();
  }

  private frameBody(): void {
    const data = this.data;
    const lens = data.mode === "camera";
    this.lookRig.prepare(this.renderer);
    this.hideStaging(lens);
    const at = this.recordingAt ?? this.clampAt(data.at);
    this.refresh(at);
    if (!lens) this.controls.update();
    const canvasWidth = this.renderer.domElement.width;
    const canvasHeight = this.renderer.domElement.height;
    const ratio = this.renderer.getPixelRatio();
    if (lens) {
      const box = this.letterbox(canvasWidth, canvasHeight);
      const x = Math.round((canvasWidth - box.w) / 2);
      const y = Math.round((canvasHeight - box.h) / 2);
      // The bands outside the letterbox are black, as 229c draws Camera mode, never the last Look
      // frame: a scissored render clears only inside the scissor, so the whole canvas is cleared first.
      const clearColour = this.renderer.getClearColor(new Color());
      const clearAlpha = this.renderer.getClearAlpha();
      this.renderer.setScissorTest(false);
      this.renderer.setClearColor(0x0b0b0e, 1);
      this.renderer.clear();
      this.renderer.setClearColor(clearColour, clearAlpha);
      try {
        this.renderer.setViewport(x / ratio, y / ratio, box.w / ratio, box.h / ratio);
        this.renderer.setScissor(x / ratio, y / ratio, box.w / ratio, box.h / ratio);
        this.renderer.setScissorTest(true);
        this.renderer.render(this.scene, this.shot);
      } finally {
        this.renderer.setScissorTest(false);
        this.renderer.setViewport(0, 0, canvasWidth / ratio, canvasHeight / ratio);
      }
      this.pip.style.opacity = "0";
    } else {
      this.renderView();
      // A live lens preview, always on screen while blocking. Staging aids stay out of the lens.
      const pipWidth = Math.max(96 * ratio, Math.min(238 * ratio, canvasWidth * 0.3));
      const box = this.letterbox(pipWidth, Math.max(120 * ratio, canvasHeight * 0.32));
      const margin = 12 * ratio;
      const x = canvasWidth - box.w - margin;
      const y = margin;
      try {
        this.hideStaging(true);
        this.renderer.setViewport(x / ratio, y / ratio, box.w / ratio, box.h / ratio);
        this.renderer.setScissor(x / ratio, y / ratio, box.w / ratio, box.h / ratio);
        this.renderer.setScissorTest(true);
        this.renderer.autoClear = false;
        this.renderer.clear();
        this.renderer.render(this.scene, this.shot);
      } finally {
        this.renderer.autoClear = true;
        this.renderer.setScissorTest(false);
        this.renderer.setViewport(0, 0, canvasWidth / ratio, canvasHeight / ratio);
        this.hideStaging(false);
      }
      this.pip.style.opacity = "1";
      this.pip.style.left = `${x / ratio}px`;
      this.pip.style.top = `${(canvasHeight - y - box.h) / ratio}px`;
      this.pip.style.width = `${box.w / ratio}px`;
      this.pip.style.height = `${box.h / ratio}px`;
      // The caption names the lens the picture is drawn through (issue 1865 §7): a key's own focal
      // length rode the picture while the caption read the shot's lens field, "lens unset".
      this.pipCaption.textContent = data.board?.caption ?? `camera · ${this.focalNow === null ? data.lensLabel : `${Math.round(this.focalNow)} mm`}`;
    }
    this.drawLabels(lens);
    this.gizmo.camera.position.copy(this.view.position).sub(this.controls.target).normalize().multiplyScalar(4);
    this.gizmo.camera.up.copy(this.view.up);
    this.gizmo.camera.lookAt(0, 0, 0);
    this.gizmo.renderer.render(this.gizmo.scene, this.gizmo.camera);
  }

  /** A stable plan view, independent of the person's orbit camera and current selection. */
  private overview(renderer: WebGLRenderer): HTMLCanvasElement {
    this.refresh(0);
    this.hideStaging(false);
    this.transformHelper.visible = false;
    this.scene.updateMatrixWorld(true);
    const bounds = new Box3();
    for (const object of [...this.setMeshes, ...this.walkers]) bounds.expandByObject(object);
    const path = Array.from({ length: PATH_POINTS }, (_, index) => {
      const at = index / (PATH_POINTS - 1) * this.data.durationSec;
      const point = this.sampleCam(at, at);
      bounds.expandByPoint(point);
      return point;
    });
    if (bounds.isEmpty()) bounds.set(new Vector3(-2, 0, -2), new Vector3(2, 2, 2));
    const center = bounds.getCenter(new Vector3());
    const size = bounds.getSize(new Vector3());
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const halfHeight = Math.max(2, size.z / 2 + 1, (size.x / 2 + 1) / aspect);
    const camera = new OrthographicCamera(-halfHeight * aspect, halfHeight * aspect, halfHeight, -halfHeight, .1, size.y + 100);
    camera.position.set(center.x, bounds.max.y + 50, center.z);
    camera.up.set(0, 0, -1);
    camera.lookAt(center);
    camera.updateMatrixWorld(true);
    renderer.render(this.scene, camera);
    // Canvas strokes remain legible at any scene scale and cannot disappear behind set geometry.
    const canvas = document.createElement("canvas");
    canvas.width = renderer.domElement.width;
    canvas.height = renderer.domElement.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(renderer.domElement, 0, 0);
    const project = (point: Vector3) => {
      const screen = point.clone().project(camera);
      return [(screen.x + 1) * canvas.width / 2, (1 - screen.y) * canvas.height / 2] as const;
    };
    context.strokeStyle = new Color(PALETTE[2]!).getStyle();
    context.lineWidth = Math.max(3, canvas.width / 320);
    context.beginPath();
    path.forEach((point, index) => { const [x, y] = project(point); if (index === 0) context.moveTo(x, y); else context.lineTo(x, y); });
    context.stroke();
    context.font = `${Math.max(12, canvas.width / 80)}px sans-serif`;
    for (const walker of this.walkers) {
      const [x, y] = project(walker.getWorldPosition(new Vector3()));
      context.fillStyle = renderer.getClearColor(new Color()).getStyle();
      context.beginPath(); context.arc(x, y, 7, 0, Math.PI * 2); context.fill(); context.stroke();
      context.fillStyle = new Color(INK).getStyle();
      context.fillText(String(walker.userData["name"]), x + 11, y - 9);
    }
    return canvas;
  }

  /** Samples the actual lens and an overview for the constructing model, without filing media. */
  async inspectFrames(requested: readonly number[] = []): Promise<StageInspectionFrame[]> {
    const canvas = document.createElement("canvas");
    const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
    const width = 640, height = Math.round(width / this.data.aspect);
    renderer.setSize(width, height, false);
    renderer.setClearColor(0xe6e3dd, 1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    this.lookRig.prepare(renderer);
    const times = [...new Set([0,this.data.durationSec/2,Math.max(0,this.data.durationSec-1/30),this.data.durationSec,...this.data.keys.map(k=>k.t),...(this.data.performances??[]).flatMap(p=>p.keys.map(k=>k.t)),...(this.data.objectMotions??[]).flatMap(p=>p.keys.map(k=>k.t))])].sort((a,b)=>a-b);
    const essential = [...new Set([0,this.data.durationSec,Math.max(0,this.data.durationSec-1/30),...requested.filter(t=>t>=0&&t<=this.data.durationSec)])];
    const slots = 7-essential.length;
    const interior = times.filter(t=>!essential.includes(t));
    const samples = [...essential,...(interior.length<=slots?interior:Array.from({length:slots},(_,i)=>interior[Math.floor((i+.5)*interior.length/slots)]!))].sort((a,b)=>a-b);
    const result: StageInspectionFrame[] = [];
    try {
      for (const at of samples) {
        this.refresh(at);
        this.hideStaging(true, true);
        renderer.render(this.scene, this.shot);
        const observations: string[] = [];
        const eye=this.shot.getWorldPosition(new Vector3());
        observations.push(`Camera position ${eye.toArray().map(v=>v.toFixed(2)).join(", ")}m; vertical field of view ${this.shot.fov.toFixed(1)} degrees; near clip ${this.shot.near}m.`);
        for(const walker of this.walkers) {
          const target=walker.getWorldPosition(new Vector3()).add(new Vector3(0,(this.data.cast.find(f=>f.sheetId===walker.userData["sheetId"])?.height??1.8)*.65,0));
          const projected=target.clone().project(this.shot);
          const member=this.data.cast.find(f=>f.sheetId===walker.userData["sheetId"])!;
          const state=stageFigureAt({...member,pose:member.pose??undefined,to:member.to?[...member.to]:undefined},this.data.performances,at,this.data.durationSec,this.data.objectMotions);
          const head=walker.getWorldPosition(new Vector3()).add(new Vector3(0,1.62*stagePoseHeight(state.pose)*(member.height??1.8)/1.8,0));
          const headScreen=head.clone().project(this.shot);
          const headRay=new Raycaster(eye,head.clone().sub(eye).normalize(),0,eye.distanceTo(head)-.1);
          const headBlocked=headRay.intersectObjects(this.setMeshes.filter(mesh=>mesh.userData["solid"]===true),false)[0];
          observations.push(`${member.sheetId} head: screen (${headScreen.x.toFixed(2)}, ${headScreen.y.toFixed(2)})${headBlocked?`; sightline intersects ${headBlocked.object.userData["label"]}`:""}.`);
          const distance=eye.distanceTo(target);
          const ray=new Raycaster(eye,target.clone().sub(eye).normalize(),0,distance-.15);
          const blocked=ray.intersectObjects(this.setMeshes.filter(mesh=>mesh.userData["solid"]===true),false)[0];
          observations.push(`${walker.userData["sheetId"]}: screen (${projected.x.toFixed(2)}, ${projected.y.toFixed(2)}) where -1..1 is inside frame, distance ${distance.toFixed(2)}m${Math.abs(projected.x)>1||Math.abs(projected.y)>1||projected.z>1?"; outside frame":""}${blocked?`; sightline intersects ${blocked.object.userData["label"]}`:""}.`);
        }
        observations.push(...stageSpeedWarnings({
          cast: this.data.cast.map(member => ({ ...member, pose: member.pose ?? undefined, to: member.to ? [...member.to] : undefined })),
          performances: this.data.performances, objectMotions: this.data.objectMotions,
        }, id => this.data.cast.find(member => member.sheetId === id)?.name ?? id, this.data.durationSec));
        for(const mesh of this.setMeshes) if(new Box3().setFromObject(mesh).containsPoint(eye)) observations.push(`Camera intersects the bounds of ${mesh.userData["label"]}; inspect for intentional placement or clipping.`);
        result.push({ at, view: "camera", observations:observations.slice(0,40), png: canvas.toDataURL("image/png").split(",")[1]! });
      }
      const overview = this.overview(renderer);
      result.push({ at: 0, view: "overview", png: overview.toDataURL("image/png").split(",")[1]! });
      return result;
    } finally {
      this.hideStaging(this.data.mode === "camera");
      this.refresh(this.data.at);
      renderer.dispose();
      renderer.forceContextLoss();
    }
  }

  /**
   * A board's cut animatic (issue 1824): each member drawn in turn from its own camera into one
   * encoder job, each for its own whole frames, so every cut lands on a shot boundary to the frame.
   * The opening frame is the first member's; a board files no other stills.
   */
  async recordBoard(parts: readonly StageData[], sink: StageFrameSink, onProgress: (fraction: number) => void): Promise<{ jobId: string; openingFrame: Blob }> {
    if (parts.length === 0) throw new Error("the board has no shots to record");
    const width = 1280;
    const height = Math.max(2, Math.round((width / parts[0]!.aspect) / 2) * 2);
    const counts = parts.map((part) => stageFrameCount(part.durationSec));
    const frameCount = counts.reduce((sum, count) => sum + count, 0);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.setClearColor(0xe6e3dd, 1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    const original = this.data;
    let shaded: ReturnType<typeof stageComposer> | null = null;
    let jobId: string | null = null;
    let complete = false;
    try {
      this.recordingAt = 0;
      this.transform.detach();
      this.transformHelper.visible = false;
      jobId = await sink.start({ width, height, frameRate: STAGE_FRAME_RATE, frameCount });
      const gl = renderer.getContext();
      const pixels = new Uint8Array(width * height * 4);
      let openingFrame: Blob | null = null;
      let written = 0;
      for (const [index, part] of parts.entries()) {
        if (this.disposed) throw new Error("export stopped — the shot changed");
        this.load(part);
        this.lookRig.prepare(renderer);
        shaded?.composer.dispose();
        shaded = this.lookRig.shading ? stageComposer(renderer, this.scene, this.shot, width, height) : null;
        for (let frame = 0; frame < counts[index]!; frame += 1) {
          if (this.disposed) throw new Error("export stopped — the shot changed");
          const at = frame / STAGE_FRAME_RATE;
          this.recordingAt = at;
          this.refresh(at);
          this.hideStaging(true);
          if (shaded) shaded.composer.render(); else renderer.render(this.scene, this.shot);
          if (openingFrame === null) {
            openingFrame = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("the Stage frame could not be captured")), "image/png");
            });
          }
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          await sink.write(jobId, written, pixels.slice());
          written += 1;
          onProgress(written / frameCount);
        }
      }
      complete = true;
      return { jobId, openingFrame: openingFrame! };
    } finally {
      this.recordingAt = null;
      shaded?.composer.dispose();
      if (jobId !== null && !complete) await sink.cancel(jobId).catch(() => {});
      const pending = this.pendingData;
      this.pendingData = null;
      if (!this.disposed) {
        this.load(pending ?? original);
        this.hideStaging(this.data.mode === "camera");
      }
      renderer.dispose();
      renderer.forceContextLoss();
    }
  }

  /** Swap in another member's data and rebuild, whatever is on the stage now. */
  private load(data: StageData): void {
    this.data = data;
    this.shot.fov = data.fov;
    this.shot.aspect = data.aspect;
    this.shot.updateProjectionMatrix();
    this.build();
    if (this.recordingAt !== null) {
      this.transform.detach();
      this.transformHelper.visible = false;
    }
  }

  /**
   * Render the playblast and lens stills at export resolution, then a plan view with staging aids.
   * PNG capture stays outside the fixed-frame encoder loop (SPEC-036 R-35; issue 1043).
   */
  async record(sink: StageFrameSink, onProgress: (fraction: number) => void): Promise<{ jobId: string; openingFrame: Blob; referenceFrames: Array<StageReferenceFrame & { png: Blob }> }> {
    // Every frame is drawn in the look the pin will name: a Plate export waits for its picture.
    if (!(await this.lookRig.whenPlateReady())) throw new Error("export stopped — the plate picture did not load");
    if (this.disposed) throw new Error("export stopped — the shot changed");
    const width = 1280;
    const height = Math.max(2, Math.round((width / this.data.aspect) / 2) * 2);
    const frameCount = stageFrameCount(this.data.durationSec);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.setClearColor(0xe6e3dd, 1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // The playblast is drawn in the look on screen, and says which (issue 1825); contact shading is
    // deterministic (a fixed noise square), so the same time still renders the same pixels.
    this.lookRig.prepare(renderer);
    const shaded = this.lookRig.shading ? stageComposer(renderer, this.scene, this.shot, width, height) : null;
    let jobId: string | null = null;
    let complete = false;
    let gizmoDetached = false;
    try {
      this.recordingAt = 0;
      this.transform.detach();
      this.transformHelper.visible = false;
      gizmoDetached = true;
      jobId = await sink.start({ width, height, frameRate: STAGE_FRAME_RATE, frameCount });
      if (this.disposed) throw new Error("export stopped — the shot changed");
      const renderAt = (at: number) => {
        this.recordingAt = at;
        this.refresh(at);
        this.hideStaging(true);
        try {
          if (shaded) shaded.composer.render(); else renderer.render(this.scene, this.shot);
        } finally {
          this.hideStaging(this.data.mode === "camera");
        }
      };
      const capture = (source: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => {
        source.toBlob(blob => blob ? resolve(blob) : reject(new Error("the Stage frame could not be captured")), "image/png");
      });
      renderAt(0);
      const openingFrame = await capture(canvas);
      const gl = renderer.getContext();
      const pixels = new Uint8Array(width * height * 4);
      for (let index = 0; index < frameCount; index += 1) {
        if (this.disposed) throw new Error("export stopped — the shot changed");
        if (index > 0) renderAt(index / STAGE_FRAME_RATE);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        await sink.write(jobId, index, pixels.slice());
        onProgress((index + 1) / frameCount);
      }
      const referenceFrames: Array<StageReferenceFrame & { png: Blob }> = [];
      for (const frame of stageReferenceFrames(this.data.keys, this.data.durationSec)) {
        if (this.disposed) throw new Error("export stopped — the shot changed");
        renderAt(frame.at);
        const source = frame.kind === "overview" ? this.overview(renderer) : canvas;
        referenceFrames.push({ ...frame, png: await capture(source) });
      }
      complete = true;
      return { jobId, openingFrame, referenceFrames };
    } finally {
      this.recordingAt = null;
      this.hideStaging(this.data.mode === "camera");
      if (jobId !== null && !complete) await sink.cancel(jobId).catch(() => {});
      const pending = this.pendingData;
      this.pendingData = null;
      if (!this.disposed) {
        if (pending !== null) this.set(pending);
        else if (gizmoDetached) this.attachGizmo();
      }
      renderer.dispose();
      renderer.forceContextLoss();
    }
  }
}
