"""Backend tests for parametric-curve generation and validation."""
import json
import os
import unittest
from unittest.mock import patch

import server


class FakeResponse:
    def __init__(self, value):
        body = {
            "status": "completed",
            "output": [{
                "content": [{
                    "type": "output_text",
                    "text": json.dumps(value),
                }],
            }],
        }
        self.payload = json.dumps(body).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self):
        return self.payload


def valid_ai_response(curves):
    return {
        "name": "Curvas conectadas",
        "description": "Conjunto de prueba",
        "dimension": "3d",
        "curves": curves,
        "surface": "none",
        "surfaceDefinition": None,
        "axis": "z",
        "parameters": {"a": 2, "b": 2, "k": 1, "d": 1},
    }


def curve_segment(connect_to_previous=False):
    return {
        "x": "a * cos(t)",
        "y": "a * sin(t)",
        "z": "d",
        "tMin": "0",
        "tMax": "2 * pi",
        "connectToPrevious": connect_to_previous,
    }


class GenerateCurveTests(unittest.TestCase):
    def test_cube_request_returns_a_solid_curve_set_without_openai(self):
        with patch.object(server, "urlopen") as open_url:
            result = server.generate_curve("un cubo", "3d")

        self.assertEqual(result["surface"], "box")
        self.assertEqual(len(result["curves"]), 12)
        for coordinate in ("x", "y", "z"):
            self.assertEqual(
                sum("t" in segment[coordinate] for segment in result["curves"]),
                4,
            )
        self.assertTrue(all(
            not segment["connectToPrevious"] for segment in result["curves"]
        ))
        open_url.assert_not_called()

    def test_validates_multiple_curves_and_connection_flag(self):
        response = valid_ai_response([
            curve_segment(),
            curve_segment(connect_to_previous=True),
        ])
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}):
            with patch.object(server, "urlopen", return_value=FakeResponse(response)):
                result = server.generate_curve("dos arcos unidos", "3d")

        self.assertEqual(len(result["curves"]), 2)
        self.assertTrue(result["curves"][1]["connectToPrevious"])

    def test_validates_parametric_surface_definition(self):
        response = valid_ai_response([curve_segment()])
        response["surface"] = "parametric"
        response["surfaceDefinition"] = {
            "x": "a * cos(u) * cos(v)",
            "y": "a * sin(u) * cos(v)",
            "z": "a * sin(v)",
            "uMin": "0",
            "uMax": "2 * pi",
            "vMin": "-pi / 2",
            "vMax": "pi / 2",
            "uSegments": 64,
            "vSegments": 32,
        }
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}):
            with patch.object(server, "urlopen", return_value=FakeResponse(response)):
                result = server.generate_curve("superficie esférica", "3d")

        self.assertEqual(result["surface"], "parametric")
        self.assertEqual(result["surfaceDefinition"]["uSegments"], 64)

    def test_rejects_parametric_surface_with_unknown_identifiers(self):
        response = valid_ai_response([curve_segment()])
        response["surface"] = "parametric"
        response["surfaceDefinition"] = {
            "x": "a * cos(u) * cos(v)",
            "y": "a * sin(u) * cos(v)",
            "z": "a * sin(v) + unknown",
            "uMin": "0",
            "uMax": "2 * pi",
            "vMin": "-pi / 2",
            "vMax": "pi / 2",
            "uSegments": 32,
            "vSegments": 16,
        }
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}):
            with patch.object(server, "urlopen", return_value=FakeResponse(response)):
                with self.assertRaisesRegex(RuntimeError, "superficie \\(z\\)"):
                    server.generate_curve("una superficie", "3d")

    def test_rejects_more_than_maximum_curves(self):
        response = valid_ai_response([
            curve_segment() for _ in range(server.MAX_CURVES + 1)
        ])
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}):
            with patch.object(server, "urlopen", return_value=FakeResponse(response)):
                with self.assertRaisesRegex(
                    RuntimeError, f"entre 1 y {server.MAX_CURVES}"
                ):
                    server.generate_curve("una figura compuesta", "3d")


if __name__ == "__main__":
    unittest.main()
