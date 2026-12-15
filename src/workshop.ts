import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  Float32BufferAttribute,
  SphereGeometry,
  MeshStandardMaterial,
  TorusGeometry,
  Mesh,
  Group,
  Scene,
  OrthographicCamera,
  WebGLRenderer,
  HemisphereLight,
  DirectionalLight,
  Vector3,
  Box3,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { LandscapeAssetKind } from "./TrackCanvas.js";
import type { TrainStyle } from "./track-model.js";

export type Finish = "wood" | "country" | "night";
export const finishes = { wood: "Wooden toys", country: "Countryside", night: "Night express" };
type Vehicle = `${TrainStyle}-${"engine" | "coach"}`;
type Model = LandscapeAssetKind | Vehicle;
const ink = "#23333c",
  brass = "#ffb735",
  red = "#db4031",
  birch = "#edba7e",
  cream = "#fff1ce",
  bark = "#865033",
  green = "#36795a";

// All pieces share a Y-up bench. Bake paint into one mesh per design.
class Bench {
  parts: BufferGeometry[] = [];
  lit = new Set<BufferGeometry>();
  glass: string;
  detail: boolean;
  constructor(finish: Finish = "wood") {
    this.glass = finish === "night" ? "#ffcd63" : "#254755";
    this.detail = finish !== "wood";
  }
  paint(shape: BufferGeometry, colour: string, x: number, y: number, z: number, rx = 0, rz = 0) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    g.rotateX(rx).rotateZ(rz).translate(x, y, z);
    const tint = new Color(colour);
    const colours = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colours.length; i += 3) tint.toArray(colours, i);
    g.setAttribute("color", new Float32BufferAttribute(colours, 3));
    if (this.glass === "#ffcd63" && (colour === this.glass || colour === "#ffe392"))
      this.lit.add(g);
    this.parts.push(g);
  }
  block(
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0.25,
    tilt = 0,
  ) {
    this.paint(new RoundedBoxGeometry(w, h, d, 1, r), c, x, y, z, 0, tilt);
  }
  drum(
    c: string,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    top = r,
    axis: "x" | "y" | "z" = "y",
  ) {
    this.paint(
      new CylinderGeometry(top, r, h, 16),
      c,
      x,
      y,
      z,
      axis === "z" ? Math.PI / 2 : 0,
      axis === "x" ? -Math.PI / 2 : 0,
    );
  }
  bead(c: string, x: number, y: number, z: number, r: number, h = r, d = r) {
    this.paint(new SphereGeometry(1, 14, 10).scale(r, h, d), c, x, y, z);
  }
  finish() {
    // Batch the luminous surfaces separately so windows still glow in shade.
    const solid = this.parts.filter((part) => !this.lit.has(part));
    const geometry = mergeGeometries([...solid, ...this.lit]);
    if (this.lit.size) {
      const offset = solid.reduce((n, part) => n + part.attributes.position.count, 0);
      geometry.addGroup(0, offset, 0);
      geometry.addGroup(offset, geometry.attributes.position.count - offset, 1);
    }
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!,
      centre = box.getCenter(new Vector3());
    geometry.translate(-centre.x, -box.min.y, -centre.z);
    return geometry;
  }
}

function vehicle(b: Bench, style: TrainStyle, engine: boolean) {
  const paint = {
    classic: red,
    freight: "#ee762b",
    city: "#008c91",
    passenger: "#275395",
    bullet: cream,
    tram: "#af2840",
  }[style];
  const length = engine ? 38 : 36;
  b.block(ink, 0, 5, 0, length, 3, 15, 1);
  b.block(style === "classic" ? green : paint, 0, 7, 0, length, 2, 16, 0.6);
  for (const side of [-1, 1]) {
    for (const x of engine && style === "classic" ? [-12, -2, 10] : [-12, -6, 6, 12]) {
      const r = style === "classic" && engine ? 4.7 : 3.3;
      b.drum(ink, x, r, side * 7.6, r, 2.4, r, "z");
      b.drum(style === "classic" ? red : "#849298", x, r, side * 8.9, r * 0.73, 0.5, r * 0.73, "z");
      b.drum(brass, x, r, side * 9.3, 1, 0.6, 1, "z");
    }
    if (engine && style === "classic") b.block(birch, -1, 4.7, side * 9.7, 23, 1, 0.6);
  }
  if (style === "classic" && engine) {
    b.drum(red, 6, 14, 0, 7, 23, 7, "x");
    for (const x of [-2, 10, 16]) b.drum(brass, x, 14, 0, 7.2, 1.4, 7.2, "x");
    b.drum(ink, 17.8, 14, 0, 6.6, 1.5, 6.6, "x");
    b.drum(ink, 11, 23, 0, 2.4, 8, 4);
    b.drum(red, 11, 27, 0, 4.4, 1.5);
    b.bead(brass, 1, 21, 0, 2.8, 4);
    b.block(red, -11, 16, 0, 14, 18, 16, 1);
    b.block(ink, -11, 26, 0, 17, 3, 19, 1.4);
    for (const s of [-1, 1]) {
      b.drum(brass, -11, 19, s * 8, 4.6, 0.6, 4.6, "z");
      b.drum(b.glass, -11, 19, s * 8.4, 3.6, 0.5, 3.6, "z");
    }
  } else if (style === "classic") {
    for (const x of [-13, -5, 5, 13])
      for (const s of [-1, 1]) b.block(green, x, 12, s * 7, 2, 10, 1.5);
    for (const [z, y] of [
      [-3.5, 11],
      [3.5, 11],
      [0, 17],
    ]) {
      b.drum(bark, 0, y, z, 3.5, 33, 3.5, "x");
      b.drum(birch, 0, y, z, 2.9, 33.2, 2.9, "x");
    }
  } else if (style === "freight" && !engine) {
    b.block("#346897", 0, 15, 0, 33, 15, 15, 1);
    for (let x = -15; x <= 15; x += 3) b.block("#548aba", x, 15, 0, 1, 14, 16);
  } else {
    const nose = engine && style === "bullet";
    const cab = engine && style === "freight";
    const w = nose ? 26 : cab ? 15 : length - 1,
      x = nose ? -6 : cab ? -9 : 0;
    if (nose) b.bead(cream, 5, 11, 0, 15, 7, 8);
    if (cab) {
      b.block(paint, 7, 12, 0, 22, 10, 14, 1);
      for (let i = 0; i < 6; i++) b.block(ink, 4 + i * 2, 13, 0, 1, 5, 14.4);
    }
    b.block(paint, x, 14, 0, w, 15, 16, 2);
    b.block(style === "bullet" ? red : cream, x, 11, 0, w + 0.2, 1.6, 16.3);
    b.block(b.glass, x, 17, 0, w + 0.2, 6, 16.2, 1.3);
    for (let i = -w / 2 + 1; i < w / 2; i += 6) b.block(paint, x + i, 17, 0, 1, 7, 16.5);
    b.block(style === "tram" ? brass : cream, x, 21, 0, w, 3, 16, 1.5);
    if (style === "city" || style === "tram") {
      b.block(ink, 0, 24, 0, 9, 0.8, 1, 0.2, 0.4);
      b.block(ink, 0, 27, 0, 9, 0.8, 1, 0.2, -0.4);
      b.block(ink, -4, 28.6, 0, 1, 0.7, 12);
    }
    if (b.detail)
      for (const end of [-1, 1]) b.block(ink, x + end * (w / 2 - 3), 14, 0, 3.6, 11, 16.4);
  }
  if (engine) for (const side of [-1, 1]) b.drum("#ffe392", 19, 9, side * 5, 1.45, 1.4, 1.45, "x");
}

// Width, floors, facade, roof, street frontage.
const buildings = {
  house: [20, 1, cream, red],
  cottage: [16, 1, "#e8ae63", green],
  townhouse: [14, 3, "#ce7358", ink],
  "large-house": [32, 2, "#abc4ce", ink],
  "family-house": [26, 1, "#81b5a2", red],
  "two-storey-house": [20, 2, cream, "#497496"],
  "apartment-block": [32, 4, "#d88158", ink],
  bungalow: [32, 1, "#f7d392", bark],
  shop: [34, 2, cream, red],
  office: [20, 4, "#8cb9c7", ink],
  shopfront: [18, 2, "#f2ae80", green],
  "office-block": [34, 5, "#79a2b8", ink],
  skyscraper: [17, 9, "#79a2b8", ink],
  kiosk: [14, 1, "#84c4aa", red],
  "corner-shop": [24, 3, "#e69a54", green],
  "retail-block": [38, 2, "#c55d43", brass],
  factory: [24, 2, "#bd6542", ink],
  warehouse: [36, 1, "#89ab97", ink],
  "industrial-unit": [23, 1, "#95aab4", red],
  works: [32, 2, "#ce884f", ink],
  "factory-complex": [40, 2, "#d1795f", green],
  "industrial-tower": [15, 5, "#aa6651", ink],
} as const;
function building(b: Bench, k: keyof typeof buildings) {
  const [w, f, c, roof] = buildings[k],
    h = f * 10 + 2,
    d = 16;
  const retail = ["shop", "shopfront", "kiosk", "corner-shop", "retail-block"].includes(k);
  const mill = [
    "factory",
    "warehouse",
    "industrial-unit",
    "works",
    "factory-complex",
    "industrial-tower",
  ].includes(k);
  const flat = retail || f >= 4 || k === "office";
  b.block(c, 0, h / 2, 0, w, h, d, 0.55);
  b.block(bark, 0, 1, 0, w + 0.5, 2, d + 0.5);
  if (flat) {
    b.block(roof, 0, h + 0.5, 0, w + 2, 1.6, d + 2);
    b.block(cream, -w * 0.22, h + 2, -2, w * 0.4, 2.5, 7);
    if (k === "skyscraper") b.drum(ink, -w * 0.22, h + 8, -2, 0.45, 13);
  } else {
    const pitch = w > 25 ? 0.32 : 0.54;
    const rise = (w / 2) * Math.tan(pitch);
    for (const s of [-1, 1])
      b.block(
        roof,
        (s * w) / 4,
        h + rise / 2,
        0,
        w / 2 / Math.cos(pitch) + 2,
        2,
        d + 3,
        0.4,
        -s * pitch,
      );
    for (let i = 0; i < 8; i++)
      b.block(c, 0, h + (rise * (i + 0.5)) / 8, 0, (w * (8 - i)) / 8, rise / 8 + 0.1, d, 0.05);
    if (!mill) b.block(bark, w * 0.28, h + rise * 0.6, -4, 3, 8, 3);
  }
  const n = Math.floor(w / 6);
  for (let j = 0; j < f; j++) {
    const y = 6 + j * 10;
    if (b.detail) b.block(cream, 0, y + 4.4, 0, w + 0.5, 0.55, d + 0.5);
    for (let i = 0; i < n; i++) {
      const x = ((i - (n - 1) / 2) * w) / n;
      b.block(b.glass, x, y, 0, 4, 5, d + 0.3);
      if (b.detail) {
        b.block(cream, x, y, 0, 0.4, 5, d + 0.6);
        b.block(cream, x, y - 2.5, 0, 4.8, 0.5, d + 0.8);
      }
    }
    for (const z of [-4, 3]) b.block(b.glass, 0, y, z, w + 0.3, 5, 3.7);
  }
  b.block(mill ? ink : roof, 0, 4.3, 8.5, mill ? 10 : 4.7, 8.6, 1);
  if (mill) {
    for (let i = 0; i < 4; i++) b.block("#89969a", 0, 1 + i * 2, 9, 9, 1.7, 0.3);
    if (k !== "warehouse" && k !== "industrial-unit")
      for (let i = 0; i < (k === "factory-complex" ? 3 : 1); i++) {
        const x = -w * 0.33 + i * 6;
        b.drum(bark, x, h, -5, 2.65, h * 2, 2);
        b.drum(cream, x, h * 1.85, -5, 2.3, 2);
      }
  } else b.bead(brass, 1.4, 4, 9, 0.4);
  if (retail)
    for (let i = 0; i < 9; i++)
      b.block(i % 2 ? cream : roof, ((i - 4) * w) / 9, 9.5, 10, w / 9, 1.6, 5);
}

function scenery(b: Bench, k: LandscapeAssetKind) {
  if (Object.hasOwn(buildings, k)) return building(b, k as keyof typeof buildings);
  switch (k) {
    case "tree":
    case "pine":
      b.drum(bark, 0, 6, 0, 2, 12, 1.5);
      if (k === "pine")
        for (let i = 0; i < 3; i++)
          b.drum([green, "#388a68", "#54a374"][i], 0, 12 + i * 6, 0, 10 - i * 1.8, 14, 0.35);
      else {
        b.bead("#73a845", 0, 17, 0, 10, 12);
        if (b.detail) for (const x of [-6, 6]) b.bead("#558d45", x, 15, 1, 6, 7);
        for (const [x, y, z] of [
          [4, 17, 9],
          [-4, 21, 8],
          [6, 24, -4],
          [-8, 14, -5],
        ])
          b.bead(red, x, y, z, 1.35);
      }
      break;
    case "bush":
    case "large-bush":
      for (let i = -1; i <= 1; i++) b.bead(i ? green : "#83b641", i * 6, 4, i * 2, 6, i ? 5 : 9);
      if (k === "large-bush") b.bead("#84ac58", -2, 6, 5, 5, 7);
      break;
    case "rock":
      b.paint(new DodecahedronGeometry(7).scale(1, 0.75, 1.25), "#929696", 0, 4, 0);
      break;
    case "logs":
      for (const [x, y] of [
        [-3, 3],
        [3, 3],
        [0, 8],
      ]) {
        b.drum(bark, x, y, 0, 3, 15, 3, "z");
        b.drum(birch, x, y, 0, 2.5, 15.2, 2.5, "z");
      }
      break;
    case "lighthouse":
      b.drum(birch, 0, 1, 0, 10, 2, 9.5);
      b.drum(cream, 0, 14, 0, 8, 24, 5);
      // Thin painted bands follow the taper of the turned tower.
      for (const y of [10, 20])
        b.paint(new CylinderGeometry(8.1 - y / 8, 8.6 - y / 8, 4, 16, 1, true), red, 0, y, 0);
      b.block(green, 0, 5, 7.5, 4, 6, 1.2, 0.5);
      b.bead(brass, 1, 4.7, 8.2, 0.4);
      b.drum(ink, 0, 26.5, 0, 6.5, 1.5);
      b.drum("#ffe392", 0, 30, 0, 4, 6);
      for (const side of [-1, 1]) {
        b.drum(ink, side * 4, 30, 0, 0.45, 6);
        b.drum(ink, 0, 30, side * 4, 0.45, 6);
        if (b.detail) {
          b.drum(ink, 0, 15, side * 6.3, 1.7, 0.6, 1.7, "z");
          b.drum(b.glass, 0, 15, side * 6.6, 1.2, 0.3, 1.2, "z");
        }
      }
      b.drum(red, 0, 34.5, 0, 6, 4, 0.8);
      b.bead(brass, 0, 36.8, 0, 1);
      break;
    case "stump":
      b.drum(bark, 0, 3, 0, 6, 6, 5);
      b.drum(birch, 0, 6, 0, 4.5, 0.4);
      break;
    case "flowers":
    case "purple-flowers":
    case "mushrooms":
    case "carrots":
    case "bamboo":
      for (let i = -1; i <= 1; i++) {
        const x = i * 4,
          z = i === 0 ? -3 : 1,
          h = i ? 7 : 11;
        if (k === "mushrooms") {
          b.drum(cream, x, h / 4, z, 1.4, h / 2);
          b.bead(red, x, h / 2, z, 3, 2);
          b.bead(cream, x, h / 2 + 1, z + 2.4, 0.5);
        } else if (k === "carrots") {
          b.drum("#ed722c", x, 4, z, 0.3, 8, 2);
          b.bead(green, x, 9, z, 1, 3);
        } else if (k === "bamboo") {
          b.drum(green, x, h, z, 1, h * 2);
          for (let j = 1; j <= 3; j++) b.drum("#98b848", x, (j * h) / 2, z, 1.2, 0.7);
        } else {
          b.drum(green, x, h / 2, z, 0.45, h);
          for (let a = 0; a < 6; a++)
            b.bead(
              k === "flowers" ? brass : "#b67bbb",
              x + 1.6 * Math.cos((a * Math.PI) / 3),
              h + 1.6 * Math.sin((a * Math.PI) / 3),
              z,
              1.2,
            );
          b.bead(cream, x, h, z + 0.5, 1.1);
        }
      }
      break;
    case "cactus":
      b.bead(green, 0, 9, 0, 3, 10);
      for (const s of [-1, 1]) {
        b.block(green, s * 3, 7 + s, 0, 7, 3, 3, 1.5);
        b.bead(green, s * 6, 10 + s, 0, 1.65, 4);
      }
      b.bead(red, 0, 19, 0, 1.5);
      break;
    case "campfire":
      for (let i = 0; i < 9; i++)
        b.bead("#898780", 6 * Math.cos(i * 0.7), 1, 6 * Math.sin(i * 0.7), 2, 1.5);
      b.drum(red, 0, 6, 0, 4, 12, 0);
      b.drum(brass, 0, 4, 2, 3, 8, 0);
      break;
    case "pumpkin":
    case "melon":
      for (let i = 0; i < 8; i++)
        b.bead(
          k === "melon" ? (i % 2 ? green : "#8ab850") : "#ed842d",
          3 * Math.cos(i * 0.785),
          5,
          3 * Math.sin(i * 0.785),
          3,
          5,
        );
      b.drum(green, 0, 10, 0, 1, 3);
      break;
    case "tent":
      for (const s of [-1, 1]) b.block(brass, s * 4, 6, 0, 15, 1, 20, 0.25, -s * 0.98);
      b.block(bark, 0, 6, 0, 0.7, 12, 1);
      break;
    case "parasol":
      b.drum(bark, 0, 9, 0, 0.6, 18);
      b.drum(red, 0, 17, 0, 10, 5, 0.3);
      b.drum(cream, 0, 16, 0, 7.7, 1, 6);
      break;
    case "sign":
      b.block(bark, 0, 6, 0, 1.5, 12, 1.5);
      b.block(red, 0, 11, 0, 13, 5, 1.8);
      b.block(cream, 0, 11, 1, 8, 1, 0.5);
      break;
    case "planter":
      b.block(bark, 0, 3, 0, 16, 6, 8);
      for (let i = -1; i <= 1; i++) b.bead(green, i * 5, 6, 0, 3.5);
      break;
    case "tank":
      b.drum("#78989e", 0, 8, 0, 8, 16);
      b.bead(cream, 0, 16, 0, 8, 3);
      b.drum(red, 0, 11, 0, 8.1, 2);
      break;
    case "cooling-tower":
      b.drum("#adaba1", 0, 10, 0, 12, 20, 7);
      b.drum("#adaba1", 0, 24, 0, 7, 8, 9);
      b.drum(ink, 0, 28, 0, 8, 0.2);
      break;
  }
}

const cache = new Map<string, BufferGeometry>();
export function modelGeometry(kind: Model, finish: Finish) {
  const key = finish + kind;
  let geo = cache.get(key);
  if (!geo) {
    const b = new Bench(finish);
    if (kind.endsWith("-engine") || kind.endsWith("-coach"))
      vehicle(b, kind.split("-")[0] as TrainStyle, kind.endsWith("-engine"));
    else scenery(b, kind as LandscapeAssetKind);
    geo = b.finish();
    if (!kind.endsWith("-engine") && !kind.endsWith("-coach")) {
      const size = geo.boundingBox!.getSize(new Vector3());
      const s = 1 / Math.max(size.x, size.y, size.z);
      geo.scale(s, s, s);
    }
    cache.set(key, geo);
  }
  return geo;
}

// Share a single offscreen renderer across the parts drawer and welcome scene.
let renderer: WebGLRenderer | undefined;
const pictures = new Map<string, string>();
const paint = new MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
const litPaint = [
  paint,
  new MeshStandardMaterial({ vertexColors: true, emissive: "#ffad42", emissiveIntensity: 1.35 }),
];
export function modelMaterial(geometry: BufferGeometry) {
  return geometry.groups.length ? litPaint : paint;
}
export function picture(kind: LandscapeAssetKind | "welcome", finish: Finish) {
  const key = kind + finish;
  const previous = pictures.get(key);
  if (previous) return previous;
  renderer ??= new WebGLRenderer({ alpha: true, antialias: true });
  const hero = kind === "welcome",
    night = finish === "night";
  renderer.setSize(hero ? 960 : 150, hero ? 600 : 150);
  const scene = new Scene();
  const sun = new DirectionalLight(night ? "#ffeac2" : "#fff1d7", 2.4);
  sun.position.set(6, 10, 5);
  scene.add(sun, new HemisphereLight("#fffaff", "#b99b87", 1.85));
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 800);
  const add = (id: Model, x: number, y: number, z: number, scale: number, angle = 0) => {
    const geometry = modelGeometry(id, finish);
    const mesh = new Mesh(geometry, modelMaterial(geometry));
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(scale);
    mesh.rotation.y = angle;
    scene.add(mesh);
  };
  const decor = new Group();
  if (hero) {
    const b = new Bench();
    b.drum(bark, 0, -5, 0, 81, 8, 82);
    b.drum(birch, 0, -2, 0, 82, 4);
    b.drum(night ? "#2d5a58" : "#97bc69", 0, 0, 0, 81, 2);
    b.drum(birch, 0, 2, 0, 70, 3);
    b.drum(night ? "#2d5a58" : "#97bc69", 0, 3, 0, 48, 1.5);
    for (const r of [52, 66])
      b.paint(new TorusGeometry(r, 1, 8, 100), bark, 0, 3.55, 0, Math.PI / 2);
    const base = new Mesh(b.finish(), paint);
    base.position.y = -9;
    decor.add(base);
    scene.add(decor);
    add("house", 5, 4, -7, 42, -0.22);
    add("pine", -22, 4, -9, 48);
    add("pine", -33, 4, 4, 30);
    add("tree", 30, 4, 6, 27);
    add("bush", 19, 4, 16, 14);
    add("flowers", -8, 4, 24, 10);
    add("bush", -21, 4, 19, 17);
    add("classic-engine", 25, 4, 54, 1, 0.43);
    add("classic-coach", -17, 4, 56, 1, -0.29);
    camera.position.set(75, 86, 180);
  } else {
    add(kind, 0, 0, 0, 1);
    camera.position.set(2, 1.7, 3.5);
  }
  const bounds = new Box3().setFromObject(scene);
  const centre = bounds.getCenter(new Vector3());
  camera.lookAt(centre);
  camera.updateMatrixWorld();
  const projected = bounds.applyMatrix4(camera.matrixWorldInverse);
  const span = projected.getSize(new Vector3());
  const w = hero ? 91 : Math.max(span.x, span.y) * 0.55;
  const h = hero ? w * 0.625 : w;
  camera.left = -w;
  camera.right = w;
  camera.top = h;
  camera.bottom = -h;
  if (hero) {
    camera.top -= 3;
    camera.bottom -= 3;
  }
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  const image = renderer.domElement.toDataURL();
  pictures.set(key, image);
  decor.children.forEach((child) => (child as Mesh).geometry.dispose());
  return image;
}
