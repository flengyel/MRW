"""Request-local location adapters. Never change immutable record bytes."""
from contextvars import ContextVar
from pathlib import Path

CURRENT = ContextVar('mrw_artifact_context', default=None)
COORDINATED = ContextVar('mrw_artifact_coordination', default=False)
PUBLICATION_HOMES = ContextVar('mrw_publication_homes', default=frozenset())


def read_location(path):
    context = CURRENT.get()
    return context.read_location(Path(path)) if context else Path(path)


def lock_location(root):
    context = CURRENT.get()
    return context.runtime / 'publication-locks' if context else root


def managed_output_parent_ready(parent: Path) -> bool:
    context = CURRENT.get()
    return (context is not None and context.payload is not None
            and parent == context.payload / 'model-calls'
            and not parent.is_symlink() and not parent.exists()
            and context.payload.is_dir())


def reference_scopes(store):
    context = CURRENT.get()
    if context and context.identity:
        project = context.project(str(store.root))
        from hashlib import sha256
        current = sha256(('mrw-store-v1\0' + context.identity['id'] + '\0' + project['id']).encode()).hexdigest()
        return current, {current, *project['reference_scopes']}
    from hashlib import sha256
    current = sha256((str(store.root) + '\0' + str(store.base)).encode('utf-8')).hexdigest()
    return current, {current}


def stable_paths(value):
    context = CURRENT.get()
    if context is None or context.payload is None:
        return value
    if isinstance(value, dict):
        # Translate explicit operational locators, never source provenance or
        # human prose merely because it happens to begin with a directory name.
        return {k: (v if k == 'outline' else stable_paths(v)
                    if isinstance(v, (dict, list)) or k in ('path', 'store') else v)
                for k, v in value.items()}
    if isinstance(value, list):
        return [stable_paths(v) if isinstance(v, (dict, list)) else v for v in value]
    if isinstance(value, str) and value.startswith(str(context.payload) + '/'):
        return str(Path(context.identity['original_home']) / Path(value).relative_to(context.payload))
    return value
