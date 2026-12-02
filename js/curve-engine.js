// Evaluates parametric expressions and returns sampled data for the renderer.
export function sampleCurve(mathEngine, curve, parameters, dimension, sampleCount) {
  const compiledX = mathEngine.compile(curve.x);
  const compiledY = mathEngine.compile(curve.y);
  const compiledZ = dimension === '3d' ? mathEngine.compile(curve.z) : null;
  const tMin = mathEngine.evaluate(curve.tMin);
  const tMax = mathEngine.evaluate(curve.tMax);

  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMin === tMax) {
    throw new Error('Los límites de t deben ser números finitos y distintos.');
  }

  const positions = new Float32Array(sampleCount * 3);
  const speeds = new Float32Array(sampleCount);
  const cumulativeLengths = new Float32Array(sampleCount);
  let arcLength = 0;

  for (let index = 0; index < sampleCount; index += 1) {
    const progress = index / (sampleCount - 1);
    const t = tMin + progress * (tMax - tMin);
    const scope = { ...parameters, t };
    const x = compiledX.evaluate(scope);
    const y = compiledY.evaluate(scope);
    const z = compiledZ ? compiledZ.evaluate(scope) : 0;

    if (![x, y, z].every(Number.isFinite)) {
      throw new Error(`Valor indefinido en t = ${t.toFixed(2)}.`);
    }

    const offset = index * 3;
    positions[offset] = x;
    positions[offset + 1] = y;
    positions[offset + 2] = z;

    if (index > 0) {
      const previousOffset = offset - 3;
      const dx = x - positions[previousOffset];
      const dy = y - positions[previousOffset + 1];
      const dz = z - positions[previousOffset + 2];
      const distance = Math.hypot(dx, dy, dz);
      arcLength += distance;
      cumulativeLengths[index] = arcLength;
      speeds[index - 1] = distance / Math.abs((tMax - tMin) / (sampleCount - 1));
    }
  }
  speeds[sampleCount - 1] = speeds[sampleCount - 2];

  return {
    positions,
    speeds,
    cumulativeLengths,
    arcLength,
    tMin,
    tMax,
    start: positions.slice(0, 3),
    end: positions.slice(positions.length - 3)
  };
}

// Samples a two-parameter surface into indexed triangle-mesh buffers.
export function sampleParametricSurface(mathEngine, surfaceDef, parameters) {
  const uMin = mathEngine.evaluate(surfaceDef.uMin);
  const uMax = mathEngine.evaluate(surfaceDef.uMax);
  const vMin = mathEngine.evaluate(surfaceDef.vMin);
  const vMax = mathEngine.evaluate(surfaceDef.vMax);
  const uSegments = Number(surfaceDef.uSegments);
  const vSegments = Number(surfaceDef.vSegments);

  if (![uMin, uMax, vMin, vMax].every(Number.isFinite)
    || uMin === uMax || vMin === vMax) {
    throw new Error('Los límites de u y v deben ser números finitos y distintos.');
  }
  if (!Number.isInteger(uSegments) || !Number.isInteger(vSegments)
    || uSegments < 2 || vSegments < 2 || uSegments > 256 || vSegments > 256) {
    throw new Error('La resolución de la superficie debe estar entre 2 y 256 segmentos por eje.');
  }

  const compiledX = mathEngine.compile(surfaceDef.x);
  const compiledY = mathEngine.compile(surfaceDef.y);
  const compiledZ = mathEngine.compile(surfaceDef.z);
  const positions = new Float32Array((uSegments + 1) * (vSegments + 1) * 3);
  const indices = [];

  for (let i = 0; i <= uSegments; i += 1) {
    const u = uMin + (uMax - uMin) * i / uSegments;
    for (let j = 0; j <= vSegments; j += 1) {
      const v = vMin + (vMax - vMin) * j / vSegments;
      const scope = { ...parameters, u, v };
      const x = compiledX.evaluate(scope);
      const y = compiledY.evaluate(scope);
      const z = compiledZ.evaluate(scope);
      if (![x, y, z].every(Number.isFinite)
        || Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 1e4) {
        throw new Error(`La superficie produce coordenadas inválidas en u=${u}, v=${v}.`);
      }

      const offset = (i * (vSegments + 1) + j) * 3;
      positions[offset] = x;
      positions[offset + 1] = y;
      positions[offset + 2] = z;
    }
  }

  for (let i = 0; i < uSegments; i += 1) {
    for (let j = 0; j < vSegments; j += 1) {
      const a = i * (vSegments + 1) + j;
      const b = (i + 1) * (vSegments + 1) + j;
      const c = a + 1;
      const d = b + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  return {
    positions,
    indices,
    uSegments,
    vSegments
  };
}
