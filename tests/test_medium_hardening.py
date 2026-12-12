"""Focused regression tests for Medium Python core reliability, storage, and performance fixes."""
from __future__ import annotations

import http.client
import json
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch

from mrw import artifact_storage
from mrw.clowder_adapter import math_tokens
from mrw.correspondence_records import Store as CorrespondenceStore
from mrw.documentary_warrant import DocumentaryWarrantError, _hash_regular_file, parse_lean_request
from mrw.kerodon_import import fetch as kerodon_fetch
from mrw.lean_correspondence import validate as validate_lean_facts
from mrw.model_projection import ModelProjectionError, parse_terminal_model_call
from mrw.source_plugins import Acquisition, BUILTINS
from mrw.stacks_import import fetch as stacks_fetch
from mrw.stacks_tex import display_tokens


class MediumHardeningTests(unittest.TestCase):
    def test_m1_and_m5_stacks_tex_linear_and_backslash_parity(self) -> None:
        large = ('word ' * 40000) + r'$a\\$ and $$b\\$$ and \[c\\\] and $x\$y$'
        started = time.monotonic()
        tokens, warning = display_tokens(large, {})
        elapsed = time.monotonic() - started
        self.assertIsNone(warning)
        self.assertLess(elapsed, 2.0, f'Expected linear parse, took {elapsed:.2f}s')
        maths = [t for t in tokens if t['kind'] == 'math']
        self.assertEqual([m['text'] for m in maths], [r'a\\', r'b\\', r'c\\', r'x\$y'])
        self.assertEqual([m['display'] for m in maths], [False, True, True, False])

    def test_m5_clowder_math_tokens_backslash_parity(self) -> None:
        warnings: set[str] = set()
        tokens = list(math_tokens(r'Keep \$lit\$ and $a\\$ and $$b\\$$ and \[c\\\]', warnings))
        self.assertEqual(warnings, set())
        maths = [t['text'] for t in tokens if t['kind'] == 'math']
        self.assertEqual(maths, [r'a\\', r'b\\', r'c\\'])

    def test_m2_stacked_linux_mounts_select_topmost_entry(self) -> None:
        mountinfo = (
            '20 1 8:1 / / rw,relatime - ext4 /dev/sda1 rw\n'
            '40 20 8:2 / /mnt/work rw,relatime - ext4 /dev/sdb1 rw\n'
            '55 40 0:42 / /mnt/work rw,relatime - tmpfs tmpfs rw\n'
        )
        with patch.object(Path, 'read_text', return_value=mountinfo):
            mounted = artifact_storage.filesystem(Path('/mnt/work/store'))
        self.assertEqual(mounted, {'type': 'tmpfs', 'mount': '/mnt/work'})

    def test_m6_http_exception_is_wrapped_as_value_error(self) -> None:
        class _BrokenOpener:
            def open(self, *_args, **_kwargs):
                raise http.client.IncompleteRead(b'partial')

        with patch('mrw.kerodon_import.build_opener', return_value=_BrokenOpener()):
            with self.assertRaisesRegex(ValueError, 'Kerodon download failed'):
                kerodon_fetch('https://kerodon.net/tag/0004', 1024)
        with patch('mrw.stacks_import.build_opener', return_value=_BrokenOpener()):
            with self.assertRaisesRegex(ValueError, 'Stacks download failed'):
                stacks_fetch('https://api.github.com/repos/stacks/stacks-project/git/ref/heads/master', 1024)
        with patch('mrw.source_plugins.build_opener', return_value=_BrokenOpener()):
            with self.assertRaisesRegex(ValueError, 'Source download failed'):
                Acquisition(BUILTINS[1]).fetch('page.html', 'https://kerodon.net/tag/0004', 1024)

    def test_m7_deeply_nested_json_arrays_raise_domain_error_not_recursion_error(self) -> None:
        nested_list = '[' * 300 + ']' * 300
        raw_call = (
            '{"schema":"mrw.model-call","schema_version":1,"id":"c1","initiated_by":"r",'
            '"target":{"kind":"Problem","id":"p1"},"purpose":"general_question","request_text":"q",'
            '"context_refs":[],"provider":"openai","requested_model":"gpt-5","resolved_model":null,'
            '"adapter_version":"1","requested_at":"2026-09-01T00:00:00Z",'
            '"completed_at":"2026-09-01T00:00:00Z","finalized_at":"2026-09-01T00:00:00Z",'
            '"status":"failed","raw_response":null,"raw_response_digest":null,"response_id":null,'
            f'"in_reply_to":null,"effective_input":{nested_list},"limits":{{}},"settings":{{}}}}'
        ).encode('utf-8')
        with self.assertRaises(ModelProjectionError):
            parse_terminal_model_call(raw_call)

        nested_assertion = '["model-produced-v1",' + '[' * 1500 + ']' * 1500 + ',"' + 'a' * 64 + '",0,1,"r","' + 'b' * 64 + '"]'
        fixture = json.loads((Path(__file__).resolve().parents[1] / 'lean/mechanical_request.json').read_text('utf-8'))
        fixture['claim']['assertion'] = nested_assertion
        with self.assertRaises(DocumentaryWarrantError):
            parse_lean_request(json.dumps(fixture).encode('utf-8'))

    def test_m4_hash_regular_file_rejects_symlinked_parent_directory(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp).resolve()
            real_dir = base / 'real'
            real_dir.mkdir()
            real_file = real_dir / 'checker'
            real_file.write_bytes(b'abc')
            link_dir = base / 'linked'
            link_dir.symlink_to(real_dir)
            with self.assertRaisesRegex(DocumentaryWarrantError, 'non-symlink'):
                _hash_regular_file(link_dir / 'checker', 'checker binary')

    def test_m8_correspondence_validate_reading_rejects_missing_keys_and_bad_timestamps(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            store = CorrespondenceStore(Path(temp) / 'store', '/proj')
            with self.assertRaises(ValueError):
                store._validate_reading({'stage': 'saved'})
            with self.assertRaises(ValueError):
                store._validate_reading({
                    'schema': 'mrw.correspondence-reading', 'version': 1, 'project_root': '/proj',
                    'id': 'r1', 'at': '2026-09-01T00:00:00Z', 'review': 'rev1', 'prior': 'p0',
                    'stage': 'saved', 'reviewer': 'Second', 'reconstruction': 'My summary',
                    'saved_at': None,
                })

    def test_m9_lean_correspondence_validate_requires_config_files_and_manifest_match(self) -> None:
        base_facts = {
            'version': 1,
            'project': '/proj',
            'module': 'Foo',
            'declaration': 'Foo.bar',
            'missing': True,
            'derived_from': {
                'toolchain': 'leanprover/lean4:v4.32.2',
                'manifest_digest': 'a' * 64,
                'commit': 'b' * 40,
                'inputs': [
                    {'path': '/proj/lean-toolchain', 'digest': 'c' * 64},
                    {'path': '/proj/lake-manifest.json', 'digest': 'a' * 64},
                    {'path': '/proj/lakefile.toml', 'digest': 'd' * 64},
                ],
            },
        }
        validate_lean_facts(base_facts)

        # Missing lean-toolchain
        no_toolchain = json.loads(json.dumps(base_facts))
        no_toolchain['derived_from']['inputs'] = no_toolchain['derived_from']['inputs'][1:]
        with self.assertRaisesRegex(ValueError, 'provenance'):
            validate_lean_facts(no_toolchain)

        # Mismatched manifest_digest
        bad_manifest = json.loads(json.dumps(base_facts))
        bad_manifest['derived_from']['manifest_digest'] = 'f' * 64
        with self.assertRaisesRegex(ValueError, 'provenance'):
            validate_lean_facts(bad_manifest)


if __name__ == '__main__':
    unittest.main()
