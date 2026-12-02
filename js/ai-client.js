// Validates the backend response and sends curve-generation requests.
import { parameterSettings } from './presets.js';

const allowedFunctions = new Set([
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan',
  'sqrt', 'abs', 'exp', 'log', 'min', 'max'
]);
const allowedSurfaces = new Set([
  'none', 'fan', 'sphere', 'box', 'cylinder', 'cone', 'torus', 'parametric'
]);
const MAX_CURVES = 64;

function compileExpression(mathEngine, expression, field, parameters, allowParameter) {
  if (typeof expression !== 'string' || expression.length === 0 || expression.length > 240) {
    throw new Error(`La fórmula ${field} está vacía o es demasiado larga.`);
  }

  const identifiers = expression.match(/[A-Za-z_]\w*/g) || [];
  const allowedIdentifiers = new Set(['pi', 'e', ...allowedFunctions]);
  if (allowParameter) {
    allowedIdentifiers.add('t');
    Object.keys(parameters).forEach((name) => allowedIdentifiers.add(name));
  }
  const invalidIdentifiers = [...new Set(
    identifiers.filter((identifier) => !allowedIdentifiers.has(identifier))
  )];
  if (invalidIdentifiers.length > 0) {
    throw new Error(
      `La fórmula ${field} contiene identificadores no permitidos: ${invalidIdentifiers.join(', ')}.`
    );
  }
  if (!/^[\d\s+\-*/^().,A-Za-z_]*$/.test(expression)) {
    throw new Error(`La fórmula ${field} contiene caracteres no permitidos.`);
  }
  for (const identifier of identifiers) {
    if (allowedFunctions.has(identifier)
      && !new RegExp(`\\b${identifier}\\s*\\(`).test(expression)) {
      throw new Error(`La función ${identifier} debe llevar argumentos entre paréntesis.`);
    }
  }

  try {
    return mathEngine.compile(expression);
  } catch (error) {
    throw new Error(`No se pudo interpretar la fórmula ${field}: ${error.message}`);
  }
}

function validateCurve(mathEngine, curve, index, dimension, parameters) {
  if (!curve || typeof curve !== 'object' || Array.isArray(curve)
    || typeof curve.connectToPrevious !== 'boolean') {
    throw new Error(`La curva ${index + 1} no tiene una conexión válida.`);
  }
  if (index === 0 && curve.connectToPrevious) {
    throw new Error('La primera curva no puede conectarse a una curva anterior.');
  }

  const tMinExpression = compileExpression(mathEngine, curve.tMin, `t mínimo de la curva ${index + 1}`, parameters, false);
  const tMaxExpression = compileExpression(mathEngine, curve.tMax, `t máximo de la curva ${index + 1}`, parameters, false);
  const tMin = tMinExpression.evaluate({});
  const tMax = tMaxExpression.evaluate({});
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMin === tMax) {
    throw new Error(`Los límites de t de la curva ${index + 1} no son válidos.`);
  }

  const expressions = {
    x: compileExpression(mathEngine, curve.x, `x(t) de la curva ${index + 1}`, parameters, true),
    y: compileExpression(mathEngine, curve.y, `y(t) de la curva ${index + 1}`, parameters, true),
    z: compileExpression(
      mathEngine,
      dimension === '2d' ? '0' : curve.z,
      `z(t) de la curva ${index + 1}`,
      parameters,
      true
    )
  };
  for (let sample = 0; sample <= 128; sample += 1) {
    const t = tMin + (tMax - tMin) * sample / 128;
    for (const [coordinate, expression] of Object.entries(expressions)) {
      const value = expression.evaluate({ ...parameters, t });
      if (!Number.isFinite(value) || Math.abs(value) > 50) {
        throw new Error(
          `La fórmula ${coordinate}(t) de la curva ${index + 1} no es finita o excede el rango.`
        );
      }
    }
  }

  return {
    x: curve.x,
    y: curve.y,
    z: dimension === '2d' ? '0' : curve.z,
    tMin: curve.tMin,
    tMax: curve.tMax,
    connectToPrevious: curve.connectToPrevious
  };
}

function validateParametricSurface(mathEngine, definition, parameters) {
  if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
    throw new Error('La respuesta de IA no incluye las fórmulas de la superficie paramétrica.');
  }
  const expressionFields = ['x', 'y', 'z', 'uMin', 'uMax', 'vMin', 'vMax'];
  const allowedIdentifiers = new Set([
    'pi', 'e', 'u', 'v', ...Object.keys(parameters), ...allowedFunctions
  ]);
  const compiled = {};
  expressionFields.forEach((field) => {
    const expression = definition[field];
    if (typeof expression !== 'string' || expression.length === 0 || expression.length > 240) {
      throw new Error(`La fórmula ${field}(u, v) está vacía o es demasiado larga.`);
    }
    const identifiers = expression.match(/[A-Za-z_]\w*/g) || [];
    const invalid = [...new Set(
      identifiers.filter((identifier) => !allowedIdentifiers.has(identifier))
    )];
    if (invalid.length > 0) {
      throw new Error(
        `La superficie contiene identificadores no permitidos: ${invalid.join(', ')}.`
      );
    }
    if (!/^[\d\s+\-*/^().,A-Za-z_]*$/.test(expression)) {
      throw new Error(`La fórmula ${field}(u, v) contiene caracteres no permitidos.`);
    }
    try {
      compiled[field] = mathEngine.compile(expression);
    } catch (error) {
      throw new Error(`No se pudo interpretar la fórmula ${field}(u, v): ${error.message}`);
    }
  });

  const uMin = compiled.uMin.evaluate({});
  const uMax = compiled.uMax.evaluate({});
  const vMin = compiled.vMin.evaluate({});
  const vMax = compiled.vMax.evaluate({});
  if (![uMin, uMax, vMin, vMax].every(Number.isFinite)
    || uMin === uMax || vMin === vMax) {
    throw new Error('Los límites de u y v de la superficie no son válidos.');
  }
  for (const field of ['uSegments', 'vSegments']) {
    if (!Number.isInteger(definition[field]) || definition[field] < 2 || definition[field] > 256) {
      throw new Error('La resolución de la superficie debe estar entre 2 y 256 segmentos por eje.');
    }
  }

  for (let uIndex = 0; uIndex <= 8; uIndex += 1) {
    const u = uMin + (uMax - uMin) * uIndex / 8;
    for (let vIndex = 0; vIndex <= 8; vIndex += 1) {
      const v = vMin + (vMax - vMin) * vIndex / 8;
      for (const coordinate of ['x', 'y', 'z']) {
        const value = compiled[coordinate].evaluate({ ...parameters, u, v });
        if (!Number.isFinite(value) || Math.abs(value) > 50) {
          throw new Error(`La fórmula ${coordinate}(u, v) de la superficie excede el rango.`);
        }
      }
    }
  }

  return {
    ...definition,
    uSegments: definition.uSegments,
    vSegments: definition.vSegments
  };
}

// Checks schema-dependent values and evaluates every generated segment before plotting it.
export function validateAIResult(mathEngine, result, requestedDimension) {
  if (!result || result.dimension !== requestedDimension) {
    throw new Error('La respuesta de IA no coincide con la dimensión seleccionada.');
  }
  if (!Array.isArray(result.curves)
    || result.curves.length < 1
    || result.curves.length > MAX_CURVES) {
    throw new Error(`La IA debe devolver entre 1 y ${MAX_CURVES} curvas paramétricas.`);
  }
  if (!result.parameters || typeof result.parameters !== 'object'
    || Array.isArray(result.parameters)
    || Object.keys(result.parameters).length !== Object.keys(parameterSettings).length) {
    throw new Error('La respuesta de IA no incluye los parámetros iniciales para los sliders.');
  }

  const parameters = {};
  for (const [name, settings] of Object.entries(parameterSettings)) {
    const value = result.parameters[name];
    if (typeof value !== 'number' || !Number.isFinite(value)
      || value < settings.min || value > settings.max
      || (settings.step === 1 && !Number.isInteger(value))) {
      throw new Error(`El valor inicial del parámetro ${name} no es válido.`);
    }
    parameters[name] = value;
  }
  if (!allowedSurfaces.has(result.surface)
    || (requestedDimension === '2d' && result.surface !== 'none')
    || (result.surface === 'parametric' && requestedDimension !== '3d')) {
    throw new Error('La respuesta de IA contiene un tipo de superficie no válido.');
  }
  if (!['x', 'y', 'z'].includes(result.axis)) {
    throw new Error('La respuesta de IA contiene un eje de orientación no válido.');
  }

  const curves = result.curves.map((curve, index) => (
    validateCurve(mathEngine, curve, index, requestedDimension, parameters)
  ));
  const surfaceDefinition = result.surface === 'parametric'
    ? validateParametricSurface(mathEngine, result.surfaceDefinition, parameters)
    : result.surfaceDefinition === null
      ? null
      : (() => {
        throw new Error('La respuesta de IA incluyó una superficie sin seleccionar el modo paramétrico.');
      })();
  return {
    dimension: requestedDimension,
    curves,
    surface: result.surface,
    surfaceDefinition,
    axis: result.axis,
    parameters
  };
}

// Posts the request to the local server; API credentials remain on that server.
export async function requestAICurves(description, dimension) {
  const response = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ description, dimension })
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || `El servidor respondió con error ${response.status}.`);
  }
  return result;
}
