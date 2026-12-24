// ========================================
// 模块：彩色文档树（QYL 彩色脊线 + 卡片）
// ========================================
//
// 3.8.10+ 的扁平文档树只有一个 ul，无法再用 :nth-of-type 区分笔记本。
// 这里按 data-tree-key 的第一段（notebook:<笔记本ID>）分组，再按
// window.siyuan.notebooks 的打开顺序写入 --qyl-i（8 色循环），
// 并给每组首行 / 末行打上 data-qyl-first / data-qyl-last 供 CSS 画卡片。

const PALETTE_SIZE = 8;

let colorFolderActive = false;
let raf = 0;
let observedRoot = null;
let observer = null;
let attachTimer = 0;
let domOrder = [];

const isRow = (el) => !!el && el.classList.contains('file-tree__row');
const isSpacer = (el) => !!el && el.hasAttribute('data-tree-spacer');

/* data-tree-key → { group, isRoot }
   笔记本行："notebook:<id>"            → group 自身，isRoot
   文档行：  "notebook:<id>/<doc>/..."  → group 为笔记本段 */
const groupOf = (row) => {
    const key = row.getAttribute('data-tree-key');
    if (!key || key.startsWith('pin:')) return null;
    const parts = key.split('/');
    if (!parts[0].startsWith('notebook:')) return null;
    return { group: parts[0], isRoot: parts.length === 1 };
};

/* 笔记本颜色序号：优先按思源的笔记本顺序，取不到就按 DOM 里出现的顺序 */
const indexOfGroup = (group) => {
    const notebooks = window.siyuan?.notebooks;
    if (Array.isArray(notebooks) && notebooks.length) {
        const open = notebooks.filter(n => !n.closed);
        const i = open.findIndex(n => 'notebook:' + n.id === group);
        if (i >= 0) return i;
    }
    const j = domOrder.indexOf(group);
    return j >= 0 ? j : 0;
};

const collectDomOrder = (root) => {
    const order = [];
    root.querySelectorAll('.file-tree__row[data-type="navigation-root"]').forEach(row => {
        const g = groupOf(row)?.group;
        if (g && !order.includes(g)) order.push(g);
    });
    return order;
};

/* 相邻节点的分组：行 → 自身分组；占位行 → 上下相邻行的分组；
   返回 undefined 表示"中间有未渲染的行，分组不确定" */
const groupOfSibling = (el) => {
    if (!el) return null;
    if (isRow(el)) return groupOf(el)?.group ?? null;
    if (isSpacer(el)) {
        const prev = el.previousElementSibling;
        const next = el.nextElementSibling;
        const a = isRow(prev) ? (groupOf(prev)?.group ?? null) : undefined;
        const b = isRow(next) ? (groupOf(next)?.group ?? null) : undefined;
        if (a || b) return a || b;
        if (a === null || b === null) return null;
    }
    return undefined;
};

const clear = (el) => {
    el.removeAttribute('data-qyl-i');
    el.style.removeProperty('--qyl-i');
    el.removeAttribute('data-qyl-first');
    el.removeAttribute('data-qyl-last');
};

const paintRow = (row, indexCache, firstRows, lastRows) => {
    if (row.closest('.file-tree__pins')) {
        clear(row);
        return;
    }
    const info = groupOf(row);
    if (!info) {
        clear(row);
        return;
    }

    let idx = indexCache.get(info.group);
    if (idx === undefined) {
        idx = indexOfGroup(info.group);
        indexCache.set(info.group, idx);
    }

    const i = String(idx % PALETTE_SIZE);
    row.setAttribute('data-qyl-i', i);
    row.style.setProperty('--qyl-i', i);

    if (firstRows.has(row)) row.setAttribute('data-qyl-first', '');
    else row.removeAttribute('data-qyl-first');

    if (lastRows.has(row)) row.setAttribute('data-qyl-last', '');
    else row.removeAttribute('data-qyl-last');
};

/* 占位行：跟着上下相邻行取同一笔记本的颜色，只补竖脊不铺底 */
const paintSpacer = (el) => {
    if (el.closest('.file-tree__pins')) {
        clear(el);
        return;
    }
    const group = groupOfSibling(el);
    if (!group) {
        clear(el);
        return;
    }
    const idx = indexOfGroup(group);
    const i = String(idx % PALETTE_SIZE);
    el.setAttribute('data-qyl-i', i);
    el.style.setProperty('--qyl-i', i);
    el.removeAttribute('data-qyl-first');
    el.removeAttribute('data-qyl-last');
};

const paint = () => {
    raf = 0;
    const root = observedRoot;
    if (!root || !root.isConnected) return;
    domOrder = collectDomOrder(root);
    const cache = new Map();

    /* 展开/收起文档树时，思源会先把新行放进一个临时的 role=presentation
       容器里再搬回平铺列表。按全表分组顺序判断首行/末行，避免临时容器里
       的第一行被误判成"组首"而提前画出卡片上边框和圆角。 */
    const groupRows = [];
    root.querySelectorAll('.file-tree__row').forEach(row => {
        if (row.closest('.file-tree__pins')) return;
        const info = groupOf(row);
        if (info) groupRows.push({ row, group: info.group });
    });
    const firstRows = new Set();
    const lastRows = new Set();
    groupRows.forEach((item, index) => {
        const prevGroup = index > 0 ? groupRows[index - 1].group : null;
        const nextGroup = index < groupRows.length - 1 ? groupRows[index + 1].group : null;
        if (prevGroup !== item.group) firstRows.add(item.row);
        if (nextGroup !== item.group) lastRows.add(item.row);
    });

    root.querySelectorAll('.file-tree__row').forEach(row => paintRow(row, cache, firstRows, lastRows));
    root.querySelectorAll('[data-tree-spacer]').forEach(paintSpacer);
};

const schedule = () => {
    if (raf) return;
    raf = requestAnimationFrame(paint);
};

const attach = () => {
    if (!colorFolderActive) return;
    const root = document.querySelector('.file-tree__items');
    if (!root) return;
    if (root === observedRoot && observer) return;
    if (observer) observer.disconnect();
    observedRoot = root;
    observer = new MutationObserver(schedule);
    observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-tree-key', 'data-type']
    });
    /* 首次挂载同步画一次，避免等下一帧；之后靠 MutationObserver 增量重画 */
    raf = 0;
    paint();
};

export const enableColorFolder = () => {
    document.documentElement.setAttribute('savor-color-folder', 'true');
    if (colorFolderActive) {
        attach();
        schedule();
        return;
    }
    colorFolderActive = true;
    attach();
    attachTimer = window.setInterval(attach, 1000);
};

export const disableColorFolder = () => {
    colorFolderActive = false;
    window.clearInterval(attachTimer);
    attachTimer = 0;
    if (observer) observer.disconnect();
    observer = null;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    document.querySelectorAll('[data-qyl-i]').forEach(clear);
    observedRoot = null;
    domOrder = [];
    document.documentElement.removeAttribute('savor-color-folder');
};

export const initColorFolderModule = () => {
    window.enableColorFolder = enableColorFolder;
    window.disableColorFolder = disableColorFolder;
    window.cleanupColorFolder = cleanupColorFolder;
};

export const cleanupColorFolder = () => {
    disableColorFolder();
    window.enableColorFolder = null;
    window.disableColorFolder = null;
    window.cleanupColorFolder = null;
};
