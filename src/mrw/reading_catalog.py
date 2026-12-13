"""Small coordinated catalogues owned by optional reading companions."""
from hashlib import sha256

from .artifact_context import CURRENT
from .local_files import read_bounded
from .mutable_files import private_directory, save_mutable
from .outline_primitives import encoded, fields, local_path
from .workspace import strict_json

CATALOG_LIMIT = 8 * 1024 * 1024


def digest(value):
    return sha256(encoded(value)).hexdigest()


class ReadingCatalog:
    def __init__(self, store, root, family, validate):
        self.root = local_path(root)
        self.base = local_path(store)
        self.family = family
        self.validate = validate
        current = CURRENT.get()
        managed = current is not None and current.identity is not None
        if (self.root.resolve() != self.root or self.base.resolve() != self.base
                or (self.base.is_relative_to(self.root) and not managed)):
            raise ValueError('Reading records require canonical private project storage')
        self.path = self.base / 'catalog.json'
        self.raw = None
        try:
            self.raw = read_bounded(self.path, CATALOG_LIMIT, family + ' catalogue')
        except FileNotFoundError:
            self.rows = {}
        else:
            packet = strict_json(self.raw)
            fields(packet, {'schema', 'version', 'project_root', 'rows'}, family + ' catalogue')
            if (packet['schema'] != 'mrw.' + family or type(packet['version']) is not int
                    or packet['version'] != 1 or packet['project_root'] != str(self.root)):
                raise ValueError('Reading catalogue version or project differs')
            self.rows = packet['rows']
            self.validate(self.rows)

    def outline_store(self):
        from .source_outlines import OutlineStore
        key = sha256(str(self.root).encode()).hexdigest()
        return OutlineStore(str(self.base.parent / ('outlines-' + key)), str(self.root))

    def save(self):
        self.validate(self.rows)
        raw = encoded(dict(schema='mrw.' + self.family, version=1, project_root=str(self.root), rows=self.rows))
        if raw == self.raw:
            return
        if len(raw) > CATALOG_LIMIT:
            raise ValueError('The reading catalogue exceeds 8 MiB')
        private_directory(self.base)
        save_mutable(self.path, raw, previous=self.raw, lock_root=self.base / 'locks')
