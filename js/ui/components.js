// ---------------------------------------------------------------
// Inventory (the box on the left): the shape on screen, split into its
// groups of faces. A group is a set of alike faces placed uniformly -
// the faces the shape's own symmetry carries onto each other, e.g. the
// 12 pentagons of a dodecahedron, or the 20 triangles and 12 pentagons
// of an icosidodecahedron as two groups. Each group can be switched off
// (its faces stay in the shape but aren't drawn or used: see
// visibleOnly) and back on, and coloured all at once. Uniform
// reorderings found in reorder mode are added as new groups, switched
// off, so they can be tried on and combined.
// ---------------------------------------------------------------
const componentList = document.getElementById("componentList");
const componentsEmpty = document.getElementById("componentsEmpty");
const componentsCount = document.getElementById("componentsCount");
const showAllBtn = document.getElementById("showAllBtn");
const hideAllBtn = document.getElementById("hideAllBtn");
const removeHiddenBtn = document.getElementById("removeHiddenBtn");
let allReorderToken = 0;
let reorderBacklog = null; // search results waiting to be added, a batch per press
let pendingExtraFaces = []; // reordering faces waiting to join the shape (switched off) when reorder mode ends
let pendingExtraColors = [];

function polyhedronCounts(comp) {
  const edges = new Set();
  comp.faces.forEach((f) =>
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length];
      edges.add(a < b ? a + "_" + b : b + "_" + a);
    }),
  );
  return (
    comp.verts.length +
    " vertices \u00b7 " +
    edges.size +
    " edges \u00b7 " +
    comp.faces.length +
    " faces" +
    (comp.closed === false ? " \u00b7 open" : "")
  );
}

// ---------------------------------------------------------------
// Tags: what kinds of edge a group has, and how many of its faces
// meet at each edge of each kind - one tag per kind, e.g. "A: 1 face"
// and "B: 2 faces". Edge kinds are shared by every component in the
// box: two edges are the same kind when they're the same length and
// their midpoints are the same distance from the centre (on a
// symmetric set of points, edges the symmetry carries onto each other).
// So components on the same points with the same kinds of edge can be
// spotted at a glance; the box is sorted by them, and a component also
// lists the others that would close it up - every edge then in exactly
// two faces (e.g. 12 pentagrams + 10 hexagons on the same 30 points).
// Edges are compared by where their ends are, so components saved from
// different shapes still match up.
// ---------------------------------------------------------------
function componentEdgeUse(comp) {
  if (comp.edgeUse) return comp.edgeUse;
  const pointKey = (v) => v.x.toFixed(5) + "," + v.y.toFixed(5) + "," + v.z.toFixed(5);
  const keys = comp.verts.map(pointKey);
  const use = new Map(); // edge -> how many faces meet there
  const kind = new Map(); // edge -> its kind (length and midpoint radius)
  comp.faces.forEach((f) =>
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length];
      const ka = keys[a],
        kb = keys[b];
      const key = ka < kb ? ka + "|" + kb : kb + "|" + ka;
      use.set(key, (use.get(key) || 0) + 1);
      if (!kind.has(key)) {
        const p = comp.verts[a],
          q = comp.verts[b];
        kind.set(key, {
          length: p.distanceTo(q),
          radius: p.clone().add(q).multiplyScalar(0.5).length(),
        });
      }
    }),
  );
  comp.edgeUse = use;
  comp.edgeKind = kind;
  return use;
}

const EDGE_TAG_COLORS = ["#5ec8ff", "#e0a030", "#9be07a", "#e05a8a", "#b48cff", "#ffd166", "#5fd3c4", "#ff8a65"];

// Would adding b to a leave every edge in exactly two faces?
function componentsClose(a, b) {
  const ua = componentEdgeUse(a),
    ub = componentEdgeUse(b);
  for (const [k, c] of ua) if (c + (ub.get(k) || 0) !== 2) return false;
  for (const [k, c] of ub) if (!ua.has(k) && c !== 2) return false;
  return true;
}

// Groups in display order, each with
//   { comp, tags: [{ letter, color, faces }], closesWith }
function taggedComponents(components) {
  components.forEach(componentEdgeUse);
  // Every kind of edge in the box, lettered shortest first.
  const kinds = [];
  const kindOf = (k) => {
    const tol = 1e-4 * Math.max(k.length, k.radius, 1);
    let found = kinds.find(
      (x) => Math.abs(x.length - k.length) < tol && Math.abs(x.radius - k.radius) < tol,
    );
    if (!found) {
      found = { length: k.length, radius: k.radius };
      kinds.push(found);
    }
    return found;
  };
  components.forEach((c) => c.edgeKind.forEach((k) => kindOf(k)));
  kinds.sort((x, y) => x.length - y.length || x.radius - y.radius);
  kinds.forEach((k, i) => {
    k.letter = i < 26 ? String.fromCharCode(65 + i) : "#" + (i + 1);
    k.color = EDGE_TAG_COLORS[i % EDGE_TAG_COLORS.length];
    k.order = i;
  });

  const entries = components.map((comp) => {
    // one tag per (kind of edge, faces at each edge of that kind)
    const tags = new Map();
    comp.edgeUse.forEach((faces, edge) => {
      const k = kindOf(comp.edgeKind.get(edge));
      const id = k.letter + ":" + faces;
      if (!tags.has(id)) tags.set(id, { letter: k.letter, color: k.color, order: k.order, faces, edges: 0 });
      tags.get(id).edges++;
    });
    const list = Array.from(tags.values()).sort((x, y) => x.order - y.order || x.faces - y.faces);
    return { comp, tags: list, sortKey: list.map((t) => t.letter + t.faces).join(" ") };
  });
  const isClosed = (c) => Array.from(c.edgeUse.values()).every((n) => n === 2);
  entries.forEach((e) => {
    // partners share at least one edge, so look among those
    e.closesWith = isClosed(e.comp)
      ? []
      : components.filter(
          (other) =>
            other !== e.comp &&
            Array.from(other.edgeUse.keys()).some((k) => e.comp.edgeUse.has(k)) &&
            componentsClose(e.comp, other),
        );
  });
  // Sorted by kinds of edge (then faces at each), so components on the
  // same edges sit together; ties keep the order they were added in.
  const kindsKey = (e) => e.tags.map((t) => String.fromCharCode(65 + t.order)).join("");
  return entries.sort(
    (x, y) =>
      (kindsKey(x) < kindsKey(y) ? -1 : kindsKey(x) > kindsKey(y) ? 1 : 0) ||
      (x.sortKey < y.sortKey ? -1 : x.sortKey > y.sortKey ? 1 : 0) ||
      components.indexOf(x.comp) - components.indexOf(y.comp),
  );
}

// A shape's shown faces as { verts, faces, closed } (for its counts).
function shapeAsComponent(shape) {
  const poly = polygonShapeOf(visibleOnly(shape));
  if (!poly || poly.faces.length === 0) return null;
  return { verts: poly.verts, faces: poly.faces, closed: facesFormClosedSurface(poly.faces) };
}

// How many times a face winds round its centre: 1 for a plain polygon,
// 2 for a pentagram, ...
function faceTurns(verts, face) {
  const c = faceCentroidOf(face, verts);
  const n = newellNormal(face, verts);
  if (n.lengthSq() < 1e-18) return 1;
  n.normalize();
  let total = 0;
  for (let i = 0; i < face.length; i++) {
    const a = verts[face[i]].clone().sub(c);
    const b = verts[face[(i + 1) % face.length]].clone().sub(c);
    total += Math.atan2(a.clone().cross(b).dot(n), a.dot(b));
  }
  return Math.max(1, Math.round(Math.abs(total) / (2 * Math.PI)));
}

// The groups of a shape's faces, as
//   { shape, groups: [{ faces, comp, name, on, color }] }
// where shape is the shape with every face numbered (a named solid as
// its polygon faces) and faces are face numbers in it. Two faces are in
// one group when a symmetry of the whole shape - switched-off faces
// included, so groups don't change as they're switched - carries one
// onto the other. Remembered per shape record.
const faceGroupCache = new WeakMap();
function faceGroupsOf(original) {
  if (faceGroupCache.has(original)) return faceGroupCache.get(original);
  const shape = materializedShape(original);
  const result = { shape, groups: [] };
  faceGroupCache.set(original, result);
  if (!shape || shape.facePolygons.length === 0) return result;
  const faces = shape.facePolygons;
  const verts = shape.verts;
  const hidden = shape.hiddenFaces || faces.map(() => false);

  const index = new Map();
  faces.forEach((f, i) => index.set(faceCycleKey(f), i));
  let perms = [];
  try {
    perms = findPointSetSymmetries(verts);
  } catch (err) {
    perms = [];
  }
  const faceMaps = [];
  perms.forEach((perm) => {
    const map = [];
    for (const f of faces) {
      const k = index.get(faceCycleKey(f.map((i) => perm[i])));
      if (k === undefined) return; // not a symmetry of the faces
      map.push(k);
    }
    faceMaps.push(map);
  });
  const { kindOf, count } = orbitsFromPerms(faces.length, faceMaps);

  const members = Array.from({ length: count }, () => []);
  kindOf.forEach((k, f) => members[k].push(f));
  const names = new Map();
  result.groups = members.map((list) => {
    const f0 = faces[list[0]];
    let name = reorderingName(list.length, f0.length, faceTurns(verts, f0));
    const seen = names.get(name) || 0;
    names.set(name, seen + 1);
    if (seen) name += " (" + (seen + 1) + ")";
    const groupFaces = list.map((f) => faces[f]);
    const colors = list.map((f) => shape.faceColors[f] || null);
    return {
      faces: list,
      name,
      on: list.some((f) => !hidden[f]),
      color: colors.every((c) => c === colors[0]) ? colors[0] : undefined,
      comp: {
        name,
        verts,
        faces: groupFaces,
        closed: facesFormClosedSurface(groupFaces),
      },
    };
  });
  return result;
}

function inventoryBusy() {
  if (mode === "custom") {
    infoDiv.textContent = "Exit reorder mode before changing the inventory";
    return true;
  }
  return false;
}

function setGroupsShown(groups, on) {
  if (inventoryBusy()) return;
  const { shape } = faceGroupsOf(currentShape());
  const todo = groups.filter((g) => g.on !== on);
  if (!todo.length) return;
  perform({
    type: "showFaces",
    faces: [].concat(...todo.map((g) => g.faces)),
    on,
    faceCount: shape.facePolygons.length,
    name: todo.length === 1 ? todo[0].name : "all",
  });
}

// While the colour picker is open: show the colour on the group's faces
// without making it a step in the history yet.
function previewGroupColor(group, hex) {
  if (!currentFacePolygons) return;
  group.faces.forEach((f) => (faceColors[f] = hex));
  renderCurrentShape();
}

function colorGroup(group, hex) {
  if (inventoryBusy()) return;
  hex = hex.toLowerCase();
  const { shape } = faceGroupsOf(currentShape());
  rememberColor(hex);
  if (group.faces.every((f) => shape.faceColors[f] === hex)) {
    renderCurrentShape();
    return;
  }
  perform({
    type: "colorFaces",
    faces: group.faces,
    color: hex,
    faceCount: shape.facePolygons.length,
    name: group.name,
  });
}

function renderComponentList() {
  componentList.innerHTML = "";
  const { shape, groups } = activeUniverse
    ? faceGroupsOf(currentShape())
    : { groups: [] };
  const shown = groups.filter((g) => g.on).length;
  componentsCount.textContent =
    "(" + (shown === groups.length ? groups.length : shown + "/" + groups.length) + ")";
  componentsEmpty.style.display = groups.length ? "none" : "block";
  showAllBtn.disabled = shown === groups.length;
  hideAllBtn.disabled = shown === 0;
  removeHiddenBtn.disabled = shown === groups.length || shown === 0;
  const groupOf = new Map(groups.map((g) => [g.comp, g]));
  taggedComponents(groups.map((g) => g.comp)).forEach(({ comp, tags: edgeTags, closesWith }) => {
    const group = groupOf.get(comp);
    const row = document.createElement("div");
    row.className = "compRow" + (group.on ? "" : " off");

    const head = document.createElement("div");
    head.className = "compHead";
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = group.on;
    toggle.title = group.on ? "Switch these faces off" : "Switch these faces on";
    toggle.addEventListener("change", () => {
      setGroupsShown([group], toggle.checked);
      toggle.checked = groupOf.get(comp).on; // if it couldn't change
    });
    const name = document.createElement("label");
    name.className = "compName";
    name.textContent = comp.name;
    name.addEventListener("click", () => toggle.click());
    const swatch = document.createElement("input");
    swatch.type = "color";
    swatch.className = "compSwatch" + (group.color === undefined ? " mixed" : "");
    swatch.value = group.color || "#2b6fb8";
    swatch.title =
      group.color === undefined
        ? "These faces have different colours: pick one for all of them"
        : "Colour all of these faces";
    swatch.addEventListener("input", () => previewGroupColor(group, swatch.value));
    swatch.addEventListener("change", () => colorGroup(group, swatch.value));
    const useSelected = document.createElement("button");
    useSelected.className = "compPaint";
    useSelected.title = "Colour all of these faces with the selected colour";
    useSelected.style.background = paintColor;
    useSelected.addEventListener("click", () => colorGroup(group, paintColor));
    head.appendChild(toggle);
    head.appendChild(name);
    head.appendChild(useSelected);
    head.appendChild(swatch);

    const meta = document.createElement("div");
    meta.className = "compMeta";
    meta.textContent = polyhedronCounts(comp);
    const tags = document.createElement("div");
    tags.className = "compTags";
    const tag = (text, title, style) => {
      const t = document.createElement("span");
      t.className = "compTag";
      t.textContent = text;
      t.title = title;
      if (style) Object.assign(t.style, style);
      tags.appendChild(t);
      return t;
    };
    edgeTags.forEach((t) =>
      tag(
        t.letter + ": " + t.faces + " face" + (t.faces === 1 ? "" : "s"),
        t.edges +
          " edge" +
          (t.edges === 1 ? "" : "s") +
          " of kind " +
          t.letter +
          ", each with " +
          t.faces +
          " of this group's faces on it (kinds are shared across the inventory: same length, same distance from the centre)",
        { color: t.color, borderColor: t.color },
      ),
    );
    if (closesWith.length)
      tag(
        "closes with " + closesWith.map((c) => c.name).join(", "),
        "Switching on just this and one of these leaves every edge in exactly two faces: a closed shape",
      ).classList.add("closes");
    row.appendChild(head);
    row.appendChild(meta);
    row.appendChild(tags);
    componentList.appendChild(row);
  });
}

showAllBtn.addEventListener("click", () =>
  setGroupsShown(faceGroupsOf(currentShape()).groups, true),
);
hideAllBtn.addEventListener("click", () =>
  setGroupsShown(faceGroupsOf(currentShape()).groups, false),
);
removeHiddenBtn.addEventListener("click", () => {
  if (inventoryBusy()) return;
  const { shape, groups } = faceGroupsOf(currentShape());
  const off = groups.filter((g) => !g.on);
  if (!off.length || off.length === groups.length) return;
  perform({
    type: "removeFaces",
    faces: [].concat(...off.map((g) => g.faces)),
    faceCount: shape.facePolygons.length,
  });
});

// Adds the next batch of the stored search results to the faces that
// join the shape, switched off, when reorder mode ends - each becomes a
// group in the inventory. A big shape can have thousands of (mostly
// open) reorderings, so they come 100 at a time; press again for more.
function addReorderingBatch() {
  const BATCH = 100;
  const bl = reorderBacklog;
  if (!bl) return;
  if (bl.next >= bl.results.length) {
    infoDiv.textContent =
      "Every uniform reordering of these points has already been added";
    return;
  }
  const colour = paintColor;
  const seen = new Set(pendingExtraFaces.concat(pendingFacePolygons).map(faceCycleKey));
  (currentFacePolygons || []).forEach((f) => seen.add(faceCycleKey(f)));
  let added = 0,
    already = 0;
  while (bl.next < bl.results.length && added < BATCH) {
    const res = bl.results[bl.next++];
    const fresh = res.faces.filter((f) => !seen.has(faceCycleKey(f)));
    if (!fresh.length) {
      already++;
      continue;
    }
    fresh.forEach((f) => {
      seen.add(faceCycleKey(f));
      pendingExtraFaces.push(f.slice());
      pendingExtraColors.push(colour);
    });
    added++;
  }
  const left = bl.results.length - bl.next;
  infoDiv.textContent =
    "Added " +
    added +
    " uniform reordering" +
    (added === 1 ? "" : "s") +
    " (closed ones first): they join the inventory, switched off, when you exit reorder mode" +
    (already ? ", " + already + " already there" : "") +
    (left > 0
      ? " \u00b7 " + left + " more - press again for the next batch"
      : " \u00b7 that's all of them");
}

// Searches for every uniform reordering of the points (see
// enumerateUniformReorderingsGen) to add to the inventory, searching in small slices
// so the page stays responsive on big shapes.
allReorderBtn.addEventListener("click", () => {
  if (mode !== "custom" || allReorderBtn.disabled) return;
  if (!symmetryPerms || symmetryPerms.length <= 1) {
    infoDiv.textContent =
      "These points have no symmetry, so there are no uniform reorderings to add";
    return;
  }
  if (reorderBacklog) {
    addReorderingBatch();
    return;
  }
  const token = ++allReorderToken;
  const points = currentVerts.map((v) => v.clone());
  const gen = enumerateUniformReorderingsGen(points, symmetryPerms);
  const label = allReorderBtn.textContent;
  allReorderBtn.disabled = true;
  allReorderBtn.textContent = "Searching\u2026";

  function stop() {
    allReorderBtn.disabled = false;
    allReorderBtn.textContent = label;
  }
  function finish(outcome) {
    stop();
    // Closed surfaces first, then the simplest faces first, plain
    // polygons before stars, fewer faces before more.
    const sorted = outcome.results
      .slice()
      .sort(
        (x, y) =>
          (y.closed ? 1 : 0) - (x.closed ? 1 : 0) ||
          x.sides - y.sides ||
          x.step - y.step ||
          x.faces.length - y.faces.length,
      );
    if (sorted.length === 0) {
      infoDiv.textContent = "These points have no uniform reorderings";
      return;
    }
    reorderBacklog = { points, results: sorted, next: 0 };
    addReorderingBatch();
  }
  function slice() {
    if (token !== allReorderToken || mode !== "custom") {
      stop();
      return;
    }
    const until = performance.now() + 30;
    let last = null;
    for (;;) {
      const step = gen.next();
      if (step.done) {
        finish(step.value);
        return;
      }
      last = step.value;
      if (performance.now() > until) break;
    }
    infoDiv.textContent =
      "Searching uniform reorderings\u2026 " +
      last.scanned +
      " candidate faces checked, " +
      last.results.length +
      " found";
    setTimeout(slice, 0);
  }
  slice();
});

renderComponentList();
