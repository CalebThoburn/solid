// ---------------------------------------------------------------
// Platonic solid definitions (used only for the five named starting
// shapes; once reordered, a shape becomes a general custom polyhedron)
// ---------------------------------------------------------------
const SOLID_GEOMETRIES = {
  tetrahedron: () => new THREE.TetrahedronGeometry(2.2),
  cube: () => new THREE.BoxGeometry(2.6, 2.6, 2.6),
  octahedron: () => new THREE.OctahedronGeometry(2.2),
  dodecahedron: () => new THREE.DodecahedronGeometry(1.8),
  icosahedron: () => new THREE.IcosahedronGeometry(2.1),
};

const DUAL_MAP = {
  tetrahedron: "tetrahedron",
  cube: "octahedron",
  octahedron: "cube",
  dodecahedron: "icosahedron",
  icosahedron: "dodecahedron",
};

// The solids' corners worked out in full double precision. Three.js
// keeps geometry in 32-bit floats, so its corners are only good to about
// 7 digits (the cube's 1.3 comes back as 1.2999999523...); that error
// would carry into every shape made from them. Same corners and sizes
// as SOLID_GEOMETRIES (Three.js' own corner lists, scaled out to its
// radius; the cube is +-1.3).
const PHI = (1 + Math.sqrt(5)) / 2;
const EXACT_SOLID_CORNERS = {
  tetrahedron: { radius: 2.2, corners: [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]] },
  cube: {
    radius: null, // a box: corners at +-1.3, not scaled out
    corners: [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [1.3 * x, 1.3 * y, 1.3 * z]))),
  },
  octahedron: {
    radius: 2.2,
    corners: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
  },
  dodecahedron: {
    radius: 1.8,
    corners: [
      ...[-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z]))),
      ...[-1, 1].flatMap((a) => [-1, 1].map((b) => [0, a / PHI, b * PHI])),
      ...[-1, 1].flatMap((a) => [-1, 1].map((b) => [a / PHI, b * PHI, 0])),
      ...[-1, 1].flatMap((a) => [-1, 1].map((b) => [a * PHI, 0, b / PHI])),
    ],
  },
  icosahedron: {
    radius: 2.1,
    corners: [-1, 1].flatMap((a) =>
      [-1, 1].flatMap((b) => [
        [a, b * PHI, 0],
        [0, a, b * PHI],
        [b * PHI, 0, a],
      ]),
    ),
  },
};

// The corners of a named solid, exact, in the order Three.js lists them.
function solidCorners(name) {
  const rough = uniqueVerticesFromGeometry(SOLID_GEOMETRIES[name]());
  const spec = EXACT_SOLID_CORNERS[name];
  if (!spec) return rough;
  const exact = spec.corners.map(([x, y, z]) => {
    const v = new THREE.Vector3(x, y, z);
    return spec.radius ? v.setLength(spec.radius) : v;
  });
  // each of Three.js' corners swapped for the exact one it rounds to
  return rough.map((r) => {
    let best = null,
      bestD = Infinity;
    exact.forEach((e) => {
      const d = e.distanceTo(r);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    });
    return bestD < 1e-4 ? best.clone() : r;
  });
}

function roundKey(v) {
  return v.x.toFixed(4) + "," + v.y.toFixed(4) + "," + v.z.toFixed(4);
}

function uniqueVerticesFromGeometry(geometry) {
  const posAttr = geometry.attributes.position;
  const seen = new Set();
  const verts = [];
  for (let i = 0; i < posAttr.count; i++) {
    // Rounding is only used to recognise repeats of the same corner;
    // the stored coordinates stay unrounded. Rounding the coordinates
    // themselves (as this used to) knocks a solid's faces slightly
    // off true planes, and that error then compounds with every
    // stellation.
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const key = x.toFixed(4) + "," + y.toFixed(4) + "," + z.toFixed(4);
    if (!seen.has(key)) {
      seen.add(key);
      verts.push(new THREE.Vector3(x, y, z));
    }
  }
  return verts;
}
