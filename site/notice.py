"""Render the root README into the Pages artifact after the video catalog is built."""
import os
from urllib.parse import urljoin

import mistune
import nh3

from build import OUTPUT, WEB, git


def announcement(repository, revision):
    version = git('ls-tree', '--format=%(objectname)', revision, '--', 'README.md').decode().strip()
    if not version:
        return ''
    source = git('cat-file', 'blob', version).decode('utf-8-sig')
    if not source.strip():
        return ''

    document = f'https://github.com/{repository}/blob/{revision}/README.md'
    raw = f'https://raw.githubusercontent.com/{repository}/{revision}/README.md'

    def resolve_link(tag, attr, value):
        if (tag, attr) not in {('a', 'href'), ('img', 'src')}:
            return value
        if value.startswith('/') and not value.startswith('//'):
            value = value.lstrip('/')  # GitHub resolves these paths from the repository root.
        return urljoin(raw if tag == 'img' else document, value)

    markdown = mistune.create_markdown(escape=False, plugins=['strikethrough', 'table', 'url'])
    content = nh3.clean(markdown(source), attribute_filter=resolve_link,
                        set_tag_attribute_values={'a': {'target': '_blank'}},
                        url_schemes={'https', 'http', 'mailto'})
    return f'<article data-version="{version}">{content}</article>'


if __name__ == '__main__':
    revision = git('rev-parse', 'HEAD').decode().strip()
    fragment = announcement(os.environ['GITHUB_REPOSITORY'], revision)
    template = (WEB / 'index.html').read_text(encoding='utf-8')
    (OUTPUT / 'index.html').write_text(template.replace('<!-- README announcement -->', fragment), encoding='utf-8')
