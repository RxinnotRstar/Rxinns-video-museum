"""Build the Pages artifact with a directory catalog and no video files."""
from collections import defaultdict
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

WEB = Path(__file__).resolve().parent
ROOT = WEB.parent
EXTENSIONS = {'.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.mpeg', '.mpg', '.ogv', '.flv', '.wmv', '.ts', '.m2ts', '.3gp'}
NUMERIC_VOLUME = re.compile(r'^(?P<base>.+?)(?:\.(?P<fmt>7z|zip|rar|tar|gz|xz))?\.(?P<num>\d{3})$', re.IGNORECASE)
RAR_PART = re.compile(r'^(?P<base>.+?)\.part(?P<num>\d+)\.rar$', re.IGNORECASE)
OUTPUT = ROOT / '_site'


def git(*args):
    return subprocess.check_output(['git', '-C', ROOT, *args])


def split_archive_info(path):
    match = RAR_PART.match(path)
    if match:
        return f"{match.group('base')}.rar", int(match.group('num'))
    match = NUMERIC_VOLUME.match(path)
    if match:
        fmt = match.group('fmt')
        key = f"{match.group('base')}.{fmt.lower()}" if fmt else match.group('base')
        return key, int(match.group('num'))
    return None


def main():
    revision = git('rev-parse', 'HEAD').decode().strip()
    repository = os.environ['GITHUB_REPOSITORY']
    paths = []
    grouped_archives = defaultdict(list)
    for row in git('ls-tree', '-rz', revision).decode().split(chr(0)):
        if not row:
            continue
        meta, path = row.split(chr(9), 1)
        mode, kind, _ = meta.split()
        if kind != 'blob' or not mode.startswith('100'):
            continue
        if Path(path).suffix.lower() in EXTENSIONS:
            paths.append(path)
        else:
            info = split_archive_info(path)
            if info:
                key, num = info
                grouped_archives[key].append((num, path))

    playable_set = set(paths)
    archives = {}
    for key, parts in sorted(grouped_archives.items()):
        archive_key = f'{key} (分卷)' if key in playable_set else key
        archives[archive_key] = [p for _, p in sorted(parts)]

    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    OUTPUT.mkdir()
    for name in ('index.html', 'museum.css', 'museum.js'):
        shutil.copyfile(WEB / name, OUTPUT / name)
    data = dict(repository=repository, revision=revision, paths=paths, archives=archives)
    (OUTPUT / 'catalog.js').write_text(
        'const museumCatalog = ' + json.dumps(data, ensure_ascii=False) + ';' + chr(10),
        encoding='utf-8',
    )
    print(f'{len(paths)} videos and {len(archives)} split archives indexed; video files are loaded on demand.', flush=True)


if __name__ == '__main__':
    main()
