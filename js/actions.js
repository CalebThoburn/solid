// ---------------------------------------------------------------
// Actions: every finished change to a shape, recorded as data so it can
// be replayed on another shape. runAction(shape, action) returns the new
// shape, or null if the action doesn't apply to that shape (a child
// universe whose parent has changed underneath it skips those steps).
// It never modifies the shape it's given.
//
//   { type: "solid", name }                 load a named solid
//   { type: "dual" }
//   { type: "truncate", t, color, preset }  t: cut depth (0.5 = rectified,
//                                           see truncatePolyhedron); preset
//                                           "uniform" / "quasiUniform" re-finds
//                                           that depth on whatever shape it's on
//   { type: "stellate", grows, color }      grows: face indices, in order,
//                                           or "all" (next mainline stellation,
//                                           by 3D pockets: see stellateLayer)
//   { type: "stellateCells", on, signature, color }
//                                           on: indices of the map's cells kept
//   { type: "reorder", faces, colors, hidden?, vertexCount }
//                                           hidden: flag per face, switched off
//   { type: "paint", face, color }
//   { type: "resetColors" }
//   { type: "import", data }                exported-text object
// Inventory actions, on one group of faces (see components.js). faces
// are face numbers, so they only apply to a shape with faceCount faces:
//   { type: "showFaces", faces, on, faceCount, name }
//   { type: "colorFaces", faces, color, faceCount, name }
//   { type: "removeFaces", faces, faceCount }
//   { type: "addFaces", faces, colors, vertexCount }
//                                           new faces on the shape's points,
//                                           added switched off
//
// Operations that build a new shape from this one (dual, truncation,
// stellation) only see the faces that are switched on.
// ---------------------------------------------------------------
const VISIBLE_ONLY_ACTIONS = new Set(["dual", "truncate", "stellate", "stellateCells"]);

// The shape with every face numbered, as the inventory numbers them (a
// named solid turned into its polygon faces), or null if the action's
// face numbers can't refer to this shape.
function inventoryShape(shape, faceCount) {
  const next = materializedShape(shape);
  if (!next || next.facePolygons.length !== faceCount) return null;
  return next;
}

function runAction(original, action) {
  const shape = VISIBLE_ONLY_ACTIONS.has(action.type)
    ? visibleOnly(original)
    : original;
  switch (action.type) {
    case "solid":
      return solidShape(shape, action.name);

    case "dual": {
      // The dual of a dual is the shape it came from. Return that exactly:
      // rebuilding it from the dual's own faces fails when the original's
      // faces meet along several separate pieces of one line (stellations,
      // solidified shapes), since the dual then has edges shared by 3+ faces.
      if (shape.dualOf) {
        const back = cloneShape(shape.dualOf);
        back.dualOf = shape;
        return back;
      }
      if (!shape.facePolygons) {
        // Still one of the five named solids - use the exact known dual
        return shape.solidName
          ? solidShape(shape, DUAL_MAP[shape.solidName])
          : null;
      }
      const dual = computeDualPolyhedron(
        shape.verts,
        shape.facePolygons,
        shape.dualCentre,
      );
      if (dual.faces.length === 0) return null;
      const pruned = pruneUnusedVertices(dual.vertices, dual.faces);
      const result = customShape(shape, pruned.vertices, pruned.faces, dual.centre);
      // back to the whole shape, switched-off faces included
      result.dualOf = original;
      return result;
    }

    case "truncate": {
      const poly = polygonShapeOf(shape);
      if (!poly || poly.faces.length === 0) return null;
      // a shape whose faces overlap is truncated as the solid it encloses
      const src = truncationSource(
        poly.verts,
        poly.faces,
        shape.facePolygons ? shape.faceColors : null,
      );
      let t = action.t;
      if (action.preset) {
        const depths = uniformTruncationDepths(src.verts, src.faces);
        if (!depths) return null;
        t = action.preset === "uniform" ? depths.truncate : depths.quasi;
        if (t === null) return null;
      }
      const result = truncatePolyhedron(src.verts, src.faces, t);
      if (result.error) return null;
      const pruned = pruneUnusedVertices(result.vertices, result.faces);
      const colors = carryColors(result.origin, src.colors, action.color);
      return customShape(shape, pruned.vertices, pruned.faces, null, colors);
    }

    case "stellate":
      return stellateShape(shape, action);

    case "stellateCells": {
      // Cell numbers only mean the same thing on the same stellation map.
      const poly = polygonShapeOf(shape);
      if (!poly || poly.faces.length === 0) return null;
      const regions = computeStellationRegions(
        cleanedVertices(poly.verts, poly.faces),
        poly.faces,
      );
      if (stellMapSignature(regions) !== action.signature) return null;
      regions.forEach((r) => (r.on = false));
      action.on.forEach((i) => (regions[i].on = true));
      const result = stellCellSelectionResult(
        regions,
        shape.facePolygons ? shape.faceColors : null,
        action.color,
      );
      if (!result) return null;
      return customShape(
        shape,
        result.vertices,
        result.faces,
        null,
        result.colors,
      );
    }

    case "reorder": {
      // The faces are lists of point numbers, so they only mean the
      // same thing on a shape with the same points.
      if (shape.verts.length !== action.vertexCount) return null;
      const wound = normalizeFaceWinding(shape.verts, action.faces);
      const pruned = pruneUnusedVertices(shape.verts, wound);
      return {
        verts: pruned.vertices,
        facePolygons: pruned.faces,
        solidName: null,
        solidScale: shape.solidScale,
        faceColors: pruned.faces.map((_, i) => action.colors[i] || null),
        dualCentre: null,
        hiddenFaces:
          action.hidden && action.hidden.some((h) => h)
            ? pruned.faces.map((_, i) => !!action.hidden[i])
            : null,
      };
    }

    case "paint": {
      const next = materializedShape(shape);
      if (!next || action.face >= next.facePolygons.length) return null;
      next.faceColors[action.face] = action.color;
      return next;
    }

    case "resetColors": {
      const next = cloneShape(shape);
      if (next.facePolygons)
        next.faceColors = next.facePolygons.map(() => null);
      return next;
    }

    case "import":
      return shapeFromData(action.data);

    case "showFaces": {
      const next = inventoryShape(shape, action.faceCount);
      if (!next) return null;
      const hidden = next.hiddenFaces || next.facePolygons.map(() => false);
      action.faces.forEach((f) => (hidden[f] = !action.on));
      next.hiddenFaces = hidden.some((h) => h) ? hidden : null;
      next.dualOf = null; // different faces now, so a different dual
      return next;
    }

    case "colorFaces": {
      const next = inventoryShape(shape, action.faceCount);
      if (!next) return null;
      action.faces.forEach((f) => (next.faceColors[f] = action.color));
      return next;
    }

    case "removeFaces": {
      const next = inventoryShape(shape, action.faceCount);
      if (!next) return null;
      const drop = new Set(action.faces);
      const keep = next.facePolygons.map((_, i) => i).filter((i) => !drop.has(i));
      if (keep.length === 0) return null;
      const pruned = pruneUnusedVertices(
        next.verts,
        keep.map((i) => next.facePolygons[i]),
      );
      const hidden = next.hiddenFaces ? keep.map((i) => next.hiddenFaces[i]) : null;
      return {
        verts: pruned.vertices,
        facePolygons: pruned.faces,
        solidName: null,
        solidScale: next.solidScale,
        faceColors: keep.map((i) => next.faceColors[i] || null),
        dualCentre: next.dualCentre,
        hiddenFaces: hidden && hidden.some((h) => h) ? hidden : null,
      };
    }

    case "addFaces": {
      if (shape.verts.length !== action.vertexCount) return null;
      const next = materializedShape(shape);
      if (!next) return null;
      const hidden = next.hiddenFaces || next.facePolygons.map(() => false);
      const seen = new Set(next.facePolygons.map(faceCycleKey));
      const wound = normalizeFaceWinding(next.verts, action.faces);
      let added = 0;
      wound.forEach((f, i) => {
        const key = faceCycleKey(f);
        if (seen.has(key)) return;
        seen.add(key);
        next.facePolygons.push(f);
        next.faceColors.push(action.colors[i] || null);
        hidden.push(true);
        added++;
      });
      if (!added) return null;
      next.hiddenFaces = hidden;
      next.dualOf = null;
      return next;
    }
  }
  return null;
}

// Short label for an action, as shown on a universe's plaque.
function actionLabel(action) {
  switch (action.type) {
    case "solid":
      return action.name.charAt(0).toUpperCase() + action.name.slice(1);
    case "dual":
      return "Dual";
    case "truncate":
      return truncationName(action.t, action.preset, true);
    case "stellate":
      return "Stellate";
    case "stellateCells":
      return "Stellate (cells)";
    case "reorder":
      return "Reorder";
    case "paint":
      return "Paint";
    case "resetColors":
      return "Reset colors";
    case "import":
      return "Import";
    case "showFaces":
      return (action.on ? "Show " : "Hide ") + action.name;
    case "colorFaces":
      return "Color " + action.name;
    case "removeFaces":
      return "Remove hidden faces";
    case "addFaces":
      return "Add reorderings";
  }
  return action.type;
}
