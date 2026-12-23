'use strict';

const { repository, revision, paths } = museumCatalog;
const knownPaths = new Set(paths);
const byName = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const tree = document.querySelector('#tree');
const search = document.querySelector('#search');
const player = document.querySelector('#player');
const error = document.querySelector('#error');
const title = document.querySelector('#title');
const original = document.querySelector('#original');
const mobileToggle = document.querySelector('#mobile-toggle');
const sidebar = document.querySelector('aside');
const notice = document.querySelector('#notice');
const noticeButton = document.querySelector('#notice-open');
const expanded = new Set();
const folderRows = new Map();
const fileRows = new Map();
let selected = '';

function fileTitle(path) {
  return path.split('/').pop().replace(/[.][^.]+$/, '');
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
    link.className = 'row file';
    link.href = '#video=' + encodeURIComponent(path);
    link.title = path;
    link.append(nameSpan(fileTitle(path)));
    if (path === selected) link.setAttribute('aria-current', 'page');
    fileRows.set(path, link);
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (location.hash !== link.hash) history.pushState(null, '', link.hash);
      selectVideo(path, true);
      if (matchMedia('(max-width: 700px)').matches) {
        showDirectory(false);
        player.focus({ preventScroll: true });
      }
    });
    item.append(link);
    list.append(item);
  }
  return list;
}

function renderDirectory() {
  const query = search.value.trim().toLocaleLowerCase();
  const matches = query ? paths.filter(path => path.toLocaleLowerCase().includes(query)) : paths;
  folderRows.clear();
  fileRows.clear();
  tree.replaceChildren(renderList(makeTree(matches), Boolean(query)));
  document.querySelector('#empty').hidden = matches.length > 0;
  document.querySelector('#total').textContent = query ? matches.length + ' / ' + paths.length : paths.length + ' 部';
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
    document.querySelector('.under-player').hidden = true;
    original.hidden = true;
    error.hidden = true;
    player.pause();
    player.removeAttribute('src');
    player.load();
    return;
  }
  if (path !== selected) {
    fileRows.get(selected)?.removeAttribute('aria-current');
    selected = path;
    fileRows.get(path)?.setAttribute('aria-current', 'page');
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const group = parts.slice(0, i).join('/');
      expanded.add(group);
      const row = folderRows.get(group);
      if (row) setOpen(row, true);
    }
    const encoded = parts.map(encodeURIComponent).join('/');
    const locationLabel = document.querySelector('#location');
    locationLabel.textContent = parts.slice(0, -1).join(' / ');
    locationLabel.hidden = parts.length === 1;
    title.textContent = fileTitle(path);
    document.title = title.textContent + ' · Rxinns 视频博物馆';
    original.href = 'https://github.com/' + repository + '/blob/' + revision + '/' + encoded;
    original.hidden = false;
    error.hidden = true;
    player.pause();
    player.src = 'https://raw.githubusercontent.com/' + repository + '/' + revision + '/' + encoded;
    player.load();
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
