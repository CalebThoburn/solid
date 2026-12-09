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
const edgeKindBar = document.getElementById("edgeKindBar");
let shownEdgeKinds = new Set(); // letters of the kinds of edge drawn as bars
let currentEdgeKinds = []; // the kinds of edge on the current shape (see taggedComponents)
let edgeBarObjects = [];
let listedGroups = []; // the groups the inventory is listing (see renderComponentList)
const EMPTY_INVENTORY_TEXT = componentsEmpty.textContent;
let allReorderToken = 0;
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
// So groups with the same kinds of edge can be spotted at a glance; the
// inventory is sorted by them.
// Edges are compared by where their ends are, so components saved from
// different shapes still match up.
// ---------------------------------------------------------------
function componentEdgeUse(comp) {
  if (comp.edgeUse) return comp.edgeUse;
  const pointKey = (v) => v.x.toFixed(5) + "," + v.y.toFixed(5) + "," + v.z.toFixed(5);
  const keys = comp.verts.map(pointKey);
  const use = new Map(); // edge -> how many faces meet there
  const kind = new Map(); // edge -> its kind (length and midpoint radius)
  const ends = new Map(); // edge -> its two end points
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
        ends.set(key, [p, q]);
        kind.set(key, {
          length: p.distanceTo(q),
          radius: p.clone().add(q).multiplyScalar(0.5).length(),
        });
      }
    }),
  );
  comp.edgeUse = use;
  comp.edgeKind = kind;
  comp.edgeEnds = ends;
  return use;
}

const EDGE_TAG_COLORS = ["#5ec8ff", "#e0a030", "#9be07a", "#e05a8a", "#b48cff", "#ffd166", "#5fd3c4", "#ff8a65"];

// Groups in display order, each with
//   { comp, tags: [{ letter, color, faces }] }
// and, as .kinds, every kind of edge there could be: one per kind of
// pair among all the points in the inventory (the "vertex bank": every
// group's points, switched off or not), whether or not any face uses
// it, lettered shortest first - { letter, color, length, radius,
// edges: Map(key -> [p, q]) } with every pair of points of that kind.
function taggedComponents(components) {
  components.forEach(componentEdgeUse);

  // the vertex bank, each point once
  const pointKey = (v) => v.x.toFixed(5) + "," + v.y.toFixed(5) + "," + v.z.toFixed(5);
  const bank = new Map();
  new Set(components.map((c) => c.verts)).forEach((verts) =>
    verts.forEach((v) => {
      const k = pointKey(v);
      if (!bank.has(k)) bank.set(k, v);
    }),
  );
  const keys = Array.from(bank.keys());
  let scale = 1;
  bank.forEach((v) => (scale = Math.max(scale, 2 * v.length())));
  const tol = 1e-4 * scale;

  // kinds found by (length, midpoint radius), looked up on a grid
  const kinds = [];
  const grid = new Map();
  const cell = (x) => Math.floor(x / (tol * 2));
  const kindOf = (k) => {
    const cl = cell(k.length),
      cr = cell(k.radius);
    for (let dl = -1; dl <= 1; dl++)
      for (let dr = -1; dr <= 1; dr++) {
        const list = grid.get(cl + dl + "," + (cr + dr));
        if (!list) continue;
        for (const x of list)
          if (Math.abs(x.length - k.length) < tol && Math.abs(x.radius - k.radius) < tol) return x;
      }
    const found = { length: k.length, radius: k.radius, edges: new Map() };
    kinds.push(found);
    const key = cl + "," + cr;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(found);
    return found;
  };
  for (let i = 0; i < keys.length; i++) {
    const p = bank.get(keys[i]);
    for (let j = i + 1; j < keys.length; j++) {
      const q = bank.get(keys[j]);
      const k = kindOf({
        length: p.distanceTo(q),
        radius: p.clone().add(q).multiplyScalar(0.5).length(),
      });
      k.edges.set(keys[i] < keys[j] ? keys[i] + "|" + keys[j] : keys[j] + "|" + keys[i], [p, q]);
    }
  }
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
  // Sorted by kinds of edge (then faces at each), so components on the
  // same edges sit together; ties keep the order they were added in.
  const kindsKey = (e) => e.tags.map((t) => String.fromCharCode(65 + t.order)).join("");
  entries.kinds = kinds;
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
// The groups themselves only depend on the points and faces, not on
// which are switched on or their colours - so switching or colouring a
// group (a new shape record each time) reuses them instead of searching
// the symmetries again. Keyed by the geometry; the last few kept.
const groupStructureCache = new Map();
const GROUP_STRUCTURES_KEPT = 24;

function geometryKey(verts, faces) {
  return (
    verts.map((v) => v.x.toFixed(6) + "," + v.y.toFixed(6) + "," + v.z.toFixed(6)).join(";") +
    "|" +
    faces.map((f) => f.join(",")).join(";")
  );
}

// { lists: [face numbers per group], names, comps } for the geometry,
// plus .tagged (the inventory's tags and edge kinds, see renderComponentList).
function groupStructure(verts, faces) {
  const key = geometryKey(verts, faces);
  const cached = groupStructureCache.get(key);
  if (cached) {
    groupStructureCache.delete(key); // most recently used last
    groupStructureCache.set(key, cached);
    return cached;
  }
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
  const lists = Array.from({ length: count }, () => []);
  kindOf.forEach((k, f) => lists[k].push(f));
  const seenNames = new Map();
  const names = lists.map((list) => {
    const f0 = faces[list[0]];
    let name = reorderingName(list.length, f0.length, faceTurns(verts, f0));
    const seen = seenNames.get(name) || 0;
    seenNames.set(name, seen + 1);
    if (seen) name += " (" + (seen + 1) + ")";
    return name;
  });
  const comps = lists.map((list, g) => {
    const groupFaces = list.map((f) => faces[f]);
    return { name: names[g], verts, faces: groupFaces, closed: facesFormClosedSurface(groupFaces) };
  });
  const structure = { lists, names, comps, tagged: null };
  groupStructureCache.set(key, structure);
  while (groupStructureCache.size > GROUP_STRUCTURES_KEPT)
    groupStructureCache.delete(groupStructureCache.keys().next().value);
  return structure;
}

function faceGroupsOf(original) {
  if (faceGroupCache.has(original)) return faceGroupCache.get(original);
  const shape = materializedShape(original);
  const result = { shape, groups: [], structure: null };
  faceGroupCache.set(original, result);
  if (!shape || shape.facePolygons.length === 0) return result;
  const hidden = shape.hiddenFaces;
  const structure = groupStructure(shape.verts, shape.facePolygons);
  result.structure = structure;
  result.groups = structure.lists.map((list, g) => {
    const colors = list.map((f) => shape.faceColors[f] || null);
    return {
      faces: list,
      name: structure.names[g],
      on: !hidden || list.some((f) => !hidden[f]),
      // some faces switched off one by one (right-click), some still on
      partial: !!hidden && list.some((f) => hidden[f]) && list.some((f) => !hidden[f]),
      color: colors.every((c) => c === colors[0]) ? colors[0] : undefined,
      comp: structure.comps[g],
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
  const todo = groups.filter((g) => (on ? !g.on || g.partial : g.on));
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
  const { shape, groups, structure } = activeUniverse
    ? faceGroupsOf(currentShape())
    : { groups: [], structure: null };
  const shown = groups.filter((g) => g.on).length;
  componentsCount.textContent =
    "(" + (shown === groups.length ? groups.length : shown + "/" + groups.length) + ")";
  componentsEmpty.style.display = groups.length ? "none" : "block";
  removeHiddenBtn.disabled = shown === groups.length || shown === 0;
  const groupOf = new Map(groups.map((g) => [g.comp, g]));
  // tags only depend on the geometry, so they're kept with it
  let tagged;
  if (structure) {
    if (!structure.tagged) structure.tagged = taggedComponents(structure.comps);
    tagged = structure.tagged;
  } else tagged = taggedComponents([]);
  currentEdgeKinds = tagged.kinds;
  // forget switched-on kinds this shape doesn't have
  const letters = new Set(currentEdgeKinds.map((k) => k.letter));
  shownEdgeKinds.forEach((l) => letters.has(l) || shownEdgeKinds.delete(l));
  renderEdgeKindButtons();
  renderEdgeBars();
  // With kinds of edge switched on, only the groups with edges of every
  // one of those kinds are listed (until the kinds are switched off again).
  const listed = tagged.filter(({ tags }) => {
    const has = new Set(tags.map((t) => t.letter));
    return Array.from(shownEdgeKinds).every((l) => has.has(l));
  });
  listedGroups = listed.map(({ comp }) => groupOf.get(comp));
  if (groups.length && !listed.length) {
    componentsEmpty.style.display = "block";
    componentsEmpty.textContent =
      (shownEdgeKinds.size === 1
        ? "No group has an edge of kind "
        : "No group has edges of all of kinds ") +
      Array.from(shownEdgeKinds).sort().join(" and ") +
      ".";
  } else componentsEmpty.textContent = EMPTY_INVENTORY_TEXT;
  showAllBtn.disabled = !listedGroups.some((g) => !g.on || g.partial);
  hideAllBtn.disabled = !listedGroups.some((g) => g.on);
  listed.forEach(({ comp, tags: edgeTags }) => {
    const group = groupOf.get(comp);
    const row = document.createElement("div");
    row.className = "compRow" + (group.on ? "" : " off");

    const head = document.createElement("div");
    head.className = "compHead";
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = group.on;
    toggle.indeterminate = group.partial; // some faces switched off by right-click
    toggle.title = group.partial
      ? "Some of these faces are switched off: switch them all back on"
      : group.on
        ? "Switch these faces off"
        : "Switch these faces on";
    toggle.addEventListener("change", () => {
      // a partly-on group comes back whole
      setGroupsShown([group], group.partial ? true : toggle.checked);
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
    row.appendChild(head);
    row.appendChild(meta);
    row.appendChild(tags);
    componentList.appendChild(row);
  });
}

// ---------------------------------------------------------------
// Edge bars: a button per kind of edge (A, B, C... as in the tags)
// above the inventory: every kind of pair among the inventory's points,
// used by a face or not. Switching one on draws every pair of points of
// that kind as a bar in the kind's colour.
// ---------------------------------------------------------------
function renderEdgeKindButtons() {
  edgeKindBar.innerHTML = "";
  edgeKindBar.style.display = currentEdgeKinds.length ? "flex" : "none";
  currentEdgeKinds.forEach((k) => {
    const b = document.createElement("button");
    const on = shownEdgeKinds.has(k.letter);
    b.className = "edgeKindBtn" + (on ? " on" : "");
    b.textContent = k.letter;
    b.style.borderColor = k.color;
    if (on) b.style.background = k.color;
    else b.style.color = k.color;
    b.title =
      (on ? "Hide" : "Show") +
      " every pair of points of kind " +
      k.letter +
      " as bars (" +
      k.edges.size +
      " pair" +
      (k.edges.size === 1 ? "" : "s") +
      " · length " +
      k.length.toFixed(3) +
      ")";
    b.addEventListener("click", () => {
      if (shownEdgeKinds.has(k.letter)) shownEdgeKinds.delete(k.letter);
      else shownEdgeKinds.add(k.letter);
      renderComponentList(); // the list follows the switched-on kinds
    });
    edgeKindBar.appendChild(b);
  });
}

function clearEdgeBars() {
  edgeBarObjects.forEach((obj) => {
    shapeGroup.remove(obj);
    obj.geometry.dispose();
    obj.material.dispose();
  });
  edgeBarObjects = [];
}

function renderEdgeBars() {
  clearEdgeBars();
  const kinds = currentEdgeKinds.filter((k) => shownEdgeKinds.has(k.letter) && k.edges.size);
  if (!kinds.length) return;
  if (mode === "custom" || truncating || stellActive) return; // previews have their own edges
  const radius = Math.max(shapeSize(currentVerts), 1e-3) * 0.018;
  const up = new THREE.Vector3(0, 1, 0);
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    scale = new THREE.Vector3();
  kinds.forEach((k) => {
    const geo = new THREE.CylinderGeometry(radius, radius, 1, 10, 1);
    const mat = new THREE.MeshPhongMaterial({ color: k.color, shininess: 60 });
    const bars = new THREE.InstancedMesh(geo, mat, k.edges.size);
    let i = 0;
    k.edges.forEach(([p, r]) => {
      const dir = r.clone().sub(p);
      const len = dir.length();
      q.setFromUnitVectors(up, dir.divideScalar(len || 1));
      scale.set(1, len, 1);
      m.compose(p.clone().add(r).multiplyScalar(0.5), q, scale);
      bars.setMatrixAt(i++, m);
    });
    bars.instanceMatrix.needsUpdate = true;
    shapeGroup.add(bars);
    edgeBarObjects.push(bars);
  });
}

// Show all / Hide all act on the groups listed (all of them, unless
// kinds of edge are switched on).
showAllBtn.addEventListener("click", () => setGroupsShown(listedGroups, true));
hideAllBtn.addEventListener("click", () => setGroupsShown(listedGroups, false));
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

// A small notice in the middle of the screen while the page is busy
// with something it can't break up.
const busyNotice = document.getElementById("busyNotice");
function showBusyNotice(text) {
  busyNotice.querySelector(".busyText").textContent = text;
  busyNotice.classList.remove("hidden");
}
function hideBusyNotice() {
  busyNotice.classList.add("hidden");
}
// Runs fn once the browser has drawn the page as it is now (so a notice
// just put up is on screen before fn holds the page up).
function afterPaint(fn) {
  requestAnimationFrame(() => setTimeout(fn, 0));
}

// Adds every uniform reordering found to the shape as switched-off
// groups and leaves reorder mode, so they show up in the inventory at
// once (any faces built by hand become the shape, as on a normal exit).
function addAllReorderings(results) {
  const colour = paintColor;
  const seen = new Set(pendingExtraFaces.concat(pendingFacePolygons).map(faceCycleKey));
  (currentFacePolygons || []).forEach((f) => seen.add(faceCycleKey(f)));
  let added = 0,
    already = 0;
  results.forEach((res) => {
    const fresh = res.faces.filter((f) => !seen.has(faceCycleKey(f)));
    if (!fresh.length) {
      already++;
      return;
    }
    fresh.forEach((f) => {
      seen.add(faceCycleKey(f));
      pendingExtraFaces.push(f.slice());
      pendingExtraColors.push(colour);
    });
    added++;
  });
  reorderBtn.click(); // exit reorder mode (see menu.js)
  infoDiv.textContent =
    "Added " +
    added +
    " uniform reordering" +
    (added === 1 ? "" : "s") +
    " to the inventory, switched off" +
    (already ? " (" + already + " already there)" : "");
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
    // Adding them (grouping all the new faces, drawing the inventory)
    // takes a while on big shapes and can't be split up, so put up a
    // notice and let it show before starting.
    showBusyNotice(
      "Adding " +
        sorted.length +
        " uniform reordering" +
        (sorted.length === 1 ? "" : "s") +
        " to the inventory\u2026",
    );
    afterPaint(() => {
      try {
        if (mode === "custom") addAllReorderings(sorted); // unless reorder mode was left meanwhile
      } finally {
        hideBusyNotice();
      }
    });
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
