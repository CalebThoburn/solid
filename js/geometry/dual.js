// ---------------------------------------------------------------
// Dual polyhedron computation (general, for any custom polyhedron -
// including non-convex/star polyhedra such as the great dodecahedron).
//
// Every face becomes a point (by polar reciprocation, below) and every
// loop of faces around a corner becomes a face. The loop is walked by
// crossing edges: from a face, step over one of its edges at the corner
// to the face it is paired with there, and so on until back at the start.
// The cyclic order MUST come from these shared edges, not from sorting by
// angle - angle-sorting only works for convex shapes; walking edges is
// what gives the great dodecahedron's dual its pentagram faces.
//
// Pairing faces at edges:
//  - an edge with an odd number of faces leaves one without a partner,
//    so such a shape has no dual and is refused;
//  - an edge with two faces pairs them;
//  - at an edge with 4, 6, ... faces, the wedges of space between them
//    (going round the edge) alternate solid and cavity, solid meaning a
//    point there is behind an odd number of faces (even-odd rule). Each
//    face pairs with its neighbour across its solid wedge. Faces are never
//    flipped or cut for this: the rule only chooses partners.
// A corner whose faces form several loops gives one dual face per loop.
// Faces stacked at the same angle on an edge leave the pairing undecided,
// so those shapes are refused too. Nothing partial is ever returned.
// ---------------------------------------------------------------

// Why the last computeDualPolyhedron call found no dual (null if it did):
// "odd", "stacked", "repeat", "loop" or "centre".
let lastDualRefusal = null;

// Number of edges (unordered pairs of consecutive corners) that an odd
// number of faces run along.
function oddFaceEdgeCount(facePolygons) {
  let odd = 0;
  dualEdgeFaces(facePolygons).forEach((list) => {
    if (list.length % 2) odd++;
  });
  return odd;
}

// "a_b" (a < b) -> [{ face, forward }], one per face running along it;
// forward says the face walks it from a to b.
function dualEdgeFaces(facePolygons) {
  const edges = new Map();
  facePolygons.forEach((poly, fi) => {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      if (a === b) continue;
      const key = a < b ? a + "_" + b : b + "_" + a;
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push({ face: fi, forward: a < b });
    }
  });
  return edges;
}

// Is p inside polygon poly (nonzero winding, as faces are drawn), seen
// along its plane normal? Returns null when p is too near the outline to
// call.
function dualPointInFace(p, poly, vertices, normal, tol) {
  const ax = Math.abs(normal.x), ay = Math.abs(normal.y), az = Math.abs(normal.z);
  // drop the largest normal component and work in the other two
  const ix = ax >= ay && ax >= az ? "y" : "x";
  const iy = ax >= ay && ax >= az ? "z" : ay >= az ? "z" : "y";
  let wn = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = vertices[poly[i]], b = vertices[poly[(i + 1) % n]];
    const ex = b[ix] - a[ix], ey = b[iy] - a[iy];
    const px = p[ix] - a[ix], py = p[iy] - a[iy];
    const len2 = ex * ex + ey * ey;
    // too close to this side to say which way the point falls
    const t = len2 > 0 ? Math.max(0, Math.min(1, (px * ex + py * ey) / len2)) : 0;
    const dx = px - t * ex, dy = py - t * ey;
    if (dx * dx + dy * dy < tol * tol) return null;
    const cross = ex * py - ey * px;
    if (a[iy] <= p[iy]) {
      if (b[iy] > p[iy] && cross > 0) wn++;
    } else if (b[iy] <= p[iy] && cross < 0) wn--;
  }
  return wn !== 0;
}

// How many faces a ray from p crosses (mod 2): odd means p is in solid.
// Tries other directions when a ray grazes an outline or a plane.
function dualParityAt(p, vertices, facePolygons, normals, size) {
  const tol = size * 1e-9;
  for (let attempt = 0; attempt < 12; attempt++) {
    // fixed, irrational-ish directions so results are repeatable
    const a = 1.234 + attempt * 2.399, b = 0.577 + attempt * 1.618;
    const dir = new THREE.Vector3(
      Math.cos(a) * Math.sin(b), Math.sin(a) * Math.sin(b), Math.cos(b),
    );
    let count = 0, ok = true;
    for (let fi = 0; fi < facePolygons.length && ok; fi++) {
      const n = normals[fi];
      const origin = vertices[facePolygons[fi][0]];
      const denom = n.dot(dir);
      const dist = n.dot(origin.clone().sub(p));
      if (Math.abs(denom) < 1e-9) {
        if (Math.abs(dist) < tol) ok = false; // ray lies in the plane
        continue;
      }
      const t = dist / denom;
      if (Math.abs(t) < tol) { ok = false; break; } // starts on a face
      if (t < 0) continue;
      const hit = p.clone().addScaledVector(dir, t);
      const inside = dualPointInFace(hit, facePolygons[fi], vertices, n, tol);
      if (inside === null) ok = false;
      else if (inside) count++;
    }
    if (ok) return count % 2;
  }
  return null;
}

// face index -> Map(edge key -> partner face index), or a refusal string.
function dualFacePairs(vertices, facePolygons, size) {
  const normals = facePolygons.map((poly) => newellNormal(poly, vertices).normalize());
  const partners = facePolygons.map(() => new Map());
  const edges = dualEdgeFaces(facePolygons);
  for (const [key, list] of edges) {
    if (list.length % 2) return "odd";
    // a face running along the same edge twice can't be paired by edge
    if (new Set(list.map((e) => e.face)).size !== list.length) return "repeat";
    const link = (f, g) => {
      partners[f].set(key, g);
      partners[g].set(key, f);
    };
    if (list.length === 2) {
      link(list[0].face, list[1].face);
      continue;
    }
    const [ia, ib] = key.split("_").map(Number);
    const va = vertices[ia], vb = vertices[ib];
    const d = vb.clone().sub(va).normalize();
    const e1 = Math.abs(d.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    e1.addScaledVector(d, -e1.dot(d)).normalize();
    const e2 = d.clone().cross(e1);
    // direction from the edge into each face: left of the face's own
    // walking direction, about its own normal
    const around = list.map((e) => {
      const walk = e.forward ? d : d.clone().negate();
      const w = normals[e.face].clone().cross(walk);
      return { face: e.face, angle: Math.atan2(w.dot(e2), w.dot(e1)) };
    });
    around.sort((x, y) => x.angle - y.angle);
    const k = around.length;
    for (let i = 0; i < k; i++) {
      let gap = around[(i + 1) % k].angle - around[i].angle;
      if (i === k - 1) gap += 2 * Math.PI;
      if (gap < 1e-7) return "stacked";
    }
    // is the wedge from around[0] to around[1] solid?
    const mid = (around[0].angle + around[1].angle) / 2;
    const p = va.clone().add(vb).multiplyScalar(0.5)
      .addScaledVector(e1, Math.cos(mid) * size * 1e-5)
      .addScaledVector(e2, Math.sin(mid) * size * 1e-5);
    const parity = dualParityAt(p, vertices, facePolygons, normals, size);
    if (parity === null) return "stacked";
    const shift = parity ? 0 : 1;
    for (let i = 0; i < k; i += 2) {
      link(around[(i + shift) % k].face, around[(i + shift + 1) % k].face);
    }
  }
  return partners;
}

function computeDualPolyhedron(vertices, facePolygons, preferredCentre) {
  lastDualRefusal = null;
  const refuse = (why) => {
    lastDualRefusal = why;
    return { vertices: [], faces: [], centre: null };
  };
  if (oddFaceEdgeCount(facePolygons) > 0) return refuse("odd");

  const usedIdx = new Set();
  facePolygons.forEach((poly) => poly.forEach((v) => usedIdx.add(v)));
  const usedVerts = Array.from(usedIdx).map((v) => vertices[v]);
  const mean = new THREE.Vector3();
  usedVerts.forEach((v) => mean.add(v));
  mean.divideScalar(usedVerts.length || 1);
  let size = 0;
  usedVerts.forEach((v) => (size += v.distanceTo(mean)));
  size = size / (usedVerts.length || 1) || 1;

  const partners = dualFacePairs(vertices, facePolygons, size);
  if (typeof partners === "string") return refuse(partners);

  // for each corner, every time a face passes through it, with the
  // face's neighbouring corners there
  const entries = vertices.map(() => []);
  facePolygons.forEach((poly, fi) => {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      entries[poly[i]].push({
        face: fi,
        prev: poly[(i - 1 + n) % n],
        next: poly[(i + 1) % n],
        used: false,
      });
    }
  });
  const edgeKey = (a, b) => (a < b ? a + "_" + b : b + "_" + a);

  const dualFaces = [];
  for (let vi = 0; vi < vertices.length; vi++) {
    const list = entries[vi];
    for (const start of list) {
      if (start.used) continue;
      const loop = [];
      let entry = start;
      let exit = start.next;
      let guard = 0;
      do {
        entry.used = true;
        loop.push(entry.face);
        const g = partners[entry.face].get(edgeKey(vi, exit));
        const nextEntry = list.find(
          (e) => e.face === g && (e.prev === exit || e.next === exit),
        );
        if (g === undefined || !nextEntry) return refuse("loop");
        const came = exit;
        exit = nextEntry.prev === came ? nextEntry.next : nextEntry.prev;
        entry = nextEntry;
        if (++guard > list.length + 1) return refuse("loop");
      } while (entry !== start);
      if (loop.length < 3) return refuse("loop");
      dualFaces.push(loop);
    }
  }

  // Dual vertex positions by polar reciprocation about a centre point: a
  // face plane at distance d with outward unit normal n becomes the point
  // centre + n * r^2 / d. Unlike face centroids this reflects lopsided
  // proportions (differently sized pyramids give differently sized dual
  // faces) and taking the dual twice about the same centre returns the
  // original shape. The centre mustn't lie in any face plane.
  function polar(centre) {
    let scale = 0;
    usedVerts.forEach((v) => (scale += v.distanceTo(centre)));
    scale /= usedVerts.length || 1;
    const points = [];
    for (const poly of facePolygons) {
      const normal = newellNormal(poly, vertices);
      if (normal.lengthSq() < 1e-12) return null;
      normal.normalize();
      // Which way the normal points doesn't matter (flipping it flips d
      // too), so faces of star shapes whose planes face the centre
      // reciprocate just as well; only a plane through the centre can't.
      const d = normal.dot(faceCentroidOf(poly, vertices).sub(centre));
      if (Math.abs(d) < 1e-3 * scale) return null;
      points.push(centre.clone().addScaledVector(normal, (scale * scale) / d));
    }
    return points;
  }

  const candidates = [];
  if (preferredCentre) candidates.push(preferredCentre);
  candidates.push(mean, boundsCentre(usedVerts));
  for (const c of candidates) {
    const points = polar(c);
    if (points) {
      return {
        vertices: points,
        faces: normalizeFaceWinding(points, dualFaces),
        centre: c.clone(),
      };
    }
  }
  // No centre works: some face plane passes through every candidate. Face
  // centroids would make a shape with bent faces that isn't the dual, so
  // there is none.
  return refuse("centre");
}
