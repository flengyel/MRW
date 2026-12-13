"""Explicit isolated TeX diagram rendering and retained, exact-code SVG views.

Opening a note only partitions text and reads an existing rendering. It never
discovers tools, compiles, rewrites annotations or creates mathematical evidence.
"""
from hashlib import sha256
import base64
import math
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET

from .local_files import read_bounded
from .mutable_files import save_mutable
from .outline_primitives import encoded, fields, identity, now, revision, text
from .outline_view import EnrichedOutlineStore as OutlineStore
from .reader_diagrams_view import (
    MAX_CODE,
    MAX_INDEX,
    MAX_RENDERS,
    RENDERERS,
    SCHEMA,
    SVG_NS,
    XLINK,
    _index,
    _svg,
    checked_svg,
    dark_view,
    enrich,
    fragments,
    validate_retained,
)
from .source_spans import MAX_SOURCE
from .workspace import strict_json

MAX_SECONDS = 20


def _tool(name):
    found = shutil.which(name)
    if not found:
        raise ValueError('Render diagram requires pdfLaTeX, Poppler (pdftocairo/pdfinfo) and bubblewrap on the Linux workspace host')
    path = Path(found).absolute()
    if not path.resolve().is_relative_to('/usr') or not path.resolve().read_bytes().startswith(b'\x7fELF'):
        raise ValueError('Diagram rendering requires trusted system tools under /usr, without command wrappers')
    if name == 'pdflatex' and path.resolve().name not in ('pdftex', 'pdflatex'):
        raise ValueError('Diagram rendering supports the installed pdfLaTeX engine only')
    if name != 'pdflatex' and path.resolve().name != name:
        raise ValueError('Diagram rendering requires the named installed system tool, without executable aliases')
    return str(path)


def _limits():
    import resource
    resource.setrlimit(resource.RLIMIT_CPU, (15, 15))
    resource.setrlimit(resource.RLIMIT_FSIZE, (16 * 1024 * 1024,) * 2)
    resource.setrlimit(resource.RLIMIT_AS, (1024 * 1024 * 1024,) * 2)
    resource.setrlimit(resource.RLIMIT_NOFILE, (128, 128))


def _sandbox(bwrap, directory, executable, arguments):
    command = [bwrap, '--unshare-all', '--die-with-parent', '--ro-bind', '/usr', '/usr',
               '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib',
               '--symlink', 'usr/lib64', '/lib64', '--proc', '/proc', '--dev', '/dev',
               '--tmpfs', '/tmp', '--dir', '/etc', '--dir', '/var', '--dir', '/var/lib', '--dir', '/var/cache']
    for path in ('/etc/texmf', '/etc/fonts', '/etc/ld.so.cache', '/var/lib/texmf', '/var/cache/fontconfig'):
        if Path(path).exists():
            command += ['--ro-bind', path, path]
    command += ['--bind', str(directory), '/work', '--chdir', '/work', '--clearenv',
                '--setenv', 'PATH', '/usr/bin:/bin', '--setenv', 'LANG', 'C.UTF-8',
                '--setenv', 'TEXMFHOME', '/nonexistent', '--setenv', 'TEXMFLOCAL', '/nonexistent',
                '--setenv', 'openin_any', 'p', '--setenv', 'openout_any', 'p', executable, *arguments]
    return command


def _run(command, directory, deadline, logfile):
    with logfile.open('wb') as log:
        os.fchmod(log.fileno(), 0o600)
        child = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                 cwd=directory, env={}, start_new_session=True, preexec_fn=_limits)
        try:
            while child.poll() is None:
                files = [p for p in directory.rglob('*') if p.is_file()]
                total_bytes = 0
                for p in files:
                    try:
                        total_bytes += p.stat().st_size
                    except FileNotFoundError:
                        continue
                if time.monotonic() > deadline or len(files) > 128 or total_bytes > 48 * 1024 * 1024:
                    raise ValueError('Diagram rendering exceeded its time or output limit; no rendering was installed')
                time.sleep(.03)
            if child.returncode:
                tail = read_bounded(logfile, 16 * 1024 * 1024, 'diagram diagnostic').decode('utf-8', 'replace')[-2000:]
                raise ValueError('Diagram render failed; previous output is preserved. ' + tail)
        finally:
            if child.poll() is None:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            child.wait()


def _renderer_for(diagram_format):
    if not isinstance(diagram_format, str) or diagram_format not in RENDERERS:
        raise ValueError('Unsupported diagram format; use a tikz or xymatrix fence')
    return RENDERERS[diagram_format]


def compile_diagram(code, diagram_format='tikz'):
    _renderer_for(diagram_format)
    text(code, 'Diagram block', MAX_CODE)
    if not code.strip():
        raise ValueError('The diagram block is empty')
    if not sys.platform.startswith('linux'):
        raise ValueError('Explicit diagram rendering requires a Linux/WSL workspace host; retained diagrams remain readable')
    compiler, converter, inspector, bwrap = (_tool(n) for n in ('pdflatex', 'pdftocairo', 'pdfinfo', 'bwrap'))
    # Preserve preambles in complete bodies and wrap bare diagram code.
    if '\\begin{document}' not in code:
        code = '\\begin{document}\n' + code + '\n\\end{document}\n'
    if diagram_format == 'tikz':
        # Display equations need vertical mode rather than the TikZ preview box.
        options = 'varwidth,border=3pt' if re.search(r'\\begin\{(?:equation|align|gather)\*?\}', code) else 'tikz,border=3pt'
        packages = '\\usepackage{tikz-cd}\n'
        quiver = bool(re.search(r'\bcurve\s*=|\\usepackage(?:\[[^\]]*\])?\{quiver\}', code))
    else:
        # A bare matrix uses standalone's tight box. Display math needs varwidth.
        display = re.search(r'\\\[|\$\$|\\begin\{(?:displaymath|equation|align|gather)\*?\}', code)
        options = 'varwidth,border=3pt' if display else 'border=3pt'
        packages = '\\usepackage[all]{xy}\n'
        quiver = False
    document = ('\\documentclass[' + options + ']{standalone}\n'
                '\\usepackage{amsmath,amssymb}\n' + packages +
                ('\\usepackage{quiver}\n' if quiver else '') + code)
    deadline = time.monotonic() + MAX_SECONDS
    with tempfile.TemporaryDirectory(prefix='mrw-diagram-') as temporary:
        directory = Path(temporary)
        if quiver:
            package = strict_json((Path(__file__).with_name('quiver.json')).read_bytes())
            raw = package['tex'].encode('utf-8')
            if sha256(raw).hexdigest() != 'dd729a5bcfbd66d154d643f832f5003f7ff91dbcd1a925d4014ba9d3aec576cc':
                raise ValueError('Invalid Quiver package')
            (directory / 'quiver.sty').write_bytes(raw)
        (directory / 'diagram.tex').write_text(document, encoding='utf-8')
        (directory / 'diagram.tex').chmod(0o600)
        _run(_sandbox(bwrap, directory, compiler, ['-interaction=nonstopmode', '-halt-on-error',
             '-no-shell-escape', '-no-parse-first-line', 'diagram.tex']), directory, deadline, directory / 'tex.log')
        _run(_sandbox(bwrap, directory, inspector, ['diagram.pdf']), directory, deadline, directory / 'pdf-info.log')
        pdf_info = read_bounded(directory / 'pdf-info.log', MAX_SOURCE, 'diagram PDF metadata').decode('utf-8', 'replace')
        pages = re.findall(r'^Pages:\s+(\d+)\s*$', pdf_info, re.M)
        if not pages or pages[-1] != '1':
            raise ValueError('Use one diagram page per block; split multiple pages into separate fenced blocks. No partial diagram was installed')
        _run(_sandbox(bwrap, directory, converter, ['-svg', 'diagram.pdf', 'diagram.svg']),
             directory, deadline, directory / 'svg.log')
        raw = checked_svg(read_bounded(directory / 'diagram.svg', MAX_SOURCE, 'rendered diagram'))
    tools = {Path(p).name: sha256(Path(p).resolve().read_bytes()).hexdigest() for p in (compiler, converter)}
    return raw, tools


def diagram_action(request):
    store = OutlineStore(request['store'], request['project_root'], request['id'])
    store.expect(request['revision'])
    store.require_active()
    annotation = identity(request['annotation']); expected = revision(request['code'])
    diagram_format = request.get('format', 'tikz')
    renderer = _renderer_for(diagram_format)
    notes = store.state['annotations'] + [n for r in store.state['regions'] for n in r['annotations']]
    note = next((n for n in notes if n['id'] == annotation), None)
    if note is None:
        raise ValueError('The saved annotation is missing; save/reopen it before rendering')
    block = next((b for b in fragments(note['text']) if b['kind'] == diagram_format and b['key'] == expected), None)
    if block is None:
        raise ValueError('The exact saved diagram block changed; save/reopen it before rendering')
    path, previous, value = _index(store)
    validate_retained(store)
    target = (annotation, expected, renderer)
    others = [r for r in value['renders'] if (r['annotation'], r['code'], r['renderer']) != target]
    if len(others) >= MAX_RENDERS:
        raise ValueError('This outline already retains its maximum 128 diagram renderings')
    svg, tools = compile_diagram(block['code'], diagram_format)
    item = dict(annotation=annotation, code=expected, svg=sha256(svg).hexdigest(), renderer=renderer, at=now(), tools=tools)
    value['renders'] = others + [item]
    candidate = encoded(value)
    if len(candidate) > MAX_INDEX:
        raise ValueError('Retained diagram index exceeds its size limit')
    try:
        store.retain(svg)
        save_mutable(path, candidate, previous=previous, lock_root=store.base / 'locks')
    except (OSError, ValueError) as exc:
        return dict(blocked=True, write_error=str(exc))
    return store.view()
