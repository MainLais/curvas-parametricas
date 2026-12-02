// Built-in figures and parameter-slider settings for the graph editor.
function createBoxEdges() {
  const coordinates = [
    { name: 'x', scale: 'a' },
    { name: 'y', scale: 'b' },
    { name: 'z', scale: 'd' }
  ];
  const edges = [];

  coordinates.forEach((variable, varyingAxis) => {
    const fixedAxes = coordinates
      .map((coordinate, index) => ({ ...coordinate, index }))
      .filter((coordinate) => coordinate.index !== varyingAxis);
    for (const firstSign of [-1, 1]) {
      for (const secondSign of [-1, 1]) {
        const fixedSigns = [firstSign, secondSign];
        const edge = {
          tMin: '0',
          tMax: '1',
          connectToPrevious: false
        };
        coordinates.forEach((coordinate, index) => {
          if (index === varyingAxis) {
            edge[coordinate.name] = `-${coordinate.scale} + 2 * ${coordinate.scale} * t`;
            return;
          }
          const fixedIndex = fixedAxes.findIndex((fixed) => fixed.index === index);
          edge[coordinate.name] = fixedSigns[fixedIndex] < 0
            ? `-${coordinate.scale}`
            : coordinate.scale;
        });
        edges.push(edge);
      }
    }
  });
  return edges;
}

const sphereSurface = {
  x: 'a * cos(u) * cos(v)',
  y: 'a * sin(u) * cos(v)',
  z: 'a * sin(v)',
  uMin: '0',
  uMax: '2 * pi',
  vMin: '-pi / 2',
  vMax: 'pi / 2',
  uSegments: 64,
  vSegments: 32
};

const flowerSurface = {
  x: 'a * (1 + 0.2 * cos(k * u)) * cos(u) * cos(v)',
  y: 'a * (1 + 0.2 * cos(k * u)) * sin(u) * cos(v)',
  z: 'd * sin(v)',
  uMin: '0',
  uMax: '2 * pi',
  vMin: '-pi / 2',
  vMax: 'pi / 2',
  uSegments: 96,
  vSegments: 48
};

const torusSurface = {
  x: '(a + b * cos(v)) * cos(u)',
  y: '(a + b * cos(v)) * sin(u)',
  z: 'd * b * sin(v)',
  uMin: '0',
  uMax: '2 * pi',
  vMin: '0',
  vMax: '2 * pi',
  uSegments: 96,
  vSegments: 48
};

const heartSurface = {
  x: 'a * sin(u)^3',
  y: 'a * (13 * cos(u) - 5 * cos(2 * u) - 2 * cos(3 * u) - cos(4 * u)) / 16',
  z: 'd * (2 * v - 1)',
  uMin: '0',
  uMax: '2 * pi',
  vMin: '0',
  vMax: '1',
  uSegments: 128,
  vSegments: 12
};

const lissajousSurface = {
  x: 'a * sin(b * u) * (1 + 0.15 * cos(v))',
  y: 'a * sin(k * u) * (1 + 0.15 * cos(v))',
  z: 'd * cos((b + k) * 0.5 * u) + 0.4 * sin(v)',
  uMin: '0',
  uMax: '2 * pi',
  vMin: '0',
  vMax: '2 * pi',
  uSegments: 128,
  vSegments: 40
};

const treeParameterControls = {
  a: { label: 'Longitud inicial a', min: 1, max: 6, step: 0.1 },
  b: { label: 'Apertura b (°)', min: 10, max: 75, step: 1 },
  k: { label: 'Ramas k', min: 2, max: 8, step: 1 },
  d: { label: 'Reducción d', min: 0.2, max: 0.9, step: 0.01 }
};

const sierpinskiParameterControls = {
  a: { label: 'Tamaño a', min: 1, max: 8, step: 0.1 },
  b: { label: 'Separación b', min: 0.5, max: 1.5, step: 0.01 },
  k: { label: 'Rotación k (°)', min: 0, max: 360, step: 1 },
  d: { label: 'Escala vertical d', min: 0.2, max: 3, step: 0.05 }
};

export const presets = {
  circle2d: {
    mode: '2d',
    x: 'a * cos(t)',
    y: 'a * sin(t)',
    z: '0',
    min: '0',
    max: '2 * pi',
    a: 3,
    b: 1,
    k: 1
  },
  flower2d: {
    mode: '2d',
    x: 'a * (1 + 0.25 * cos(b * k * t)) * cos(k * t) * cos(t)',
    y: 'a * (1 + 0.25 * cos(b * k * t)) * cos(k * t) * sin(t)',
    z: '0',
    min: '0',
    max: '2 * pi',
    a: 4,
    b: 3,
    k: 5
  },
  heart2d: {
    mode: '2d',
    x: 'a * sin(t)^3',
    y: 'a * (13 * cos(t) - 5 * cos(2 * t) - 2 * cos(3 * t) - cos(4 * t)) / 16',
    z: '0',
    min: '0',
    max: '2 * pi',
    a: 0.28,
    b: 1,
    k: 1
  },
  lissajous2d: {
    mode: '2d',
    x: 'a * sin(b * t + pi / 4)',
    y: 'a * sin(k * t)',
    z: '0',
    min: '0',
    max: '2 * pi',
    a: 3.5,
    b: 3,
    k: 4
  },
  hypotrochoid2d: {
    mode: '2d',
    x: '(a - b) * cos(t) + k * 0.25 * cos(((a - b) / b) * t)',
    y: '(a - b) * sin(t) - k * 0.25 * sin(((a - b) / b) * t)',
    z: '0',
    min: '0',
    max: '6 * pi',
    a: 5,
    b: 3,
    k: 5
  },
  circle3d: {
    mode: '3d',
    surface: 'fan',
    parametricSurface: {
      x: 'a * v * cos(u)',
      y: 'a * v * sin(u) * cos(b * 0.2)',
      z: 'd * a * v * sin(u) * sin(b * 0.2)',
      uMin: '0',
      uMax: '2 * pi',
      vMin: '0',
      vMax: '1',
      uSegments: 96,
      vSegments: 24
    },
    x: 'a * cos(t)',
    y: 'a * sin(t) * cos(b * 0.2)',
    z: 'd * a * sin(t) * sin(b * 0.2)',
    min: '0',
    max: '2 * pi',
    a: 3,
    b: 2,
    k: 1,
    d: 2
  },
  heart3d: {
    mode: '3d',
    surface: 'fan',
    parametricSurface: heartSurface,
    x: 'a * sin(t)^3',
    y: 'a * (13 * cos(t) - 5 * cos(2 * t) - 2 * cos(3 * t) - cos(4 * t)) / 16',
    z: 'd * sin(k * t)',
    min: '0',
    max: '2 * pi',
    a: 3.5,
    b: 1,
    k: 4,
    d: 2.5
  },
  flower3d: {
    mode: '3d',
    surface: 'fan',
    parametricSurface: flowerSurface,
    x: 'a * cos(k * t) * cos(t)',
    y: 'a * cos(k * t) * sin(t)',
    z: 'd * b * 0.35 * sin(k * t)',
    min: '0',
    max: '2 * pi',
    a: 4,
    b: 5,
    k: 5,
    d: 1.5
  },
  lissajous3d: {
    mode: '3d',
    surface: 'fan',
    parametricSurface: lissajousSurface,
    x: 'a * sin(b * t)',
    y: 'a * sin(k * t)',
    z: 'd * a * cos((b + k) * 0.5 * t)',
    min: '0',
    max: '2 * pi',
    a: 3.2,
    b: 3,
    k: 5,
    d: 1.5
  },
  sphericalSpiral3d: {
    mode: '3d',
    surface: 'sphere',
    parametricSurface: sphereSurface,
    x: 'a * cos(k * t) * cos(b * 0.15 * t)',
    y: 'a * sin(k * t) * cos(b * 0.15 * t)',
    z: 'd * a * sin(b * 0.15 * t)',
    min: '0',
    max: '2 * pi',
    a: 3.5,
    b: 4,
    k: 8,
    d: 1.8
  },
  sphere3d: {
    mode: '3d',
    surface: 'sphere',
    parametricSurface: sphereSurface,
    x: 'a * cos(t)',
    y: 'a * sin(t)',
    z: '0',
    min: '0',
    max: '2 * pi',
    a: 3.5,
    surfaceDepth: 1
  },
  cube3d: {
    mode: '3d',
    surface: 'box',
    axis: 'z',
    curves: createBoxEdges(),
    a: 2.5,
    b: 2.5,
    k: 1,
    d: 2.5
  },
  torusKnot3d: {
    mode: '3d',
    surface: 'torus',
    parametricSurface: torusSurface,
    x: '(a + cos(k * t)) * cos(b * t)',
    y: '(a + cos(k * t)) * sin(b * t)',
    z: 'd * sin(k * t)',
    min: '0',
    max: '2 * pi',
    a: 3,
    b: 3,
    k: 7,
    d: 2
  },
  treeFractal3d: {
    mode: 'fractal',
    fractalType: 'tree3d',
    detail: 3,
    parameterControls: treeParameterControls,
    a: 3.8,
    b: 28,
    k: 4,
    d: 0.68
  },
  sierpinski3d: {
    mode: 'fractal',
    fractalType: 'sierpinski3d',
    detail: 3,
    parameterControls: sierpinskiParameterControls,
    a: 4,
    b: 1,
    k: 20,
    d: 1
  }
};

export const parameterSettings = {
  a: { label: 'Parámetro a', min: 0.1, max: 8, step: 0.01 },
  b: { label: 'Parámetro b', min: 0.1, max: 10, step: 0.1 },
  k: { label: 'Frecuencia k', min: 1, max: 12, step: 1 },
  d: { label: 'Profundidad en Z', min: 0.2, max: 4, step: 0.1 }
};
