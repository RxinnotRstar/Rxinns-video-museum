"""Build the Pages artifact with a directory catalog and no video files."""
import json
import os
from pathlib import Path
import shutil
import subprocess

WEB = Path(__file__).resolve().parent
ROOT = WEB.parent
EXTENSIONS = {'.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.mpeg', '.mpg', '.ogv', '.flv', '.wmv', '.ts', '.m2ts', '.3gp'}
OUTPUT = ROOT / '_site'


def git(*args):
    return subprocess.check_output(['git', '-C', ROOT, *args])


def main():
    revision = git('rev-parse', 'HEAD').decode().strip()
    repository = os.environ['GITHUB_REPOSITORY']
    paths = []
    for row in git('ls-tree', '-rz', revision).decode().split(chr(0)):
        if not row:
            continue
        meta, path = row.split(chr(9), 1)
        mode, kind, _ = meta.split()
        if kind == 'blob' and mode.startswith('100') and Path(path).suffix.lower() in EXTENSIONS:
            paths.append(path)

    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    OUTPUT.mkdir()
    for name in ('index.html', 'museum.css', 'museum.js'):
        shutil.copyfile(WEB / name, OUTPUT / name)
    data = dict(repository=repository, revision=revision, paths=paths)
    (OUTPUT / 'catalog.js').write_text(
        'const museumCatalog = ' + json.dumps(data, ensure_ascii=False) + ';' + chr(10),
        encoding='utf-8',
    )
    print(f'{len(paths)} videos indexed; video files are loaded on demand.', flush=True)


if __name__ == '__main__':
    main()
