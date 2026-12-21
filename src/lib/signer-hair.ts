/** Curly hair for the 3D signer, made from a few hundred copies of one ringlet. */
import * as THREE from "three";

const { Vector3, MathUtils } = THREE;
type V = THREE.Vector3;

export type HairStyle = "long" | "ponytail" | "afro";

/** A curl to place: where it starts, which way it hangs, how long and how wide. */
type Curl = { at: V; along: V; length: number; width: number };
type Shape = { curls: Curl[]; under: THREE.BufferGeometry; turns: number };

/** The same "random" numbers every time, so her hair never changes between visits. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/** Reads a value between points listed as [position, value], highest position first. */
function along(table: [number, number][], at: number) {
  for (let i = 1; i < table.length; i++) {
    const [[a, x], [b, y]] = [table[i - 1], table[i]];
    if (at >= b) return MathUtils.lerp(x, y, clamp01((a - at) / (a - b)));
  }
  return table[table.length - 1][1];
}
const clamp01 = (v: number) => MathUtils.clamp(v, 0, 1);

/** One ringlet hanging down from the origin, 1 long and about 1 wide. */
function ringlet(turns: number, fine: boolean) {
  const steps = Math.round(turns * (fine ? 14 : 7));
  const sides = fine ? 4 : 3;
  const positions: number[] = [];
  const normals: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * turns * Math.PI * 2;
    const open = 0.5 * Math.min(1, t * 5 + 0.15) * (1 - 0.35 * t);
    const thick = (fine ? 0.14 : 0.18) * (1 - 0.6 * t ** 3);
    for (let k = 0; k < sides; k++) {
      // A flat-ish strand: wide along the curl's axis, thin across it.
      const around = (k / sides) * Math.PI * 2;
      const out = Math.cos(around);
      positions.push(Math.cos(angle) * (open + out * thick * 0.6), -t + (Math.sin(around) * thick) / 9, Math.sin(angle) * (open + out * thick * 0.6));
      normals.push(Math.cos(angle) * (out + 0.5), Math.sin(around), Math.sin(angle) * (out + 0.5));
    }
    if (i === steps) break;
    for (let k = 0; k < sides; k++) {
      const [a, b] = [i * sides + k, i * sides + ((k + 1) % sides)];
      index.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(index);
  return geometry;
}

/** A plain dark surface under the curls, so gaps between them look like more hair. */
function surface(rows: number, columns: number, point: (row: number, column: number) => V) {
  const positions: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= columns; c++) positions.push(...point(r / rows, c / columns).toArray());
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const a = r * (columns + 1) + c;
      index.push(a, a + columns + 1, a + 1, a + 1, a + columns + 1, a + columns + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Tilts a direction a little, so no two curls hang the same way. */
const looser = (random: () => number) => (d: V, by: number) =>
  d.add(new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(by)).normalize();

/** Loose curls from behind the ears, falling over both shoulders. */
function long(random: () => number, fuller: number): Shape {
  const loosen = looser(random);
  const wide: [number, number][] = [[172, 7.5], [166, 10.2], [158, 14], [150, 16], [142, 16], [134, 14]];
  const forward: [number, number][] = [[172, 4], [160, 6], [150, 11], [143, 18], [134, 20]];
  const back: [number, number][] = [[172, 9], [164, 11.5], [152, 12.5], [134, 13.5]];
  const spot = (y: number, angle: number, size = 1) => {
    const deep = Math.cos(angle) > 0 ? along(forward, y) : along(back, y);
    return new Vector3(Math.sin(angle) * along(wide, y) * size, y, -4.5 + Math.cos(angle) * deep * size);
  };
  // 0 is her face; hair runs from one cheek round the back to the other.
  const edge = (y: number) => MathUtils.degToRad(along([[172, 100], [163, 88], [154, 68], [134, 58]], y));
  const curls: Curl[] = [];
  for (let i = 0; i < 520 * fuller; i++) {
    const y = 169 - 27 * Math.sqrt(random()) * 0.98;
    // Most of the hair is where people can see it: at the sides.
    const angle = (edge(y) + (Math.PI - edge(y)) * random() ** 1.7) * (i % 2 ? 1 : -1);
    const length = 8 + random() * 6;
    const at = spot(y, angle, 0.86 + random() * 0.18);
    const to = spot(Math.max(y - length, 131), angle, 0.92 + random() * 0.2);
    curls.push({ at, along: loosen(to.sub(at).normalize(), 0.45), length, width: 1.9 + random() * 1.2 });
  }
  const under = surface(12, 28, (r, c) => {
    const y = 170 - r * 33;
    const start = edge(y) + 0.16;
    return spot(y, start + c * (Math.PI * 2 - start * 2), 0.84);
  });
  return { curls, under, turns: 5 };
}

/** Pulled back, then brought forward over one shoulder. */
function ponytail(random: () => number, fuller: number): Shape {
  const loosen = looser(random);
  const path = new THREE.CatmullRomCurve3(
    [[0, 165, -13], [-7, 160, -13.5], [-11.5, 151, -7], [-12.8, 142, 2], [-12, 131, 7], [-11, 121, 8]].map((p) => new Vector3(...p)),
  );
  const thick = (t: number) => 1.6 + 3.2 * Math.sin(Math.PI * clamp01(t * 0.82 + 0.06));
  const round = (t: number, angle: number, size: number) => {
    const ahead = path.getTangentAt(clamp01(t));
    const side = new Vector3(0, 0, 1).cross(ahead).normalize();
    const up = ahead.clone().cross(side);
    return path.getPointAt(clamp01(t)).addScaledVector(side, Math.cos(angle) * thick(t) * size).addScaledVector(up, Math.sin(angle) * thick(t) * size);
  };
  const curls: Curl[] = [];
  for (let i = 0; i < 280 * fuller; i++) {
    const t = random() * 0.86;
    const angle = random() * Math.PI * 2;
    const at = round(t, angle, 0.5 + random() * 0.6);
    const length = 8 + random() * 5;
    const to = round(t + length / 58, angle, 0.9 + random() * 0.4);
    curls.push({ at, along: loosen(to.sub(at).normalize(), 0.4), length, width: 1.8 + random() * 1.1 });
  }
  return { curls, under: surface(16, 10, (r, c) => round(r * 0.9, -c * Math.PI * 2, 0.72)), turns: 5 };
}

/** Short, tight curls standing out all around, behind the headband. */
function afro(random: () => number, fuller: number): Shape {
  const centre = new Vector3(0, 164.5, -5);
  const size = new Vector3(11.6, 11.2, 11);
  const lean = Math.tan(MathUtils.degToRad(27));
  const curls: Curl[] = [];
  while (curls.length < 950 * fuller) {
    const d = new Vector3().setFromSphericalCoords(1, Math.acos(1 - random() * 1.75), random() * Math.PI * 2);
    const at = d.clone().multiply(size).add(centre);
    if (at.z + 4.5 > lean * (at.y - 163.5) || at.y < 155) continue;
    const out = d.clone().add(new Vector3(random() - 0.5, random() - 0.7, random() - 0.5).multiplyScalar(0.9)).normalize();
    curls.push({ at: at.addScaledVector(d, -0.9), along: out, length: 2.4 + random() * 1.5, width: 1.7 + random() * 0.8 });
  }
  const under = surface(14, 24, (r, c) => {
    const p = new Vector3().setFromSphericalCoords(1, r * 1.95, c * Math.PI * 2).multiply(size).multiplyScalar(1.02).add(centre);
    p.z = Math.min(p.z, lean * (p.y - 163.5) - 4.7);
    return p;
  });
  return { curls, under, turns: 2.5 };
}

/** Her hair in world centimetres, for the pose the model is stored in. Close-ups need finer, fuller curls. */
export function createHair(style: HairStyle, closeUp = false): THREE.Group {
  const random = seeded(11);
  const { curls, under, turns } = { long, ponytail, afro }[style](random, closeUp ? 1.7 : 1);
  const material = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.5, envMapIntensity: 0.8 });
  const mesh = new THREE.InstancedMesh(ringlet(turns, closeUp), material, curls.length);
  const down = new Vector3(0, -1, 0);
  const turn = new THREE.Quaternion();
  const spin = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();
  const colour = new THREE.Color();
  curls.forEach((curl, i) => {
    turn.setFromUnitVectors(down, curl.along).multiply(spin.setFromAxisAngle(down, random() * Math.PI * 2));
    matrix.compose(curl.at, turn, new Vector3(curl.width, curl.length, curl.width));
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, colour.set("#1c120e").lerp(new THREE.Color("#4a2f22"), random() ** 2 * 0.8));
  });
  const shade = new THREE.Mesh(under, new THREE.MeshStandardMaterial({ color: "#0d0806", roughness: 1, side: THREE.DoubleSide, envMapIntensity: 0.2 }));
  const group = new THREE.Group();
  group.add(mesh, shade);
  group.traverse((node) => {
    node.frustumCulled = false;
    node.receiveShadow = true;
  });
  shade.castShadow = true;
  return group;
}
