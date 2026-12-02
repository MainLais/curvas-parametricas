// Generates screen-space-adaptive 3D fractal segments with a strict memory cap.
import * as THREE from 'three';

const MAX_FRACTAL_SEGMENTS = 50000;
const MAX_RECURSION_DEPTH = 24;
const PIXELS_PER_DETAIL = [0, 40, 24, 12, 6, 3];
const SEGMENT_LIMIT_PER_DETAIL = [0, 6000, 12000, 24000, 36000, MAX_FRACTAL_SEGMENTS];

function assertView(view) {
  if (!Number.isInteger(view.detail) || view.detail < 1 || view.detail > 5
    || !view.camera || !Number.isFinite(view.width) || view.width <= 0
    || !Number.isFinite(view.height) || view.height <= 0) {
    throw new Error('La vista del fractal o el nivel de detalle no son válidos.');
  }
}

function readParameters(parameters) {
  if (!parameters || !['a', 'b', 'k', 'd'].every(
    (name) => Number.isFinite(parameters[name])
  )) {
    throw new Error('Los parámetros a, b, k y d deben ser números finitos.');
  }
}

function add(left, right) {
  return [left[0] + right[0], left[1] + right[1], left[2] + right[2]];
}

function subtract(left, right) {
  return [left[0] - right[0], left[1] - right[1], left[2] - right[2]];
}

function scale(vector, factor) {
  return [vector[0] * factor, vector[1] * factor, vector[2] * factor];
}

function normalize(vector) {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return length > 0 ? scale(vector, 1 / length) : [0, 0, 1];
}

function cross(left, right) {
  return [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0]
  ];
}

function createSegmentWriter(segmentLimit) {
  const positions = new Float32Array(segmentLimit * 6);
  const depths = new Float32Array(segmentLimit * 2);
  let segmentCount = 0;
  let maximumDepth = 0;

  return {
    get isFull() {
      return segmentCount >= segmentLimit;
    },
    get segmentCount() {
      return segmentCount;
    },
    get segmentLimit() {
      return segmentLimit;
    },
    add(start, end, depth) {
      if (this.isFull) return false;
      const positionOffset = segmentCount * 6;
      const depthOffset = segmentCount * 2;
      positions.set(start, positionOffset);
      positions.set(end, positionOffset + 3);
      depths[depthOffset] = depth;
      depths[depthOffset + 1] = depth;
      maximumDepth = Math.max(maximumDepth, depth);
      segmentCount += 1;
      return true;
    },
    finish(type, detail, truncated = false) {
      const normalizedDepths = depths.slice(0, segmentCount * 2);
      if (maximumDepth > 0) {
        for (let index = 0; index < normalizedDepths.length; index += 1) {
          normalizedDepths[index] /= maximumDepth;
        }
      }
      return {
        type,
        positions: positions.slice(0, segmentCount * 6),
        depths: normalizedDepths,
        segmentCount,
        detail,
        truncated: truncated || this.isFull
      };
    }
  };
}

function selectEvenly(items, count) {
  if (count >= items.length) return items;
  return Array.from({ length: count }, (_, index) => (
    items[Math.floor((index + 0.5) * items.length / count)]
  ));
}

function createProjection(view) {
  const camera = view.camera;
  const pixelsPerDetail = PIXELS_PER_DETAIL[view.detail];
  const cameraStart = new THREE.Vector3();
  const cameraEnd = new THREE.Vector3();
  const projectedStart = new THREE.Vector3();
  const projectedEnd = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse
  );
  frustum.setFromProjectionMatrix(viewProjection);
  const startWorld = new THREE.Vector3();
  const endWorld = new THREE.Vector3();
  const sphere = new THREE.Sphere();

  return {
    threshold: pixelsPerDetail,
    pixelLength(start, end) {
      cameraStart.set(start[0], start[1], start[2])
        .applyMatrix4(camera.matrixWorldInverse);
      cameraEnd.set(end[0], end[1], end[2])
        .applyMatrix4(camera.matrixWorldInverse);

      const nearPlane = -camera.near - 1e-4;
      if (cameraStart.z > nearPlane && cameraEnd.z > nearPlane) return 0;
      if (cameraStart.z < -camera.far && cameraEnd.z < -camera.far) return 0;

      if (cameraStart.z > nearPlane) {
        const fraction = (nearPlane - cameraStart.z) / (cameraEnd.z - cameraStart.z);
        cameraStart.lerp(cameraEnd, fraction);
      } else if (cameraEnd.z > nearPlane) {
        const fraction = (nearPlane - cameraEnd.z) / (cameraStart.z - cameraEnd.z);
        cameraEnd.lerp(cameraStart, fraction);
      }

      projectedStart.copy(cameraStart).applyMatrix4(camera.projectionMatrix);
      projectedEnd.copy(cameraEnd).applyMatrix4(camera.projectionMatrix);
      const dx = (projectedEnd.x - projectedStart.x) * view.width * 0.5;
      const dy = (projectedEnd.y - projectedStart.y) * view.height * 0.5;
      return Number.isFinite(dx + dy) ? Math.hypot(dx, dy) : Infinity;
    },
    shouldSubdivide(start, end, depth) {
      return depth < MAX_RECURSION_DEPTH
        && this.pixelLength(start, end) > pixelsPerDetail;
    },
    needsSubdividing(start, end) {
      return this.pixelLength(start, end) > pixelsPerDetail;
    },
    shouldSubdivideTetrahedron(vertices, depth) {
      if (depth >= MAX_RECURSION_DEPTH) return false;
      return this.needsSubdividingTetrahedron(vertices);
    },
    needsSubdividingTetrahedron(vertices) {
      let longestPixelEdge = 0;
      for (let first = 0; first < vertices.length; first += 1) {
        for (let second = first + 1; second < vertices.length; second += 1) {
          longestPixelEdge = Math.max(
            longestPixelEdge,
            this.pixelLength(vertices[first], vertices[second])
          );
        }
      }
      return longestPixelEdge > pixelsPerDetail;
    },
    isSegmentVisible(start, end) {
      startWorld.set(start[0], start[1], start[2]);
      endWorld.set(end[0], end[1], end[2]);
      sphere.center.copy(startWorld).add(endWorld).multiplyScalar(0.5);
      sphere.radius = startWorld.distanceTo(endWorld) * 0.5;
      return frustum.intersectsSphere(sphere);
    },
    isSubtreeVisible(end, radius) {
      sphere.center.set(end[0], end[1], end[2]);
      sphere.radius = radius;
      return frustum.intersectsSphere(sphere);
    },
    isTetrahedronVisible(vertices) {
      sphere.center.set(0, 0, 0);
      vertices.forEach((vertex) => {
        sphere.center.x += vertex[0] / vertices.length;
        sphere.center.y += vertex[1] / vertices.length;
        sphere.center.z += vertex[2] / vertices.length;
      });
      sphere.radius = Math.max(...vertices.map((vertex) => Math.hypot(
        vertex[0] - sphere.center.x,
        vertex[1] - sphere.center.y,
        vertex[2] - sphere.center.z
      )));
      return frustum.intersectsSphere(sphere);
    }
  };
}

function createTreeChildren(branch, branchCount, openingAngle, reduction) {
  const { end, direction, length, depth } = branch;
  const reference = Math.abs(direction[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
  const basisX = normalize(cross(direction, reference));
  const basisY = normalize(cross(direction, basisX));
  const children = [];

  for (let index = 0; index < branchCount; index += 1) {
    const azimuth = 2 * Math.PI * index / branchCount;
    const radial = add(
      scale(basisX, Math.cos(azimuth)),
      scale(basisY, Math.sin(azimuth))
    );
    children.push({
      start: end,
      direction: normalize(add(
        scale(direction, Math.cos(openingAngle)),
        scale(radial, Math.sin(openingAngle))
      )),
      length: length * reduction,
      depth: depth + 1
    });
  }
  return children;
}

function generateTree(parameters, view, projection, writer) {
  const initialLength = Math.min(Math.abs(parameters.a), 50);
  const openingAngle = Math.min(Math.max(parameters.b, 5), 80) * Math.PI / 180;
  const branchCount = Math.min(Math.max(Math.round(parameters.k), 2), 8);
  const reduction = Math.min(Math.max(parameters.d, 0.2), 0.9);
  let frontier = [{
    start: [0, 0, 0],
    direction: [0, 0, 1],
    length: initialLength,
    depth: 0
  }];
  let truncated = false;

  while (frontier.length > 0) {
    frontier.forEach((branch) => {
      const end = add(branch.start, scale(branch.direction, branch.length));
      branch.end = end;
      if (projection.isSegmentVisible(branch.start, end)) {
        writer.add(branch.start, end, branch.depth);
      }
    });

    const expandable = frontier.filter((branch) => (
      projection.isSubtreeVisible(
        branch.end,
        branch.length * reduction / (1 - reduction)
      )
      && projection.shouldSubdivide(branch.start, branch.end, branch.depth)
    ));
    if (frontier.some((branch) => (
      branch.depth >= MAX_RECURSION_DEPTH
      && projection.needsSubdividing(branch.start, branch.end)
    ))) {
      truncated = true;
    }
    if (expandable.length === 0) break;

    const expandableCount = Math.min(
      expandable.length,
      Math.floor((writer.segmentLimit - writer.segmentCount) / branchCount)
    );
    if (expandableCount < expandable.length) {
      truncated = true;
    }
    if (expandableCount === 0) break;
    frontier = selectEvenly(expandable, expandableCount).flatMap((branch) => (
      createTreeChildren(branch, branchCount, openingAngle, reduction)
    ));
  }
  return writer.finish('tree3d', view.detail, truncated);
}

function generateSierpinski(parameters, view, projection, writer) {
  const size = Math.min(Math.abs(parameters.a), 50);
  const childScale = Math.min(Math.max(parameters.b, 0.5), 1.5) * 0.5;
  const rotation = parameters.k * Math.PI / 180;
  const verticalScale = Math.min(Math.max(parameters.d, 0.2), 3);
  const baseCoordinates = [
    [1, 1, 1],
    [1, -1, -1],
    [-1, 1, -1],
    [-1, -1, 1]
  ];
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  const vertices = baseCoordinates.map(([x, y, z]) => {
    const scaledX = x * size * 0.5;
    const scaledY = y * size * 0.5;
    return [
      scaledX * cosine - scaledY * sine,
      scaledX * sine + scaledY * cosine,
      z * size * 0.5 * verticalScale
    ];
  });
  const edges = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];
  let frontier = [{ vertices, depth: 0 }];
  let truncated = false;

  function addTetrahedronEdges(tetrahedron, depth) {
    edges.forEach(([start, end]) => {
      writer.add(tetrahedron[start], tetrahedron[end], depth);
    });
  }

  while (frontier.length > 0) {
    const expandable = [];
    const terminal = [];
    frontier.forEach((tetrahedron) => {
      if (!projection.isTetrahedronVisible(tetrahedron.vertices)) return;
      if (projection.shouldSubdivideTetrahedron(
        tetrahedron.vertices,
        tetrahedron.depth
      )) {
        expandable.push(tetrahedron);
      } else {
        terminal.push(tetrahedron);
        if (tetrahedron.depth >= MAX_RECURSION_DEPTH
          && projection.needsSubdividingTetrahedron(tetrahedron.vertices)) {
          truncated = true;
        }
      }
    });

    if (expandable.length === 0) {
      terminal.forEach((tetrahedron) => (
        addTetrahedronEdges(tetrahedron.vertices, tetrahedron.depth)
      ));
      break;
    }

    const visibleFrontierCount = terminal.length + expandable.length;
    const remainingSegments = writer.segmentLimit - writer.segmentCount;
    const minimumFrontierSegments = visibleFrontierCount * edges.length;
    const expansionCapacity = Math.max(
      0,
      Math.floor((remainingSegments - minimumFrontierSegments) / (3 * edges.length))
    );
    const selected = selectEvenly(
      expandable,
      Math.min(expandable.length, expansionCapacity)
    );
    const selectedSet = new Set(selected);
    if (selected.length < expandable.length) truncated = true;

    terminal.concat(expandable.filter((tetrahedron) => !selectedSet.has(tetrahedron)))
      .forEach((tetrahedron) => (
        addTetrahedronEdges(tetrahedron.vertices, tetrahedron.depth)
      ));
    if (selected.length === 0) {
      truncated = true;
      break;
    }

    frontier = selected.flatMap((tetrahedron) => (
      tetrahedron.vertices.map((anchor) => ({
        vertices: tetrahedron.vertices.map((vertex) => add(
          anchor,
          scale(subtract(vertex, anchor), childScale)
        )),
        depth: tetrahedron.depth + 1
      }))
    ));
  }
  return writer.finish('sierpinski3d', view.detail, truncated);
}

// Recurses until each visible detail falls below a screen-space pixel threshold.
export function generateFractal(type, parameters, view) {
  readParameters(parameters);
  assertView(view);
  view.camera.updateMatrixWorld();
  const projection = createProjection(view);
  const writer = createSegmentWriter(SEGMENT_LIMIT_PER_DETAIL[view.detail]);

  if (type === 'tree3d') return generateTree(parameters, view, projection, writer);
  if (type === 'sierpinski3d') {
    return generateSierpinski(parameters, view, projection, writer);
  }
  throw new Error(`Tipo de fractal no soportado: ${type}.`);
}
