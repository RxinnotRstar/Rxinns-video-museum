"""Build the Pages artifact with a directory catalog and no video files.

根据当前 Git 仓库 HEAD 的文件树生成静态站点产物到 _site/：
- 复制 index.html、museum.css、museum.js；
- 扫描视频文件与分卷压缩包，生成 catalog.js 目录索引；
- 不复制、不下载任何视频文件，视频由浏览器按需从远程仓库加载。
"""
from collections import defaultdict
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

# site/ 源码目录与仓库根目录。
WEB = Path(__file__).resolve().parent
ROOT = WEB.parent

# 支持在线播放的视频扩展名（小写）。
EXTENSIONS = {'.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.mpeg', '.mpg', '.ogv', '.flv', '.wmv', '.ts', '.m2ts', '.3gp'}

# 分卷压缩命名规则：
# 1) 数字分卷：name.7z.001 / name.zip.002 / name.001 等；
# 2) RAR 分卷：name.part1.rar / name.part2.rar 等。
NUMERIC_VOLUME = re.compile(r'^(?P<base>.+?)(?:\.(?P<fmt>7z|zip|rar|tar|gz|xz))?\.(?P<num>\d{3})$', re.IGNORECASE)
RAR_PART = re.compile(r'^(?P<base>.+?)\.part(?P<num>\d+)\.rar$', re.IGNORECASE)

# 构建输出目录（GitHub Actions 会上传该目录作为 Pages artifact）。
OUTPUT = ROOT / '_site'


def git(*args):
    """在仓库根目录执行 Git 命令并返回标准输出字节。"""
    return subprocess.check_output(['git', '-C', ROOT, *args])


def split_archive_info(path):
    """尝试把路径解析为分卷压缩包的一部分。

    返回 (逻辑压缩包键, 分卷序号)；若不是分卷文件则返回 None。
    逻辑键用于把同一压缩包的所有分卷归到同一组，并在前端作为目录条目展示。
    """
    # 优先匹配 .partN.rar 形式的 RAR 分卷。
    match = RAR_PART.match(path)
    if match:
        return f"{match.group('base')}.rar", int(match.group('num'))
    # 再匹配 .001/.002 或 .7z.001 等数字分卷。
    match = NUMERIC_VOLUME.match(path)
    if match:
        fmt = match.group('fmt')
        key = f"{match.group('base')}.{fmt.lower()}" if fmt else match.group('base')
        return key, int(match.group('num'))
    return None


def main():
    """扫描 HEAD 文件树、归类视频与分卷，并写出 _site 静态产物。"""
    # 固定使用当前提交，保证目录索引与页面链接指向同一版本。
    revision = git('rev-parse', 'HEAD').decode().strip()
    # CI 中由 GitHub 注入仓库名；本地直接运行时回退到默认仓库。
    repository = os.environ.get('GITHUB_REPOSITORY') or 'Rxinns/Rxinns-video-museum'

    paths = []                          # 可在线播放的视频路径
    grouped_archives = defaultdict(list)  # 逻辑压缩包键 -> [(分卷序号, 路径), ...]

    # 使用 -z 以 NUL 分隔输出，安全处理含空格、中文或换行的文件名。
    for row in git('ls-tree', '-rz', revision).decode().split(chr(0)):
        if not row:
            continue
        meta, path = row.split(chr(9), 1)
        mode, kind, _ = meta.split()
        # 只处理普通文件（blob 且权限为 100xxx），跳过目录与子模块。
        if kind != 'blob' or not mode.startswith('100'):
            continue
        if Path(path).suffix.lower() in EXTENSIONS:
            paths.append(path)
        else:
            info = split_archive_info(path)
            if info:
                key, num = info
                grouped_archives[key].append((num, path))

    # 仅把至少包含 2 个分卷的组识别为分卷压缩视频。
    playable_set = set(paths)
    archives = {}
    for key, parts in sorted(grouped_archives.items()):
        if len(parts) < 2:
            continue
        # 若同名普通视频也存在，用“(分卷)”后缀区分两个条目。
        archive_key = f'{key} (分卷)' if key in playable_set else key
        archives[archive_key] = [p for _, p in sorted(parts)]

    # 每次构建先清空旧的 _site，避免残留过期文件。
    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    OUTPUT.mkdir()

    # 复制前端静态资源（仅 HTML/CSS/JS，不复制视频）。
    for name in ('index.html', 'museum.css', 'museum.js'):
        shutil.copyfile(WEB / name, OUTPUT / name)

    # 生成 catalog.js：声明全局常量 museumCatalog，供 museum.js 读取。
    data = dict(repository=repository, revision=revision, paths=paths, archives=archives)
    (OUTPUT / 'catalog.js').write_text(
        'const museumCatalog = ' + json.dumps(data, ensure_ascii=False) + ';' + chr(10),
        encoding='utf-8',
    )
    print(f'{len(paths)} videos and {len(archives)} split archives indexed; video files are loaded on demand.', flush=True)


if __name__ == '__main__':
    main()
