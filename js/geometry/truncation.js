// ---------------------------------------------------------------
// Truncation. Every edge a-b gets two cut points, one a fraction t of the
// way in from each end. Each original face becomes a polygon through its
// cut points (2n corners), and each original vertex becomes a new face
// through the cut points on its edges. At t = 0.5 the two cut points on an
// edge coincide at its midpoint - that is rectification.
// ---------------------------------------------------------------
function isClosedManifold(faces) {
  if (faces.length === 0) return false;
  const seen = new Set();
  for (const poly of faces) {
    for (let i = 0; i < poly.length; i++) {
      const key = poly[i] + "_" + poly[(i + 1) % poly.length];
      if (seen.has(key)) return false;
      seen.add(key);
    }
  }
  for (const key of seen) {
    const parts = key.split("_");
    if (!seen.has(parts[1] + "_" + parts[0])) return false;
  }
  return true;
}

// The corners next to v, in order around it, or null if the faces at v
// don't form a single ring. Each face meeting at v links the two corners
// on either side of v in that face; following the links goes round v.
// This doesn't rely on faces being wound consistently, so it works on
// one-sided shapes too - e.g. hemipolyhedra such as the great
// dodecahemicosahedron, whose hexagons pass through the centre.
function cornerRing(v, faces) {
  const links = [];
  faces.forEach((poly) => {
    const n = poly.length;
    poly.forEach((u, i) => {
      if (u === v) links.push([poly[(i - 1 + n) % n], poly[(i + 1) % n]]);
    });
  });
  if (links.length === 0) return [];
  const linksAt = new Map();
  links.forEach((link, li) =>
    link.forEach((u) => {
      if (!linksAt.has(u)) linksAt.set(u, []);
      linksAt.get(u).push(li);
    }),
  );
  for (const list of linksAt.values()) if (list.length !== 2) return null;
  const ring = [];
  const used = new Set();
  let li = 0;
  let u = links[0][0];
  while (!used.has(li)) {
    used.add(li);
    ring.push(u);
    const [a, b] = links[li];
    u = a === u ? b : a;
    li = linksAt.get(u).find((other) => other !== li);
  }
  return used.size === links.length ? ring : null;
}

// Whether a shape can be truncated as it is: every edge shared by exactly
// two faces, and the faces at every corner forming one ring. (Its faces
// needn't be windable all one way - one-sided shapes are fine.)
function truncatableFaces(vertexCount, faces) {
  if (!facesFormClosedSurface(faces)) return false;
  for (let v = 0; v < vertexCount; v++) if (cornerRing(v, faces) === null) return false;
  return true;
}

function truncatePolyhedron(vertices, rawFaces, t) {
  const faces = normalizeFaceWinding(vertices, rawFaces);
  if (!facesFormClosedSurface(faces)) {
    return {
      error:
        "needs a closed shape where every edge is shared by exactly two faces",
    };
  }
  const rings = [];
  for (let v = 0; v < vertices.length; v++) {
    rings[v] = cornerRing(v, faces);
    if (rings[v] === null)
      return {
        error: "the faces around one of the corners don't form a closed ring",
      };
  }
  // t is how far along each edge (as a fraction of it) the cut lands,
  // from each end: 0..0.5 truncates, 0.5 rectifies, 0.5..1 hypertruncates
  // (the cuts from the two ends cross over), past 1 quasitruncates, and
  // below 0 antitruncates (the cut lands outside, past the corner).
  //
  // Every depth is measured towards the rectified point of each edge
  // (where the cuts from both ends meet - its midpoint on a regular
  // solid): the cut from corner a lands 2t of the way from a to it. So
  // each corner's cut is the rectified corner face scaled about that
  // corner by 2t - exactly flat at every depth - and the shape slides
  // smoothly into rectification instead of jumping there.
  const rectified = Math.abs(t - 0.5) < 1e-9;
  const meet = rectifiedEdgePoints(vertices, faces, rings);
  let size = 0;
  vertices.forEach((v) => (size = Math.max(size, v.length())));

  const points = [];
  const index = new Map();
  function cut(a, b) {
    const edge = a < b ? a + "_" + b : b + "_" + a;
    // at rectification the two cuts on an edge are one point - where
    // both corners' cuts head for the same point
    const shared =
      rectified && meet.get(a + ">" + b).distanceTo(meet.get(b + ">" + a)) < size * 1e-9;
    const key = shared ? edge : a + ">" + b;
    if (index.has(key)) return index.get(key);
    const idx = points.length;
    const pa = vertices[a];
    points.push(pa.clone().add(meet.get(a + ">" + b).clone().sub(pa).multiplyScalar(2 * t)));
    index.set(key, idx);
    return idx;
  }

  const rawFaces2 = [];
  const rawOrigin = []; // original face index each new face came from (-1 = new corner face)
  faces.forEach((poly, fi) => {
    const n = poly.length;
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      out.push(cut(a, b), cut(b, a));
    }
    rawFaces2.push(out);
    rawOrigin.push(fi);
  });
  for (let v = 0; v < vertices.length; v++) {
    if (rings[v].length >= 3) {
      rawFaces2.push(rings[v].map((u) => cut(v, u)));
      rawOrigin.push(-1);
    }
  }

  // Cut points that land in the same place (at depths where the cuts
  // meet: see truncationMergeDepths) are one point.
  const merged = mergeCoincidentPoints(points, size * 1e-6);
  const newFaces = [];
  const origin = [];
  rawFaces2.forEach((raw, i) => {
    const out = raw.map((idx) => merged.index[idx]);
    const clean = out.filter((idx, k) => idx !== out[(k - 1 + out.length) % out.length]);
    if (new Set(clean).size >= 3) {
      newFaces.push(clean);
      origin.push(rawOrigin[i]);
    }
  });

  return {
    vertices: merged.points,
    faces: normalizeFaceWinding(merged.points, newFaces),
    origin,
  };
}

// Points within tol of each other made one: { points, index } with
// index[i] = the merged point that point i became.
function mergeCoincidentPoints(points, tol) {
  const cell = Math.max(tol * 4, 1e-12);
  const grid = new Map();
  const out = [];
  const index = points.map((p) => {
    const cx = Math.floor(p.x / cell),
      cy = Math.floor(p.y / cell),
      cz = Math.floor(p.z / cell);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const list = grid.get(cx + dx + "," + (cy + dy) + "," + (cz + dz));
          if (!list) continue;
          for (const j of list) if (out[j].distanceTo(p) < tol) return j;
        }
    out.push(p.clone());
    const key = cx + "," + cy + "," + cz;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(out.length - 1);
    return out.length - 1;
  });
  return { points: out, index };
}

// Every depth of cut t (other than 0, where each corner's cuts are all
// at the corner) at which two or more cut points land in the same
// place and become one point, as [{ t, points }] in order of t, with
// points = how many cut points meet somewhere at that depth. Each cut
// point moves in a straight line as t changes (corner a's cut on edge
// a-b is a + 2t(m - a), m the edge's rectified point as seen from a),
// so two of them meet at most once: solve for when, and check that
// they really do meet then.
function truncationMergeDepths(vertices, rawFaces, tMin, tMax) {
  const faces = normalizeFaceWinding(vertices, rawFaces);
  if (!facesFormClosedSurface(faces)) return [];
  const rings = [];
  for (let v = 0; v < vertices.length; v++) {
    rings[v] = cornerRing(v, faces);
    if (rings[v] === null) return [];
  }
  const meet = rectifiedEdgePoints(vertices, faces, rings);
  let size = 0;
  vertices.forEach((v) => (size = Math.max(size, v.length())));
  const tol = size * 1e-7;
  // cut point = start + t * vel
  const cuts = [];
  rings.forEach((ring, a) =>
    ring.forEach((b) => {
      const start = vertices[a];
      cuts.push({ a, start, vel: meet.get(a + ">" + b).clone().sub(start).multiplyScalar(2) });
    }),
  );
  const found = []; // { t, pairs: Set of cut indices }
  const dp = new THREE.Vector3(),
    dv = new THREE.Vector3();
  for (let i = 0; i < cuts.length; i++) {
    for (let j = i + 1; j < cuts.length; j++) {
      const p = cuts[i],
        q = cuts[j];
      if (p.a === q.a) continue; // cuts from one corner only meet at t = 0
      dp.subVectors(p.start, q.start);
      dv.subVectors(p.vel, q.vel);
      const vv = dv.lengthSq();
      if (vv < 1e-18) continue; // moving together: always apart
      const t = -dp.dot(dv) / vv;
      if (t <= tMin || t >= tMax || Math.abs(t) < 1e-6) continue;
      if (dp.clone().addScaledVector(dv, t).length() > tol) continue;
      let hit = found.find((f) => Math.abs(f.t - t) < 1e-6);
      if (!hit) {
        hit = { t, members: new Set() };
        found.push(hit);
      }
      hit.members.add(i).add(j);
    }
  }
  return found
    .map((f) => ({ t: f.t, points: f.members.size }))
    .sort((x, y) => x.t - y.t);
}

// The rectified point of every edge, as seen from each of its corners
// (key "a>b": the point on edge a-b that corner a's cut heads for).
// Normally both corners share one point - where the cuts from the two
// ends meet so that every corner's cut is flat; the midpoint on a
// regular solid (see flattenCornerCuts). On some shapes no shared
// points make every corner flat - e.g. 20 hexagons + 20 triangles on a
// dodecahedron's corners, where short and long edges alternate round
// every corner. Balancing towards that then only drifts (rounding
// errors grow on every pass and break the shape's symmetry), so instead
// each corner is cut by its own plane, fitted once through the
// midpoints of its edges: flat, and as symmetric as the corner is. The
// two cuts on an edge then reach its midpoint at different depths.
// Remembered per shape, since the truncation slider asks on every step.
const rectifiedPointCache = new WeakMap(); // vertices -> { faces, points }
function rectifiedEdgePoints(vertices, faces, rings) {
  const key = faces.map((f) => f.join(",")).join(";");
  const cached = rectifiedPointCache.get(vertices);
  if (cached && cached.faces === key) return cached.points;

  const points = [];
  const pointEdge = [];
  const index = new Map();
  const cut = (a, b) => {
    const edge = a < b ? a + "_" + b : b + "_" + a;
    if (index.has(edge)) return index.get(edge);
    const idx = points.length;
    points.push(vertices[a].clone().lerp(vertices[b], 0.5));
    pointEdge.push({ a, b, corners: [a, b] });
    index.set(edge, idx);
    return idx;
  };
  faces.forEach((poly) =>
    poly.forEach((a, i) => cut(a, poly[(i + 1) % poly.length])),
  );
  const cornerFaces = new Map();
  rings.forEach((ring, v) => {
    if (ring && ring.length >= 3) cornerFaces.set(v, ring.map((u) => cut(v, u)));
  });
  const midpoints = points.map((p) => p.clone());
  flattenCornerCuts(vertices, points, pointEdge, cornerFaces, true);

  let size = 0;
  vertices.forEach((v) => (size = Math.max(size, v.length())));
  const flat =
    maxFacePlanarity(points, Array.from(cornerFaces.values())) < size * 1e-6;

  const result = new Map();
  if (flat) {
    index.forEach((idx, edge) => {
      const [a, b] = edge.split("_");
      result.set(a + ">" + b, points[idx]);
      result.set(b + ">" + a, points[idx]);
    });
  } else {
    // every edge's midpoint, unless a corner's own plane says otherwise
    index.forEach((idx, edge) => {
      const [a, b] = edge.split("_");
      result.set(a + ">" + b, midpoints[idx]);
      result.set(b + ">" + a, midpoints[idx]);
    });
    cornerFaces.forEach((face, v) => {
      const plane = cornerPlane(face, midpoints, size);
      if (!plane) return;
      rings[v].forEach((u) => {
        const start = vertices[v];
        const dir = vertices[u].clone().sub(start);
        const along = plane.n.dot(dir);
        if (Math.abs(along) < 1e-9 * dir.length()) return; // edge lies along the plane
        const s = (plane.d - plane.n.dot(start)) / along;
        result.set(v + ">" + u, start.clone().addScaledVector(dir, s));
      });
    });
  }
  rectifiedPointCache.set(vertices, { faces: key, points: result });
  return result;
}

// The plane of a corner face (its points' best fit), or null if the
// points don't span one.
function cornerPlane(face, points, size) {
  let n = newellNormal(face, points);
  // A corner face can cross itself so that its halves cancel out
  // (a bow tie, at the corners of a hemipolyhedron); then its
  // diagonals still span its plane.
  if (n.lengthSq() < 1e-12 * size * size * size * size && face.length >= 4) {
    const half = face.length >> 1;
    n = points[face[half]]
      .clone()
      .sub(points[face[0]])
      .cross(points[face[(half + 1) % face.length]].clone().sub(points[face[1]]));
  }
  if (n.lengthSq() < 1e-18) return null;
  n.normalize();
  return { n, d: n.dot(faceCentroidOf(face, points)) };
}

// Cutting every edge at the same fraction only gives flat new corner
// faces when each corner's neighbours are evenly placed around it (as
// on the regular and uniform solids). Elsewhere - e.g. a corner of a
// triakis icosahedron, whose 10 neighbours alternate between two
// distances - the cut points don't lie in one plane, and a bent face
// breaks anything that needs a face's plane (stellation, the dual). So
// each corner is cut by a plane instead: fit one through its cut
// points, then slide each point along its own edge onto that plane.
// Points stay on the original edges, so the original faces keep their
// exact planes. For rectification each point is shared by the cuts at
// both ends of its edge, so the two are balanced over repeated passes
// until they agree; other depths are scaled from that (see
// truncatePolyhedron).
function flattenCornerCuts(vertices, points, pointEdge, cornerFaces, rectified) {
  let size = 0;
  vertices.forEach((v) => (size = Math.max(size, v.length())));
  const tol = Math.max(size * 1e-12, 1e-14);
  const passes = rectified ? 500 : 1;
  for (let pass = 0; pass < passes; pass++) {
    if (maxFacePlanarity(points, Array.from(cornerFaces.values())) < tol)
      return;
    const planes = new Map();
    cornerFaces.forEach((face, v) => {
      const plane = cornerPlane(face, points, size);
      if (plane) planes.set(v, plane);
    });
    pointEdge.forEach(({ a, b, corners }, i) => {
      const start = vertices[a];
      const dir = vertices[b].clone().sub(start);
      // where along the edge (0 = a, 1 = b) best meets the corner planes
      let num = 0,
        den = 0;
      corners.forEach((v) => {
        const pl = planes.get(v);
        if (!pl) return;
        const along = pl.n.dot(dir);
        num += (pl.d - pl.n.dot(start)) * along;
        den += along * along;
      });
      if (den < 1e-18) return;
      // a shared rectification point has to stay inside its edge
      const s = rectified
        ? Math.min(Math.max(num / den, 0.001), 0.999)
        : num / den;
      points[i] = start.clone().addScaledVector(dir, s);
    });
  }
}

// The cut depths that make every edge of the result the same length:
// { truncate } (between 0 and 0.5; a cube's is 1/(2+sqrt2), giving
// regular octagons) and { quasi } (past 1; a cube's is 1 + 1/sqrt2, giving
// regular {8/3} octagrams). Each edge leaves a middle piece |1 - 2t|
// times as long as itself, and each corner face gets edges t times as
// long as the gap between two neighbouring corners - the depth where the
// two kinds average out equal is exact on regular solids and the closest
// fit on others. Null if the shape can't be truncated.
function uniformTruncationDepths(vertices, rawFaces) {
  const faces = normalizeFaceWinding(vertices, rawFaces);
  if (!facesFormClosedSurface(faces)) return null;
  let edgeSum = 0,
    edgeCount = 0,
    gapSum = 0,
    gapCount = 0;
  faces.forEach((poly) =>
    poly.forEach((a, i) => {
      edgeSum += vertices[a].distanceTo(vertices[poly[(i + 1) % poly.length]]);
      edgeCount++;
    }),
  );
  for (let v = 0; v < vertices.length; v++) {
    const ring = cornerRing(v, faces);
    if (!ring || ring.length < 3) continue;
    ring.forEach((u, i) => {
      gapSum += vertices[u].distanceTo(vertices[ring[(i + 1) % ring.length]]);
      gapCount++;
    });
  }
  if (!edgeCount || !gapCount) return null;
  const edge = edgeSum / edgeCount,
    gap = gapSum / gapCount;
  return {
    truncate: edge / (2 * edge + gap),
    quasi: 2 * edge > gap ? edge / (2 * edge - gap) : null,
  };
}

// The named solids only carry triangles; merge coplanar triangles back
// into their true polygon faces (a cube's 12 triangles -> 6 squares).
function mergeCoplanarTriangles(verts, triangles) {
  const groups = [];
  triangles.forEach((tri) => {
    const [a, b, c] = tri.map((i) => verts[i]);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    if (n.lengthSq() < 1e-12) return;
    n.normalize();
    const o = n.dot(a);
    let g = groups.find(
      (q) => q.n.dot(n) > 1 - 1e-5 && Math.abs(q.o - o) < 1e-3,
    );
    if (!g) {
      g = { n, o, tris: [] };
      groups.push(g);
    }
    g.tris.push(tri);
  });

  const faces = [];
  groups.forEach((g) => {
    const dir = new Set();
    g.tris.forEach(([a, b, c]) => {
      dir.add(a + "_" + b);
      dir.add(b + "_" + c);
      dir.add(c + "_" + a);
    });
    const next = new Map();
    dir.forEach((key) => {
      const [a, b] = key.split("_").map(Number);
      if (!dir.has(b + "_" + a)) next.set(a, b);
    });
    if (next.size === 0) return;
    const start = next.keys().next().value;
    const poly = [start];
    let cur = next.get(start);
    let guard = 0;
    while (cur !== undefined && cur !== start && guard++ < 1000) {
      poly.push(cur);
      cur = next.get(cur);
    }
    if (poly.length >= 3) faces.push(poly);
  });
  return faces;
}

// Vertices + polygon faces of whatever is currently shown (faces
// switched off in the inventory left out), with each face's colour
// (colors is null for a named solid).
function currentPolygonShape() {
  const shape = visibleOnly({
    verts: currentVerts,
    facePolygons: currentFacePolygons,
    solidName: currentSolidName,
    solidScale: currentSolidScale,
    faceColors,
    hiddenFaces: currentHiddenFaces,
  });
  const poly = polygonShapeOf(shape);
  if (!poly) return null;
  return {
    verts: poly.verts,
    faces: poly.faces,
    colors: shape.facePolygons ? shape.faceColors.slice() : null,
  };
}

// Centre + rescale vertices the same way a dual is fitted, so a shape
// that shrinks (as truncation does) keeps the previous shape's size.
function fitToCurrentSize(newVerts) {
  const prevSize = currentVerts.length > 0 ? shapeSize(currentVerts) : null;
  const newSize = shapeSize(newVerts);
  const scale = prevSize !== null && newSize > 1e-6 ? prevSize / newSize : 1;
  const shift = boundsCentre(newVerts);
  return newVerts.map((v) => v.clone().sub(shift).multiplyScalar(scale));
}
