"""Explicit user registrations for source protocol v1. No workspace discovery.

Adapters are trusted installed Python code. Profiles are validated data. The
core supplies bounded fetching and owns all retained storage and citations.
"""
import http.client
import importlib.metadata
import re
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from .source_specs import (
    API,
    BUILTINS,
    CAPABILITIES,
    CLOWDER_ALIAS,
    CLOWDER_ORIGIN,
    LIMIT,
    NAMESPACE,
    RegistryBase,
    builtin,
    encode_item,
    manifest,
    normalize,
    page_url,
    parse_qualified,
    qualified,
    registry_path,
    resource_limit,
)


class Registry(RegistryBase):
    def adapter(self, source):
        entry = self.sources.get(source)
        if not entry or not entry["enabled"]:
            raise ValueError("Source plugin unavailable or disabled: " + source)
        if entry["kind"] == "adapter":
            points = [
                e
                for e in importlib.metadata.entry_points(group="mrw.sources")
                if e.name == entry["entryPoint"] and e.dist.name == entry["distribution"]
            ]
            if len(points) != 1:
                raise ValueError("Registered source adapter is no longer installed")
            adapter = points[0].load()()
            spec = manifest(adapter.manifest)
            if spec["sourceId"] != source or spec["pluginId"] != entry["manifest"]["pluginId"]:
                raise ValueError("Installed adapter changed its source namespace or plugin identity")
        else:
            from .source_adapters import ProfileAdapter

            spec = entry["manifest"]
            adapter = ProfileAdapter(spec)
        self.check_adapter(adapter)
        return spec, adapter


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):raise ValueError('Source acquisition redirects are not followed')


class Acquisition:
    def __init__(self,spec,downloader=None):self.spec=spec;self.resources={};self.downloader=downloader
    def fetch(self,name,url,limit=LIMIT):
        if not isinstance(name,str) or len(name)>128 or not re.fullmatch(r'[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*',name) or any(x in ('.','..') for x in name.split('/')):raise ValueError('Invalid acquisition resource name')
        u=urlsplit(url)
        if u.scheme!='https' or u.username or u.password or u.fragment or 'https://'+u.netloc not in self.spec['origins']:raise ValueError('Source acquisition URL is outside its declared HTTPS origins')
        if type(limit) is not int or not 1<=limit<=LIMIT:raise ValueError('Invalid source response byte limit')
        if name in self.resources:
            if self.resources[name]['url']!=url:raise ValueError('Conflicting acquisition resource name')
            return self.resources[name]['bytes']
        limit_count = resource_limit(self.spec)
        if len(self.resources) >= limit_count:
            raise ValueError(f'At most {limit_count} acquired resources per snapshot')
        if self.downloader:raw=self.downloader(url,limit)
        else:
            try:
                with build_opener(ProxyHandler({}),NoRedirect()).open(Request(url,headers={'User-Agent':'MRW-Source-Importer/1','Accept-Encoding':'identity'}),timeout=25) as r:
                    if r.status!=200 or r.headers.get('Content-Encoding','identity')!='identity':raise ValueError('Unsupported source response')
                    raw=r.read(limit+1)
            except (URLError,http.client.HTTPException,TimeoutError,OSError) as exc:
                detail=getattr(exc,'reason',exc)
                raise ValueError('Source download failed: '+str(detail)) from exc
        if not isinstance(raw,bytes) or len(raw)>limit or sum(len(r['bytes']) for r in self.resources.values())+len(raw)>LIMIT:raise ValueError('Source acquisition exceeds the combined 2 MiB limit')
        raw.decode('utf-8');self.resources[name]=dict(url=url,bytes=raw);return raw
