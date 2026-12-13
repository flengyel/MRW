"""Check a packaged extension against this checkout without importing its code."""
import argparse
import ast
from hashlib import sha256
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import tomllib
from xml.etree import ElementTree
from zipfile import ZipFile


ICON_FILENAME = 'media/mrw-icon.png'
ICON_ASSET = 'extension/' + ICON_FILENAME
HEX40 = re.compile(r'^[0-9a-f]{40}$')


def _python_package_version(init_file: Path) -> str:
    tree = ast.parse(init_file.read_text(encoding='utf-8'), filename=str(init_file))
    for node in tree.body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and target.id == '__version__':
                    if isinstance(node.value, ast.Constant) and isinstance(node.value.value, str):
                        return node.value.value
    raise ValueError(f'Missing string __version__ in {init_file}')


def _tracked_files(repository: Path, relative_root: str) -> list[Path] | None:
    if not (repository / '.git').exists():
        return None
    completed = subprocess.run(
        ['git', '-C', str(repository), 'ls-files', '-z', '--', relative_root],
        capture_output=True,
        check=True,
    )
    paths = []
    for raw in completed.stdout.split(b'\0'):
        if not raw:
            continue
        candidate = repository / raw.decode('utf-8')
        if candidate.is_file():
            paths.append(candidate)
    return paths


def _validate_build_info(build_info_file: Path, expected_version: str) -> dict:
    info = json.loads(build_info_file.read_text(encoding='utf-8'))
    if not isinstance(info, dict):
        raise ValueError('media/build-info.json must be a JSON object')
    if info.get('version') != expected_version:
        raise ValueError('media/build-info.json version must match the package version')
    commit = info.get('commit')
    if not isinstance(commit, str) or not HEX40.fullmatch(commit):
        raise ValueError('media/build-info.json commit must be a 40-character lowercase SHA-1')
    if info.get('localChanges') is not False:
        raise ValueError('media/build-info.json must record localChanges: false for release packages')
    return info


def verify_icon(package, extension):
    manifest = json.loads(package.read('extension/package.json'))
    if manifest.get('icon') != ICON_FILENAME:
        raise ValueError('Extension manifest must name the MRW icon')
    metadata = ElementTree.fromstring(package.read('extension.vsixmanifest'))
    assets = metadata.findall('.//{*}Asset[@Type="Microsoft.VisualStudio.Services.Icons.Default"]')
    if (metadata.findtext('.//{*}Metadata/{*}Icon') != ICON_ASSET
            or [a.get('Path') for a in assets] != [ICON_ASSET]):
        raise ValueError('VSIX metadata must expose the MRW icon')
    icon = package.read(ICON_ASSET)
    if icon != (extension / ICON_FILENAME).read_bytes():
        raise ValueError('Packaged MRW icon differs from the source image')
    return icon


def verify_diagnostics(archive: Path, repository: Path | None = None) -> dict:
    repository = repository or Path(__file__).resolve().parents[2]
    diagnostics = repository / 'diagnostics'
    extension = repository / 'vscode'
    manifest = json.loads((diagnostics / 'package.json').read_text(encoding='utf-8'))
    if (manifest.get('publisher') != 'flengyel' or manifest.get('name') != 'mrw-diagnostics'
            or manifest.get('main') != './src/extension.js' or manifest.get('extensionKind') != ['workspace']):
        raise ValueError('Diagnostics manifest has unexpected identity or entrypoint')
    if (diagnostics / 'LICENSE').read_bytes() != (repository / 'LICENSE').read_bytes():
        raise ValueError('Diagnostics LICENSE differs from the repository LICENSE')
    expected = {'extension/package.json', 'extension/readme.md', 'extension/LICENSE.txt',
                'extension.vsixmanifest', '[Content_Types].xml'}
    exact = {'extension/LICENSE.txt': diagnostics / 'LICENSE',
             'extension/readme.md': diagnostics / 'README.md'}
    src_files = _tracked_files(repository, 'diagnostics/src')
    if src_files is None:
        src_files = sorted((diagnostics / 'src').glob('*.js'))
    for path in src_files:
        if path.suffix == '.js':
            exact['extension/' + str(path.relative_to(diagnostics))] = path
    media_files = _tracked_files(repository, 'diagnostics/media')
    if media_files is None:
        media_files = sorted(p for p in (diagnostics / 'media').rglob('*') if p.is_file())
    for path in media_files:
        exact['extension/' + str(path.relative_to(diagnostics))] = path
    expected.update(exact)
    with ZipFile(archive) as package:
        names = [i.filename for i in package.infolist() if not i.is_dir()]
        if len(names) != len(set(names)) or set(names) != expected:
            raise ValueError(f'Unexpected/missing diagnostics package files: '
                             f'extra={sorted(set(names) - expected)}, '
                             f'missing={sorted(expected - set(names))}')
        if any(PurePosixPath(n).is_absolute() or '..' in PurePosixPath(n).parts for n in names):
            raise ValueError('Unsafe diagnostics archive path')
        packed = json.loads(package.read('extension/package.json'))
        if packed != manifest:
            raise ValueError('Packaged diagnostics manifest differs from source')
        if verify_icon(package, diagnostics) != (extension / ICON_FILENAME).read_bytes():
            raise ValueError('The Diagnostics VSIX and MRW extension icons differ')
        for name, source in exact.items():
            if package.read(name) != source.read_bytes():
                raise ValueError(f'Packaged diagnostics runtime bytes differ: {name}')
        return dict(archive=str(archive.resolve()), sha256=sha256(archive.read_bytes()).hexdigest(),
                    extension_id=f'{packed["publisher"]}.{packed["name"]}', version=packed['version'],
                    files={n: sha256(package.read(n)).hexdigest() for n in sorted(names)},
                    production_manifest_matches=True, runtime_bytes_match=True, development_files_excluded=True)


def verify(archive, repository: Path | None = None):
    repository = repository or Path(__file__).resolve().parents[2]
    extension = repository / 'vscode'
    manifest = json.loads((extension / 'package.json').read_text(encoding='utf-8'))
    metadata = tomllib.loads((repository / 'pyproject.toml').read_text(encoding='utf-8'))
    if metadata['project']['version'] != manifest['version']:
        raise ValueError('The Python distribution and the MRW extension must have the same version')
    if _python_package_version(repository / 'src/mrw/__init__.py') != manifest['version']:
        raise ValueError('src/mrw/__init__.py __version__ must match the package version')
    lockfile = json.loads((extension / 'package-lock.json').read_text(encoding='utf-8'))
    if (lockfile.get('version') != manifest['version']
            or lockfile.get('packages', {}).get('', {}).get('version') != manifest['version']):
        raise ValueError('vscode/package-lock.json version must match the package version')
    _validate_build_info(extension / 'media/build-info.json', manifest['version'])
    containers = manifest.get('contributes', {}).get('viewsContainers', {}).get('activitybar', [])
    mrw_container = next((item for item in containers if item.get('id') == 'mrw'), {})
    if mrw_container.get('title') != f'MRW {manifest["version"]}':
        raise ValueError('MRW Activity Bar title must match the package version')
    expected = {'extension/package.json', 'extension/readme.md', 'extension/LICENSE.txt',
                'extension.vsixmanifest', '[Content_Types].xml'}
    exact = {'extension/LICENSE.txt': repository / 'LICENSE',
             'extension/python/bridge.py': extension / 'python/bridge.py'}
    js_files = _tracked_files(repository, 'vscode/src')
    if js_files is None:
        js_files = sorted(p for p in (extension / 'src').rglob('*.js') if p.is_file())
    for path in js_files:
        if path.suffix == '.js':
            exact['extension/' + str(path.relative_to(extension))] = path
    media_files = _tracked_files(repository, 'vscode/media')
    if media_files is None:
        media_files = sorted(p for p in (extension / 'media').rglob('*') if p.is_file())
    for path in media_files:
        exact['extension/' + str(path.relative_to(extension))] = path
    registry = json.loads((repository/'src/mrw/data/route_runtime.json').read_text(encoding='utf-8'))
    engine = registry['engines'][registry['current']]
    for name, entry in engine['sources'].items():
        source = repository/entry['source']
        staged = extension/'media/route-engine'/name
        if sha256(source.read_bytes()).hexdigest() != entry['sha256'] or staged.read_bytes()!=source.read_bytes():
            raise ValueError('Packaged route runtime differs from authoritative source: '+name)
        exact['extension/' + str(staged.relative_to(extension))] = staged
    euclid_staged = extension / 'media/euclid-grounds.md'
    if euclid_staged.read_bytes() != (repository/'docs/JUSTIFICATION_EUCLID_EXAMPLE.md').read_bytes():
        raise ValueError('Packaged Euclid walkthrough differs from current guide')
    exact['extension/' + str(euclid_staged.relative_to(extension))] = euclid_staged
    notice = json.loads((extension / 'media/katex/NOTICE.json').read_text(encoding='utf-8'))
    if notice['version'] != manifest['devDependencies']['katex']:
        raise ValueError('Bundled math renderer differs from its pinned build dependency')
    for name, expected_digest in notice['files'].items():
        if sha256((extension / 'media/katex' / name).read_bytes()).hexdigest() != expected_digest:
            raise ValueError('Bundled math renderer or license bytes changed')
    markdown = json.loads((extension / 'media/markdown-it/NOTICE.json').read_text(encoding='utf-8'))
    if markdown['version'] != manifest['devDependencies']['markdown-it']:
        raise ValueError('Bundled Markdown parser differs from its pinned dependency')
    for name, expected_digest in markdown['files'].items():
        if sha256((extension / 'media/markdown-it' / name).read_bytes()).hexdigest() != expected_digest:
            raise ValueError('Bundled Markdown parser or license bytes changed')
    scheduler = json.loads((extension / 'media/fsrs/NOTICE.json').read_text(encoding='utf-8'))
    if scheduler['version'] != manifest['devDependencies']['ts-fsrs']:
        raise ValueError('Bundled scheduler differs from its pinned build dependency')
    for name, expected_digest in scheduler['files'].items():
        if sha256((extension / 'media/fsrs' / name).read_bytes()).hexdigest() != expected_digest:
            raise ValueError('Bundled scheduler or license bytes changed')
    py_files = _tracked_files(repository, 'src/mrw')
    if py_files is None:
        py_files = sorted(p for p in (repository / 'src/mrw').rglob('*') if p.is_file() and '__pycache__' not in p.parts)
    for path in py_files:
        if path.suffix in ('.py', '.json') and '__pycache__' not in path.parts:
            exact['extension/python/mrw/' + str(path.relative_to(repository / 'src/mrw'))] = path
    quiver = json.loads((repository / 'src/mrw/quiver.json').read_text(encoding='utf-8'))
    if sha256(quiver['tex'].encode()).hexdigest() != 'dd729a5bcfbd66d154d643f832f5003f7ff91dbcd1a925d4014ba9d3aec576cc' or 'MIT License' not in quiver['license']:
        raise ValueError('Bundled Quiver package or attribution changed')
    expected.update(exact)
    with ZipFile(archive) as package:
        names = [i.filename for i in package.infolist() if not i.is_dir()]
        if len(names) != len(set(names)) or set(names) != expected:
            raise ValueError(f'Unexpected/missing package files: extra={sorted(set(names) - expected)}, '
                             f'missing={sorted(expected - set(names))}')
        if any(PurePosixPath(n).is_absolute() or '..' in PurePosixPath(n).parts for n in names):
            raise ValueError('Unsafe archive path')
        packed = json.loads(package.read('extension/package.json'))
        if packed != manifest or packed['main'] != './src/extension.js' or packed['extensionKind'] != ['workspace']:
            raise ValueError('Packaged manifest differs from production')
        if verify_icon(package, extension) != (repository / 'diagnostics' / ICON_FILENAME).read_bytes():
            raise ValueError('The MRW extension and Diagnostics icons differ')
        for name, source in exact.items():
            if package.read(name) != source.read_bytes():
                raise ValueError(f'Packaged runtime bytes differ: {name}')
        readme_text = package.read('extension/readme.md').decode('utf-8')
        if manifest['version'] not in readme_text:
            raise ValueError('Packaged extension/readme.md does not reference the package version')
        return dict(archive=str(archive.resolve()), sha256=sha256(archive.read_bytes()).hexdigest(),
                    extension_id=f'{packed["publisher"]}.{packed["name"]}', version=packed['version'],
                    files={n: sha256(package.read(n)).hexdigest() for n in sorted(names)},
                    production_manifest_matches=True, runtime_bytes_match=True, development_files_excluded=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('vsix', type=Path)
    parser.add_argument('--diagnostics', type=Path, help='also verify the diagnostics VSIX inventory, bytes and icon')
    args = parser.parse_args()
    result = verify(args.vsix)
    if args.diagnostics:
        result['diagnostics'] = verify_diagnostics(args.diagnostics)
        result['diagnostics_icon_verified'] = True
    print(json.dumps(result, indent=2, sort_keys=True))
