"""Verification checks for vscode/scripts/verify-vsix.py."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'vscode/scripts/verify-vsix.py'


def _load_verifier():
    spec = importlib.util.spec_from_file_location('mrw_verify_vsix', SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _write_diagnostics_vsix(destination: Path, *, extra: dict[str, bytes] | None = None,
                            overrides: dict[str, bytes] | None = None) -> Path:
    diagnostics = ROOT / 'diagnostics'
    vsixmanifest = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<PackageManifest xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">'
        '<Metadata><Icon>extension/media/mrw-icon.png</Icon></Metadata>'
        '<Assets><Asset Type="Microsoft.VisualStudio.Services.Icons.Default" '
        'Path="extension/media/mrw-icon.png" /></Assets>'
        '</PackageManifest>'
    ).encode('utf-8')
    entries: dict[str, bytes] = {
        '[Content_Types].xml': b'<Types/>',
        'extension.vsixmanifest': vsixmanifest,
        'extension/package.json': (diagnostics / 'package.json').read_bytes(),
        'extension/readme.md': (diagnostics / 'README.md').read_bytes(),
        'extension/LICENSE.txt': (diagnostics / 'LICENSE').read_bytes(),
        'extension/media/mrw-icon.png': (diagnostics / 'media/mrw-icon.png').read_bytes(),
        'extension/src/extension.js': (diagnostics / 'src/extension.js').read_bytes(),
        'extension/src/reports.js': (diagnostics / 'src/reports.js').read_bytes(),
    }
    if overrides:
        entries.update(overrides)
    if extra:
        entries.update(extra)
    with ZipFile(destination, 'w') as archive:
        for name, data in entries.items():
            archive.writestr(name, data)
    return destination


class VerifyVsixTests(unittest.TestCase):
    def setUp(self) -> None:
        self.verifier = _load_verifier()

    def test_python_version_and_build_info_validation(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            init_file = base / '__init__.py'
            init_file.write_text('__version__ = "0.24.20"\n', encoding='utf-8')
            self.assertEqual(self.verifier._python_package_version(init_file), '0.24.20')
            init_file.write_text('__version__ = 123\n', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, '__version__'):
                self.verifier._python_package_version(init_file)

            build_info = base / 'build-info.json'
            valid = {'version': '0.24.20', 'commit': 'a' * 40, 'localChanges': False}
            build_info.write_text(json.dumps(valid), encoding='utf-8')
            self.assertEqual(self.verifier._validate_build_info(build_info, '0.24.20'), valid)

            for bad, pattern in [
                ({**valid, 'version': '0.24.19'}, 'version'),
                ({**valid, 'commit': 'not-a-sha'}, 'commit'),
                ({**valid, 'localChanges': True}, 'localChanges'),
            ]:
                build_info.write_text(json.dumps(bad), encoding='utf-8')
                with self.assertRaisesRegex(ValueError, pattern):
                    self.verifier._validate_build_info(build_info, '0.24.20')

    def test_verify_diagnostics_checks_inventory_bytes_license_and_rejects_test_files(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            good = _write_diagnostics_vsix(base / 'good.vsix')
            report = self.verifier.verify_diagnostics(good, ROOT)
            self.assertEqual(report['extension_id'], 'flengyel.mrw-diagnostics')
            self.assertTrue(report['runtime_bytes_match'])
            self.assertTrue(report['development_files_excluded'])

            with_tests = _write_diagnostics_vsix(
                base / 'with-tests.vsix',
                extra={'extension/test/reports.test.js': b'test\n'},
            )
            with self.assertRaisesRegex(ValueError, 'Unexpected/missing diagnostics package files'):
                self.verifier.verify_diagnostics(with_tests, ROOT)

            tampered_js = _write_diagnostics_vsix(
                base / 'tampered-js.vsix',
                overrides={'extension/src/reports.js': b'// modified\n'},
            )
            with self.assertRaisesRegex(ValueError, 'runtime bytes differ'):
                self.verifier.verify_diagnostics(tampered_js, ROOT)

            tampered_license = _write_diagnostics_vsix(
                base / 'tampered-license.vsix',
                overrides={'extension/LICENSE.txt': b'Other License\n'},
            )
            with self.assertRaisesRegex(ValueError, 'runtime bytes differ'):
                self.verifier.verify_diagnostics(tampered_license, ROOT)

            tampered_manifest = _write_diagnostics_vsix(
                base / 'tampered-manifest.vsix',
                overrides={'extension/package.json': b'{"name":"mrw-diagnostics","version":"9.9.9"}'},
            )
            with self.assertRaisesRegex(ValueError, 'manifest differs'):
                self.verifier.verify_diagnostics(tampered_manifest, ROOT)

    def test_verify_rejects_mismatched_init_lockfile_and_build_info(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            dummy = Path(temp) / 'dummy.vsix'
            with patch.object(self.verifier, '_python_package_version', return_value='0.0.0'):
                with self.assertRaisesRegex(ValueError, '__init__.py'):
                    self.verifier.verify(dummy, ROOT)

            real_read = Path.read_text

            def fake_lock(path: Path, *args, **kwargs):
                if path.name == 'package-lock.json':
                    return json.dumps({'name': 'mrw', 'version': '0.0.0', 'packages': {'': {'version': '0.0.0'}}})
                return real_read(path, *args, **kwargs)

            with patch.object(Path, 'read_text', autospec=True, side_effect=fake_lock):
                with self.assertRaisesRegex(ValueError, 'package-lock.json'):
                    self.verifier.verify(dummy, ROOT)

            current_version = json.loads((ROOT / 'vscode/package.json').read_text(encoding='utf-8'))['version']

            def fake_build_info(path: Path, *args, **kwargs):
                if path.name == 'build-info.json':
                    return json.dumps({'version': current_version, 'commit': 'a' * 40, 'localChanges': True})
                return real_read(path, *args, **kwargs)

            with patch.object(Path, 'read_text', autospec=True, side_effect=fake_build_info):
                with self.assertRaisesRegex(ValueError, 'localChanges'):
                    self.verifier.verify(dummy, ROOT)

    def test_tracked_files_ignores_untracked_working_tree_files(self) -> None:
        tracked = self.verifier._tracked_files(ROOT, 'vscode/src')
        self.assertIsNotNone(tracked)
        self.assertTrue(any(p.name == 'extension.js' for p in tracked))
        self.assertFalse(any(p.name == 'CLAUDE.md' for p in tracked))


if __name__ == '__main__':
    unittest.main()
