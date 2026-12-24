'use strict';

const { repository, revision, paths, archives = {} } = museumCatalog;
const archivePaths = Object.keys(archives);
const allPaths = [...paths, ...archivePaths];
const knownPaths = new Set(allPaths);
const byName = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const tree = document.querySelector('#tree');
const search = document.querySelector('#search');
const player = document.querySelector('#player');
const archivePanel = document.querySelector('#archive');
const archiveSummary = document.querySelector('#archive-summary');
const archiveParts = document.querySelector('#archive-parts');
const error = document.querySelector('#error');
const title = document.querySelector('#title');
const original = document.querySelector('#original');
const originalLabel = document.querySelector('#original-label');
const mobileToggle = document.querySelector('#mobile-toggle');
const sidebar = document.querySelector('aside');
const notice = document.querySelector('#notice');
const noticeButton = document.querySelector('#notice-open');
const expanded = new Set();
const folderRows = new Map();
const fileRows = new Map();
let selected = '';

function isArchive(path) {
  return Object.prototype.hasOwnProperty.call(archives, path);
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function fileTitle(path) {
  const base = path.split('/').pop();
  if (isArchive(path)) {
    return base.replace(/[.](?:7z|zip|rar|tar|gz|xz|mp4|m4v|mov|webm|mkv|avi|mpeg|mpg|ogv|flv|wmv|ts|m2ts|3gp)$/i, '');
  }
  return base.replace(/[.][^.]+$/, '');
}

function folder(name, path) {
  return { name, path, children: new Map(), files: [], count: 0 };
}

function makeTree(matches) {
  const root = folder('', '');
  for (const path of matches) {
    let parent = root;
    parent.count++;
    for (const name of path.split('/').slice(0, -1)) {
      const key = parent.path ? parent.path + '/' + name : name;
      if (!parent.children.has(name)) parent.children.set(name, folder(name, key));
      parent = parent.children.get(name);
      parent.count++;
    }
    parent.files.push(path);
  }
  return root;
}

function nameSpan(text) {
  const span = document.createElement('span');
  span.className = 'name';
  span.textContent = text;
  return span;
}

function setOpen(row, open) {
  row.button.setAttribute('aria-expanded', String(open));
  row.list.hidden = !open;
}

function renderList(parent, filtering) {
  const list = document.createElement('ul');
  const groups = Array.from(parent.children.values()).sort((a, b) => byName.compare(a.name, b.name));
  for (const group of groups) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.className = 'row folder';
    button.title = group.path;
    const count = document.createElement('small');
    count.textContent = group.count;
    button.append(nameSpan(group.name), count);
    const row = { button, list: renderList(group, filtering) };
    folderRows.set(group.path, row);
    setOpen(row, filtering || expanded.has(group.path));
    button.addEventListener('click', () => {
      const opening = row.list.hidden;
      setOpen(row, opening);
      if (!filtering) {
        if (opening) expanded.add(group.path);
        else expanded.delete(group.path);
      }
    });
    item.append(button, row.list);
    list.append(item);
  }
  for (const path of parent.files.sort(byName.compare)) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    const archive = isArchive(path);
    link.className = archive ? 'row file archive' : 'row file';
    link.href = '#video=' + encodeURIComponent(path);
    link.title = path;
    link.append(nameSpan(fileTitle(path)));
    if (archive) {
      const badge = document.createElement('small');
      badge.textContent = '分卷';
      link.append(badge);
    }
    if (path === selected) link.setAttribute('aria-current', 'page');
    fileRows.set(path, link);
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (location.hash !== link.hash) history.pushState(null, '', link.hash);
      selectVideo(path, true);
      if (matchMedia('(max-width: 700px)').matches) {
        showDirectory(false);
        (archive ? archivePanel : player).focus({ preventScroll: true });
      }
    });
    item.append(link);
    list.append(item);
  }
  return list;
}

function renderDirectory() {
  const query = search.value.trim().toLocaleLowerCase();
  const matches = query ? allPaths.filter(path => path.toLocaleLowerCase().includes(query)) : allPaths;
  folderRows.clear();
  fileRows.clear();
  tree.replaceChildren(renderList(makeTree(matches), Boolean(query)));
  document.querySelector('#empty').hidden = matches.length > 0;
  document.querySelector('#total').textContent = query ? matches.length + ' / ' + allPaths.length : allPaths.length + ' 部';
}

function showDirectory(open) {
  sidebar.classList.toggle('open', open);
  mobileToggle.setAttribute('aria-expanded', String(open));
  mobileToggle.textContent = open ? '收起目录' : '展开目录';
}

function pathFromUrl() {
  if (location.hash.startsWith('#video=')) {
    try {
      const path = decodeURIComponent(location.hash.slice(7));
      if (knownPaths.has(path)) return path;
    } catch { /* Ignore incomplete shared URLs. */ }
  }
  return null;
}

function selectVideo(path, play = false) {
  if (!path) {
    fileRows.get(selected)?.removeAttribute('aria-current');
    selected = '';
    title.textContent = '选择视频开始播放';
    document.title = 'Rxinns 视频博物馆';
    document.querySelector('#location').hidden = true;
    document.querySelector('.stage').hidden = true;
    archivePanel.hidden = true;
    archiveParts.replaceChildren();
    document.querySelector('.under-player').hidden = true;
    original.hidden = true;
    error.hidden = true;
    player.pause();
    player.removeAttribute('src');
    player.load();
    return;
  }
  const partsList = isArchive(path) ? archives[path] : null;
  if (path !== selected) {
    fileRows.get(selected)?.removeAttribute('aria-current');
    selected = path;
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const group = parts.slice(0, i).join('/');
      expanded.add(group);
      const row = folderRows.get(group);
      if (row) setOpen(row, true);
    }
    const activeRow = fileRows.get(path);
    if (activeRow) {
      activeRow.setAttribute('aria-current', 'page');
      activeRow.scrollIntoView({ block: 'nearest' });
    }
    const encoded = encodePath(path);
    const locationLabel = document.querySelector('#location');
    locationLabel.textContent = parts.slice(0, -1).join(' / ');
    locationLabel.hidden = parts.length === 1;
    title.textContent = fileTitle(path);
    document.title = title.textContent + ' · Rxinns 视频博物馆';
    error.hidden = true;
    if (partsList) {
      player.pause();
      player.removeAttribute('src');
      player.load();
      document.querySelector('.stage').hidden = true;
      archiveSummary.textContent = `该视频因体积较大采用分卷压缩存储（共 ${partsList.length} 个分卷），暂不支持在线播放。请下载全部同名分卷后，解压任意一个分卷即可自动合并。`;
      const items = partsList.map(partPath => {
        const li = document.createElement('li');
        const name = document.createElement('span');
        name.className = 'part-name';
        name.textContent = partPath.split('/').pop();
        const actions = document.createElement('span');
        actions.className = 'part-actions';
        const encodedPart = encodePath(partPath);
        const download = document.createElement('a');
        download.className = 'external';
        download.href = 'https://raw.githubusercontent.com/' + repository + '/' + revision + '/' + encodedPart;
        download.setAttribute('download', '');
        download.target = '_blank';
        download.rel = 'noopener noreferrer';
        download.textContent = '下载';
        const blob = document.createElement('a');
        blob.className = 'external';
        blob.href = 'https://github.com/' + repository + '/blob/' + revision + '/' + encodedPart;
        blob.target = '_blank';
        blob.rel = 'noopener noreferrer';
        const arrow = document.createElement('span');
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '↗';
        blob.append('GitHub ', arrow);
        actions.append(download, blob);
        li.append(name, actions);
        return li;
      });
      archiveParts.replaceChildren(...items);
      archivePanel.hidden = false;
      originalLabel.textContent = '所在目录';
      original.href = parts.length > 1
        ? 'https://github.com/' + repository + '/tree/' + revision + '/' + encodePath(parts.slice(0, -1).join('/'))
        : 'https://github.com/' + repository + '/tree/' + revision;
      original.hidden = false;
      document.querySelector('.under-player').hidden = false;
      return;
    }
    archivePanel.hidden = true;
    archiveParts.replaceChildren();
    originalLabel.textContent = '原文件';
    original.href = 'https://github.com/' + repository + '/blob/' + revision + '/' + encoded;
    original.hidden = false;
    player.pause();
    player.src = 'https://raw.githubusercontent.com/' + repository + '/' + revision + '/' + encoded;
    player.load();
  }
  if (partsList) {
    document.querySelector('.stage').hidden = true;
    archivePanel.hidden = false;
    document.querySelector('.under-player').hidden = false;
    return;
  }
  document.querySelector('.stage').hidden = false;
  document.querySelector('.under-player').hidden = false;
  if (play) player.play().catch(() => { if (player.error) error.hidden = false; });
}

search.addEventListener('input', renderDirectory);
mobileToggle.addEventListener('click', () => showDirectory(!sidebar.classList.contains('open')));
function syncVideoFromUrl() {
  if (!notice.open) selectVideo(pathFromUrl());
}

function initNotice() {
  const article = notice.querySelector('article[data-version]');
  if (!article) return;
  const key = 'rxinns:readme:' + repository.toLowerCase();
  const version = article.dataset.version;
  const open = () => {
    player.pause();
    notice.showModal();
    article.scrollTop = 0;
  };
  noticeButton.hidden = false;
  noticeButton.addEventListener('click', open);
  const dismiss = event => {
    event.preventDefault();
    try { localStorage.setItem(key, version); } catch { /* Storage can be disabled. */ }
    notice.close();
    noticeButton.focus({ preventScroll: true });
    syncVideoFromUrl();
  };
  notice.querySelector('form').addEventListener('submit', dismiss);
  notice.addEventListener('cancel', dismiss);
  let lastRead;
  try { lastRead = localStorage.getItem(key); } catch { /* Treat this visit as unread. */ }
  if (lastRead !== version) open();
}

window.addEventListener('hashchange', syncVideoFromUrl);
player.addEventListener('error', () => { if (player.error) error.hidden = false; });
player.addEventListener('loadeddata', () => { error.hidden = true; });
document.querySelector('#retry').addEventListener('click', () => {
  error.hidden = true;
  player.load();
  selectVideo(selected, true);
});
document.querySelector('#repository-link').href = 'https://github.com/' + repository;
renderDirectory();
initNotice();
syncVideoFromUrl();
