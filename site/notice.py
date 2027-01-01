"""Render the root README into the Pages artifact after the video catalog is built.

在 build.py 生成目录索引后运行：读取仓库根目录 README.md 的当前 Git 版本，
将其 Markdown 渲染并清洗为安全 HTML，注入 _site/index.html 的公告占位符。
"""
import os
from urllib.parse import urljoin

import mistune
import nh3

# 复用构建脚本中的输出目录、源码目录与 Git 执行函数。
from build import OUTPUT, WEB, git


def announcement(repository, revision):
    """把指定提交中的 README.md 渲染为可嵌入公告弹窗的 HTML 片段。

    返回形如 <article data-version="...">...</article> 的字符串；
    README 不存在或内容为空时返回空字符串。
    """
    # 取 README.md 对应 blob 的哈希作为公告版本号，README 更新后版本随之变化。
    version = git('ls-tree', '--format=%(objectname)', revision, '--', 'README.md').decode().strip()
    if not version:
        return ''
    source = git('cat-file', 'blob', version).decode('utf-8-sig')
    if not source.strip():
        return ''

    # README 在 GitHub 上的页面地址与原始文件地址，用于解析相对链接/图片。
    document = f'https://github.com/{repository}/blob/{revision}/README.md'
    raw = f'https://raw.githubusercontent.com/{repository}/{revision}/README.md'

    def resolve_link(tag, attr, value):
        """把 README 中的相对链接与图片地址解析为 GitHub 绝对地址。"""
        if (tag, attr) not in {('a', 'href'), ('img', 'src')}:
            return value
        if value.startswith('/') and not value.startswith('//'):
            value = value.lstrip('/')  # GitHub resolves these paths from the repository root.
        # 图片优先指向 raw 内容，普通链接指向 GitHub 页面。
        return urljoin(raw if tag == 'img' else document, value)

    # Markdown 转 HTML（支持删除线、表格、自动链接），随后用 nh3 白名单清洗。
    markdown = mistune.create_markdown(escape=False, plugins=['strikethrough', 'table', 'url'])
    content = nh3.clean(markdown(source), attribute_filter=resolve_link,
                        set_tag_attribute_values={'a': {'target': '_blank'}},
                        url_schemes={'https', 'http', 'mailto'})
    return f'<article data-version="{version}">{content}</article>'


if __name__ == '__main__':
    # 构建阶段入口：渲染公告片段并替换 index.html 中的占位注释。
    revision = git('rev-parse', 'HEAD').decode().strip()
    fragment = announcement(os.environ['GITHUB_REPOSITORY'], revision)
    template = (WEB / 'index.html').read_text(encoding='utf-8')
    (OUTPUT / 'index.html').write_text(template.replace('<!-- README announcement -->', fragment), encoding='utf-8')
