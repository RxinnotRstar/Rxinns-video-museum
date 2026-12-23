"""Build the Pages artifact from the current Git tree. Requires FFmpeg and ffprobe."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

WEB = Path(__file__).resolve().parent
ROOT = WEB.parent
EXTENSIONS = {'.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.mpeg', '.mpg', '.ogv', '.flv', '.wmv', '.ts', '.m2ts', '.3gp'}
CACHE = ROOT / '.pages-cache'
OUTPUT = ROOT / '_site'


def git(*args):
    return subprocess.check_output(['git', '-C', ROOT, *args])


def prepare(item):
    oid, suffix = item
    # A filename change can change which native container the browser expects.
    directory = CACHE / (oid + suffix)
    marker = directory / 'result.json'
    if marker.is_file():
        name = json.loads(marker.read_text())
        if name is None or (directory / name).is_file():
            return name
    directory.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / ('source' + suffix)
        with source.open('wb') as out:
            subprocess.run(['git', '-C', ROOT, 'cat-file', 'blob', oid], stdout=out, check=True)
        data = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams',
                                  '-show_format', '-of', 'json', source]))
        video = next(s for s in data['streams'] if s['codec_type'] == 'video' and not s.get('disposition', {}).get('attached_pic'))
        audio = next((s['codec_name'] for s in data['streams'] if s['codec_type'] == 'audio'), None)
        avc = video['codec_name'] == 'h264' and video['pix_fmt'] in {'yuv420p', 'yuvj420p'}
        web = video['codec_name'] in {'vp8', 'vp9', 'av1'}
        formats = data['format']['format_name'].split(',')
        direct = (suffix == '.mp4' and 'mp4' in formats and avc and audio in {None, 'aac'}) or (
            suffix == '.webm' and 'webm' in formats and web and audio in {None, 'opus', 'vorbis'})
        name = None
        if not direct:
            name = oid + ('.webm' if web else '.mp4')
            args = ['-map', '0:' + str(video['index']), '-map', '0:a:0?']
            if web:
                args += ['-c:v', 'copy', '-c:a', 'copy' if audio in {None, 'opus', 'vorbis'} else 'libopus']
                if audio not in {None, 'opus', 'vorbis'}:
                    args += ['-b:a', '96k']
            else:
                if avc:
                    args += ['-c:v', 'copy']
                else:
                    args += ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
                             '-vf', "scale=-2:'min(1080,max(2,trunc(ih/2)*2))'"]
                args += ['-c:a', 'copy' if audio == 'aac' else 'aac', '-movflags', '+faststart']
            subprocess.run(['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
                            '-i', source, *args, directory / name], check=True)
        marker.write_text(json.dumps(name))
        return name


def main():
    revision = git('rev-parse', 'HEAD').decode().strip()
    repository = os.environ['GITHUB_REPOSITORY']
    entries = {}
    for row in git('ls-tree', '-rz', revision).decode().split(chr(0)):
        if not row:
            continue
        meta, path = row.split(chr(9), 1)
        mode, kind, oid = meta.split()
        suffix = Path(path).suffix.lower()
        if kind == 'blob' and mode.startswith('100') and suffix in EXTENSIONS:
            entries[path] = (oid, suffix)
    unique = list(dict.fromkeys(entries.values()))
    with ThreadPoolExecutor(max_workers=2) as pool:
        prepared = dict(zip(unique, pool.map(prepare, unique)))
    OUTPUT.mkdir(exist_ok=True)
    media = OUTPUT / 'media'
    if media.exists():
        shutil.rmtree(media)
    media.mkdir()
    playback = {}
    for path, (oid, suffix) in entries.items():
        name = prepared[oid, suffix]
        if name:
            playback[path] = 'media/' + name
            if not (media / name).exists():
                shutil.copyfile(CACHE / (oid + suffix) / name, media / name)
    for name in ('index.html', 'museum.css', 'museum.js'):
        shutil.copyfile(WEB / name, OUTPUT / name)
    data = dict(repository=repository, revision=revision, paths=list(entries), playback=playback)
    (OUTPUT / 'catalog.js').write_text('const museumCatalog = ' + json.dumps(data, ensure_ascii=False) + ';' + chr(10), encoding='utf-8')
    print(f'{len(entries)} videos, {len(playback)} browser compatibility copies.', flush=True)


if __name__ == '__main__':
    main()
