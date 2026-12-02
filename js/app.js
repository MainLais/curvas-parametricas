import * as THREE from 'three';
import {
  camera,
  controls,
  fitCamera,
  renderer,
  scene,
  setSceneMode,
  startRenderLoop
} from './scene.js';
import { sampleCurve, sampleParametricSurface } from './curve-engine.js';
import { generateFractal } from './fractal-engine.js';
import { CurveRenderer } from './curve-renderer.js';
import { parameterSettings, presets } from './presets.js';
import { requestAICurves, validateAIResult } from './ai-client.js';

// Owns editor state and connects the UI, curve engine, and Three.js scene.
const NUM_POINTS = 2500;
const positions = new Float32Array(NUM_POINTS * 3);

const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
const trailGeometry = new THREE.BufferGeometry();
const trailLine = new THREE.LineSegments(
  trailGeometry,
  new THREE.LineBasicMaterial({ color: 0xf07820, transparent: true, opacity: 0.9 })
);
trailLine.frustumCulled = false;
trailLine.visible = false;
trailLine.renderOrder = 2;
trailLine.material.depthTest = false;
scene.add(trailLine);
const pointMarker = new THREE.Mesh(
  new THREE.SphereGeometry(0.12, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0x202833 })
);
pointMarker.visible = false;
pointMarker.renderOrder = 4;
pointMarker.material.depthTest = false;
scene.add(pointMarker);

const tangentArrow = new THREE.ArrowHelper(
  new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1, 0xf07820, 0.22, 0.14
);
tangentArrow.visible = false;
tangentArrow.renderOrder = 3;
tangentArrow.line.material.depthTest = false;
tangentArrow.cone.material.depthTest = false;
scene.add(tangentArrow);

const normalArrow = new THREE.ArrowHelper(
  new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, 0x8b5cf6, 0.22, 0.14
);
normalArrow.visible = false;
normalArrow.renderOrder = 3;
normalArrow.line.material.depthTest = false;
normalArrow.cone.material.depthTest = false;
scene.add(normalArrow);

let animationFrame = null;
let animationStartedAt = 0;
const ANIMATION_DURATION = 3000;
const skipButton = document.getElementById('btn-skip');
const parameterSlider = document.getElementById('parameter-slider');
const parameterValue = document.getElementById('parameter-value');
const parameterLabel = document.getElementById('parameter-label');
const fractalDetailControl = document.getElementById('fractal-detail-control');
const fractalDetailSlider = document.getElementById('fractal-detail');
const fractalDetailValue = document.getElementById('fractal-detail-value');
const fractalDetailStatus = document.getElementById('fractal-detail-status');
const fractalDetailNames = ['Muy bajo', 'Bajo', 'Medio', 'Alto', 'Máximo'];
let fractalRefreshTimer = null;
const arcLengthValue = document.getElementById('arc-length');
const colorStyle = document.getElementById('color-style');
const lineColor = document.getElementById('line-color');
const showNormal = document.getElementById('show-normal');
const showTrail = document.getElementById('show-trail');
const showNodes = document.getElementById('show-nodes');
const formulaList = document.getElementById('formula-list');
const formulaCount = document.getElementById('formula-count');
const MAX_CURVES = 64;
const curveEditor = document.querySelector('.curve-editor');
const objectTypeControl = document.getElementById('object-type-control');
const objectTypeSelect = document.getElementById('object-type');
const surfaceEditor = document.getElementById('parametric-surface-editor');
const surfaceOpacityControl = document.getElementById('parametric-surface-opacity');
const surfaceWireframeToggle = document.getElementById('surface-wireframe');
const colorControl = document.getElementById('color-style').parentElement;
const arcLengthControl = document.querySelector('.arc-length');
const motionControl = document.querySelector('.motion-controls');
const trailControl = document.querySelector('.trail-toggle');
const vectorLegend = document.querySelector('.vector-legend');
const parameterControl = document.querySelector('.parameter-control');
const fillButton = document.getElementById('btn-fill');
const surfaceOpacity = document.getElementById('surface-opacity');
const playButton = document.getElementById('btn-play');
const fillControl = document.getElementById('fill-control');
const presetSelect = document.getElementById('preset-select');
const curveRenderer = new CurveRenderer(scene);
let currentPresetId = presetSelect.value;
let curveSegments = [];
let activeCurveIndex = 0;
let sampledCurves = [];
let aggregateBounds = new THREE.Sphere(new THREE.Vector3(), 1);
let surfaceMesh = null;
let surfaceWireMesh = null;
let fractalLine = null;
let fractalData = null;
let parametricSurfaceDefinition = null;
let motionRecords = [];
let totalMotionLength = 0;
let trailVertexOffsets = [];
let isSurfaceEnabled = false;
let hasValidCurve = false;
let isMotionPlaying = false;
let lastMotionFrame = 0;
let objectType = 'curve';

// --- 3. ESTADO DEL MODO (2D / 3D / FRACTAL) ---
let mode = '3d';
const btn2D = document.getElementById('btn-2d');
const btn3D = document.getElementById('btn-3d');
const btnFractal = document.getElementById('btn-fractal');

function setMode(newMode) {
  if (mode === newMode) return;
  let resetParameters = false;

  if (newMode === 'fractal' && !presets[currentPresetId]?.fractalType) {
    currentPresetId = 'treeFractal3d';
    presetSelect.value = currentPresetId;
    applyPresetFields(presets[currentPresetId]);
    resetParameters = true;
  } else if (newMode !== 'fractal' && presets[currentPresetId]?.fractalType) {
    currentPresetId = newMode === '2d' ? 'circle2d' : 'torusKnot3d';
    presetSelect.value = currentPresetId;
    applyPresetFields(presets[currentPresetId]);
    resetParameters = true;
  }

  mode = newMode;
  if (mode === 'fractal') {
    isSurfaceEnabled = false;
    fillButton.setAttribute('aria-pressed', 'false');
    fillButton.textContent = 'Mostrar superficie 3D';
  }
  [btn2D, btn3D, btnFractal].forEach((button) => {
    button.classList.remove('active');
  });
  if (mode === '2d') {
    btn2D.classList.add('active');
  } else if (mode === 'fractal') {
    btnFractal.classList.add('active');
  } else {
    btn3D.classList.add('active');
  }

  if (mode !== '3d') objectType = 'curve';
  objectTypeSelect.value = objectType;
  objectTypeControl.classList.toggle('hidden', mode !== '3d');
  fillControl.classList.toggle('hidden', mode !== '3d');

  updateObjectEditorVisibility();
  updateFormulaEditorMode();
  setSceneMode(mode);
  renderParameterControls(currentPresetId, resetParameters);
  plotCurve(true);
}

btn2D.addEventListener('click', () => setMode('2d'));
btn3D.addEventListener('click', () => setMode('3d'));
btnFractal.addEventListener('click', () => setMode('fractal'));

// --- 4. FUNCIÓN PARA LEER FÓRMULAS Y GRAFICAR ---
const errorMsg = document.getElementById('error-msg');
const parameterControls = document.getElementById('parameter-controls');
let activeParameters = {};
const defaultParameterValues = { a: 3, b: 2, k: 3, d: 1 };

function formatParameterValue(value) {
  return String(Number(value.toFixed(2)));
}

function createCurveSegment(fields, index, connectToPrevious = false) {
  return {
    name: fields.name || `Expresión ${index + 1}`,
    x: fields.x ?? '0',
    y: fields.y ?? '0',
    z: fields.z ?? '0',
    tMin: fields.tMin ?? fields.min ?? '0',
    tMax: fields.tMax ?? fields.max ?? '2 * pi',
    connectToPrevious: index > 0 && connectToPrevious,
    visible: fields.visible !== false
  };
}

function createFormulaInput(card, index, field, labelText, value, placeholder = '') {
  const row = document.createElement('div');
  row.className = field === 'tMin' || field === 'tMax'
    ? 'formula-range-input'
    : 'formula-coordinate';
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'text';
  input.id = `formula-${index}-${field}`;
  input.value = value;
  input.placeholder = placeholder;
  input.dataset.field = field;
  input.setAttribute('aria-label', labelText);
  label.htmlFor = input.id;
  label.textContent = labelText;
  row.append(label, input);
  card.appendChild(row);
  return input;
}

function createFormulaCard(curve, index, isPlaceholder = false) {
  const card = document.createElement('article');
  card.className = `formula-card${isPlaceholder ? ' is-empty' : ''}`;
  card.dataset.expressionIndex = String(index);
  card.tabIndex = isPlaceholder ? -1 : 0;
  card.setAttribute('role', 'group');
  card.classList.toggle('is-active', !isPlaceholder && index === activeCurveIndex);

  const header = document.createElement('div');
  header.className = 'formula-card-header';
  const title = document.createElement('span');
  title.textContent = isPlaceholder ? 'Nueva expresión' : `Expresión ${index + 1}`;
  header.appendChild(title);
  if (!isPlaceholder) {
    const visibilityLabel = document.createElement('label');
    visibilityLabel.className = 'checkbox-label';
    const visibilityInput = document.createElement('input');
    visibilityInput.type = 'checkbox';
    visibilityInput.dataset.field = 'visible';
    visibilityInput.checked = curve.visible !== false;
    visibilityInput.setAttribute('aria-label', `Mostrar expresión ${index + 1}`);
    visibilityLabel.append(visibilityInput, 'Ver');
    header.appendChild(visibilityLabel);

    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.dataset.removeExpression = '';
    removeButton.textContent = 'Quitar';
    removeButton.setAttribute('aria-label', `Quitar expresión ${index + 1}`);
    header.appendChild(removeButton);
  }
  card.appendChild(header);

  const formula = curve || { x: '', y: '', z: '', tMin: '0', tMax: '2 * pi' };
  createFormulaInput(card, index, 'x', 'x(t)', formula.x, '0');
  createFormulaInput(card, index, 'y', 'y(t)', formula.y, '0');
  const zInput = createFormulaInput(card, index, 'z', 'z(t)', formula.z, '0');
  zInput.closest('.formula-coordinate').classList.add('formula-coordinate-z');

  const range = document.createElement('div');
  range.className = 'formula-range';
  const rangeLabel = document.createElement('label');
  rangeLabel.textContent = 't ∈ [';
  range.appendChild(rangeLabel);
  const minInput = createFormulaInput(
    range,
    index,
    'tMin',
    'mín.',
    formula.tMin,
    '0'
  );
  minInput.setAttribute('aria-label', 'Límite mínimo de t');
  const separator = document.createElement('span');
  separator.textContent = ',';
  range.appendChild(separator);
  const maxInput = createFormulaInput(
    range,
    index,
    'tMax',
    'máx.',
    formula.tMax,
    '2 * pi'
  );
  maxInput.setAttribute('aria-label', 'Límite máximo de t');
  const closeBracket = document.createElement('span');
  closeBracket.textContent = ']';
  range.appendChild(closeBracket);
  card.appendChild(range);

  if (!isPlaceholder && index > 0) {
    const connectLabel = document.createElement('label');
    connectLabel.className = 'checkbox-label';
    const connectInput = document.createElement('input');
    connectInput.type = 'checkbox';
    connectInput.dataset.field = 'connectToPrevious';
    connectInput.checked = curve.connectToPrevious;
    connectLabel.append(connectInput, 'Unir con la expresión anterior');
    card.appendChild(connectLabel);
  }
  return card;
}

function renderFormulaEditor() {
  formulaList.replaceChildren();
  curveSegments.forEach((curve, index) => {
    formulaList.appendChild(createFormulaCard(curve, index));
  });
  if (curveSegments.length < MAX_CURVES) {
    formulaList.appendChild(createFormulaCard(null, curveSegments.length, true));
  }
  updateFormulaCount();
  updateFormulaEditorMode();
}

function updateFormulaCardState(card, index, isEmpty) {
  card.classList.toggle('is-empty', isEmpty);
  card.classList.toggle('is-active', !isEmpty && index === activeCurveIndex);
  card.dataset.expressionIndex = String(index);
  card.tabIndex = isEmpty ? -1 : 0;
  const title = card.querySelector('.formula-card-header span');
  title.textContent = isEmpty ? 'Nueva expresión' : `Expresión ${index + 1}`;

  let removeButton = card.querySelector('[data-remove-expression]');
  let visibilityInput = card.querySelector('[data-field="visible"]');
  if (!isEmpty && !visibilityInput) {
    const visibilityLabel = document.createElement('label');
    visibilityLabel.className = 'checkbox-label';
    visibilityInput = document.createElement('input');
    visibilityInput.type = 'checkbox';
    visibilityInput.dataset.field = 'visible';
    visibilityInput.checked = true;
    visibilityLabel.append(visibilityInput, 'Ver');
    card.querySelector('.formula-card-header').appendChild(visibilityLabel);
  }
  if (visibilityInput && !isEmpty) {
    visibilityInput.setAttribute('aria-label', `Mostrar expresión ${index + 1}`);
  }
  if (isEmpty && visibilityInput) visibilityInput.closest('label').remove();

  if (!isEmpty && !removeButton) {
    removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.dataset.removeExpression = '';
    removeButton.textContent = 'Quitar';
    card.querySelector('.formula-card-header').appendChild(removeButton);
  }
  if (isEmpty && removeButton) removeButton.remove();
  if (removeButton && !isEmpty) {
    removeButton.setAttribute('aria-label', `Quitar expresión ${index + 1}`);
  }

  let connectInput = card.querySelector('[data-field="connectToPrevious"]');
  if (!isEmpty && index > 0 && !connectInput) {
    const connectLabel = document.createElement('label');
    connectLabel.className = 'checkbox-label';
    connectInput = document.createElement('input');
    connectInput.type = 'checkbox';
    connectInput.dataset.field = 'connectToPrevious';
    connectLabel.append(connectInput, 'Unir con la expresión anterior');
    card.appendChild(connectLabel);
  }
  if ((isEmpty || index === 0) && connectInput) {
    connectInput.closest('label').remove();
  }
}

function updateFormulaCount() {
  const count = curveSegments.length;
  formulaCount.textContent = count === 1 ? '1 expresión' : `${count} expresiones`;
}

function updateFormulaEditorMode() {
  formulaList.querySelectorAll('.formula-coordinate-z').forEach((row) => {
    row.classList.toggle('hidden', mode === '2d');
  });
}

const defaultSurfaceDefinition = {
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

function readParametricSurfaceDefinition() {
  return {
    x: document.getElementById('surface-x').value,
    y: document.getElementById('surface-y').value,
    z: document.getElementById('surface-z').value,
    uMin: document.getElementById('surface-u-min').value,
    uMax: document.getElementById('surface-u-max').value,
    vMin: document.getElementById('surface-v-min').value,
    vMax: document.getElementById('surface-v-max').value,
    uSegments: Number(document.getElementById('surface-u-segments').value),
    vSegments: Number(document.getElementById('surface-v-segments').value)
  };
}

function writeParametricSurfaceDefinition(definition) {
  parametricSurfaceDefinition = { ...defaultSurfaceDefinition, ...definition };
  document.getElementById('surface-x').value = parametricSurfaceDefinition.x;
  document.getElementById('surface-y').value = parametricSurfaceDefinition.y;
  document.getElementById('surface-z').value = parametricSurfaceDefinition.z;
  document.getElementById('surface-u-min').value = parametricSurfaceDefinition.uMin;
  document.getElementById('surface-u-max').value = parametricSurfaceDefinition.uMax;
  document.getElementById('surface-v-min').value = parametricSurfaceDefinition.vMin;
  document.getElementById('surface-v-max').value = parametricSurfaceDefinition.vMax;
  document.getElementById('surface-u-segments').value = String(parametricSurfaceDefinition.uSegments);
  document.getElementById('surface-v-segments').value = String(parametricSurfaceDefinition.vSegments);
}

function updateObjectEditorVisibility() {
  const isParametricSurface = objectType === 'surface' && mode === '3d';
  const isFractal = mode === 'fractal';
  const isCurveObject = !isParametricSurface && !isFractal;
  objectTypeControl.classList.toggle('hidden', mode !== '3d');
  curveEditor.classList.toggle('hidden', !isCurveObject);
  surfaceEditor.classList.toggle('hidden', !isParametricSurface);
  colorControl.classList.toggle('hidden', isParametricSurface);
  arcLengthControl.classList.toggle('hidden', !isCurveObject);
  parameterControl.classList.toggle('hidden', !isCurveObject);
  motionControl.classList.toggle('hidden', !isCurveObject);
  trailControl.classList.toggle('hidden', !isCurveObject);
  vectorLegend.classList.toggle('hidden', !isCurveObject);
  fillControl.classList.toggle('hidden', mode !== '3d' || isParametricSurface);
  fractalDetailControl.classList.toggle('hidden', !isFractal);
  colorStyle.querySelector('option[value="parameter"]').textContent = isFractal
    ? 'Degradado de color'
    : 'Degradado por parámetro';
  colorStyle.querySelector('option[value="speed"]').textContent = isFractal
    ? 'Degradado por profundidad'
    : 'Degradado por velocidad';
  document.getElementById('btn-plot').textContent = isParametricSurface
    ? 'Graficar Superficie'
    : isFractal ? 'Graficar fractal' : 'Graficar Curva';
}

function setObjectType(type) {
  if (type === 'surface' && mode !== '3d') return;
  objectType = type;
  objectTypeSelect.value = type;
  if (type === 'surface' && !parametricSurfaceDefinition) {
    const preset = presets[presetSelect.value];
    writeParametricSurfaceDefinition(
      preset?.parametricSurface || defaultSurfaceDefinition
    );
  }
  updateObjectEditorVisibility();
  renderParameterControls(presetSelect.value);
  plotCurve(false);
}

function readFormulaCard(card, index) {
  const read = (field) => card.querySelector(`[data-field="${field}"]`)?.value.trim() || '';
  const x = read('x');
  const y = read('y');
  const z = read('z');
  if (!x && !y && !z) return null;
  return createCurveSegment({
    name: `Expresión ${index + 1}`,
    x: x || '0',
    y: y || '0',
    z: z || '0',
    tMin: read('tMin') || '0',
    tMax: read('tMax') || '2 * pi',
    visible: card.querySelector('[data-field="visible"]')?.checked !== false
  }, index, Boolean(card.querySelector('[data-field="connectToPrevious"]')?.checked));
}

function syncFormulaEditor() {
  const cards = [...formulaList.querySelectorAll('.formula-card')];
  const formulas = [];
  cards.forEach((card) => {
    const hasFormula = readFormulaCard(card, 0) !== null;
    updateFormulaCardState(card, formulas.length, !hasFormula);
    if (hasFormula) formulas.push(readFormulaCard(card, formulas.length));
  });
  curveSegments = formulas.slice(0, MAX_CURVES);
  activeCurveIndex = Math.min(activeCurveIndex, Math.max(curveSegments.length - 1, 0));
  cards.forEach((card, index) => {
    const expressionIndex = cards.slice(0, index + 1)
      .filter((entry) => readFormulaCard(entry, 0) !== null).length - 1;
    card.classList.toggle('is-active', expressionIndex === activeCurveIndex);
  });

  const lastCard = cards[cards.length - 1];
  if (curveSegments.length < MAX_CURVES
    && (!lastCard || readFormulaCard(lastCard, cards.length - 1))) {
    formulaList.appendChild(createFormulaCard(null, cards.length, true));
  }
  if (currentPresetId === 'aiCustom' && presets.aiCustom) {
    presets.aiCustom.curves = curveSegments.map(({ name, ...curve }) => ({ ...curve }));
  }
  updateFormulaCount();
}

function renderParameterControls(presetId, reset = false) {
  const previousParameters = reset ? {} : activeParameters;
  activeParameters = {};
  parameterControls.replaceChildren();

  const preset = presets[presetId];
  const isFractalPreset = Boolean(preset?.fractalType);
  const controlSettings = isFractalPreset
    ? preset.parameterControls
    : parameterSettings;
  const curveExpressions = curveSegments
    .map((curve) => `${curve.x} ${curve.y} ${curve.z}`)
    .join(' ');
  const surfaceExpressions = objectType === 'surface' && parametricSurfaceDefinition
    ? `${parametricSurfaceDefinition.x} ${parametricSurfaceDefinition.y} ${parametricSurfaceDefinition.z}`
    : '';
  const expressions = `${curveExpressions} ${surfaceExpressions}`;
  const parameterNames = Object.keys(controlSettings)
    .filter((name) => isFractalPreset || new RegExp(`\\b${name}\\b`).test(expressions));
  const parameters = parameterNames.map((name) => {
    const settings = controlSettings[name];
    const initialValue = Number.isFinite(previousParameters[name])
      ? previousParameters[name]
      : Number.isFinite(preset[name]) ? preset[name] : defaultParameterValues[name];
    return [
      name,
      {
        ...settings,
        value: Math.min(settings.max, Math.max(settings.min, initialValue))
      }
    ];
  });

  parameters.forEach(([name, parameter], index) => {
    activeParameters[name] = parameter.value;
    const row = document.createElement('div');
    row.className = 'parameter-row';

    const label = document.createElement('label');
    const inputId = `curve-parameter-${index}`;
    label.htmlFor = inputId;
    label.append(`${parameter.label}: `);

    const output = document.createElement('output');
    output.textContent = formatParameterValue(parameter.value);
    label.appendChild(output);

    const input = document.createElement('input');
    input.type = 'range';
    input.id = inputId;
    input.min = String(parameter.min);
    input.max = String(parameter.max);
    input.step = String(parameter.step);
    input.value = String(parameter.value);
    input.addEventListener('input', () => {
      activeParameters[name] = Number(input.value);
      output.textContent = formatParameterValue(Number(input.value));
      if (mode === 'fractal') {
        scheduleFractalRefresh(100);
      } else {
        plotCurve(false, false);
      }
    });

    row.append(label, input);
    parameterControls.appendChild(row);
  });
}

function applyPresetFields(preset) {
  if (preset.fractalType) {
    curveSegments = [];
  } else if (Array.isArray(preset.curves)) {
    curveSegments = preset.curves.map((curve, index) => (
      createCurveSegment(curve, index, curve.connectToPrevious)
    ));
  } else {
    curveSegments = [createCurveSegment(preset, 0)];
  }
  activeCurveIndex = 0;
  fractalDetailSlider.value = String(preset.detail || 3);
  fractalDetailValue.textContent = fractalDetailNames[Number(fractalDetailSlider.value) - 1];
  writeParametricSurfaceDefinition(preset.parametricSurface || defaultSurfaceDefinition);
  renderFormulaEditor();
}

const aiMode = document.getElementById('ai-mode');
const aiDescription = document.getElementById('ai-description');
const aiDimension = document.getElementById('ai-dimension');
const aiGenerateButton = document.getElementById('btn-ai-generate');
const aiStatus = document.getElementById('ai-status');
const aiFormulas = document.getElementById('ai-formulas');
document.getElementById('btn-ai-mode').addEventListener('click', (event) => {
  const isOpening = aiMode.classList.contains('hidden');
  aiMode.classList.toggle('hidden', !isOpening);
  event.currentTarget.textContent = isOpening ? 'Cerrar modo IA' : 'Crear una figura con IA';
  event.currentTarget.setAttribute('aria-expanded', String(isOpening));
});
aiGenerateButton.addEventListener('click', generateAICurve);

async function generateAICurve() {
  const description = aiDescription.value.trim();
  if (!description) {
    aiStatus.textContent = 'Escribe una descripción de la figura.';
    aiStatus.classList.add('error');
    return;
  }

  aiGenerateButton.disabled = true;
  aiStatus.classList.remove('error');
  aiStatus.textContent = 'Generando la figura paramétrica...';
  aiFormulas.classList.add('hidden');

  try {
    const result = await requestAICurves(description, aiDimension.value);
    const formula = validateAIResult(math, result, aiDimension.value);
    curveSegments = formula.curves.map((curve, index) => ({
      ...curve,
      name: `Expresión ${index + 1}`,
      visible: true
    }));
    activeCurveIndex = 0;
    const customPreset = {
      mode: formula.dimension,
      surface: ['none', 'parametric'].includes(formula.surface) ? undefined : formula.surface,
      parametricSurface: formula.surfaceDefinition || undefined,
      axis: formula.axis,
      surfaceRadius: formula.surface === 'sphere' ? 3.5 : undefined,
      surfaceDepth: formula.surface === 'sphere' ? 1 : undefined,
      x: curveSegments[0].x,
      y: curveSegments[0].y,
      z: curveSegments[0].z,
      min: curveSegments[0].tMin,
      max: curveSegments[0].tMax,
      curves: formula.curves,
      ...formula.parameters
    };
    presets.aiCustom = customPreset;
    currentPresetId = 'aiCustom';
    objectType = formula.surface === 'parametric' ? 'surface' : 'curve';
    objectTypeSelect.value = objectType;
    writeParametricSurfaceDefinition(
      formula.surfaceDefinition || defaultSurfaceDefinition
    );
    updateObjectEditorVisibility();

    let customOption = presetSelect.querySelector('option[value="aiCustom"]');
    if (!customOption) {
      customOption = document.createElement('option');
      customOption.value = 'aiCustom';
      presetSelect.appendChild(customOption);
    }
    customOption.textContent = `IA: ${result.name.slice(0, 60)}`;
    presetSelect.value = 'aiCustom';

    renderFormulaEditor();
    renderParameterControls('aiCustom', true);

    if (['sphere', 'box', 'cylinder', 'cone', 'torus'].includes(formula.surface)) {
      enableSolidSurface();
    }

    if (mode !== customPreset.mode) {
      setMode(customPreset.mode);
    } else {
      plotCurve(true);
    }
    centerView();

    aiStatus.textContent = result.description;
    aiFormulas.textContent = objectType === 'surface'
      ? `Superficie: x(u,v) = ${parametricSurfaceDefinition.x}; `
        + `y(u,v) = ${parametricSurfaceDefinition.y}; z(u,v) = ${parametricSurfaceDefinition.z}`
      : curveSegments.map((curve, index) => (
        `Expresión ${index + 1}: x(t) = ${curve.x}; y(t) = ${curve.y}; z(t) = ${curve.z}; `
        + `t ∈ [${curve.tMin}, ${curve.tMax}]`
      )).join('\n');
    aiFormulas.classList.remove('hidden');
  } catch (error) {
    aiStatus.textContent = error instanceof TypeError
      ? 'No se pudo contactar el backend local. Ejecuta python server.py y abre http://127.0.0.1:8000.'
      : error.message;
    aiStatus.classList.add('error');
  } finally {
    aiGenerateButton.disabled = false;
  }
}

function removeSurface() {
  if (surfaceWireMesh) {
    scene.remove(surfaceWireMesh);
    surfaceWireMesh.geometry.dispose();
    surfaceWireMesh.material.dispose();
    surfaceWireMesh = null;
  }
  if (surfaceMesh) {
    scene.remove(surfaceMesh);
    surfaceMesh.geometry.dispose();
    surfaceMesh.material.dispose();
    surfaceMesh = null;
  }
  if (surfaceEdges) {
    scene.remove(surfaceEdges);
    surfaceEdges.geometry.dispose();
    surfaceEdges.material.dispose();
    surfaceEdges = null;
  }
}

function removeFractal() {
  if (!fractalLine) {
    fractalData = null;
    return;
  }
  scene.remove(fractalLine);
  fractalLine.geometry.dispose();
  fractalLine.material.dispose();
  fractalLine = null;
  fractalData = null;
}

let surfaceEdges = null;

// Delegates curve overlays to the dedicated renderer module.
function renderCurveOverlays(progress = 1) {
  curveRenderer.render(
    curveSegments,
    sampledCurves,
    activeCurveIndex,
    showNodes.checked,
    colorStyle.value,
    lineColor.value,
    progress
  );
}

// Includes every visible curve and the active surface in the camera-fit bounds.
function updateAggregateBounds() {
  const bounds = new THREE.Box3();
  sampledCurves.forEach((sample, curveIndex) => {
    if (curveSegments[curveIndex].visible === false) return;
    for (let offset = 0; offset < sample.positions.length; offset += 3) {
      bounds.expandByPoint(new THREE.Vector3(
        sample.positions[offset],
        sample.positions[offset + 1],
        sample.positions[offset + 2]
      ));
    }
  });
  if (surfaceMesh) {
    surfaceMesh.geometry.computeBoundingBox();
    bounds.union(surfaceMesh.geometry.boundingBox);
  }
  if (bounds.isEmpty()) bounds.setFromCenterAndSize(
    new THREE.Vector3(),
    new THREE.Vector3(2, 2, 2)
  );
  bounds.getBoundingSphere(aggregateBounds);
}

function createSurfaceGeometry(surfacePoint, uSegments, vSegments, reverseWinding = false) {
  const positions = new Float32Array((uSegments + 1) * (vSegments + 1) * 3);
  const indices = [];
  let vertex = 0;

  for (let i = 0; i <= uSegments; i++) {
    for (let j = 0; j <= vSegments; j++) {
      const point = surfacePoint(i / uSegments, j / vSegments);
      positions[vertex++] = point.x;
      positions[vertex++] = point.y;
      positions[vertex++] = point.z;
    }
  }

  for (let i = 0; i < uSegments; i++) {
    for (let j = 0; j < vSegments; j++) {
      const a = i * (vSegments + 1) + j;
      const b = (i + 1) * (vSegments + 1) + j;
      const c = a + 1;
      const d = b + 1;
      if (reverseWinding) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function createParametricSurfaceGeometry(sample) {
  const surfaceGeometry = new THREE.BufferGeometry();
  surfaceGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(sample.positions, 3)
  );
  surfaceGeometry.setIndex(sample.indices);
  surfaceGeometry.computeVertexNormals();
  surfaceGeometry.computeBoundingBox();
  surfaceGeometry.computeBoundingSphere();
  return surfaceGeometry;
}

function createSurfaceWireGeometry(sample) {
  const positions = [];
  const { uSegments, vSegments } = sample;
  const pointOffset = (u, v) => (u * (vSegments + 1) + v) * 3;
  const addPair = (first, second) => {
    positions.push(...first, ...second);
  };

  for (let u = 0; u <= uSegments; u += 1) {
    for (let v = 0; v < vSegments; v += 1) {
      const firstOffset = pointOffset(u, v);
      const secondOffset = pointOffset(u, v + 1);
      addPair(
        sample.positions.slice(firstOffset, firstOffset + 3),
        sample.positions.slice(secondOffset, secondOffset + 3)
      );
    }
  }
  for (let v = 0; v <= vSegments; v += 1) {
    for (let u = 0; u < uSegments; u += 1) {
      const firstOffset = pointOffset(u, v);
      const secondOffset = pointOffset(u + 1, v);
      addPair(
        sample.positions.slice(firstOffset, firstOffset + 3),
        sample.positions.slice(secondOffset, secondOffset + 3)
      );
    }
  }

  const wireGeometry = new THREE.BufferGeometry();
  wireGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  wireGeometry.computeBoundingSphere();
  return wireGeometry;
}

function createSurfaceForPreset(presetId) {
  const surfaceType = presets[presetId].surface;
  if (surfaceType === 'sphere') {
    const preset = presets[presetId];
    const radius = activeParameters.a ?? preset.surfaceRadius ?? 3.5;
    const depth = activeParameters.d ?? preset.surfaceDepth ?? 1;
    const sphere = new THREE.SphereGeometry(radius, 96, 64);
    sphere.scale(1, 1, depth);
    return sphere;
  }

  if (surfaceType === 'box') {
    return new THREE.BoxGeometry(
      2 * (activeParameters.a ?? 2.5),
      2 * (activeParameters.b ?? 2.5),
      2 * (activeParameters.d ?? 2.5)
    );
  }

  if (surfaceType === 'cylinder' || surfaceType === 'cone') {
    const radius = activeParameters.a ?? 2.5;
    const height = 2 * (activeParameters.b ?? 2.5);
    const solid = surfaceType === 'cylinder'
      ? new THREE.CylinderGeometry(radius, radius, height, 64)
      : new THREE.ConeGeometry(radius, height, 64);
    const axis = presets[presetId].axis ?? 'z';
    if (axis === 'x') solid.rotateZ(-Math.PI / 2);
    if (axis === 'z') solid.rotateX(Math.PI / 2);
    return solid;
  }

  if (surfaceType === 'torus') {
    const majorRadius = activeParameters.a;
    const minorRadius = 1;
    const depth = activeParameters.d;
    const torus = createSurfaceGeometry((u, v) => {
      const around = u * Math.PI * 2;
      const tube = v * Math.PI * 2;
      const ringRadius = majorRadius + minorRadius * Math.cos(tube);
      return new THREE.Vector3(
        ringRadius * Math.cos(around),
        ringRadius * Math.sin(around),
        depth * minorRadius * Math.sin(tube)
      );
    }, 120, 48);
    const axis = presets[presetId].axis ?? 'z';
    if (axis === 'x') torus.rotateY(Math.PI / 2);
    if (axis === 'y') torus.rotateX(-Math.PI / 2);
    return torus;
  }

  const center = geometry.boundingSphere.center.clone();
  const uSegments = 500;
  return createSurfaceGeometry((u, v) => {
    const sample = u * (NUM_POINTS - 1);
    const lower = Math.floor(sample);
    const upper = Math.min(lower + 1, NUM_POINTS - 1);
    const boundary = getCurvePoint(lower).lerp(getCurvePoint(upper), sample - lower);
    return center.clone().lerp(boundary, v);
  }, uSegments, 1, true);
}

function plotParametricSurface() {
  errorMsg.textContent = '';
  stopAnimation();
  setMotionPlayback(false);
  hasValidCurve = false;
  removeFractal();
  sampledCurves = [];
  motionRecords = [];
  totalMotionLength = 0;
  curveRenderer.clear();
  pointMarker.visible = false;
  tangentArrow.visible = false;
  normalArrow.visible = false;
  trailLine.visible = false;
  removeSurface();

  try {
    parametricSurfaceDefinition = readParametricSurfaceDefinition();
    const sampledSurface = sampleParametricSurface(
      math,
      parametricSurfaceDefinition,
      activeParameters
    );
    const surfaceGeometry = createParametricSurfaceGeometry(sampledSurface);
    const opacity = Number(surfaceOpacityControl.value);
    surfaceMesh = new THREE.Mesh(
      surfaceGeometry,
      new THREE.MeshPhongMaterial({
        color: lineColor.value,
        transparent: opacity < 1,
        opacity,
        side: THREE.DoubleSide,
        shininess: 55,
        depthWrite: opacity === 1
      })
    );
    surfaceMesh.renderOrder = 1;
    scene.add(surfaceMesh);

    if (surfaceWireframeToggle.checked) {
      surfaceWireMesh = new THREE.LineSegments(
        createSurfaceWireGeometry(sampledSurface),
        new THREE.LineBasicMaterial({
          color: new THREE.Color(lineColor.value).multiplyScalar(0.45),
          depthTest: false
        })
      );
      surfaceWireMesh.renderOrder = 2;
      scene.add(surfaceWireMesh);
    }

    hasValidCurve = true;
    updateAggregateBounds();
  } catch (error) {
    removeSurface();
    errorMsg.textContent = `Error en la superficie: ${error.message}`;
  }
}

function refreshSurface() {
  removeSurface();
  if (objectType !== 'curve' || !hasValidCurve || mode !== '3d' || !isSurfaceEnabled) return;

  const presetId = presetSelect.value;
  if (!presets[presetId].surface) return;

  const surfaceGeometry = createSurfaceForPreset(presetId);
  const opacity = Number(surfaceOpacity.value);
  const surfaceMaterial = new THREE.MeshPhongMaterial({
    color: lineColor.value,
    transparent: opacity < 1,
    opacity,
    side: THREE.DoubleSide,
    shininess: 55,
    depthWrite: opacity === 1
  });
  surfaceMesh = new THREE.Mesh(surfaceGeometry, surfaceMaterial);
  surfaceMesh.renderOrder = 1;
  surfaceMesh.visible = false;
  scene.add(surfaceMesh);
  if (presets[presetId].surface === 'box') {
    const edgeColor = new THREE.Color(lineColor.value).multiplyScalar(0.45);
    surfaceEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(surfaceGeometry),
      new THREE.LineBasicMaterial({ color: edgeColor })
    );
    surfaceEdges.renderOrder = 2;
    surfaceEdges.visible = false;
    scene.add(surfaceEdges);
  }
}

function enableSolidSurface() {
  isSurfaceEnabled = true;
  fillButton.setAttribute('aria-pressed', 'true');
  fillButton.textContent = 'Ocultar superficie 3D';
  surfaceOpacity.value = '1';
}

function updateCurveRepresentation() {
  curveSegments.forEach((curve, index) => {
    curveRenderer.setVisible(index, curve.visible !== false);
  });
  if (surfaceMesh) {
    surfaceMesh.visible = objectType === 'curve'
      && hasValidCurve && mode === '3d' && isSurfaceEnabled;
  }
  if (surfaceEdges) {
    surfaceEdges.visible = Boolean(surfaceMesh && surfaceMesh.visible);
  }
  if (surfaceWireMesh) surfaceWireMesh.visible = objectType === 'surface';
}

function updateCurveColors() {
  if (mode === 'fractal') {
    updateFractalColors();
    return;
  }
  if (sampledCurves.length === curveRenderer.lines.length) {
    curveRenderer.updateColors(sampledCurves, colorStyle.value, lineColor.value);
  }
}

function updateFractalColors() {
  if (!fractalLine || !fractalData) return;
  const colors = fractalLine.geometry.attributes.color;
  const vertexCount = colors.count;
  const color = new THREE.Color();

  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    if (colorStyle.value === 'solid') {
      color.set(lineColor.value);
    } else if (colorStyle.value === 'speed') {
      const depth = fractalData.depths[vertex];
      color.setHSL(0.66 * (1 - depth), 0.84, 0.5);
    } else {
      const gradient = vertexCount > 1 ? vertex / (vertexCount - 1) : 0;
      color.setHSL((0.78 - gradient * 0.72 + 1) % 1, 0.86, 0.5);
    }
    colors.setXYZ(vertex, color.r, color.g, color.b);
  }
  colors.needsUpdate = true;
}

function plotFractal() {
  errorMsg.textContent = '';
  stopAnimation();
  setMotionPlayback(false);
  hasValidCurve = false;
  removeSurface();
  removeFractal();
  curveRenderer.clear();
  sampledCurves = [];
  motionRecords = [];
  totalMotionLength = 0;
  pointMarker.visible = false;
  tangentArrow.visible = false;
  normalArrow.visible = false;
  trailLine.visible = false;
  trailGeometry.setDrawRange(0, 0);
  arcLengthValue.textContent = '—';
  fractalDetailStatus.textContent = '';

  try {
    const preset = presets[currentPresetId];
    if (!preset?.fractalType) {
      throw new Error('Selecciona un preset de fractal 3D.');
    }
    fractalData = generateFractal(
      preset.fractalType,
      activeParameters,
      {
        camera,
        width: Math.max(renderer.domElement.clientWidth, 1),
        height: Math.max(renderer.domElement.clientHeight, 1),
        detail: Number(fractalDetailSlider.value)
      }
    );
    const fractalGeometry = new THREE.BufferGeometry();
    fractalGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(fractalData.positions, 3)
    );
    fractalGeometry.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(fractalData.positions.length), 3)
    );
    fractalGeometry.computeBoundingSphere();

    fractalLine = new THREE.LineSegments(
      fractalGeometry,
      new THREE.LineBasicMaterial({
        vertexColors: true
      })
    );
    fractalLine.renderOrder = 3;
    scene.add(fractalLine);
    updateFractalColors();
    aggregateBounds.copy(fractalGeometry.boundingSphere);
    fractalDetailStatus.textContent = `${fractalData.segmentCount.toLocaleString()} segmentos`
      + (fractalData.truncated ? ' · límite de rendimiento alcanzado' : '');
    hasValidCurve = true;
  } catch (error) {
    removeFractal();
    aggregateBounds.set(new THREE.Vector3(), 1);
    fractalDetailStatus.textContent = '';
    errorMsg.textContent = `Error en fractal: ${error.message}`;
  }
}

function scheduleFractalRefresh(delay = 180) {
  if (fractalRefreshTimer !== null) clearTimeout(fractalRefreshTimer);
  fractalRefreshTimer = setTimeout(() => {
    fractalRefreshTimer = null;
    if (mode === 'fractal') plotFractal();
  }, delay);
}

function getCurvePoint(index) {
  const positionAttribute = geometry.attributes.position;
  return new THREE.Vector3(
    positionAttribute.getX(index),
    positionAttribute.getY(index),
    positionAttribute.getZ(index)
  );
}

function getSamplePoint(sample, index) {
  const offset = index * 3;
  return new THREE.Vector3(
    sample.positions[offset],
    sample.positions[offset + 1],
    sample.positions[offset + 2]
  );
}

function buildMotionPath() {
  motionRecords = [];
  totalMotionLength = 0;
  const trailPositions = [];

  sampledCurves.forEach((sample, curveIndex) => {
    if (curveSegments[curveIndex].visible === false) return;

    const trailStartVertex = trailPositions.length / 3;
    for (let point = 0; point < NUM_POINTS - 1; point += 1) {
      const firstOffset = point * 3;
      const secondOffset = firstOffset + 3;
      trailPositions.push(
        sample.positions[firstOffset],
        sample.positions[firstOffset + 1],
        sample.positions[firstOffset + 2],
        sample.positions[secondOffset],
        sample.positions[secondOffset + 1],
        sample.positions[secondOffset + 2]
      );
    }
    motionRecords.push({
      type: 'curve',
      curveIndex,
      sample,
      length: sample.arcLength,
      startDistance: totalMotionLength,
      trailStartVertex,
      trailEndVertex: trailPositions.length / 3
    });
    totalMotionLength += sample.arcLength;

    const nextIndex = curveIndex + 1;
    if (nextIndex >= curveSegments.length
      || curveSegments[nextIndex].visible === false
      || !curveSegments[nextIndex].connectToPrevious) return;

    const nextSample = sampledCurves[nextIndex];
    const start = sample.end;
    const end = nextSample.start;
    const length = Math.hypot(
      end[0] - start[0],
      end[1] - start[1],
      end[2] - start[2]
    );
    const connectorTrailStart = trailPositions.length / 3;
    trailPositions.push(...start, ...end);
    motionRecords.push({
      type: 'connector',
      curveIndex: nextIndex,
      start,
      end,
      length,
      startDistance: totalMotionLength,
      trailStartVertex: connectorTrailStart,
      trailEndVertex: trailPositions.length / 3
    });
    totalMotionLength += length;
  });

  trailGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(trailPositions, 3)
  );
  trailGeometry.setDrawRange(0, 0);
  if (trailPositions.length > 0) trailGeometry.computeBoundingSphere();
}

function sampleAtDistance(sample, distance) {
  const lengths = sample.cumulativeLengths;
  let low = 0;
  let high = lengths.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (lengths[middle] < distance) low = middle + 1;
    else high = middle;
  }

  const upperIndex = Math.max(1, low);
  const lowerIndex = upperIndex - 1;
  const segmentLength = lengths[upperIndex] - lengths[lowerIndex];
  const fraction = segmentLength > 0
    ? THREE.MathUtils.clamp((distance - lengths[lowerIndex]) / segmentLength, 0, 1)
    : 0;
  return {
    lowerIndex,
    upperIndex,
    fraction,
    parameterProgress: (lowerIndex + fraction) / (lengths.length - 1),
    point: getSamplePoint(sample, lowerIndex).lerp(
      getSamplePoint(sample, upperIndex),
      fraction
    )
  };
}

function updateActiveFormulaCard() {
  formulaList.querySelectorAll('.formula-card').forEach((card) => {
    card.classList.toggle(
      'is-active',
      !card.classList.contains('is-empty')
        && Number(card.dataset.expressionIndex) === activeCurveIndex
    );
  });
}

function selectCurve(index) {
  const startRecord = motionRecords.find((record) => (
    record.type === 'curve' && record.curveIndex === index
  ));
  if (!startRecord || totalMotionLength <= 0) return;
  activeCurveIndex = index;
  parameterSlider.value = String(Math.round(
    startRecord.startDistance / totalMotionLength * Number(parameterSlider.max)
  ));
  curveRenderer.setActiveIndex(index);
  updateActiveFormulaCard();
  updateMotionIndicators();
}

function updateMotionIndicators() {
  if (!hasValidCurve || objectType !== 'curve' || motionRecords.length === 0) {
    pointMarker.visible = false;
    tangentArrow.visible = false;
    normalArrow.visible = false;
    trailLine.visible = false;
    return;
  }

  const progress = Number(parameterSlider.value) / Number(parameterSlider.max);
  const targetDistance = progress * totalMotionLength;
  let record = motionRecords[motionRecords.length - 1];
  for (const candidate of motionRecords) {
    if (targetDistance < candidate.startDistance + candidate.length) {
      record = candidate;
      break;
    }
  }
  const localDistance = THREE.MathUtils.clamp(
    targetDistance - record.startDistance,
    0,
    record.length
  );
  let point;
  let tangent = new THREE.Vector3();
  let normal = new THREE.Vector3();
  let t;
  let localProgress;

  if (record.type === 'curve') {
    const sample = record.sample;
    const sampledPoint = sampleAtDistance(sample, localDistance);
    const { lowerIndex, upperIndex, fraction, parameterProgress } = sampledPoint;
    point = sampledPoint.point;
    const previous = getSamplePoint(sample, Math.max(lowerIndex - 1, 0));
    const next = getSamplePoint(sample, Math.min(upperIndex + 1, NUM_POINTS - 1));
    tangent.subVectors(next, previous);
    normal.addVectors(previous, next).addScaledVector(point, -2);
    if (tangent.lengthSq() > 1e-12) {
      normal.addScaledVector(tangent, -normal.dot(tangent) / tangent.lengthSq());
    }
    localProgress = parameterProgress;
    t = sample.tMin + localProgress * (sample.tMax - sample.tMin);

    const source = curveSegments[record.curveIndex];
    if (source !== curveSegments[activeCurveIndex]) {
      activeCurveIndex = record.curveIndex;
      curveRenderer.setActiveIndex(activeCurveIndex);
      updateActiveFormulaCard();
    }
    positions.set(sample.positions);
    geometry.attributes.position.needsUpdate = true;
    geometry.computeBoundingSphere();

    const completedSegments = lowerIndex + (fraction > 0 ? 1 : 0);
    trailGeometry.setDrawRange(
      0,
      Math.min(record.trailStartVertex + completedSegments * 2, record.trailEndVertex)
    );
  } else {
    const fraction = record.length > 0 ? localDistance / record.length : 0;
    point = new THREE.Vector3(...record.start).lerp(
      new THREE.Vector3(...record.end),
      fraction
    );
    tangent.subVectors(
      new THREE.Vector3(...record.end),
      new THREE.Vector3(...record.start)
    );
    const nextCurve = curveSegments[record.curveIndex];
    t = sampledCurves[record.curveIndex].tMin;
    localProgress = 0;
    trailGeometry.setDrawRange(
      0,
      fraction > 0 ? record.trailEndVertex : record.trailStartVertex
    );
    if (nextCurve && record.curveIndex !== activeCurveIndex) {
      activeCurveIndex = record.curveIndex;
      curveRenderer.setActiveIndex(activeCurveIndex);
      updateActiveFormulaCard();
    }
  }

  const hasTangent = tangent.lengthSq() > 1e-12;
  const arrowLength = Math.max(0.8, (geometry.boundingSphere?.radius || 1) * 0.22);
  const activeSample = sampledCurves[record.curveIndex];

  pointMarker.position.copy(point);
  pointMarker.visible = true;
  parameterLabel.firstChild.textContent = (
    `Punto móvil · t ∈ [${activeSample.tMin.toFixed(3)}, ${activeSample.tMax.toFixed(3)}] · t = `
  );
  parameterValue.textContent = t.toFixed(3);
  trailLine.visible = showTrail.checked && trailGeometry.drawRange.count > 0;

  tangentArrow.visible = hasTangent;
  if (hasTangent) {
    tangent.normalize();
    tangentArrow.position.copy(point);
    tangentArrow.setDirection(tangent);
    tangentArrow.setLength(arrowLength, arrowLength * 0.24, arrowLength * 0.14);
  }

  if (normal.lengthSq() > 1e-12) normal.normalize();
  normalArrow.visible = showNormal.checked && hasTangent && normal.lengthSq() > 1e-12;
  if (normalArrow.visible) {
    normalArrow.position.copy(point);
    normalArrow.setDirection(normal);
    normalArrow.setLength(arrowLength, arrowLength * 0.24, arrowLength * 0.14);
  }
}

function setMotionPlayback(playing) {
  isMotionPlaying = playing && hasValidCurve && objectType === 'curve';
  lastMotionFrame = performance.now();
  playButton.textContent = isMotionPlaying ? 'Pausar punto' : 'Animar punto';
}

function centerView() {
  if (!hasValidCurve) return;
  fitCamera(aggregateBounds.center, Math.max(aggregateBounds.radius, 1), mode);
}

function stopAnimation() {
  if (animationFrame !== null) {
    cancelAnimationFrame(animationFrame);
    animationFrame = null;
  }
  skipButton.classList.add('hidden');
}

function showCurveImmediately() {
  stopAnimation();
  curveRenderer.setDrawProgress(1);
  updateCurveRepresentation();
}

function animateCurve() {
  stopAnimation();
  curveRenderer.setDrawProgress(0);
  if (surfaceMesh) surfaceMesh.visible = false;
  if (surfaceEdges) surfaceEdges.visible = false;
  animationStartedAt = performance.now();
  skipButton.classList.remove('hidden');

  function drawFrame(now) {
    const progress = Math.min((now - animationStartedAt) / ANIMATION_DURATION, 1);
    curveRenderer.setDrawProgress(progress);

    if (progress < 1) {
      animationFrame = requestAnimationFrame(drawFrame);
    } else {
      animationFrame = null;
      skipButton.classList.add('hidden');
      updateCurveRepresentation();
    }
  }

  animationFrame = requestAnimationFrame(drawFrame);
}

function plotCurve(shouldAnimate = true, resetProgress = true) {
  if (mode === 'fractal') {
    plotFractal();
    return;
  }
  if (objectType === 'surface' && mode === '3d') {
    plotParametricSurface();
    return;
  }

  const previousProgress = Number(parameterSlider.value) / Number(parameterSlider.max);
  errorMsg.textContent = '';
  syncFormulaEditor();
  stopAnimation();
  setMotionPlayback(false);
  hasValidCurve = false;
  removeFractal();
  removeSurface();
  pointMarker.visible = false;
  tangentArrow.visible = false;
  normalArrow.visible = false;
  trailLine.visible = false;

  try {
    if (curveSegments.length === 0 || !curveSegments[activeCurveIndex]) {
      throw new Error('Escribe al menos una expresión paramétrica antes de graficar.');
    }
    if (!curveSegments.some((curve) => curve.visible !== false)) {
      throw new Error('Deja visible al menos una expresión para graficar.');
    }
    sampledCurves = curveSegments.map((curve) => (
      sampleCurve(math, curve, activeParameters, mode, NUM_POINTS)
    ));
    if (curveSegments[activeCurveIndex].visible === false) {
      activeCurveIndex = curveSegments.findIndex((curve) => curve.visible !== false);
    }
    const activeSample = sampledCurves[activeCurveIndex];
    positions.set(activeSample.positions);
    geometry.attributes.position.needsUpdate = true;
    geometry.computeBoundingSphere();
    buildMotionPath();
    if (motionRecords.length === 0) {
      throw new Error('Deja visible al menos una expresión para graficar.');
    }
    arcLengthValue.textContent = totalMotionLength.toFixed(3);
    parameterSlider.value = resetProgress
      ? '0'
      : String(Math.round(previousProgress * Number(parameterSlider.max)));
    hasValidCurve = true;
    updateMotionIndicators();
    renderCurveOverlays(shouldAnimate ? 0 : 1);
    refreshSurface();
    updateAggregateBounds();

    if (shouldAnimate) {
      animateCurve();
    } else {
      showCurveImmediately();
    }
  } catch (err) {
    hasValidCurve = false;
    sampledCurves = [];
    motionRecords = [];
    totalMotionLength = 0;
    curveRenderer.clear();
    arcLengthValue.textContent = '—';
    removeSurface();
    trailLine.visible = false;
    setMotionPlayback(false);
    errorMsg.textContent = 'Error en la fórmula: ' + err.message;
  }
}

// --- 5. EVENTOS Y BUCLE DE ANIMACIÓN ---
document.getElementById('btn-plot').addEventListener('click', () => plotCurve(true));
skipButton.addEventListener('click', showCurveImmediately);
formulaList.addEventListener('input', (event) => {
  if (!event.target.matches('[data-field]')) return;
  syncFormulaEditor();
  renderParameterControls(presetSelect.value);
});
formulaList.addEventListener('change', (event) => {
  if (event.target.matches('[data-field="connectToPrevious"]')
    || event.target.matches('[data-field="visible"]')) {
    syncFormulaEditor();
    plotCurve(false);
  }
});
formulaList.addEventListener('click', (event) => {
  const removeButton = event.target.closest('[data-remove-expression]');
  if (removeButton) {
    removeButton.closest('.formula-card').remove();
    activeCurveIndex = 0;
    syncFormulaEditor();
    renderFormulaEditor();
    renderParameterControls(presetSelect.value);
    plotCurve(false);
    return;
  }
  if (event.target.closest('input, button, label')) return;
  const card = event.target.closest('.formula-card');
  if (!card || card.classList.contains('is-empty')) return;
  selectCurve(Number(card.dataset.expressionIndex));
});
formulaList.addEventListener('keydown', (event) => {
  if ((event.key !== 'Enter' && event.key !== ' ')
    || !event.target.matches('.formula-card')) return;
  const card = event.target.closest('.formula-card');
  if (!card || card.classList.contains('is-empty')) return;
  event.preventDefault();
  selectCurve(Number(card.dataset.expressionIndex));
});
objectTypeSelect.addEventListener('change', () => {
  setObjectType(objectTypeSelect.value);
});
fractalDetailSlider.addEventListener('input', () => {
  fractalDetailValue.textContent = fractalDetailNames[
    Number(fractalDetailSlider.value) - 1
  ];
  scheduleFractalRefresh(100);
});
surfaceEditor.addEventListener('input', (event) => {
  if (!event.target.matches('input[type="text"], input[type="number"]')) return;
  parametricSurfaceDefinition = readParametricSurfaceDefinition();
  if (currentPresetId === 'aiCustom' && presets.aiCustom) {
    presets.aiCustom.parametricSurface = { ...parametricSurfaceDefinition };
  }
  renderParameterControls(presetSelect.value);
});
surfaceEditor.addEventListener('change', (event) => {
  if (event.target.matches('input[type="text"], input[type="number"]')) {
    plotCurve(false, false);
  }
});
surfaceWireframeToggle.addEventListener('change', () => {
  plotCurve(false, false);
});
surfaceOpacityControl.addEventListener('input', () => {
  if (!surfaceMesh || objectType !== 'surface') return;
  const opacity = Number(surfaceOpacityControl.value);
  surfaceMesh.material.opacity = opacity;
  surfaceMesh.material.transparent = opacity < 1;
  surfaceMesh.material.depthWrite = opacity === 1;
  surfaceMesh.material.needsUpdate = true;
});
showNodes.addEventListener('change', () => {
  if (objectType === 'curve') curveRenderer.setNodesVisible(showNodes.checked);
});
parameterSlider.addEventListener('input', () => {
  if (isMotionPlaying) setMotionPlayback(false);
  updateMotionIndicators();
});
showNormal.addEventListener('change', updateMotionIndicators);
showTrail.addEventListener('change', updateMotionIndicators);
colorStyle.addEventListener('change', updateCurveColors);
lineColor.addEventListener('input', () => {
  colorStyle.value = 'solid';
  if (mode === 'fractal') {
    updateFractalColors();
  } else if (objectType === 'surface') {
    plotParametricSurface();
  } else {
    updateCurveColors();
    const isDrawing = animationFrame !== null;
    refreshSurface();
    if (!isDrawing) updateCurveRepresentation();
  }
});
controls.addEventListener('change', () => {
  if (mode === 'fractal') scheduleFractalRefresh();
});
window.addEventListener('resize', () => {
  if (mode === 'fractal') scheduleFractalRefresh();
});
playButton.addEventListener('click', () => {
  if (!isMotionPlaying && Number(parameterSlider.value) === Number(parameterSlider.max)) {
    parameterSlider.value = '0';
    updateMotionIndicators();
  }
  setMotionPlayback(!isMotionPlaying);
});
document.getElementById('btn-center').addEventListener('click', centerView);
fillButton.addEventListener('click', () => {
  isSurfaceEnabled = !isSurfaceEnabled;
  fillButton.setAttribute('aria-pressed', String(isSurfaceEnabled));
  fillButton.textContent = isSurfaceEnabled ? 'Ocultar superficie 3D' : 'Mostrar superficie 3D';
  plotCurve(false, false);
});
surfaceOpacity.addEventListener('input', () => {
  if (!surfaceMesh) return;
  const opacity = Number(surfaceOpacity.value);
  surfaceMesh.material.opacity = opacity;
  surfaceMesh.material.transparent = opacity < 1;
  surfaceMesh.material.depthWrite = opacity === 1;
  surfaceMesh.material.needsUpdate = true;
});
document.getElementById('btn-collapse').addEventListener('click', (event) => {
  const button = event.currentTarget;
  const isExpanded = button.getAttribute('aria-expanded') === 'true';
  document.querySelector('.panel').classList.toggle('collapsed', isExpanded);
  button.setAttribute('aria-expanded', String(!isExpanded));
  button.textContent = isExpanded ? 'Mostrar controles' : 'Ocultar controles';
});
presetSelect.addEventListener('change', (event) => {
  const preset = presets[event.target.value];
  if (!preset) return;

  syncFormulaEditor();
  currentPresetId = event.target.value;
  applyPresetFields(preset);
  renderParameterControls(event.target.value, true);
  if (['sphere', 'box', 'cylinder', 'cone', 'torus'].includes(preset.surface)) {
    enableSolidSurface();
  }

  if (mode !== preset.mode) {
    setMode(preset.mode);
  } else {
    plotCurve(true);
  }
});

updateObjectEditorVisibility();
const initialPreset = presets[presetSelect.value];
if (initialPreset) {
  applyPresetFields(initialPreset);
  renderParameterControls(presetSelect.value);
  if (mode !== initialPreset.mode) {
    setMode(initialPreset.mode);
  } else {
    plotCurve(true);
  }
} else {
  plotCurve(true);
}

startRenderLoop(() => {
  const now = performance.now();
  if (isMotionPlaying && hasValidCurve) {
    const maximum = Number(parameterSlider.max);
    const progress = Number(parameterSlider.value) / maximum;
    const nextProgress = (progress + (now - lastMotionFrame) / 6000) % 1;
    lastMotionFrame = now;
    parameterSlider.value = String(Math.round(nextProgress * maximum));
    updateMotionIndicators();
  }
});