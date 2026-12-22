/**
 * Parked 787-9, in metres. Planform, station spacing and span approximate
 * Boeing D6-58333 Rev Q §2.2.2. Heights account for the shop cradles.
 * Foil sections and nacelle details are illustrative.
 */
import * as THREE from '../../vendor/three.min.js';
import { std } from './materials.js';

// [distance from centreline, leading edge x, trailing edge x, y, thickness ratio]
// Shorter stations at the outer end describe the rounded, raked wingtip.
const wing = [
  [1.2, -4.9, 8.6, 2.4, .14], [3, -3.2, 8.64, 2.55, .135],
  [6, -1.2, 8.75, 2.91, .13], [9.91, 1.42, 9.03, 3.37, .125],
  [11.4, 2.42, 9.36, 3.55, .12], [14.6, 4.57, 10.58, 3.96, .115],
  [17, 6.18, 11.55, 4.27, .11], [19, 7.52, 12.37, 4.54, .105],
  [23, 10.2, 14.0, 5.09, .10], [26, 12.22, 15.25, 5.53, .098],
  [27, 12.98, 15.67, 5.69, .096], [28, 13.85, 16.08, 5.86, .09],
  [29, 14.98, 16.9, 6.08, .084], [29.7, 16.28, 17.82, 6.32, .08],
  [30.06, 18.07, 18.26, 6.56, .065],
];
const stabilizer = [
  [.5, 27.8, 33.72, 4.38, .11], [2, 29.05, 34.46, 4.58, .1],
  [8.8, 34.8, 37.24, 5.41, .09], [9.56, 35.55, 37.56, 5.52, .085],
  [9.91, 36.38, 37.71, 5.59, .08],
];
// Vertical surfaces exchange y and z.
const fin = [
  [4.65, 22.8, 32.9, 0, .11], [6.33, 23.4, 33.82, 0, .1],
  [6.75, 25.02, 33.99, 0, .099], [7.16, 26.02, 34.15, 0, .098],
  [7.74, 26.8, 34.37, 0, .097], [14.45, 33.51, 37.09, 0, .087],
  [14.93, 34.02, 37.29, 0, .084], [15.25, 34.7, 37.44, 0, .08],
  [15.45, 35.68, 37.71, 0, .08],
];

function geometry(vertices, triangles) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(triangles);
  g.computeVertexNormals();
  return g;
}

function liftingSurface(stations, side, vertical = false) {
  const pos = [], idx = [];
  const n = 26;
  for (const [span, le, te, axis, ratio] of stations) {
    for (let i = 0; i < n; i++) {
      const theta = i * 2 * Math.PI / n;
      const u = .5 + .5 * Math.cos(theta);
      // Closed trailing edge. The lower surface of the wing is flatter.
      const h = 5 * ratio * (te - le) * (.2969 * Math.sqrt(u) - .126 * u - .3516 * u ** 2 +
        .2843 * u ** 3 - .1036 * u ** 4);
      const offset = axis + (i < n / 2 ? h : -h * (vertical ? 1 : .72));
      pos.push(le + (te - le) * u, vertical ? span : offset, vertical ? offset : side * span);
    }
  }
  const last = (stations.length - 1) * n;
  for (let j = 0; j < last; j += n) {
    for (let i = 0; i < n; i++) {
      const a = j + i, b = j + (i + 1) % n;
      idx.push(a, b, a + n, b, b + n, a + n);
    }
  }
  for (let i = 1; i < n - 1; i++) idx.push(last, last + i, last + i + 1);
  if (vertical || side < 0) idx.reverse();
  return geometry(pos, idx);
}

// Revolve a profile about x. The last rings of both exhausts carry triangular
// chevrons, with separate metal and painted shells around the recessed core.
function duct(rings, teeth = 0) {
  const n = teeth ? teeth * 4 : 48;
  const pos = [], idx = [];
  rings.forEach(([x, r, cut = 0], j) => {
    for (let i = 0; i < n; i++) {
      const a = 2 * Math.PI * i / n;
      const d = cut * (1 - Math.abs(i % 4 - 2) / 2);
      pos.push(x + d, (r - .2 * d) * Math.cos(a), (r - .2 * d) * Math.sin(a));
      if (j) {
        const k = j * n + i, b = j * n + (i + 1) % n;
        idx.push(k - n, b - n, k, b - n, b, k);
      }
    }
  });
  return geometry(pos, idx);
}

function fanBlades() {
  const vertices = [], triangles = [];
  for (let blade = 0; blade < 18; blade++) {
    for (let i = 0; i <= 5; i++) {
      const u = i / 5, r = .29 + 1.14 * u;
      const a = blade * Math.PI / 9 + u ** 2 * .5;
      const b = a + .31 - u * .08;
      const k = vertices.length / 3;
      vertices.push(1.04 + u * .04, r * Math.sin(a), r * Math.cos(a),
        1.24, r * Math.sin(b), r * Math.cos(b));
      if (i) triangles.push(k - 2, k, k - 1, k - 1, k, k + 1);
    }
  }
  return geometry(vertices, triangles);
}

function add(parent, name, shape, mat) {
  const mesh = new THREE.Mesh(shape, mat);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function nacelle(paint) {
  const engine = new THREE.Group();
  engine.name = '787 nacelle';
  const metal = std('#aab1b6', { metalness: .73, roughness: .32, side: THREE.DoubleSide });
  const dark = std('#24292f', { metalness: .32, roughness: .48, side: THREE.DoubleSide });
  add(engine, 'intake lip', duct([[.31, 1.40], [.12, 1.42], [.02, 1.5], [0, 1.59],
    [.04, 1.67], [.17, 1.76], [.36, 1.80]]), metal);
  add(engine, 'fan case', duct([[1.4, .01], [1.39, 1.46], [.31, 1.4]]), dark);
  add(engine, 'swept fan blades', fanBlades(), metal);
  add(engine, 'spinner', duct([[.40, .001], [.48, .135], [.74, .25], [1.25, .35]]), dark);
  add(engine, 'fan cowl chevrons', duct([[.36, 1.8], [.86, 1.86], [1.98, 1.86],
    [3.05, 1.78], [4.2, 1.59], [5.11, 1.42], [5.16, 1.41, .39]], 18), paint);
  add(engine, 'bypass duct', duct([[5.16, 1.41, .39], [5.05, 1.33], [4.65, 1.36],
    [4.65, .85]], 18), dark);
  add(engine, 'core chevrons', duct([[4.58, 1.05], [5.2, .96], [6.09, .73],
    [6.1, .72, .23]], 12), metal);
  add(engine, 'exhaust cone', duct([[6.10, .72, .23], [6.04, .68], [6.03, .47],
    [6.58, .32], [7.34, .02]], 12), dark);
  return engine;
}

export function addFlyingSurfaces(g) {
  const paint = std('#e1e5e6', { roughness: .32, metalness: .1, side: THREE.DoubleSide });
  const supports = std('#515b62', { roughness: .54, metalness: .34 });
  const engine = nacelle(paint);
  const fairing = add(g, 'wing body fairing', new THREE.SphereGeometry(1, 28, 12), paint);
  fairing.scale.set(9.36, 1.17, 3.16);
  fairing.position.set(3.37, 1.96, 0);
  add(g, 'vertical fin', liftingSurface(fin, 1, true), paint);
  for (const side of [1, -1]) {
    add(g, 'raked wing', liftingSurface(wing, side), paint);
    add(g, 'horizontal stabilizer', liftingSurface(stabilizer, side), paint);
    const n = side > 0 ? engine : engine.clone();
    n.position.set(-4.3, 2.1, side * 9.91);
    g.add(n);
    const pylon = [[2.7, .18, 3.38, n.position.z, .12], [3.22, -.75, 4.72, n.position.z, .1],
      [3.67, -1.86, 3.38, n.position.z, .11], [3.92, -2.51, .83, n.position.z, .1],
      [4.05, -1.9, -.48, n.position.z, .15]];
    add(g, 'engine pylon', liftingSurface(pylon, 1, true), paint);
    const foot = new THREE.CylinderGeometry(.29, .39, .14, 12).translate(0, .07001, 0);
    const column = new THREE.CylinderGeometry(.09, .23, 3.72, 12).translate(0, 1.99, 0);
    const ram = new THREE.CylinderGeometry(.072, .072, .23, 12).translate(0, 3.94, 0);
    const pad = new THREE.CylinderGeometry(.17, .12, .065, 12).translate(0, 4.055, 0);
    add(g, 'wing jack', THREE.mergeGeometries([foot, column, ram, pad]), supports).position.set(8.55, 0, side * 17);
  }
}
