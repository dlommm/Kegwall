import importlib.util
import io
from pathlib import Path
import tempfile
import unittest

DEPLOY = Path(__file__).resolve().parents[2] / 'deploy/debian/native-display'


def load_module(name):
    spec = importlib.util.spec_from_file_location(name, DEPLOY / f'{name}.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


agent = load_module('agent')
backlight = load_module('backlight')


class BacklightTests(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.root = Path(workspace.name)
        self.baseline = self.root / 'baseline.json'

    def device(self, name, kind):
        node = self.root / name
        node.mkdir()
        for key, value in {'type': kind, 'brightness': '60', 'max_brightness': '100', 'bl_power': '0'}.items():
            (node / key).write_text(value)
        return node

    def test_selects_unique_raw_or_explicit_device(self):
        acpi = self.device('firmware', 'firmware')
        raw = self.device('raw', 'raw')
        self.assertEqual(backlight.select_device(self.root, ''), raw)
        self.assertEqual(backlight.select_device(self.root, acpi.name), acpi)
        self.device('second-raw', 'raw')
        self.assertIsNone(backlight.select_device(self.root, ''))
        self.assertIsNone(backlight.select_device(self.root, 'missing'))

    def test_preserves_original_across_crash_and_uses_new_manual_brightness(self):
        node = self.device('panel', 'raw')
        provider = backlight.Backlight(node, 20, self.baseline)
        self.assertEqual(provider.apply('screensaver')['brightness'], 12)
        self.assertEqual(provider.apply('off')['power'], 4)
        restarted = backlight.Backlight(node, 20, self.baseline)
        self.assertEqual(restarted.apply('active')['brightness'], 60)
        self.assertEqual(backlight.number(node, 'bl_power'), 0)
        self.assertFalse(self.baseline.exists())

        backlight.write_number(node, 'brightness', 40)
        self.assertEqual(restarted.apply('screensaver')['brightness'], 8)
        self.assertEqual(restarted.apply('active')['brightness'], 40)

    def test_rejects_unrecognized_stages_without_writing(self):
        node = self.device('panel', 'raw')
        with self.assertRaises(ValueError):
            backlight.Backlight(node, 20, self.baseline).apply('unknown')
        self.assertEqual(backlight.number(node, 'brightness'), 60)
        self.assertEqual(backlight.number(node, 'bl_power'), 0)


class AgentTests(unittest.TestCase):
    def test_parses_heartbeat_and_stage(self):
        response = io.BytesIO(b': ping\n\ndata: {"state":"off"}\n\n')
        self.assertEqual(list(agent.lines(response)), [b': ping', b'data: {"state":"off"}'])

    def test_rejects_oversized_sse_lines(self):
        with self.assertRaises(ValueError):
            list(agent.lines(io.BytesIO(b'data: ' + b'x' * 2050)))


if __name__ == '__main__':
    unittest.main()
