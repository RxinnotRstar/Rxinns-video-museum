/**
 * Rxinns 视频博物馆前端交互脚本
 *
 * 依赖 catalog.js 提供的全局变量 museumCatalog（repository、revision、paths、archives）。
 * 主要职责：
 * 1. 根据 catalog 渲染可逐级展开/收起的目录树，并支持关键字搜索过滤；
 * 2. 选择视频后加载远程播放地址，或展示分卷压缩包的下载列表；
 * 3. 渲染并管理 README 公告弹窗；
 * 4. 管理浅色/深色主题及 localStorage 偏好；
 * 5. 管理桌面端目录侧栏的收起/展开，同时保留移动端目录切换。
 */
'use strict';

// ============================================================================
// 全局状态与 DOM 引用
// ============================================================================
const { repository, revision, paths, archives = {} } = museumCatalog;
const archivePaths = Object.keys(archives);
// 所有可浏览条目 = 可在线播放的视频路径 + 分卷压缩包逻辑路径。
const allPaths = [...paths, ...archivePaths];
const knownPaths = new Set(allPaths);
// 中文名称排序器，开启数字感知，使“2”排在“10”之前。
const byName = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

// 页面关键节点引用。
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
const layout = document.querySelector('.layout');
const sidebarToggle = document.querySelector('#sidebar-toggle');
const themeToggle = document.querySelector('#theme-toggle');
const themeMeta = document.querySelector('meta[name="theme-color"]');
const notice = document.querySelector('#notice');
const noticeButton = document.querySelector('#notice-open');

// 目录树交互状态：已展开文件夹、文件夹行与文件行的 DOM 映射。
const expanded = new Set();
const folderRows = new Map();
const fileRows = new Map();

// 本地持久化键名与系统媒体查询。
const THEME_KEY = 'rxinns:theme';
const SIDEBAR_KEY = 'rxinns:sidebar-collapsed';
const darkScheme = matchMedia('(prefers-color-scheme: dark)');
const desktopQuery = matchMedia('(min-width: 701px)');

// 当前选中的视频/分卷路径，空字符串表示未选择。
let selected = '';

// ============================================================================
// 路径与标题工具函数
// ============================================================================

/** 判断某个逻辑路径是否为分卷压缩包条目。 */
function isArchive(path) {
  return Object.prototype.hasOwnProperty.call(archives, path);
}

/** 对路径中的每一段分别进行 URL 编码，保留目录分隔符 "/"。 */
function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

/** 从完整路径生成展示用标题：去掉普通扩展名，分卷条目额外去掉压缩/视频扩展名。 */
function fileTitle(path) {
  const base = path.split('/').pop();
  if (isArchive(path)) {
    return base.replace(/[.](?:7z|zip|rar|tar|gz|xz|mp4|m4v|mov|webm|mkv|avi|mpeg|mpg|ogv|flv|wmv|ts|m2ts|3gp)$/i, '');
  }
  return base.replace(/[.][^.]+$/, '');
}

// ============================================================================
// 目录树构建与渲染
// ============================================================================

/** 创建一个目录树节点，children 存放子文件夹，files 存放当前层视频。 */
function folder(name, path) {
  return { name, path, children: new Map(), files: [], count: 0 };
}

/**
 * 根据匹配到的路径列表构建内存目录树。
 * count 记录该文件夹（含子文件夹）下的条目总数，用于目录行右侧计数。
 */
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

/** 创建带 .name 类名的文本节点，供目录行标题使用（自动省略过长名称）。 */
function nameSpan(text) {
  const span = document.createElement('span');
  span.className = 'name';
  span.textContent = text;
  return span;
}

/** 设置文件夹行的展开/收起状态，并同步无障碍属性 aria-expanded。 */
function setOpen(row, open) {
  row.button.setAttribute('aria-expanded', String(open));
  row.list.hidden = !open;
}

/**
 * 递归渲染目录列表。
 * @param {object} parent 当前目录节点
 * @param {boolean} filtering 是否处于搜索过滤状态；过滤时文件夹默认全部展开
 * @returns {HTMLUListElement} 生成的 ul 列表
 */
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

    // 先递归生成子列表，再根据展开状态决定是否显示。
    const row = { button, list: renderList(group, filtering) };
    folderRows.set(group.path, row);
    setOpen(row, filtering || expanded.has(group.path));

    // 文件夹点击只切换自身展开状态；非过滤状态下记住用户的展开选择。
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

    // 普通点击交给单页逻辑处理；带修饰键时保留浏览器默认的新标签/新窗口行为。
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (location.hash !== link.hash) history.pushState(null, '', link.hash);
      selectVideo(path, true);
      // 移动端选择视频后自动收起目录，并把焦点移到播放区便于键盘/读屏用户。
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

/** 根据搜索框内容重新过滤并渲染整个目录树，同时更新总数与空状态提示。 */
function renderDirectory() {
  const query = search.value.trim().toLocaleLowerCase();
  const matches = query ? allPaths.filter(path => path.toLocaleLowerCase().includes(query)) : allPaths;
  folderRows.clear();
  fileRows.clear();
  tree.replaceChildren(renderList(makeTree(matches), Boolean(query)));
  document.querySelector('#empty').hidden = matches.length > 0;
  document.querySelector('#total').textContent = query ? matches.length + ' / ' + allPaths.length : allPaths.length + ' 部';
}

/** 移动端目录面板的展开/收起：切换 aside.open 类并同步按钮文字与 aria-expanded。 */
function showDirectory(open) {
  sidebar.classList.toggle('open', open);
  mobileToggle.setAttribute('aria-expanded', String(open));
  mobileToggle.textContent = open ? '收起目录' : '展开目录';
}

// ============================================================================
// 本地存储、主题与桌面侧栏状态
// ============================================================================

/** 安全读取 localStorage 中的枚举值；值不在允许列表中或存储不可用时返回 null。 */
function storedValue(key, allowed) {
  try {
    const value = localStorage.getItem(key);
    return allowed.includes(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * 应用主题到文档根节点，并同步主题按钮的可访问性信息与浏览器主题色。
 * @param {'light'|'dark'} theme 目标主题
 * @param {boolean} persist 是否将选择写入 localStorage（用户手动切换时为 true）
 */
function applyTheme(theme, persist) {
  const dark = theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (persist) {
    try { localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light'); } catch { /* 存储不可用时忽略持久化。 */ }
  }
  const label = dark ? '切换到浅色模式' : '切换到深色模式';
  themeToggle.setAttribute('aria-label', label);
  themeToggle.title = label;
  themeToggle.setAttribute('aria-pressed', String(dark));
  if (themeMeta) themeMeta.content = dark ? '#131714' : '#fafaf8';
}

/** 初始化主题：优先恢复用户保存的偏好，否则跟随系统；未保存偏好时实时响应系统主题变化。 */
function initTheme() {
  const saved = storedValue(THEME_KEY, ['light', 'dark']);
  applyTheme(saved || (darkScheme.matches ? 'dark' : 'light'), false);
  themeToggle.addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
  });
  darkScheme.addEventListener('change', event => {
    if (!storedValue(THEME_KEY, ['light', 'dark'])) applyTheme(event.matches ? 'dark' : 'light', false);
  });
}

/**
 * 设置桌面端侧栏收起/展开状态。
 * 收起时若焦点位于侧栏内，将焦点移回切换按钮，避免焦点停留在不可见元素上。
 */
function setSidebarCollapsed(collapsed, persist) {
  layout.classList.toggle('sidebar-collapsed', collapsed);
  sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
  const label = collapsed ? '展开目录' : '收起目录';
  sidebarToggle.setAttribute('aria-label', label);
  sidebarToggle.title = label;
  if (collapsed && sidebar.contains(document.activeElement)) sidebarToggle.focus({ preventScroll: true });
  if (persist) {
    try { localStorage.setItem(SIDEBAR_KEY, collapsed ? 'true' : 'false'); } catch { /* 存储不可用时忽略持久化。 */ }
  }
}

/** 初始化桌面侧栏：恢复上次状态，并仅在桌面宽度下响应顶部侧栏按钮。 */
function initSidebar() {
  const saved = storedValue(SIDEBAR_KEY, ['true', 'false']);
  setSidebarCollapsed(saved === 'true', false);
  sidebarToggle.addEventListener('click', () => {
    if (!desktopQuery.matches) return;
    setSidebarCollapsed(!layout.classList.contains('sidebar-collapsed'), true);
  });
}

// ============================================================================
// 视频选择、播放与分卷展示
// ============================================================================

/** 从 URL hash（#video=...）解析当前视频路径；路径不在索引中或格式错误时返回 null。 */
function pathFromUrl() {
  if (location.hash.startsWith('#video=')) {
    try {
      const path = decodeURIComponent(location.hash.slice(7));
      if (knownPaths.has(path)) return path;
    } catch { /* 忽略不完整或非法的分享链接。 */ }
  }
  return null;
}

/**
 * 选中并展示指定视频/分卷条目。
 * @param {string|null} path 视频路径；为空时回到未选择状态
 * @param {boolean} play 是否在加载后自动播放（仅可在线播放的视频有效）
 */
function selectVideo(path, play = false) {
  // 未选择视频：清空播放器与所有面板，恢复占位标题。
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

    // 自动展开当前视频所在的所有父文件夹，便于在目录树中定位。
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

    // 分卷压缩条目：不加载播放器，改为渲染分卷说明与每个分卷的下载/GitHub 链接。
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
        // 直接下载原始分卷文件。
        const download = document.createElement('a');
        download.className = 'external';
        download.href = 'https://raw.githubusercontent.com/' + repository + '/' + revision + '/' + encodedPart;
        download.rel = 'noopener noreferrer';
        download.textContent = '下载';
        // 在新标签页打开该分卷在 GitHub 上的文件页面。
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

    // 普通视频：隐藏分卷面板，设置远程视频地址与原文件外链。
    archivePanel.hidden = true;
    archiveParts.replaceChildren();
    originalLabel.textContent = '原文件';
    original.href = 'https://github.com/' + repository + '/blob/' + revision + '/' + encoded;
    original.hidden = false;
    player.pause();
    player.src = 'https://raw.githubusercontent.com/' + repository + '/' + revision + '/' + encoded;
    player.load();
  }

  // 若当前选中的就是分卷条目（例如 hash 未变化时再次调用），只恢复对应面板。
  if (partsList) {
    document.querySelector('.stage').hidden = true;
    archivePanel.hidden = false;
    document.querySelector('.under-player').hidden = false;
    return;
  }

  document.querySelector('.stage').hidden = false;
  document.querySelector('.under-player').hidden = false;
  // 自动播放可能被浏览器策略拒绝；仅在确实产生播放错误时显示错误提示。
  if (play) player.play().catch(() => { if (player.error) error.hidden = false; });
}

// ============================================================================
// 公告弹窗与 URL 同步
// ============================================================================

search.addEventListener('input', renderDirectory);
mobileToggle.addEventListener('click', () => showDirectory(!sidebar.classList.contains('open')));

/** 根据当前 URL hash 同步视频选择；公告打开期间暂不切换，关闭后再同步。 */
function syncVideoFromUrl() {
  if (!notice.open) selectVideo(pathFromUrl());
}

/**
 * 初始化 README 公告：
 * 公告正文由构建脚本注入为 article[data-version]，版本号取自 README 的 Git blob 哈希。
 * 用户关闭公告后记录已读版本，同一版本不再自动弹出。
 */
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
    try { localStorage.setItem(key, version); } catch { /* 存储不可用时忽略已读记录。 */ }
    notice.close();
    noticeButton.focus({ preventScroll: true });
    syncVideoFromUrl();
  };
  notice.querySelector('form').addEventListener('submit', dismiss);
  notice.addEventListener('cancel', dismiss);
  let lastRead;
  try { lastRead = localStorage.getItem(key); } catch { /* 无法读取时按未读处理。 */ }
  if (lastRead !== version) open();
}

// ============================================================================
// 事件绑定与启动
// ============================================================================
window.addEventListener('hashchange', syncVideoFromUrl);
player.addEventListener('error', () => { if (player.error) error.hidden = false; });
player.addEventListener('loadeddata', () => { error.hidden = true; });
document.querySelector('#retry').addEventListener('click', () => {
  error.hidden = true;
  player.load();
  selectVideo(selected, true);
});
document.querySelector('#repository-link').href = 'https://github.com/' + repository;

// 按依赖顺序初始化主题、侧栏、目录、公告，并恢复 URL 指向的视频。
initTheme();
initSidebar();
renderDirectory();
initNotice();
syncVideoFromUrl();
