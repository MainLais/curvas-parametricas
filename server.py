import json
import math
import os
import re
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlsplit
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent


def load_dotenv(path):
    if not path.is_file():
        return

    for line_number, raw_line in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), start=1):
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].lstrip()

        key, separator, value = line.partition("=")
        key = key.strip()
        if not separator or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key):
            raise ValueError(f"Formato inválido en {path.name}, línea {line_number}.")

        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        else:
            value = re.split(r"\s+#", value, maxsplit=1)[0].rstrip()
        os.environ.setdefault(key, value)


load_dotenv(ROOT / ".env")
MODEL = os.environ.get("OPENAI_MODEL", "gpt-4.1-mini")
MAX_BODY_SIZE = 16_384
PARAMETER_LIMITS = {
    "a": (0.1, 8),
    "b": (0.1, 10),
    "k": (1, 12),
    "d": (0.2, 4),
}
MAX_CURVES = 64
RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "description": {"type": "string"},
        "dimension": {"type": "string", "enum": ["2d", "3d"]},
        "curves": {
            "type": "array",
            "minItems": 1,
            "maxItems": MAX_CURVES,
            "items": {
                "type": "object",
                "properties": {
                    "x": {"type": "string"},
                    "y": {"type": "string"},
                    "z": {"type": "string"},
                    "tMin": {"type": "string"},
                    "tMax": {"type": "string"},
                    "connectToPrevious": {"type": "boolean"},
                },
                "required": ["x", "y", "z", "tMin", "tMax", "connectToPrevious"],
                "additionalProperties": False,
            },
        },
        "surface": {
            "type": "string",
            "enum": [
                "none", "fan", "sphere", "box", "cylinder", "cone", "torus", "parametric",
            ],
        },
        "surfaceDefinition": {
            "anyOf": [
                {
                    "type": "object",
                    "properties": {
                        "x": {"type": "string"},
                        "y": {"type": "string"},
                        "z": {"type": "string"},
                        "uMin": {"type": "string"},
                        "uMax": {"type": "string"},
                        "vMin": {"type": "string"},
                        "vMax": {"type": "string"},
                        "uSegments": {"type": "integer"},
                        "vSegments": {"type": "integer"},
                    },
                    "required": [
                        "x", "y", "z", "uMin", "uMax", "vMin", "vMax",
                        "uSegments", "vSegments",
                    ],
                    "additionalProperties": False,
                },
                {"type": "null"},
            ],
        },
        "axis": {"type": "string", "enum": ["x", "y", "z"]},
        "parameters": {
            "type": "object",
            "properties": {
                "a": {"type": "number"},
                "b": {"type": "number"},
                "k": {"type": "number"},
                "d": {"type": "number"},
            },
            "required": ["a", "b", "k", "d"],
            "additionalProperties": False,
        },
    },
    "required": [
        "name", "description", "dimension", "curves", "surface", "surfaceDefinition",
        "axis", "parameters",
    ],
    "additionalProperties": False,
}


def json_response(handler, status, payload):
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(body)


def openai_error_message(error, api_key):
    try:
        payload = json.loads(error.read().decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        payload = {}

    provider_error = payload.get("error") if isinstance(payload, dict) else None
    details = provider_error.get("message", "") if isinstance(provider_error, dict) else ""
    if not isinstance(details, str):
        details = ""
    details = details.replace(api_key, "[redactado]")[:300]
    return details


def is_solid_sphere_request(description, dimension):
    mentions_sphere = re.search(r"\b(esfera|sphere|globo)\b", description, re.IGNORECASE)
    curve_terms = r"(?:espiral|hélice|helice|órbita|orbita|trayectoria|alrededor|sobre)"
    asks_for_curve = re.search(
        rf"\b{curve_terms}\b",
        description,
        re.IGNORECASE,
    )
    negates_curve = re.search(
        rf"\b(?:no|sin|evita|evitando|nada de)\b.{{0,40}}\b{curve_terms}\b"
        rf"|\b{curve_terms}\b.{{0,20}}\b(?:en vez de|no quiero)\b",
        description,
        re.IGNORECASE,
    )
    requests_curve = asks_for_curve is not None and negates_curve is None
    return dimension == "3d" and mentions_sphere is not None and not requests_curve


def is_box_request(description, dimension):
    return dimension == "3d" and re.search(
        r"\b(?:cubos?|cuboides?|cajas?|hexaedros?|prismas? rectangulares?|"
        r"cuadrados?|rect[aá]ngulos?)\b",
        description,
        re.IGNORECASE,
    ) is not None


def is_square_solid_request(description):
    return re.search(
        r"\b(?:cuadrados?|rect[aá]ngulos?)\b",
        description,
        re.IGNORECASE,
    ) is not None


def create_box_curves():
    coordinates = (("x", "a"), ("y", "b"), ("z", "d"))
    curves = []
    for varying_axis, (_, scale) in enumerate(coordinates):
        fixed_axes = [
            (index, coordinate, size)
            for index, (coordinate, size) in enumerate(coordinates)
            if index != varying_axis
        ]
        for first_sign in (-1, 1):
            for second_sign in (-1, 1):
                signs = (first_sign, second_sign)
                curve = {
                    "tMin": "0",
                    "tMax": "1",
                    "connectToPrevious": False,
                }
                for index, (coordinate, size) in enumerate(coordinates):
                    if index == varying_axis:
                        curve[coordinate] = f"-{size} + 2 * {size} * t"
                    else:
                        fixed_index = next(
                            position
                            for position, (axis, _, _) in enumerate(fixed_axes)
                            if axis == index
                        )
                        curve[coordinate] = (
                            f"-{size}" if signs[fixed_index] < 0 else size
                        )
                curves.append(curve)
    return curves


def invalid_formula_identifiers(curve):
    allowed = {"pi", "e", "sin", "cos", "tan", "asin", "acos", "atan",
               "sqrt", "abs", "exp", "log", "min", "max"}
    invalid = {}
    for field in ("x", "y", "z", "tMin", "tMax"):
        allowed_identifiers = allowed.copy()
        if field in ("x", "y", "z"):
            allowed_identifiers |= {"t"} | set(PARAMETER_LIMITS)
        identifiers = set(re.findall(r"[A-Za-z_]\w*", curve[field]))
        unexpected = sorted(identifiers - allowed_identifiers)
        if unexpected:
            invalid[field] = unexpected
    return invalid


def invalid_surface_formula_identifiers(surface):
    allowed = {"pi", "e", "sin", "cos", "tan", "asin", "acos", "atan",
               "sqrt", "abs", "exp", "log", "min", "max"}
    invalid = {}
    for field in ("x", "y", "z", "uMin", "uMax", "vMin", "vMax"):
        allowed_identifiers = allowed.copy()
        if field in ("x", "y", "z"):
            allowed_identifiers |= {"u", "v"} | set(PARAMETER_LIMITS)
        identifiers = set(re.findall(r"[A-Za-z_]\w*", surface[field]))
        unexpected = sorted(identifiers - allowed_identifiers)
        if unexpected:
            invalid[field] = unexpected
    return invalid


def generate_curve(description, dimension, repair_context=None):
    if is_solid_sphere_request(description, dimension):
        return {
            "name": "Esfera sólida",
            "description": "Superficie esférica 3D completa, con la curva ecuatorial.",
            "dimension": "3d",
            "curves": [{
                "x": "a * cos(t)",
                "y": "a * sin(t)",
                "z": "0",
                "tMin": "0",
                "tMax": "2 * pi",
                "connectToPrevious": False,
            }],
            "surface": "sphere",
            "surfaceDefinition": None,
            "axis": "z",
            "parameters": {"a": 3.5, "b": 1, "k": 1, "d": 1},
        }
    if is_box_request(description, dimension):
        if is_square_solid_request(description):
            horizontal = re.search(r"\bhorizontal(?:es)?\b", description, re.IGNORECASE)
            parameters = (
                {"a": 2.5, "b": 0.4, "k": 1, "d": 2.5}
                if horizontal
                else {"a": 2.5, "b": 2.5, "k": 1, "d": 0.4}
            )
            axis = "y" if horizontal else "z"
            return {
                "name": "Prisma cuadrado sólido",
                "description": (
                    "Prisma de base cuadrada centrado en el origen, orientado "
                    "horizontalmente y con grosor ajustable."
                    if horizontal
                    else "Prisma de base cuadrada centrado en el origen, con grosor ajustable."
                ),
                "dimension": "3d",
                "curves": create_box_curves(),
                "surface": "box",
                "surfaceDefinition": None,
                "axis": axis,
                "parameters": parameters,
            }
        return {
            "name": "Cubo sólido",
            "description": "Sólido 3D centrado en el origen, con sus 12 aristas visibles.",
            "dimension": "3d",
            "curves": create_box_curves(),
            "surface": "box",
            "surfaceDefinition": None,
            "axis": "z",
            "parameters": {"a": 2.5, "b": 2.5, "k": 1, "d": 2.5},
        }

    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError("Falta configurar OPENAI_API_KEY en el archivo .env.")
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", MODEL):
        raise RuntimeError("El valor de OPENAI_MODEL no es válido.")

    prompt = (
        "Diseña una figura artística y educativa para un graficador Three.js. "
        f"Devuelve entre una y {MAX_CURVES} curvas paramétricas independientes en el arreglo curves. "
        "Usa varias curvas para componentes o aristas distintas; una curva por tramo. "
        "Cada curva debe incluir x, y, z, tMin, tMax y connectToPrevious. "
        "Pon connectToPrevious=true solo cuando se deba dibujar una arista recta entre "
        "el extremo de la curva anterior y el inicio de esta. "
        "Escribe cada coordenada como una expresión matemática compatible con math.js. "
        "En x, y y z, los únicos identificadores permitidos son t y los parámetros a, b, k, d; "
        "las únicas constantes son pi y e; las únicas funciones son sin, cos, tan, asin, acos, "
        "atan, sqrt, abs, exp, log, min y max. Usa estos nombres exactamente en minúsculas. "
        "No uses Math., nombres griegos, variables auxiliares ni parámetros distintos de a, b, k, d. "
        "Usa a como escala/tamaño, b como forma o proporción, k como frecuencia/pétalos y d "
        "como profundidad en Z cuando sean pertinentes. Incluye al menos un parámetro en x, y o z "
        "para que el usuario pueda modificar la figura con sliders. "
        "Devuelve valores iniciales numéricos para a (0.1–8), b (0.1–10), k (entero 1–12) "
        "y d (0.2–4); los valores de parámetros no utilizados también deben venir en la respuesta. "
        "No uses código ni asignaciones. "
        "Usa límites simples y finitos, preferiblemente tMin='0' y tMax='2 * pi'. "
        "Todas las coordenadas deben tener magnitud razonable (menor que 10). "
        "Ejemplo de sintaxis válida con sliders: x='a * cos(t) * (1 + 0.2 * cos(k * t))'. "
        "En 3D, usa las tres coordenadas para dar volumen salvo que se pida una figura plana; "
        "no fijes z a cero por defecto. Respeta la orientación pedida (horizontal, vertical, "
        "inclinada o alineada con X, Y o Z), mantén la figura centrada y con dimensiones "
        "comparables en los ejes que correspondan. Devuelve axis como el eje principal "
        "(x, y o z); si no se especifica, usa z. "
        "Devuelve surface='none' para una curva, 'fan' para una superficie abierta, "
        "'sphere' para una esfera sólida, 'box' para cubos/cajas, 'cylinder' para cilindros, "
        "'cone' para conos, 'torus' para toros y 'parametric' cuando se solicite una superficie "
        "definida mediante x(u,v), y(u,v), z(u,v). En ese caso incluye surfaceDefinition con "
        "esas tres fórmulas, uMin, uMax, vMin, vMax y uSegments/vSegments entre 2 y 256. "
        "Para otras superficies, surfaceDefinition debe ser null. "
        "Para sólidos, la geometría se dibuja como "
        "volumen y la curva puede ser una diagonal o un contorno; no la uses como sustituto "
        "del sólido. "
        f"La curva debe ser de dimensión {dimension}. Para 2d, usa z='0'. "
        f"Descripción de la figura solicitada: {description}"
    )
    if repair_context:
        prompt += (
            "\nLa respuesta anterior no cumplió la validación de parámetros o expresiones. "
        f"Devuelve de nuevo entre una y {MAX_CURVES} curvas con todos los campos del esquema; "
        "la primera debe tener connectToPrevious=false. Corrige todas las expresiones "
        "para usar únicamente t, a, b, k, d, pi, e y las funciones autorizadas. "
        "Incluye al menos un parámetro en las coordenadas. "
        "Respuesta anterior "
            f"y campos inválidos: {json.dumps(repair_context, ensure_ascii=False)}"
        )
    request_body = {
        "model": MODEL,
        "input": [
            {
                "role": "system",
                "content": [{
                    "type": "input_text",
                    "text": (
                        "Eres un asistente de matemáticas. Diseñas curvas paramétricas "
                        "seguras, acotadas, visualmente claras y adecuadas para estudiantes. "
                        "Devuelve los campos solicitados siguiendo estrictamente el esquema."
                    ),
                }],
            },
            {
                "role": "user",
                "content": [{"type": "input_text", "text": prompt}],
            },
        ],
        "text": {
            "format": {
                "type": "json_schema",
                "name": "parametric_curve_set",
                "strict": True,
                "schema": RESPONSE_SCHEMA,
            }
        },
        "max_output_tokens": 4000,
        "store": False,
    }
    url = "https://api.openai.com/v1/responses"
    request = Request(
        url,
        data=json.dumps(request_body).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )

    result = None
    for attempt in range(3):
        try:
            with urlopen(request, timeout=60) as response:
                result = json.loads(response.read().decode("utf-8"))
            break
        except HTTPError as error:
            if error.code in (500, 502, 503, 504) and attempt < 2:
                error.close()
                time.sleep(attempt + 1)
                continue
            details = openai_error_message(error, api_key)
            if error.code == 429:
                raise RuntimeError(
                    "OpenAI alcanzó el límite de solicitudes (HTTP 429). "
                    "Revisa los límites o el saldo de tu cuenta."
                    + (f" Detalle: {details}" if details else "")
                ) from error
            if error.code in (401, 403):
                raise RuntimeError(
                    "OpenAI rechazó la clave API (HTTP "
                    f"{error.code}). Revísala en el archivo .env."
                    + (f" Detalle: {details}" if details else "")
                ) from error
            if error.code == 400:
                message = details or "Revisa OPENAI_MODEL y el esquema solicitado."
                raise RuntimeError(f"OpenAI no aceptó la solicitud (HTTP 400): {message}") from error
            message = details or "Sin detalles adicionales del proveedor."
            raise RuntimeError(
                f"OpenAI respondió con un error HTTP {error.code}: {message}"
            ) from error
        except URLError as error:
            raise RuntimeError(
                "No se pudo conectar con OpenAI. Comprueba tu conexión a Internet."
            ) from error
        except TimeoutError as error:
            raise RuntimeError(
                "La conexión con OpenAI agotó el tiempo de espera después de 60 segundos. "
                "Comprueba la conexión o vuelve a intentar."
            ) from error
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise RuntimeError("OpenAI devolvió una respuesta que no se pudo leer.") from error

    if not isinstance(result, dict):
        raise RuntimeError("OpenAI devolvió una respuesta con formato no válido.")
    if result.get("status") == "incomplete":
        incomplete_details = result.get("incomplete_details")
        reason = (
            incomplete_details.get("reason", "desconocido")
            if isinstance(incomplete_details, dict)
            else "desconocido"
        )
        raise RuntimeError(f"OpenAI dejó la respuesta incompleta ({reason}).")

    output_items = result.get("output", [])
    if not isinstance(output_items, list):
        raise RuntimeError("OpenAI devolvió una respuesta con formato no válido.")
    output_text = []
    for item in output_items:
        if not isinstance(item, dict):
            continue
        contents = item.get("content", [])
        if not isinstance(contents, list):
            continue
        for content in contents:
            if not isinstance(content, dict):
                continue
            if content.get("type") == "refusal":
                raise RuntimeError("OpenAI no pudo atender esa descripción.")
            if content.get("type") == "output_text" and isinstance(content.get("text"), str):
                output_text.append(content["text"])
    response_text = "".join(output_text).strip()
    if not response_text:
        raise RuntimeError("OpenAI no devolvió fórmulas para esa descripción.")

    try:
        curve = json.loads(response_text)
    except json.JSONDecodeError as error:
        raise RuntimeError("OpenAI devolvió una respuesta sin formato JSON válido.") from error

    response_fields = ("name", "description", "dimension", "surface", "axis")
    if not isinstance(curve, dict) or any(
        not isinstance(curve.get(field), str) for field in response_fields
    ):
        raise RuntimeError("OpenAI no devolvió todos los campos necesarios.")
    response_limits = {
        "name": 120,
        "description": 1200,
        "dimension": 3,
        "surface": 16,
        "axis": 1,
    }
    for field in response_fields:
        if not curve[field].strip() or len(curve[field]) > response_limits[field]:
            raise RuntimeError("OpenAI devolvió un campo vacío o demasiado largo.")
    if curve["dimension"] != dimension:
        raise RuntimeError("OpenAI devolvió una curva de dimensión distinta a la solicitada.")
    if curve["surface"] not in (
        "none", "fan", "sphere", "box", "cylinder", "cone", "torus", "parametric",
    ):
        raise RuntimeError("OpenAI devolvió un tipo de superficie no permitido.")
    if curve["axis"] not in ("x", "y", "z"):
        raise RuntimeError("OpenAI devolvió un eje de orientación no permitido.")
    if "surfaceDefinition" not in curve:
        raise RuntimeError("OpenAI no devolvió el campo surfaceDefinition.")
    surface_definition = curve["surfaceDefinition"]
    if curve["surface"] == "parametric":
        required_surface_fields = (
            "x", "y", "z", "uMin", "uMax", "vMin", "vMax", "uSegments", "vSegments",
        )
        if not isinstance(surface_definition, dict) or any(
            field not in surface_definition for field in required_surface_fields
        ):
            raise RuntimeError("OpenAI no devolvió todas las fórmulas de la superficie.")
        if any(
            not isinstance(surface_definition[field], str)
            or not surface_definition[field].strip()
            or len(surface_definition[field]) > 240
            for field in required_surface_fields[:7]
        ):
            raise RuntimeError("OpenAI devolvió una fórmula de superficie vacía o demasiado larga.")
        if any(
            isinstance(surface_definition[field], bool)
            or not isinstance(surface_definition[field], int)
            or not 2 <= surface_definition[field] <= 256
            for field in ("uSegments", "vSegments")
        ):
            raise RuntimeError("La resolución de la superficie debe estar entre 2 y 256.")
        if dimension != "3d":
            raise RuntimeError("Las superficies paramétricas solo se permiten en 3D.")
    elif surface_definition is not None:
        raise RuntimeError(
            "OpenAI incluyó fórmulas paramétricas sin seleccionar surface='parametric'."
        )
    if dimension == "2d" and curve["surface"] != "none":
        if repair_context is None:
            return generate_curve(
                description,
                dimension,
                repair_context={"surface": curve["surface"], "response": curve},
            )
        raise RuntimeError("OpenAI no pudo corregir el tipo de superficie para una figura 2D.")

    curves = curve.get("curves")
    if not isinstance(curves, list) or not 1 <= len(curves) <= MAX_CURVES:
        raise RuntimeError(
            f"OpenAI debe devolver entre 1 y {MAX_CURVES} curvas paramétricas."
        )
    curve_fields = ("x", "y", "z", "tMin", "tMax")
    curve_limits = {field: 240 for field in curve_fields}
    invalid_identifiers = {}
    if curve["surface"] == "parametric":
        surface_identifiers = invalid_surface_formula_identifiers(surface_definition)
        if surface_identifiers:
            invalid_identifiers["surface"] = surface_identifiers
    used_parameters = set()
    invalid_connections = []
    for index, segment in enumerate(curves):
        if not isinstance(segment, dict) or any(
            not isinstance(segment.get(field), str) for field in curve_fields
        ) or not isinstance(segment.get("connectToPrevious"), bool):
            raise RuntimeError(
                f"OpenAI devolvió campos incompletos en la curva {index + 1}."
            )
        for field in curve_fields:
            if not segment[field].strip() or len(segment[field]) > curve_limits[field]:
                raise RuntimeError(
                    f"OpenAI devolvió un campo vacío o demasiado largo en la curva {index + 1}."
                )
        if index == 0 and segment["connectToPrevious"]:
            invalid_connections.append(index)
        segment_identifiers = invalid_formula_identifiers(segment)
        if segment_identifiers:
            invalid_identifiers[str(index + 1)] = segment_identifiers
        for field in ("x", "y", "z"):
            used_parameters.update(
                set(re.findall(r"[A-Za-z_]\w*", segment[field])) & set(PARAMETER_LIMITS)
            )
    if curve["surface"] == "parametric":
        for field in ("x", "y", "z"):
            used_parameters.update(
                set(re.findall(r"[A-Za-z_]\w*", surface_definition[field]))
                & set(PARAMETER_LIMITS)
            )
    if invalid_connections:
        if repair_context is None:
            return generate_curve(
                description,
                dimension,
                repair_context={
                    "invalid_connections": invalid_connections,
                    "response": curve,
                },
            )
        raise RuntimeError("La primera curva no puede conectarse a una curva anterior.")

    parameters = curve.get("parameters")
    if not isinstance(parameters, dict) or set(parameters) != set(PARAMETER_LIMITS):
        raise RuntimeError("OpenAI no devolvió los parámetros iniciales para los sliders.")
    invalid_parameters = {}
    for name, (minimum, maximum) in PARAMETER_LIMITS.items():
        value = parameters[name]
        if (
            isinstance(value, bool)
            or not isinstance(value, (int, float))
            or not math.isfinite(value)
            or value < minimum
            or value > maximum
            or (name == "k" and not float(value).is_integer())
        ):
            invalid_parameters[name] = value
    if invalid_parameters:
        if repair_context is None:
            return generate_curve(
                description,
                dimension,
                repair_context={"invalid_parameters": invalid_parameters, "response": curve},
            )
        raise RuntimeError(
            "OpenAI no pudo corregir los valores iniciales de los sliders: "
            + ", ".join(sorted(invalid_parameters))
        )

    if invalid_identifiers:
        if repair_context is None:
            return generate_curve(
                description,
                dimension,
                repair_context={"identifiers": invalid_identifiers, "response": curve},
            )
        details = "; ".join(
            (
                f"superficie ({field}): {', '.join(identifiers)}"
                if index == "surface"
                else f"curva {index} ({field}): {', '.join(identifiers)}"
            )
            for index, fields in invalid_identifiers.items()
            for field, identifiers in fields.items()
        )
        raise RuntimeError(
            "OpenAI no pudo corregir los identificadores no permitidos: " + details
        )
    if not used_parameters:
        if repair_context is None:
            return generate_curve(
                description,
                dimension,
                repair_context={"missing_parameters": sorted(PARAMETER_LIMITS), "response": curve},
            )
        raise RuntimeError("OpenAI no generó ninguna fórmula con parámetros ajustables.")
    return curve


class GraphHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format_string, *args):
        print(f"{self.address_string()} - {format_string % args}")

    def is_env_file_request(self):
        request_path = unquote(urlsplit(self.path).path).replace("\\", "/")
        return any(
            part == ".env" or part.startswith(".env.")
            for part in request_path.split("/")
        )

    def do_GET(self):
        if self.is_env_file_request():
            self.send_error(404, "Not found")
            return
        super().do_GET()

    def do_HEAD(self):
        if self.is_env_file_request():
            self.send_error(404, "Not found")
            return
        super().do_HEAD()

    def do_POST(self):
        if self.path != "/api/generate":
            json_response(self, 404, {"error": "Ruta no encontrada."})
            return

        origin = self.headers.get("Origin")
        expected_origin = f"http://{self.headers.get('Host', '')}"
        if origin and origin != expected_origin:
            json_response(self, 403, {"error": "Origen de solicitud no permitido."})
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            json_response(self, 400, {"error": "Longitud de solicitud no válida."})
            return
        if content_length <= 0 or content_length > MAX_BODY_SIZE:
            json_response(self, 413, {"error": "La solicitud está vacía o es demasiado grande."})
            return

        try:
            payload = json.loads(self.rfile.read(content_length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            json_response(self, 400, {"error": "El contenido debe ser JSON válido."})
            return
        if not isinstance(payload, dict):
            json_response(self, 400, {"error": "La solicitud debe ser un objeto JSON."})
            return

        description = payload.get("description")
        dimension = payload.get("dimension")
        if not isinstance(description, str) or not description.strip() or len(description) > 800:
            json_response(self, 400, {"error": "Describe la figura en 1 a 800 caracteres."})
            return
        if dimension not in ("2d", "3d"):
            json_response(self, 400, {"error": "La dimensión debe ser 2d o 3d."})
            return

        try:
            curve = generate_curve(description.strip(), dimension)
        except RuntimeError as error:
            json_response(self, 503, {"error": str(error)})
            return
        json_response(self, 200, curve)


if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer((host, port), GraphHandler)
    print(f"Graficador disponible en http://{host}:{port}")
    print("Detén el servidor con Ctrl+C.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
    finally:
        server.server_close()