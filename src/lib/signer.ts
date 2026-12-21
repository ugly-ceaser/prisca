/**
 * A realistic 3D person who performs the signs.
 *
 * The sign data is flat video tracking: left/right and up/down are good, depth is
 * not. So arm depth is worked out from the length of a real arm, finger joints may
 * only bend the way fingers bend, and hands are kept outside the body.
 *
 * World units are centimetres: x to the viewer's right, y up, z towards the viewer.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { Point } from "./landmarks";
import type { SignClip } from "./signs";
import { createHair } from "./signer-hair";
import { LOOKS, type Look } from "./signer-looks";

const { Vector3, Quaternion, Matrix4, MathUtils } = THREE;
type V = THREE.Vector3;
type Q = THREE.Quaternion;
type Side = "L" | "R";
type Pose = Map<string, Q>;

const FRAME_SECONDS = 0.05;
const FADE_SECONDS = 0.35;
const UNIT = 30; // centimetres per shoulder width in the recordings, for her size
const DATA_UPPER_ARM = 0.88;
const DATA_FOREARM = 0.86;
const SIDES: Side[] = ["L", "R"];
// A warmer smile for close-ups: mouth corners out and up, then cheeks and lower lids up, in centimetres.
const WARM_SMILE = [0.5, 0.75, 0.5, 0.12];
const SOFT_SMILE = [0.3, 0.42, 0.22, 0];
const HEAD_TILT = MathUtils.degToRad(6);
// Finger bone number → where that finger starts in the 21 hand landmarks.
const FINGERS = [1, 5, 9, 13, 17];

// Rough body shape that hands must stay outside of: centre, then radii.
const BODY_SHAPES: [V, V][] = [
  [new Vector3(0, 163, -1), new Vector3(8.5, 13, 10.5)],
  [new Vector3(0, 120, -3), new Vector3(17, 26, 13.5)],
  [new Vector3(0, 92, -2), new Vector3(19, 24, 15)],
];

// Where her arms hang when they are not signing, in recording units.
const RESTING: Record<string, Point> = {
  nose: [0, 0.57, 0],
  leftShoulder: [0.5, 0, 0], rightShoulder: [-0.5, 0, 0],
  leftElbow: [0.78, -0.8, -0.05], rightElbow: [-0.78, -0.8, -0.05],
  leftWrist: [0.86, -1.46, 0.25], rightWrist: [-0.86, -1.46, 0.25],
};

const bone = (side: Side, name: string) => `Bip01_${side}_${name}`;
const vec = (p: Point) => new Vector3(p[0], p[1], p[2]);
const clamp = MathUtils.clamp;

/** Rotation whose axes are `along`, then `across` squared up to it. */
function basis(along: V, across: V): Q {
  const x = along.clone().normalize();
  const y = across.clone().addScaledVector(x, -across.dot(x)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)));
}

const turn = (from: Q, to: Q) => to.clone().multiply(from.clone().invert());

/** The part of `q` that spins around `axis`. */
function twist(q: Q, axis: V): Q {
  const along = new Vector3(q.x, q.y, q.z).dot(axis);
  const out = new Quaternion(axis.x * along, axis.y * along, axis.z * along, q.w);
  return out.lengthSq() < 1e-8 ? out.identity() : out.normalize();
}

/** Smooth curve through four neighbouring rotations. */
function spline(a: Q, b: Q, c: Q, d: Q, t: number): Q {
  const weights = [(1 - t) ** 3, 3 * t ** 3 - 6 * t ** 2 + 4, -3 * t ** 3 + 3 * t ** 2 + 3 * t + 1, t ** 3];
  const sum = [0, 0, 0, 0];
  [a, b, c, d].forEach((q, i) => {
    const w = q.dot(b) < 0 ? -weights[i] : weights[i];
    [q.x, q.y, q.z, q.w].forEach((v, j) => (sum[j] += v * w));
  });
  return new Quaternion(...sum).normalize();
}

/** Turns recorded landmarks into rotations for her skeleton. */
class Retargeter {
  private restPosition = new Map<string, V>();
  private restTurn = new Map<string, Q>();
  private parent = new Map<string, string>();

  constructor(bones: THREE.Bone[]) {
    for (const b of bones) {
      this.restPosition.set(b.name, b.getWorldPosition(new Vector3()));
      this.restTurn.set(b.name, b.getWorldQuaternion(new Quaternion()));
      if (b.parent) this.parent.set(b.name, b.parent.name);
    }
  }

  private at(name: string) {
    const p = this.restPosition.get(name);
    if (!p) throw new Error(`The avatar has no bone called ${name}`);
    return p;
  }

  private between(a: string, b: string) {
    return this.at(b).clone().sub(this.at(a));
  }

  frames(clip: SignClip, bodyPoints: string[]): Pose[] {
    const noses = clip.body.map((b) => b[bodyPoints.indexOf("nose")]);
    const middle = (axis: 0 | 1) => noses.map((n) => n[axis]).sort((a, b) => a - b)[noses.length >> 1];
    const nose = [middle(0), middle(1)];
    const hands = { L: steady(clip.leftHand), R: steady(clip.rightHand) };
    const pushes = { L: [] as number[], R: [] as number[] };
    const build = (index: number, extra: Record<Side, number>) => {
      const turns = new Map<string, Q>();
      const overlap = { L: 0, R: 0 };
      const body = clip.body[index];
      const pitch = clamp((nose[1] - body[bodyPoints.indexOf("nose")][1]) * 1.2, -0.2, 0.2);
      const yaw = clamp((body[bodyPoints.indexOf("nose")][0] - nose[0]) * 1.2, -0.2, 0.2);
      turns.set("Bip01_Head", new Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0)));
      for (const side of SIDES) {
        const word = side === "L" ? "left" : "right";
        const { hand, weight } = hands[side][index];
        const filmed = (name: string) => vec(body[bodyPoints.indexOf(word + name)]);
        // A lowered arm hangs at her side. One whose hand was never seen is probably
        // not part of the sign, so it has to be higher to count.
        const [low, high] = hand ? [-1.2, -0.85] : [-0.8, -0.4];
        const idle = (1 - MathUtils.smoothstep(filmed("Wrist").y, low, high)) * (1 - weight);
        const joint = (name: string) => filmed(name).lerp(vec(RESTING[word + name]), idle);
        overlap[side] = this.arm(side, turns, joint, hand, weight, nose[1], extra[side], idle);
      }
      return { pose: this.toLocal(turns), overlap };
    };
    for (let i = 0; i < clip.frames; i++) {
      const { overlap } = build(i, { L: 0, R: 0 });
      for (const side of SIDES) pushes[side].push(overlap[side]);
    }
    // Move whole stretches forward together, so a hand never jolts out of the body.
    const eased = (list: number[], i: number) => {
      const near = (k: number) => Math.max(...list.slice(Math.max(0, k - 1), k + 2), 0);
      let sum = 0;
      for (let k = -2; k <= 2; k++) sum += near(clamp(i + k, 0, list.length - 1));
      return sum / 5;
    };
    return clip.body.map((_, i) => build(i, { L: eased(pushes.L, i), R: eased(pushes.R, i) }).pose);
  }

  /** Poses one arm. Returns how far its hand would have to come forward to clear the body. */
  private arm(side: Side, turns: Map<string, Q>, joint: (name: string) => V, hand: V[] | null, weight: number, noseY: number, push: number, idle: number) {
    const [upper, fore, palm] = ["UpperArm", "Forearm", "Hand"].map((n) => bone(side, n));
    const shoulder = this.at(upper);
    const restUpper = this.between(upper, fore);
    const restFore = this.between(fore, palm);
    const [a, b] = [restUpper.length(), restFore.length()];
    const [s, e, w] = [joint("Shoulder"), joint("Elbow"), joint("Wrist")];

    // Depth from arm length: the shorter a limb looks, the more it points at the camera.
    const hidden = (full: number, p: V, q: V) => Math.sqrt(Math.max(0, full ** 2 - (p.x - q.x) ** 2 - (p.y - q.y) ** 2));
    const raised = clamp((w.y + 1.15) / 0.35, 0, 1);
    const elbowZ = hidden(DATA_UPPER_ARM, s, e) * clamp((e.z - s.z) / 0.6, -0.4, 1) * UNIT * 0.9;
    const wristZ = elbowZ + hidden(DATA_FOREARM, e, w) * UNIT * (0.35 + 0.65 * raised);

    // Keep places on the face and body where they belong on her face and body.
    const noseHeight = this.at("Bip01_MNose").y - shoulder.y;
    const height = (y: number) => (y > 0 ? (y * noseHeight) / noseY : y * UNIT);
    const place = (p: V, z: number) => new Vector3(p.x * UNIT, shoulder.y + height(p.y), shoulder.z + z);
    const target = place(w, wristZ + push).sub(shoulder);
    const pole = place(e, elbowZ).sub(shoulder);

    // Two-bone reach: the elbow goes as near as it can to where it was filmed.
    const reach = clamp(target.length(), Math.abs(a - b) + 1, a + b - 0.3);
    const line = target.normalize();
    const along = (a * a - b * b + reach * reach) / (2 * reach);
    const out = pole.addScaledVector(line, -pole.dot(line));
    if (out.lengthSq() < 1) out.set(side === "L" ? 0.5 : -0.5, -1, -0.4).addScaledVector(line, -line.y);
    const elbow = line.clone().multiplyScalar(along).addScaledVector(out.normalize(), Math.sqrt(Math.max(0, a * a - along * along)));
    const wrist = line.clone().multiplyScalar(reach);
    const lower = wrist.clone().sub(elbow);
    const restHinge = restUpper.clone().cross(restFore);
    const hinge = elbow.clone().cross(lower);
    const upperTurn = turn(basis(restUpper, restHinge), basis(elbow, hinge));
    const foreTurn = turn(basis(restFore, restHinge), basis(lower, hinge));

    const palmAlong = this.between(palm, bone(side, "Finger2"));
    const palmAcross = this.between(bone(side, "Finger4"), bone(side, "Finger1"));
    const restPalm = basis(palmAlong, palmAcross);
    const loose = foreTurn.clone();
    let dataPalm: Q | null = null;
    let handTurn = loose;
    if (hand) {
      dataPalm = basis(hand[9].clone().sub(hand[0]), hand[5].clone().sub(hand[17]));
      handTurn = loose.clone().slerp(turn(restPalm, dataPalm), weight);
    }
    // Wrists only bend so far.
    const foreAxis = restFore.clone().normalize();
    const relative = foreTurn.clone().invert().multiply(handTurn);
    const spin = twist(relative, foreAxis);
    const swing = relative.multiply(spin.clone().invert());
    const bend = 2 * Math.acos(clamp(Math.abs(swing.w), 0, 1));
    const limit = MathUtils.degToRad(75);
    if (bend > limit) swing.slerp(new Quaternion(), 1 - limit / bend);
    handTurn = foreTurn.clone().multiply(swing).multiply(spin);
    // A real forearm shares the hand's twist along its length.
    foreTurn.multiply(new Quaternion().slerp(spin, 0.6));

    turns.set(upper, upperTurn);
    turns.set(fore, foreTurn);
    turns.set(palm, handTurn);
    this.fingers(side, turns, handTurn, restPalm, dataPalm, hand, weight);

    return this.overlap(side, turns, wrist.add(shoulder)) * (1 - idle);
  }

  private fingers(side: Side, turns: Map<string, Q>, handTurn: Q, restPalm: Q, dataPalm: Q | null, hand: V[] | null, weight: number) {
    const toRest = restPalm.clone().invert();
    const toData = dataPalm?.clone().invert();
    // In palm space x runs to the fingertips, y to the index side; the palm faces ±z.
    const palmZ = side === "L" ? 1 : -1;
    const bendOf = (d: V) => Math.atan2(d.z * palmZ, d.x);
    const direction = (bend: number, spread: number) =>
      new Vector3(Math.cos(bend) * Math.cos(spread), Math.sin(spread), Math.sin(bend) * palmZ * Math.cos(spread));

    FINGERS.forEach((first, finger) => {
      const names = ["", "1", "2"].map((n) => bone(side, `Finger${finger}${n}`));
      const rest = [this.between(names[0], names[1]), this.between(names[1], names[2])].map((d) =>
        d.applyQuaternion(toRest).normalize(),
      );
      rest.push(rest[1]);
      const data =
        hand && toData
          ? [0, 1, 2].map((i) => hand[first + i + 1].clone().sub(hand[first + i]).applyQuaternion(toData).normalize())
          : null;

      let goal: V[];
      if (finger === 0) {
        goal = data ?? rest;
      } else {
        const [knuckle, middle] = data ? [bendOf(data[0]), data[0].angleTo(data[1])] : [0.3, 0.35];
        const tip = data ? data[1].angleTo(data[2]) : 0.2;
        const spread = data ? clamp(Math.asin(clamp(data[0].y, -1, 1)), -0.35, 0.35) : Math.asin(rest[0].y);
        const bend1 = clamp(knuckle, -0.35, 1.6);
        const bend2 = clamp(middle, 0.03, 1.85);
        const bend3 = clamp(0.5 * tip + 0.3 * bend2, 0.02, 1.2);
        // A bent finger cannot fan sideways.
        const fan = spread * clamp(1 - bend1 / 1.8, 0.2, 1);
        goal = [bend1, bend1 + bend2, bend1 + bend2 + bend3].map((b) => direction(b, fan));
      }
      const side3 = new Vector3(0, 1, 0);
      names.forEach((name, i) => {
        const local =
          finger === 0
            ? new Quaternion().setFromUnitVectors(rest[i], goal[i])
            : turn(basis(rest[i], side3), basis(goal[i], side3));
        local.slerp(new Quaternion(), hand ? (1 - weight) * 0.8 : 0);
        turns.set(name, handTurn.clone().multiply(restPalm).multiply(local).multiply(toRest));
      });
    });
  }

  /** How far forward the hand must move so no part of it is inside the body. */
  private overlap(side: Side, turns: Map<string, Q>, wrist: V) {
    const palm = bone(side, "Hand");
    let most = 0;
    const check = (p: V) => {
      for (const [centre, radii] of BODY_SHAPES) {
        const across = 1 - ((p.x - centre.x) / radii.x) ** 2 - ((p.y - centre.y) / radii.y) ** 2;
        if (across > 0) most = Math.max(most, centre.z + radii.z * Math.sqrt(across) + 1.5 - p.z);
      }
    };
    check(wrist);
    for (let finger = 0; finger < 5; finger++) {
      const names = ["", "1", "2"].map((n) => bone(side, `Finger${finger}${n}`));
      const p = wrist.clone().add(this.between(palm, names[0]).applyQuaternion(turns.get(palm)!));
      check(p);
      const segments = [this.between(names[0], names[1]), this.between(names[1], names[2])];
      segments.push(segments[1]);
      segments.forEach((d, i) => check(p.add(d.clone().applyQuaternion(turns.get(names[i])!))));
    }
    return Math.min(most, 28);
  }

  /** World turns from the rest pose → rotations relative to each bone's parent. */
  private toLocal(turns: Map<string, Q>): Pose {
    const none = new Quaternion();
    const turnOf = (name: string | undefined): Q => {
      for (let n = name; n; n = this.parent.get(n)) {
        const t = turns.get(n);
        if (t) return t;
      }
      return none;
    };
    const pose: Pose = new Map();
    for (const [name, t] of turns) {
      const parent = this.parent.get(name);
      const restParent = (parent && this.restTurn.get(parent)) || none;
      const world = t.clone().multiply(this.restTurn.get(name)!);
      pose.set(name, turnOf(parent).clone().multiply(restParent).invert().multiply(world));
    }
    return pose;
  }
}

/** Fills frames where the camera lost a hand, easing towards a relaxed hand. */
function steady(track: (Point[] | null)[]) {
  const seen = track.flatMap((h, i) => (h ? [i] : []));
  const points = track.map((h) => h?.map(vec) ?? null);
  return track.map((_, i) => {
    if (!seen.length) return { hand: null, weight: 0 };
    const nearest = seen.reduce((best, k) => (Math.abs(k - i) < Math.abs(best - i) ? k : best));
    return { hand: points[nearest], weight: MathUtils.smoothstep(4 - Math.abs(nearest - i), 0, 4) };
  });
}

/** Standing still, arms down. */
function restingClip(bodyPoints: string[]): SignClip {
  return { frames: 1, body: [bodyPoints.map((n) => RESTING[n] ?? [0, -1.2, 0])], leftHand: [null], rightHand: [null] };
}

export type Signer = {
  /** Signs the clip `times` times, then stands at ease. */
  play(clip: SignClip, times: number): void;
  /** Holds one moment of the clip, from 0 to 1. */
  hold(clip: SignClip, moment: number): void;
  dispose(): void;
};

export async function createSigner(canvas: HTMLCanvasElement, bodyPoints: string[], look: Look, portrait = false): Promise<Signer> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  const textures = new THREE.TextureLoader();
  const load = async (name: string, colour = false) => {
    const texture = await textures.loadAsync(`/avatar/${name}.webp`);
    if (colour) texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  };
  const files = [
    `${look}/body-color`, `${look}/body-normal`, `${look}/body-roughness`,
    `${look}/head-color`, "head-normal", "head-roughness", "lashes", `${look}/extra-color`,
  ];
  let model;
  let maps: THREE.Texture[];
  try {
    [model, ...maps] = await Promise.all([
      new GLTFLoader().loadAsync(`/avatar/${look}/signer.glb`),
      ...files.map((f) => load(f, f.endsWith("color") || f === "lashes")),
    ]);
  } catch (error) {
    renderer.dispose();
    throw error;
  }

  const scene = new THREE.Scene();
  const studio = new THREE.PMREMGenerator(renderer);
  scene.environment = studio.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  studio.dispose();

  const skin = (colour: THREE.Texture, normal: THREE.Texture, roughness: THREE.Texture) =>
    new THREE.MeshStandardMaterial({ map: colour, normalMap: normal, roughnessMap: roughness });
  const materials: Record<string, THREE.Material> = {
    body: skin(maps[0], maps[1], maps[2]),
    head: skin(maps[3], maps[4], maps[5]),
    lashes: new THREE.MeshStandardMaterial({ map: maps[6], roughness: 0.9, side: THREE.DoubleSide, alphaTest: 0.35 }),
    extra: new THREE.MeshStandardMaterial({ map: maps[7], roughness: 0.72 }),
    gold: new THREE.MeshStandardMaterial({ color: "#e0aa48", metalness: 0.9, roughness: 0.32, envMapIntensity: 1.6 }),
    wrap: new THREE.MeshStandardMaterial({ color: "#1a1817", roughness: 0.75 }),
  };
  const bones: THREE.Bone[] = [];
  const person = model.scene;
  person.updateMatrixWorld(true);
  person.traverse((node) => {
    if (node instanceof THREE.Bone) bones.push(node);
    if (node instanceof THREE.Mesh) {
      node.material = materials[(node.material as THREE.Material).name];
      node.castShadow = node.receiveShadow = true;
      node.frustumCulled = false;
    }
  });
  scene.add(person);
  const hair = createHair(LOOKS[look].hair, portrait);
  scene.add(hair);
  bones.find((b) => b.name === "Bip01_Head")!.attach(hair);

  const lamps: THREE.DirectionalLight[] = [];
  const light = (colour: string, strength: number, x: number, y: number, z: number, shadows = true) => {
    const lamp = new THREE.DirectionalLight(colour, strength);
    lamp.position.set(x, y, z);
    lamp.target.position.set(0, 135, 0);
    if (shadows) {
      lamp.castShadow = true;
      lamp.shadow.mapSize.set(1024, 1024);
      Object.assign(lamp.shadow.camera, { left: -70, right: 70, top: 75, bottom: -70, near: 50, far: 600 });
      lamp.shadow.radius = 4;
      lamp.shadow.bias = -0.0006;
      lamp.shadow.normalBias = 0.4;
    }
    scene.add(lamp, lamp.target);
    lamps.push(lamp);
  };
  light("#ffe9d6", 2.1, -120, 260, 230);
  light("#dbe6ff", 0.9, 220, 150, 160, false);
  // Light from behind: daylight in the studio, violet for a portrait. Without shadows it would shine through her head.
  light(portrait ? "#c9b6ff" : "#fff1e2", portrait ? 3.4 : 2, 170, 220, -230);
  light(portrait ? "#9d8cff" : "#e3edff", portrait ? 3 : 1.4, -190, 210, -230);

  const camera = new THREE.PerspectiveCamera(20, 1, 50, 900);
  /** What the camera shows, in centimetres above the floor. */
  type View = { top: number; bottom: number };
  const frame = ({ top, bottom }: View) => {
    const middle = (top + bottom) / 2;
    camera.position.set(0, middle + 4, (top - bottom) / 2 / Math.tan(MathUtils.degToRad(10)) + 10);
    camera.lookAt(0, middle, 0);
  };
  /** Close enough to read her hands. Signs that go outside it widen it. */
  const CLOSE: View = { top: 184, bottom: 86 };
  /**
   * Head to upper torso; a narrow space shows more of her, so her arms still fit. The camera
   * never moves, only the edges of the picture do, so she looks the same at every size and
   * lines up exactly with assistant.webp.
   */
  const framePortrait = () => {
    const [eye, distance, top] = [146, 280, 188];
    const down = Math.max(70, 62 / camera.aspect);
    const across = (down * camera.aspect) / 2;
    const near = camera.near / distance;
    camera.position.set(0, eye, distance);
    camera.rotation.set(0, 0, 0);
    camera.projectionMatrix.makePerspective(-across * near, across * near, (top - eye) * near, (top - down - eye) * near, camera.near, camera.far);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  };

  const retargeter = new Retargeter(bones);
  const byName = new Map(bones.map((b) => [b.name, b]));
  const home = new Map(bones.map((b) => [b.name, { position: b.position.clone(), turn: b.quaternion.clone(), world: b.getWorldPosition(new Vector3()) }]));
  const viewOf = (clip: SignClip): View => {
    const ys = [...clip.leftHand, ...clip.rightHand].flatMap((h) => h?.map((p) => p[1]) ?? []);
    const shoulder = home.get("Bip01_L_UpperArm")!.world.y;
    const heights = ys.map((y) => shoulder + y * 38);
    return { top: Math.max(CLOSE.top, ...heights.map((y) => y + 6)), bottom: Math.max(69, Math.min(CLOSE.bottom, ...heights.map((y) => y - 6))) };
  };
  const cache = new Map<SignClip, Pose[]>();
  const posesFor = (clip: SignClip) => {
    let poses = cache.get(clip);
    if (!poses) cache.set(clip, (poses = retargeter.frames(clip, bodyPoints)));
    return poses;
  };
  const resting = posesFor(restingClip(bodyPoints))[0];

  /** Moves a face bone by a distance in world centimetres. */
  const nudge = (name: string, x: number, y: number, z = 0) => {
    const b = byName.get(name);
    if (!b?.parent) return;
    const parentTurn = b.parent.getWorldQuaternion(new Quaternion()).invert();
    const headTurn = new Quaternion().setFromRotationMatrix(byName.get("Bip01_Head")!.matrixWorld);
    const headRest = restHead.clone().invert();
    b.position.copy(home.get(name)!.position).add(new Vector3(x, y, z).applyQuaternion(headTurn.multiply(headRest)).applyQuaternion(parentTurn));
  };
  const restHead = byName.get("Bip01_Head")!.getWorldQuaternion(new Quaternion());

  let poses: Pose[] = [resting];
  let times = 0;
  let still: number | null = null;
  let started = 0;
  let from: Pose = resting;
  let current: Pose = resting;
  let view = CLOSE;
  let goalView = CLOSE;
  let fromView = CLOSE;
  let drawn = 0;
  let quality = 0;
  let measured = 0;
  let slow = 16;
  let request = 0;
  let visible = true;
  let gone = false;

  const roundSeconds = () => (poses.length - 1) * FRAME_SECONDS + FADE_SECONDS * 2;
  const signingFor = () => times * roundSeconds();

  const sample = (seconds: number): Pose => {
    const last = poses.length - 1;
    const round = roundSeconds();
    if (still === null && seconds >= signingFor()) return resting;
    const inRound = still === null ? (seconds % round) - FADE_SECONDS : still * last * FRAME_SECONDS;
    const position = clamp(inRound / FRAME_SECONDS, 0, last);
    const i = Math.min(Math.floor(position), Math.max(0, last - 1));
    const pick = (k: number) => poses[clamp(k, 0, last)];
    const out: Pose = new Map();
    for (const name of resting.keys()) {
      const [a, b, c, d] = [-1, 0, 1, 2].map((k) => pick(i + k).get(name)!);
      out.set(name, spline(a, b, c, d, position - i));
    }
    // Ease in from standing still, and back out again.
    if (still === null) {
      const outside = Math.max(-inRound, inRound - last * FRAME_SECONDS, 0) / FADE_SECONDS;
      const ease = MathUtils.smootherstep(outside, 0, 1);
      for (const [name, q] of out) q.slerp(resting.get(name)!, ease);
    }
    return out;
  };

  const render = (now: number) => {
    const time = now / 1000;
    const since = Math.max(0, time - started);
    current = sample(since);
    const blend = still === null ? MathUtils.smoothstep(since, 0, FADE_SECONDS) : 1;
    if (blend < 1) for (const [name, q] of current) q.copy(from.get(name)!.clone().slerp(q, blend));
    for (const [name, q] of current) byName.get(name)!.quaternion.copy(q);
    view = { top: MathUtils.lerp(fromView.top, goalView.top, blend), bottom: MathUtils.lerp(fromView.bottom, goalView.bottom, blend) };

    // Small signs of life: breathing, a soft smile and blinking.
    const alive = still === null ? 1 : 0;
    const breath = Math.sin(time * 1.5) * alive;
    for (const name of ["Bip01_Spine1", "Bip01_Spine2"]) {
      const b = byName.get(name)!;
      b.quaternion.copy(home.get(name)!.turn);
      b.rotateZ(breath * 0.004);
    }
    person.updateMatrixWorld(true);
    if (portrait) {
      // Head a little to one side, and never quite still.
      const sway = new THREE.Euler(Math.sin(time * 0.5) * 0.012, HEAD_TILT + Math.sin(time * 0.37) * 0.01, 0);
      byName.get("Bip01_Head")!.quaternion.multiply(new Quaternion().setFromEuler(sway));
      person.updateMatrixWorld(true);
    }
    const smile = portrait ? WARM_SMILE : SOFT_SMILE;
    const phase = time % 3.7;
    const shut = alive && phase < 0.2 ? Math.sin((phase / 0.2) * Math.PI) : 0;
    for (const [side, x] of [["L", 1], ["R", -1]] as const) {
      nudge(`Bip01_${side}EyeBlinkTop`, 0, -0.12 - 0.93 * shut, 0.1 * shut);
      nudge(`Bip01_${side}MouthCorner`, smile[0] * x, smile[1]);
      nudge(`Bip01_${side}Cheek`, 0, smile[2]);
      nudge(`Bip01_${side}EyeBlinkBottom`, 0, smile[3]);
    }

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio, [2, 1.5, 1.15, 1][quality]);
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
    }
    if (portrait) framePortrait();
    else frame(view);
    renderer.render(scene, camera);
  };
  /** Trades a little detail for smoother signing when a device can't keep up. */
  const simplify = () => {
    quality++;
    for (const lamp of lamps) {
      // First the back lights stop casting shadows, then all of them do.
      if (lamp.castShadow && (lamp.position.z < 0 || quality > 2)) lamp.castShadow = false;
    }
    hair.traverse((node) => {
      if (node instanceof THREE.InstancedMesh && quality > 1) node.count = Math.round(node.instanceMatrix.count * (quality > 2 ? 0.55 : 0.75));
    });
  };
  const loop = (now: number) => {
    request = 0;
    if (gone || !visible) return;
    if (still === null) request = requestAnimationFrame(loop);
    const gap = now - drawn;
    // Standing still needs fewer pictures a second, which saves battery.
    const resting = still === null && now / 1000 - started > signingFor();
    if (resting && gap < 30) return;
    drawn = now;
    render(now);
    if (resting || still !== null || gap > 400) return;
    slow = slow * 0.9 + gap * 0.1;
    if (++measured > 25 && slow > 30 && quality < 3) {
      simplify();
      measured = 0;
      slow = 16;
    }
  };
  const wake = () => {
    if (!request && !gone && visible) request = requestAnimationFrame(loop);
  };
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    wake();
  });
  if (portrait) render(performance.now()); // Drawn before anyone sees it.
  observer.observe(canvas);
  const resized = new ResizeObserver(wake);
  resized.observe(canvas);

  return {
    play(clip, count) {
      from = current;
      fromView = view;
      goalView = viewOf(clip);
      poses = posesFor(clip);
      times = count;
      still = null;
      started = performance.now() / 1000;
      wake();
    },
    hold(clip, moment) {
      fromView = goalView = viewOf(clip);
      poses = posesFor(clip);
      still = moment;
      wake();
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(request);
      observer.disconnect();
      resized.disconnect();
      person.traverse((node) => node instanceof THREE.Mesh && node.geometry.dispose());
      Object.values(materials).forEach((m) => m.dispose());
      hair.traverse((node) => node instanceof THREE.Mesh && (node.material as THREE.Material).dispose());
      maps.forEach((t) => t.dispose());
      scene.environment?.dispose();
      renderer.dispose();
    },
  };
}
