/*
 * Blinko 文件夹归档插件（完全重写版）
 * ------------------------------------------------------------
 * 数据模型：
 *   - 笔记归属写在笔记自带的 metadata.folder（字符串路径，如 "工作/项目A"）
 *   - 文件夹清单存在插件配置 folders 数组
 * 两者都在数据库里，随 Blinko 完整备份 / 升级保留，不依赖本文件。
 *
 * 设计要点：
 *   1. 侧栏收起时，注入的「文件夹」项只留图标、不显示竖排文字。
 *   2. 整页标题显示「文件夹」，收拢按钮放在页内标题左侧。
 *   3. 文件夹树每个节点自带 ▸/▾，可单独展开/收拢子文件夹与笔记。
 *   4. 选中文件夹后，笔记直接内嵌在该文件夹下方。
 *   5. 右侧详情区正文可直接编辑保存，不跳详情页。
 *
 * 注意：原生的侧栏折叠箭头（手机端左上 `<`）属于 Blinko 本身，本插件不碰。
 */
System.register([], (_export) => ({
  execute: () => {
    "use strict";

    const PLUGIN_NAME = "blinko-folder-archive";
    const PAGE_ID = "folder-archive-page";
    const CSS_ID = "folder-archive-css";
    const NAV_ATTR = "data-folder-archive-nav";
    // 详情区嵌的是同源 iframe，里面也会加载一份 Blinko 和这个插件。
    // 那一份不能再注册工具栏图标/侧栏项/整页：它点一下只会把自己 iframe 导航走，
    // 表现就是「点了没反应」，还会在 iframe 里重复挂一层文件夹页。
    const IN_FRAME = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();

    // 文件夹图标：线性描边、currentColor，与原生侧栏图标风格一致
    const FOLDER_SVG =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
      'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>' +
      "</svg>";

    // 收拢/展开箭头（chevron 左/右，线性描边、currentColor）
    // 语义：当前展开 → 显示 ◀（点它向左收起）；当前收起 → 显示 ▶（点它向右展开）
    const ARROW_LEFT_SVG =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<polyline points="15 18 9 12 15 6"/></svg>';
    const ARROW_RIGHT_SVG =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<polyline points="9 18 15 12 9 6"/></svg>';

    // 文件夹树的展开/收拢箭头（用 SVG，避免 Unicode ▸/▾ 在某些字体下渲染成圆点）
    const CARET_DOWN =
      '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" ' +
      'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<polyline points="6 9 12 15 18 9"/></svg>';
    const CARET_RIGHT =
      '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" ' +
      'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<polyline points="9 6 15 12 9 18"/></svg>';

    // 搜索：放大镜（动作型图标，点一下执行搜索）+ 清除 ✕
    const SEARCH_SVG =
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="11" cy="11" r="7"/><line x1="16.2" y1="16.2" x2="21" y2="21"/></svg>';
    const CLEAR_SVG =
      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>';

    // 编辑区 Markdown 工具栏：Blinko 用 Markdown 存储、Tiptap 渲染，
    // 这里往文本框插入 Markdown 语法，保存后原生编辑器可正确渲染。
    // 标签用文字/字母，避免 Unicode 几何字符在深色主题渲染异常。
    const TOOLBAR_ITEMS = [
      { label: "B", title: "加粗", before: "**", after: "**", ph: "加粗文字" },
      { label: "I", title: "斜体", before: "*", after: "*", ph: "斜体文字" },
      { label: "S", title: "删除线", before: "~~", after: "~~", ph: "删除线文字" },
      { label: "H1", title: "一级标题", before: "\n# ", after: "", ph: "标题" },
      { label: "H2", title: "二级标题", before: "\n## ", after: "", ph: "标题" },
      { label: "列表", title: "项目符号列表", before: "\n- ", after: "", ph: "列表项" },
      { label: "编号", title: "编号列表", before: "\n1. ", after: "", ph: "列表项" },
      { label: "待办", title: "待办事项", before: "\n- [ ] ", after: "", ph: "待办事项" },
      { label: "引用", title: "引用", before: "\n> ", after: "", ph: "引用内容" },
      { label: "代码", title: "代码块", before: "\n```\n", after: "\n```\n", ph: "代码" },
      { label: "链接", title: "链接", before: "[", after: "](https://)", ph: "链接文字" },
      { label: "分割线", title: "分割线", before: "\n---\n", after: "", ph: "" },
    ];

    // 与 Blinko 内置侧栏菜单项一致的 class
    const SIDEBAR_ITEM_CLASS =
      "p-2 flex flex-row items-center cursor-pointer gap-2 hover:bg-hover rounded-xl !transition-all";

    // 原生侧栏「选中项」用的就是这两个 Tailwind 工具类（宿主源码：
    // className = `${mte} ${isSideBarActive(...) ? "!bg-primary  !text-primary-foreground" : ""}`）。
    // 直接复用它们，浅色 / 深色 / 以后换了主题色，都和系统一模一样 ——
    // 不再自己算颜色：之前拿 --heroui-primary 拼色，深色模式下系统是白色高亮，我这边却是蓝色。
    const NATIVE_ACTIVE_CLASSES = ["!bg-primary", "!text-primary-foreground"];

    const S = {
      border: "1px solid rgba(128,128,128,.30)",
      hover: "rgba(128,128,128,.14)",
      selected: "rgba(59,130,246,.22)",
      muted: { opacity: ".65" },
      btn: {
        padding: "5px 10px",
        border: "1px solid rgba(128,128,128,.32)",
        borderRadius: "6px",
        background: "transparent",
        color: "inherit",
        cursor: "pointer",
        fontSize: "12px",
        lineHeight: "1.4",
      },
      input: {
        padding: "6px 8px",
        border: "1px solid rgba(128,128,128,.32)",
        borderRadius: "6px",
        background: "transparent",
        color: "inherit",
        fontSize: "12px",
        outline: "none",
        boxSizing: "border-box",
      },
    };

    // 轻量 DOM 构造：style 逐项赋值并跳过无效键；attrs 第三参数放事件/文本/属性
    function el(tag, style, attrs) {
      const node = document.createElement(tag);
      if (style && typeof style === "object") {
        for (const k of Object.keys(style)) {
          const v = style[k];
          if (v === null || v === undefined) continue;
          if (k === "className") { node.className = String(v); continue; }
          if (/^\d+$/.test(k)) continue; // 数字键不是合法 CSS 属性，跳过（防样式崩溃）
          try { node.style[k] = v; } catch (e) {}
        }
      }
      if (attrs) {
        for (const k of Object.keys(attrs)) {
          const v = attrs[k];
          if (v === null || v === undefined) continue;
          if (k === "text") node.textContent = String(v);
          else if (k === "html") node.innerHTML = String(v);
          else if (k === "class" || k === "className") node.className = v;
          else if (k.slice(0, 2) === "on" && typeof v === "function") {
            node.addEventListener(k.slice(2).toLowerCase(), v);
          } else node.setAttribute(k, String(v));
        }
      }
      return node;
    }

    function clear(node) {
      while (node && node.firstChild) node.removeChild(node.firstChild);
    }

    function normalizePath(raw) {
      return String(raw || "")
        .split("/")
        .map((x) => x.trim())
        .filter(Boolean)
        .join("/");
    }

    // 把一条完整路径的每一级都补进文件夹清单（含各级父目录），避免只在清单里留最后一级
    function addFolderPath(list, raw) {
      const parts = normalizePath(raw).split("/").filter(Boolean);
      for (let i = 1; i <= parts.length; i++) {
        const p = parts.slice(0, i).join("/");
        if (list.indexOf(p) === -1) list.push(p);
      }
    }

    function noteTitle(content) {
      const first = String(content || "")
        .split("\n")
        .map((x) => x.trim())
        .find((x) => x.length > 0) || "（无标题笔记）";
      return first
        .replace(/^#{1,6}\s*/, "")
        .replace(/^\s*[-*+]\s+/, "")
        .replace(/\[\[([^\]]+)\]\]/g, "$1")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[`*_~>]/g, "")
        .slice(0, 80);
    }

    function escapeHtml(s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
        { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
      ));
    }

    // 搜索命中高亮：只包一层中性的灰底，不引入新配色（浅色/深色都成立）
    function highlightHtml(text, kw) {
      const s = String(text == null ? "" : text);
      const k = String(kw || "");
      const i = k ? s.toLowerCase().indexOf(k.toLowerCase()) : -1;
      if (i === -1) return escapeHtml(s);
      return escapeHtml(s.slice(0, i)) + '<span class="fa-hit">' +
        escapeHtml(s.slice(i, i + k.length)) + "</span>" + escapeHtml(s.slice(i + k.length));
    }

    // 搜索命中的上下文片段：标题里没有关键字（命中的是正文）时，
    // 截出关键字前后一小段做预览，用户才看得出「为什么这条算命中」。
    function snippetHtml(content, kw) {
      const k = String(kw || "");
      if (!k) return "";
      const raw = String(content || "")
        .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[#>*`_~]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const i = raw.toLowerCase().indexOf(k.toLowerCase());
      if (i === -1) return "";
      const start = Math.max(0, i - 16);
      const end = Math.min(raw.length, i + k.length + 26);
      return (start > 0 ? "…" : "") + escapeHtml(raw.slice(start, i)) +
        '<span class="fa-hit">' + escapeHtml(raw.slice(i, i + k.length)) + "</span>" +
        escapeHtml(raw.slice(i + k.length, end)) + (end < raw.length ? "…" : "");
    }

    // 菜单图标：统一 24 视图框 + currentColor 线性描边，跟原生菜单观感一致
    const MENU_PATHS = {
      edit: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
      select: "M4 8h9a4 4 0 0 1 0 8H8m0 0 3-3m-3 3 3 3",
      pin: "M9 4h6l-1 5 3 3H7l3-3-1-5zM12 12v8",
      unpin: "M9 4h6l-1 5 3 3H7l3-3-1-5zM12 12v8M4 4l16 16",
      archive: "M4 7h16v12H4zM3 4h18v3H3zM10 11h4",
      convert: "M4 8h13l-3-3M20 16H7l3 3",
      folder: "M4 6h5l2 2h9v10H4z",
      unfile: "M4 6h5l2 2h9v10H4zM9 13l6 0",
      trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
    };

    function menuIcon(name) {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("width", "16");
      svg.setAttribute("height", "16");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "1.7");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      svg.style.cssText = "flex:0 0 auto;opacity:.7;";
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", MENU_PATHS[name] || MENU_PATHS.edit);
      svg.appendChild(path);
      return svg;
    }

    // 把附件路径补成能直接给 <img src> 用的地址。
    // Blinko 的 /api/file/* 需要认证：宿主自己的图片组件用 axios 带 Authorization 取 blob，
    // <img> 没法加 header，所以走宿主支持的 ?token= 查询参数（打包源码里 Pot() 就支持 token）。
    function fileUrl(path) {
      const p = String(path == null ? "" : path);
      if (!p || /^(?:data:|blob:)/i.test(p)) return p;
      try {
        const u = new URL(p, window.location.origin);
        if (/^\/api\/(?:s3)?file\//.test(u.pathname) && !u.searchParams.get("token")) {
          let tk = "";
          try {
            const us = window.Blinko && window.Blinko.store && window.Blinko.store.userStore;
            tk = (us && us.token) || "";
            if (!tk) {
              const v = us && us.tokenData && us.tokenData.value;
              tk = (v && v.token) || "";
            }
          } catch (e) {}
          if (tk) u.searchParams.set("token", tk);
        }
        return u.href;
      } catch (e) { return p; }
    }

    // 极简 Markdown 渲染：只处理笔记里最常见的语法，先转义再拼标签，避免注入。
    // 不追求完整兼容，够看、够稳就行——详情区不再依赖任何 iframe。
    function renderMarkdown(src) {
      const lines = String(src == null ? "" : src).replace(/\r\n/g, "\n").split("\n");
      const inline = (t) => escapeHtml(t)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        // 图片直接渲染成 <img>，以前是转成「[图片] 链接」，正文里的图根本看不到。
        // 不用 loading="lazy"：预览层是 absolute 覆盖容器，lazy 在部分浏览器里不会触发加载。
        .replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, function (m, alt, url) {
          const raw = String(url).replace(/&amp;/g, "&");
          const src = fileUrl(raw).replace(/&/g, "&amp;");
          return '<img class="fa-md-img" src="' + src + '" alt="' + alt + '" />';
        })
        .replace(/\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
        .replace(/~~([^~]+)~~/g, "<del>$1</del>");
      const out = [];
      let list = null; // "ul" | "ol"
      let inCode = false;
      let imgBuf = [];   // 连续的「整行都是图片」攒起来，装进一个 flex 容器，像原生那样换行排列
      const codeBuf = [];
      const closeList = () => { if (list) { out.push("</" + list + ">"); list = null; } };
      const flushImgs = () => {
        if (!imgBuf.length) return;
        out.push('<div class="fa-md-imgs">' + imgBuf.join("") + "</div>");
        imgBuf = [];
      };
      for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        const line = raw.replace(/\s+$/, "");
        if (/^\s*```/.test(line)) {
          if (inCode) { out.push("<pre><code>" + escapeHtml(codeBuf.join("\n")) + "</code></pre>"); codeBuf.length = 0; inCode = false; }
          else { closeList(); inCode = true; }
          continue;
        }
        if (inCode) { codeBuf.push(raw); continue; }
        // 整行只有图片（可能一行里并排多张）：成组输出，交给 .fa-md-imgs 排版
        if (/^\s*(?:!\[[^\]]*\]\([^)\s]+[^)]*\)\s*)+$/.test(line)) {
          closeList();
          imgBuf.push(inline(line));
          continue;
        }
        flushImgs();
        if (!line.trim()) { closeList(); continue; }
        if (/^\s*([-*_])\s*\1\s*\1[\s-*_]*$/.test(line)) { closeList(); out.push("<hr />"); continue; }
        const h = /^(#{1,6})\s+(.*)$/.exec(line);
        if (h) { closeList(); const n = h[1].length; out.push("<h" + n + ">" + inline(h[2]) + "</h" + n + ">"); continue; }
        const q = /^\s*>\s?(.*)$/.exec(line);
        if (q) { closeList(); out.push("<blockquote>" + inline(q[1]) + "</blockquote>"); continue; }
        const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
        if (ul) {
          if (list !== "ul") { closeList(); out.push("<ul>"); list = "ul"; }
          let body = ul[1];
          const todo = /^\[( |x|X)\]\s+(.*)$/.exec(body);
          if (todo) body = (todo[1].toLowerCase() === "x" ? "☑ " : "☐ ") + todo[2];
          out.push("<li>" + inline(body) + "</li>");
          continue;
        }
        const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
        if (ol) {
          if (list !== "ol") { closeList(); out.push("<ol>"); list = "ol"; }
          out.push("<li>" + inline(ol[1]) + "</li>");
          continue;
        }
        closeList();
        out.push("<p>" + inline(line) + "</p>");
      }
      if (inCode && codeBuf.length) out.push("<pre><code>" + escapeHtml(codeBuf.join("\n")) + "</code></pre>");
      flushImgs();
      closeList();
      return out.join("");
    }

    function shortTime(value) {
      try {
        const d = new Date(value);
        if (isNaN(d.getTime())) return "";
        return d.toLocaleString("zh-CN", {
          month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
        });
      } catch (e) { return ""; }
    }

    function buildTree(paths) {
      const root = { name: "", path: "", children: [] };
      paths.slice().sort((a, b) => a.localeCompare(b, "zh-CN")).forEach((p) => {
        const parts = String(p).split("/").filter(Boolean);
        let cur = root;
        parts.forEach((part, i) => {
          const path = parts.slice(0, i + 1).join("/");
          let node = cur.children.find((c) => c.name === part);
          if (!node) { node = { name: part, path: path, children: [] }; cur.children.push(node); }
          cur = node;
        });
      });
      return root;
    }

    _export("default", class {
      constructor() {
        Object.assign(this, {
          name: PLUGIN_NAME,
          author: "jinghua1126",
          url: "https://github.com/jinghua1126/blinko-folder-archive",
          version: "1.0.0",
          minAppVersion: "0.0.0",
          displayName: {
            default: "Folder Archive", zh: "文件夹",
            zh_CN: "文件夹", "zh-CN": "文件夹", "zh-Hans": "文件夹",
          },
          description: {
            default: "Archive notes into freely named folders.",
            zh: "按自定义文件夹归档、浏览 Blinko 笔记。",
            zh_CN: "按自定义文件夹归档、浏览 Blinko 笔记。",
            "zh-CN": "按自定义文件夹归档、浏览 Blinko 笔记。",
          },
          readme: { default: "README.md", zh: "README_zh.md" },
        });
        this.notes = [];
        this.folders = [];
        this.selected = "__all__";
        this.keyword = "";
        this.searchFolded = {}; // 搜索结果里被手动收起的分组（只作用于当前这次搜索）
        this.expandedFolders = {}; // key -> true 表示展开；默认全部收拢（点一下再展开）
        this.selectedIds = {};
        this.selectMode = false;
        this.panel = null;
        this.editingNote = null;
        this._dirty = false;
        this._detailMode = "edit";
        this._navCollapsed = false;
        this._menu = null;
        this._pendingOpen = null;
      }

      // ===================== 生命周期 =====================

      async init() {
        const self = this;
        try { this.initI18n(); } catch (e) { console.error("[fa] i18n", e); }
        // iframe 里只当普通原生页面用，不注入任何插件 UI
        if (IN_FRAME) return;

        // 编辑器顶部工具栏的文件夹图标已取消：它和 FAB 一样点击就 openFolderPage()，
        // 会把文件夹页强行挂回 DOM，压在宿主编辑器 z-[9999] 上造成重叠。
        // 「文件夹」入口只保留侧栏抽屉里原位置那一个。

        try {
          if (window.Blinko.addRightClickMenu) {
            window.Blinko.addRightClickMenu({
              name: "folder-archive-move",
              label: this.t("fa_moveHere"),
              icon: "tabler:folder",
              onClick: async (note) => { if (note && note.id) await self.openMoveDialog(note); },
            });
          }
        } catch (e) { console.error("[fa] rightclick", e); }

        // 唯一点击入口：事件委托，节点何时插入都能响应
        if (!this._navClick) {
          this._navClick = (ev) => {
            let t = ev.target;
            while (t && t !== document) {
              if (t.getAttribute && t.getAttribute(NAV_ATTR) === "1") {
                ev.preventDefault();
                ev.stopPropagation();
                self.openFolderPage();
                return;
              }
              t = t.parentElement;
            }
          };
          document.addEventListener("click", this._navClick, true);
        }

        // 编辑期间整页垫在弹层下面（_pinned）。这时用户如果点了原生那边的链接换页面，
        // 必须先把整页放回正常层级 —— 否则文件夹页会一直压在闪念/笔记/设置上面。
        // 只认「原生导航链接」，并且排除编辑器弹层内部的链接（正文里常有超链接）。
        if (!this._navLeave) {
          this._navLeave = (ev) => {
            if (!self._pinned) return;
            let t = ev.target;
            while (t && t !== document) {
              if (t.closest && t.closest("#" + PAGE_ID)) return;
              if (t.tagName === "A" && t.getAttribute("href")) {
                let layer = null;
                try { layer = self._findEditorLayer(); } catch (e) {}
                if (layer && layer.contains(t)) return;
                self._pinned = false;
                try { self._clearNativeFilter(); } catch (e) {}
                try { self.syncPageOffset(); } catch (e) {}
                return;
              }
              t = t.parentElement;
            }
          };
          document.addEventListener("click", this._navLeave, true);
        }

        // 只负责「挂载/卸载整页」和一个兜底入口；不再往原生侧栏插任何东西。
        // 之前所有怪问题（高亮掉色、侧栏被遮、标题被改）都来自改宿主 DOM，这里全部撤掉。
        const inject = () => {
          // 侧栏「文件夹」入口：缺失就补一次（Blinko 重渲染会清掉注入项）
          try { self.injectNavItems(); } catch (e) {}
          try { self.ensureFloatingButton(); } catch (e) {}
          // 侧栏入口注入可能慢于 FAB 创建，每轮巡检都按「当前是否在文件夹页 + 侧栏有没有入口」重判显隐
          try { self._syncFabVisibility(!self._folderView()); } catch (e) {}
          try { self.syncSidebarCollapse(); } catch (e) {}
          try { self.syncFolderPage(); } catch (e) {}
          // 高亮自愈：在文件夹页就保持点亮，离开文件夹页必须熄灭。
          // 之前只在 folder 页「补亮」、从不熄灭，于是切到笔记/统计后「文件夹」一直亮着。
          try { self.syncNavHighlight(self._folderView()); } catch (e) {}
          // 侧栏展开/收起会改变宽度，每轮都重算整页左边界
          try { self.syncPageOffset(); } catch (e) {}
        };
        inject();
        try {
          this.sidebarObserver = new MutationObserver(inject);
          this.sidebarObserver.observe(document.body, { childList: true, subtree: true });
        } catch (e) {}
        this.sidebarTimer = setInterval(inject, 600);
        // 即时检测侧栏宽度：原生收起动画一启动就同步隐藏文字，避免「闪一下」。
        // ResizeObserver 每一步布局变化都回调，比 600ms 轮询快得多。
        try {
          if (window.ResizeObserver) {
            this.sidebarResizeObserver = new window.ResizeObserver(() => {
              try { self.syncSidebarCollapse(); } catch (e) {}
            });
          }
        } catch (e) {}
        try {
          this._popHandler = () => {
            // 浏览器前进/后退 = 用户真的要换页，垫层立刻失效
            this._pinned = false;
            try { this._clearNativeFilter(); } catch (e) {}
            try { self.syncFolderPage(); } catch (e) {}
          };
          window.addEventListener("popstate", this._popHandler);
        } catch (e) {}
        try { self.syncFolderPage(); } catch (e) {}
      }

      destroy() {
        if (this._nativeFrameTimer) { clearInterval(this._nativeFrameTimer); this._nativeFrameTimer = null; }
        if (this._frameTidyTimer) { clearInterval(this._frameTidyTimer); this._frameTidyTimer = null; }
        if (this.sidebarTimer) clearInterval(this.sidebarTimer);
        if (this.sidebarObserver) { try { this.sidebarObserver.disconnect(); } catch (e) {} }
        if (this.sidebarResizeObserver) { try { this.sidebarResizeObserver.disconnect(); } catch (e) {} }
        if (this._navClick) {
          document.removeEventListener("click", this._navClick, true);
          this._navClick = null;
        }
        if (this._navLeave) {
          document.removeEventListener("click", this._navLeave, true);
          this._navLeave = null;
        }
        if (this._popHandler) {
          try { window.removeEventListener("popstate", this._popHandler); } catch (e) {}
          this._popHandler = null;
        }
        this.unmountFolderPage();
        try { document.body.classList.remove("fa-sidebar-collapsed"); } catch (e) {}
        try { document.body.classList.remove("fa-folder-page"); } catch (e) {}
        const prog = document.getElementById("folder-archive-batch-progress");
        if (prog && prog.parentNode) prog.parentNode.removeChild(prog);
        const fab = document.getElementById("folder-archive-fab");
        if (fab && fab.parentNode) fab.parentNode.removeChild(fab);
        const injected = document.querySelectorAll('[' + NAV_ATTR + '="1"]');
        for (let i = 0; i < injected.length; i++) {
          if (injected[i].parentNode) injected[i].parentNode.removeChild(injected[i]);
        }
      }

      // ===================== 多语言 =====================

      initI18n() {
        const zh = {
          fa_title: "文件夹",
          fa_folders: "文件夹",
          fa_all: "全部笔记",
          fa_unfiled: "未归档",
          fa_newFolder: "新建文件夹",
          fa_newHint: "输入文件夹名，如：工作/项目A",
          fa_newSub: "新建子文件夹",
          fa_newSubHint: "在此文件夹下新建子文件夹",
          fa_newNote: "新建笔记",
          fa_newBlinko: "+ 闪念",
          fa_newNoteType: "+ 笔记",
          fa_newTodo: "+ 待办",
          fa_newNoteHint: "在当前文件夹中新建",
          fa_createNoteFailed: "新建笔记失败",
          fa_createdNote: "已新建",
          fa_parentFolder: "新建位置",
          fa_subName: "子文件夹名",
          fa_create: "创建",
          fa_search: "搜索当前文件夹的笔记…",
          fa_searchBtn: "搜索",
          fa_searchClear: "清除搜索",
          fa_searchResult: "搜索「{k}」：找到 {n} 条",
          fa_searchNone: "没有匹配「{k}」的笔记、闪念或待办",
          fa_searchHint: "回车搜索，Esc 清除",
          fa_move: "移动",
          fa_moveHere: "移到文件夹…",
          fa_moveTitle: "移到文件夹",
          fa_confirm: "确定移动",
          fa_cancel: "取消",
          fa_createAndMove: "新建并移入",
          fa_moved: "已移动",
          fa_moveFailed: "移动失败",
          fa_created: "文件夹已创建",
          fa_exists: "该文件夹已存在",
          fa_empty: "这里还没有笔记",
          fa_count: "篇笔记",
          fa_loading: "正在读取笔记…",
          fa_loadingEditor: "正在打开编辑区…",
          fa_none: "（无标题笔记）",
          fa_saveFailed: "保存文件夹清单失败",
          fa_close: "关闭",
          fa_openNative: "原生页打开",
          fa_editNote: "编辑",
          fa_openFailPlain: "没能自动打开编辑器，请到笔记列表里双击这条笔记",
          fa_openFailFiltered: "这条笔记不在列表第一页，已按正文把它筛出来，双击它即可编辑",
          fa_openingTip: "正在打开这条笔记…",
          fa_backToFolder: "← 返回文件夹",
          fa_closeEdit: "完成编辑",
          fa_emptyContent: "（空白笔记）",
          fa_batchMove: "批量移动到…",
          fa_batchTitle: "批量移动笔记",
          fa_selected: "已选",
          fa_selectAll: "全选",
          fa_clearSel: "清空选择",
          fa_moving: "正在移动",
          fa_batchDone: "批量移动完成",
          fa_selectHint: "请先勾选要移动的笔记",
          fa_menu: "更多操作",
          fa_menuEdit: "编辑",
          fa_menuSelect: "多选",
          fa_menuPin: "置顶",
          fa_menuUnpin: "取消置顶",
          fa_menuArchive: "归档",
          fa_menuConvertTo: "转换为",
          fa_menuRemoveFolder: "从文件夹移除",
          fa_menuTrash: "回收站",
          fa_trashed: "已移入回收站",
          fa_createTarget: "新建并全部移入",
          fa_content: "笔记内容",
          fa_contentHint: "点击左侧笔记查看内容",
          fa_previewBack: "返回列表",
          fa_batchEntry: "批量移动",
          fa_exitSelect: "退出多选",
          fa_delFolder: "删除文件夹",
          fa_delFolderTitle: "删除文件夹",
          fa_delFolderBody: "其中的笔记会移到「未归档」（笔记本身不会删除），子文件夹也会一并删除。共涉及",
          fa_delFolderUnit: "篇笔记。确定删除吗？",
          fa_deleted: "文件夹已删除",
          fa_delete: "删除",
          fa_save: "保存",
          fa_saved: "已保存",
          fa_saveNoteFailed: "保存笔记失败",
          fa_editInline: "已启用 Blinko 原生编辑器，修改自动保存",
          fa_modePreview: "阅读",
          fa_modeEdit: "编辑",
          fa_autosaveOn: "自动保存已开启",
          fa_unsaved: "未保存…",
          fa_saving: "正在保存…",
          fa_savedAt: "已自动保存 {t}",
          fa_navCollapse: "收起文件夹与笔记",
          fa_navExpand: "展开文件夹与笔记",
          fa_foldFolder: "收起文件夹",
          fa_unfoldFolder: "展开文件夹",
          fa_typeNote: "笔记",
          fa_typeFlash: "闪念",
          fa_typeTodo: "待办",
          fa_typeUnknown: "未分类",
          fa_previewCollapse: "收起详情",
          fa_previewExpand: "展开详情",
          fa_limit: "只显示前 200 条，共 {n} 条",
        };
        const en = {
          fa_title: "Folders",
          fa_folders: "Folders",
          fa_all: "All notes",
          fa_unfiled: "Unfiled",
          fa_newFolder: "New folder",
          fa_newHint: "Folder name, e.g. Work/ProjectA",
          fa_newSub: "New subfolder",
          fa_newSubHint: "Create a subfolder inside this folder",
          fa_newNote: "New note",
          fa_newBlinko: "+ Flash",
          fa_newNoteType: "+ Note",
          fa_newTodo: "+ Todo",
          fa_newNoteHint: "Create in the current folder",
          fa_createNoteFailed: "Failed to create note",
          fa_createdNote: "Created",
          fa_parentFolder: "Create in",
          fa_subName: "Subfolder name",
          fa_create: "Create",
          fa_search: "Search notes in this folder…",
          fa_searchBtn: "Search",
          fa_searchClear: "Clear search",
          fa_searchResult: "“{k}”: {n} found",
          fa_searchNone: "No notes, flashes or todos match “{k}”",
          fa_searchHint: "Enter to search, Esc to clear",
          fa_move: "Move",
          fa_moveHere: "Move to folder…",
          fa_moveTitle: "Move to folder",
          fa_confirm: "Move here",
          fa_cancel: "Cancel",
          fa_createAndMove: "Create and move",
          fa_moved: "Moved",
          fa_moveFailed: "Move failed",
          fa_created: "Folder created",
          fa_exists: "Folder already exists",
          fa_empty: "No notes here",
          fa_count: "notes",
          fa_loading: "Loading notes…",
          fa_loadingEditor: "Opening editor…",
          fa_none: "(Untitled)",
          fa_saveFailed: "Failed to save folder list",
          fa_close: "Close",
          fa_openNative: "Open in Blinko",
          fa_editNote: "Edit",
          fa_openFailPlain: "Couldn't open the editor automatically. Double-click this note in the note list.",
          fa_openFailFiltered: "This note is not on the first page. It has been filtered out by its text — double-click it to edit.",
          fa_openingTip: "Opening this note…",
          fa_backToFolder: "← Back to folders",
          fa_closeEdit: "Done",
          fa_emptyContent: "(empty note)",
          fa_batchMove: "Batch move…",
          fa_batchTitle: "Batch move notes",
          fa_selected: "Selected",
          fa_selectAll: "Select all",
          fa_clearSel: "Clear",
          fa_moving: "Moving",
          fa_batchDone: "Batch move done",
          fa_selectHint: "Select notes first",
          fa_menu: "More",
          fa_menuEdit: "Edit",
          fa_menuSelect: "Select",
          fa_menuPin: "Pin",
          fa_menuUnpin: "Unpin",
          fa_menuArchive: "Archive",
          fa_menuConvertTo: "Convert to",
          fa_menuRemoveFolder: "Remove from folder",
          fa_menuTrash: "Trash",
          fa_trashed: "Moved to trash",
          fa_createTarget: "Create and move all",
          fa_content: "Note content",
          fa_contentHint: "Click a note to view its content",
          fa_previewBack: "Back to list",
          fa_batchEntry: "Batch move",
          fa_exitSelect: "Exit multi-select",
          fa_delFolder: "Delete folder",
          fa_delFolderTitle: "Delete folder",
          fa_delFolderBody: "Notes in it will be moved to Unfiled (notes are not deleted). Subfolders will also be removed. Affected:",
          fa_delFolderUnit: "notes. Delete anyway?",
          fa_deleted: "Folder deleted",
          fa_delete: "Delete",
          fa_save: "Save",
          fa_saved: "Saved",
          fa_saveNoteFailed: "Failed to save note",
          fa_editInline: "Native Blinko editor, changes save automatically",
          fa_modePreview: "Preview",
          fa_modeEdit: "Edit",
          fa_autosaveOn: "Autosave on",
          fa_unsaved: "Unsaved…",
          fa_saving: "Saving…",
          fa_savedAt: "Autosaved {t}",
          fa_navCollapse: "Collapse folders and notes",
          fa_navExpand: "Expand folders and notes",
          fa_foldFolder: "Collapse folder",
          fa_unfoldFolder: "Expand folder",
          fa_typeNote: "Note",
          fa_typeFlash: "Flash",
          fa_typeTodo: "Todo",
          fa_typeUnknown: "Other",
          fa_previewCollapse: "Collapse detail",
          fa_previewExpand: "Expand detail",
          fa_limit: "Showing first 200 of {n} notes",
        };
        ["zh", "zh_CN", "zh-CN", "zh-Hans"].forEach((lang) => {
          window.Blinko.i18n.addResourceBundle(lang, "translation", zh);
        });
        window.Blinko.i18n.addResourceBundle("en", "translation", en);
      }

      t(key, vars) {
        let out = key;
        try { out = window.Blinko.i18n.t(key); } catch (e) {}
        if (vars) {
          Object.keys(vars).forEach((k) => { out = String(out).split("{" + k + "}").join(String(vars[k])); });
        }
        return out;
      }

      // ===================== 侧栏注入 =====================

      findTodoAnchors() {
        const found = [];
        try {
          const list = document.querySelectorAll('a[href*="path=todo"]');
          for (let i = 0; i < list.length; i++) found.push(list[i]);
        } catch (e) {}
        if (found.length) return found;
        const labels = ["待办", "Todo", "To-Do", "To do", "TODO"];
        try {
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          let node;
          while ((node = walker.nextNode())) {
            const txt = (node.textContent || "").trim();
            if (labels.indexOf(txt) === -1) continue;
            const parent = node.parentElement;
            if (!parent) continue;
            const item = parent.closest("a") || parent.parentElement;
            if (item && item.parentElement) found.push(item);
          }
        } catch (e) {}
        return found;
      }

      injectNavItems() {
        const self = this;
        const anchors = this.findTodoAnchors();
        anchors.forEach((anchor) => {
          try {
            if (!anchor.parentElement) return;
            const prev = anchor.previousElementSibling;
            if (prev && prev.getAttribute && prev.getAttribute(NAV_ATTR) === "1") return;
            const inBottomBar = !!(anchor.closest && anchor.closest(".blinko-bottom-bar"));

            const link = document.createElement("a");
            link.setAttribute(NAV_ATTR, "1");
            link.className = inBottomBar ? (anchor.className || "") : SIDEBAR_ITEM_CLASS;
            link.style.cssText = "cursor:pointer;display:flex;align-items:center;";
            if (!inBottomBar) {
              link.style.gap = "10px";
              link.setAttribute("data-fa-sidebar-item", "1");
            }

            const iconWrap = document.createElement("span");
            iconWrap.className = "fa-nav-icon";
            iconWrap.style.cssText = "display:flex;align-items:center;justify-content:center;flex:0 0 auto;";
            iconWrap.innerHTML = FOLDER_SVG;
            link.appendChild(iconWrap.firstChild);

            if (!inBottomBar) {
              const label = document.createElement("span");
              label.className = "fa-nav-label";
              label.textContent = this.t("fa_folders");
              // 动画期间先不让文字折行成竖排，避免收起瞬间「闪一下」
              label.style.whiteSpace = "nowrap";
              label.style.overflow = "hidden";
              link.appendChild(label);
            }
            anchor.parentElement.insertBefore(link, anchor);
            try {
              if (!inBottomBar && this.sidebarResizeObserver) this.sidebarResizeObserver.observe(link);
            } catch (e) {}
          } catch (e) { console.error("[fa] inject nav", e); }
        });
      }

      // 检测原生侧栏是否处于收起（窄图标）状态：收起时把注入项文字隐藏，只留图标。
      // 原生的侧栏折叠箭头由 Blinko 自己管理，本方法不修改它。
      syncSidebarCollapse() {
        let collapsed = false;
        try {
          const items = document.querySelectorAll('a[data-fa-sidebar-item="1"]');
          for (let i = 0; i < items.length; i++) {
            const r = items[i].getBoundingClientRect();
            // 阈值放宽到 120：原生收起动画一变窄就隐藏文字，不等到彻底变细
            if (r.width > 0 && r.width < 120) { collapsed = true; break; }
          }
        } catch (e) {}
        try { document.body.classList.toggle("fa-sidebar-collapsed", collapsed); } catch (e) {}
      }

      // HeroUI 的主题变量存的是 HSL / RGB 分量，直接当颜色用是非法值：
      // 之前 FAB 写 background:var(--heroui-primary,#3b82f6)，变量存在但值是 "212 100% 50%"，
      // 整条声明被丢弃 → 白底 + 白图标 = 看不见的白色圆圈。这里把它包成合法颜色。
      _asCssColor(v) {
        v = String(v || "").trim();
        if (!v) return "";
        // HSL 分量 "212 100% 50%" / "212 100% 50% / .9"
        if (/^[\d.]+\s+[\d.]+%\s+[\d.]+%/.test(v)) return "hsl(" + v + ")";
        // RGB 分量 "59 130 246"
        if (/^\d+\s+\d+\s+\d+/.test(v)) return "rgb(" + v + ")";
        // 已经是完整颜色
        if (/^(#|hsl\(|rgb\(|oklch\(|color\()/i.test(v)) return v;
        return "";
      }

      // 浮动「文件夹」按钮已取消：侧栏抽屉里已有原位置的「文件夹」入口，
      // 这个 FAB 纯属多余，而且点它会把文件夹页强行挂回 DOM，
      // 正好压在宿主编辑器（z-[9999]）之上，造成重叠。
      // 保留这个方法只是为了清理旧版本残留的按钮 —— 只删不建。
      ensureFloatingButton() {
        try {
          const old = document.getElementById("folder-archive-fab");
          if (old && old.parentNode) old.parentNode.removeChild(old);
        } catch (e) {}
      }

      // ===================== 整页模式 =====================

      currentPath() {
        try { return new URLSearchParams(window.location.search).get("path"); }
        catch (e) { return null; }
      }

      // 「现在算不算在文件夹视图」。编辑期间整页垫在弹层下面，URL 还是原生 tab
      // （见 _pinFolderUnderModal 的说明），所以不能只看 URL。
      _folderView() {
        return this._pinned === true || this.currentPath() === "folder";
      }

      openFolderPage() {
        try {
          // 显式回根路径：从 /detail/<id> 兜底打开编辑器后，pathname 还停在 detail，
          // 只用 set("path") 会把 pathname 留成 /detail/<id>，宿主仍认为在详情页。
          window.history.pushState({ folderArchive: true }, "", "/?path=folder");
        } catch (e) {}
        this.syncFolderPage();
        // 点完就失焦：否则这个链接一直带着焦点框，看起来像「一直高亮」
        try {
          const a = document.activeElement;
          if (a && a.blur && a.getAttribute && a.getAttribute(NAV_ATTR) === "1") a.blur();
        } catch (e) {}
      }

      closeFolderPage() {
        this.closeNoteMenu();
        this._stopOpenTicker();
        try {
          const u = new URL(window.location.href);
          u.searchParams.set("path", "all");
          window.history.pushState({}, "", u.toString());
        } catch (e) {}
        this.unmountFolderPage();
      }

      // 手机端原生顶部栏顶部高度。整页要把它让出来，否则汉堡按钮被盖住，
      // 用户点不到、侧栏抽屉也就永远打不开（就是「左侧原生栏直接没了」）。
      mobileTopInset() {
        let best = 0;
        try {
          const cands = document.querySelectorAll("header, nav, [class*='sticky'], [class*='fixed']");
          for (let i = 0; i < cands.length; i++) {
            const n = cands[i];
            if (n.closest("#" + PAGE_ID)) continue;
            const r = n.getBoundingClientRect();
            if (r.top > 6) continue;
            if (r.height < 36 || r.height > 130) continue;
            if (r.width < window.innerWidth * 0.85) continue;
            if (r.bottom > best) best = r.bottom;
          }
        } catch (e) {}
        return Math.round(best);
      }

      // 按原生侧栏的实际右边界给整页让位，避免盖住导航栏。
      // 侧栏展开/收起宽度会变，所以每轮同步都重新量一次。
      syncPageOffset() {
        const page = document.getElementById(PAGE_ID);
        if (!page) return;
        // 手机窄屏没有常驻侧栏，整页铺满；但必须让出原生顶部栏，并且压低层级，
        // 否则汉堡按钮被盖、抽屉拉出来也在整页下面 —— 表现就是「手机上原生侧栏消失了」。
        if (window.innerWidth <= 820) {
          const top = this.mobileTopInset();
          page.style.left = "0px";
          page.style.right = "auto";
          page.style.top = top + "px";
          page.style.bottom = "auto";
          page.style.width = window.innerWidth + "px";
          page.style.height = Math.max(320, window.innerHeight - top) + "px";
          page.style.zIndex = "30";
          return;
        }
        page.style.top = "0px";
        page.style.bottom = "0px";
        page.style.height = "auto";
        // 打开原生编辑器期间，整页要垫在编辑弹层（z-[2001]）下面，
        // 这样用户关掉编辑器时身下就是文件夹页 —— 不用再猜「编辑器什么时候关」。
        // 编辑期间（_pinned）整页压到最低：此时它已被 fa-editor-open 的 visibility:hidden
        // 彻底隐藏，层级再兜一道保险，无论宿主 editor dialog 用什么层级都不会被我们盖住。
        page.style.zIndex = this._pinned ? "1" : "9990";
        let left = 0;

        // 首选：原生侧栏的「待办/全部/笔记」菜单链接一定在侧栏内部，
        // 向上爬到 .layout-container 的直接子级，那个容器的右边界就是侧栏外沿。
        // 这个选择器在早前版本已被验证有效（插件入口就是靠它定位的）。
        try {
          const container = document.querySelector(".layout-container");
          const item = document.querySelector('a[href*="path=todo"]') ||
            document.querySelector('a[href*="path=all"]') ||
            document.querySelector('a[href*="path=/all"]');
          if (container && item) {
            let side = item;
            while (side && side.parentElement && side.parentElement !== container) side = side.parentElement;
            if (side && side.parentElement === container) {
              const sr = side.getBoundingClientRect();
              if (sr.width >= 40 && sr.width <= 520) left = sr.right;
            }
          }
        } catch (e) {}

        // 次选：所有贴左边缘的原生菜单项的右边界取最大值
        if (!left) {
          try {
            const nodes = document.querySelectorAll("a, button, [role='link']");
            for (let i = 0; i < nodes.length; i++) {
              const n = nodes[i];
              if (n.closest("#" + PAGE_ID)) continue;
              const r = n.getBoundingClientRect();
              if (r.width < 40 || r.width > 460) continue;
              if (r.height < 18 || r.height > 90) continue;
              if (r.left > 16) continue;
              if (r.right > window.innerWidth * 0.45) continue;
              if (r.right > left) left = r.right;
            }
          } catch (e) {}
        }

        // 兜底：侧栏收起时约 44~64px
        if (!left || left < 40) left = 60;
        if (left > window.innerWidth * 0.5) left = 60;
        const v = Math.round(left);
        // 每次都写，侧栏展开/收起都能跟上
        page.style.left = v + "px";
        page.style.width = Math.max(320, window.innerWidth - v) + "px";
      }

      // 自身状态巡检：Blinko 重渲染侧栏时会把注入项的 class / 内联样式冲掉，
      // 表现就是「高亮几秒后自己消失」。每轮同步都检查一次，掉了立刻补回来。
      keepNavActive() {
        const on = this._folderView();
        const items = document.querySelectorAll("a[" + NAV_ATTR + '="1"]:not(#folder-archive-fab)');
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          if (!on) { this.applyNavActive(it, false); continue; }
          let lost = !it.classList.contains("fa-nav-active");
          if (!lost) {
            try {
              const bg = getComputedStyle(it).backgroundColor;
              lost = !bg || bg === "transparent" || /rgba\(0,\s*0,\s*0,\s*0\)/.test(bg);
            } catch (e) {}
          }
          if (lost) this.applyNavActive(it, true);
        }
      }

      syncFolderPage() {
        const on = this._folderView();
        const mounted = !!document.getElementById(PAGE_ID);
        if (on && !mounted) this.mountFolderPage();
        else if (!on && mounted) this.unmountFolderPage();
        // body 状态类：高亮完全交给 CSS（与已验证有效的 fa-sidebar-collapsed 同一机制），
        // 不依赖 JS 内联样式，Blinko 重绘侧栏后依然生效。
        try { document.body.classList.toggle("fa-folder-page", on); } catch (e) {}
      }

      syncNavHighlight(on) {
        try {
          // 强注入：不依赖 body class / class 名匹配，直接按 NAV_ATTR 找到注入项写内联 !important。
          // 之前纯 CSS 方案会被 Blinko 重绘或主题样式覆盖，导致「文件夹」看起来没选中。
          const allOurs = document.querySelectorAll('a[' + NAV_ATTR + '="1"]:not(#folder-archive-fab)');
          for (let i = 0; i < allOurs.length; i++) this.applyNavActive(allOurs[i], on);
          const navs = document.querySelectorAll('a[' + NAV_ATTR + '="1"]');
          const ours = [];
          for (let i = 0; i < navs.length; i++) {
            const a = navs[i];
            if (a.id === "folder-archive-fab") continue;
            if (!SIDEBAR_ITEM_CLASS.split(/\s+/).every((c) => a.classList.contains(c))) continue;
            ours.push(a);
            this.applyNavActive(a, on);
          }
          const roots = [];
          ours.forEach((a) => {
            let p = a.parentElement;
            for (let k = 0; k < 2 && p; k++) {
              if (roots.indexOf(p) === -1) roots.push(p);
              p = p.parentElement;
            }
          });
          const seen = [];
          (roots.length ? roots : [document.body]).forEach((root) => {
            const items = root.querySelectorAll("a");
            for (let i = 0; i < items.length; i++) {
              const node = items[i];
              if (node.getAttribute(NAV_ATTR) === "1") continue;
              if (seen.indexOf(node) !== -1) continue;
              seen.push(node);
              this.suppressNavItem(node, on);
            }
          });
        } catch (e) {}
      }

      // 「文件夹」项高亮：样式全部由 body.fa-folder-page + CSS 负责，
      // 这里只维护一个标记 class（不再写内联样式，避免被 Blinko 重绘冲掉）。
      // 从原生侧栏「当前选中项」身上现取真实颜色。
      // 不能直接用 var(--heroui-primary)：HeroUI 这个变量存的是 HSL 分量（如 "212 100% 50%"），
      // 直接当 background-color 用是非法值，整条声明会被丢弃 —— 这就是高亮一直不显示的原因。
      // 「文件夹」项高亮配色。
      // 旧做法是「在 DOM 里找第一个有背景色的 a/button，抄它的颜色」—— 一旦采样那一刻
      // 原生侧栏没有选中项（比如刚从笔记页切回来），抄到的就是某个灰色按钮，
      // 并且缓存 20 秒，于是高亮变成淡灰色。现在改为直接用主题主色变量。
      // 注意 HeroUI 的 --heroui-primary 存的是 HSL 分量（"212 100% 50%"），
      // 必须包一层 hsl() 才是合法颜色，直接当 background-color 用整条声明会被丢弃。
      _themeKey() {
        try { return document.documentElement.classList.contains("dark") ? "dark" : "light"; } catch (e) { return "light"; }
      }

      // 只在「类名方案失效」时才用得上：给内联色兜底。
      // 采样顺序：原生正被选中的那一项（最准，就是系统此刻的高亮色）→ 上次量到的（按主题分开存）
      // → 主题主色变量 → 任意侧栏项。之前「淡灰色」就是因为在错误时机采样了随便一个按钮还缓存了 20 秒。
      nativeActiveStyle() {
        const now = Date.now();
        const theme = this._themeKey();
        if (this._navStyleCache && this._navStyleTheme === theme && now - this._navStyleAt < 3000) return this._navStyleCache;

        const asColor = (v) => {
          v = String(v || "").trim();
          if (!v) return "";
          // HeroUI 常见两种存法：HSL 分量 "212 100% 50%" 或 RGB 分量 "59 130 246"
          if (/^[\d.]+\s+[\d.]+%\s+[\d.]+%(\s*\/\s*[\d.]+)?$/.test(v)) return "hsl(" + v + ")";
          if (/^\d+\s+\d+\s+\d+(\s*\/\s*[\d.]+)?$/.test(v)) return "rgb(" + v + ")";
          return v;
        };

        let bg = "", fg = "";

        // ① 原生正在选中的侧栏项：它身上带着 !bg-primary，量出来就是系统当前主题下的高亮色
        try {
          const cands = document.querySelectorAll('a[class*="!bg-primary"]');
          for (let i = 0; i < cands.length; i++) {
            const a = cands[i];
            if (a.getAttribute(NAV_ATTR) === "1" || a.id === "folder-archive-fab") continue;
            if (a.closest("#" + PAGE_ID)) continue;
            const cs = getComputedStyle(a);
            const b = cs.backgroundColor;
            if (!b || b === "transparent" || /rgba\(0,\s*0,\s*0,\s*0\)/.test(b)) continue;
            bg = b; fg = cs.color;
            break;
          }
        } catch (e) {}

        // ② 上次量到的（按主题分开存，换主题不会串色）
        if (!bg) {
          try {
            const saved = JSON.parse(window.localStorage.getItem("fa_nav_style") || "null");
            if (saved && saved[theme] && saved[theme].bg) { bg = saved[theme].bg; fg = saved[theme].fg || ""; }
          } catch (e) {}
        }

        // ③ 主题主色变量（HeroUI 存的是 HSL 分量，要包 hsl()）
        if (!bg) {
          try {
            const cs = getComputedStyle(document.body);
            const primary = asColor(cs.getPropertyValue("--heroui-primary")) ||
              asColor(getComputedStyle(document.documentElement).getPropertyValue("--heroui-primary"));
            const primaryFg = asColor(cs.getPropertyValue("--heroui-primary-foreground")) ||
              asColor(getComputedStyle(document.documentElement).getPropertyValue("--heroui-primary-foreground"));
            if (primary && /^(hsl|rgb|#|oklch|color\()/i.test(primary)) { bg = primary; fg = primaryFg; }
          } catch (e) {}
        }

        // ④ 最后：侧栏里任意一个有背景色的项
        if (!bg) {
          try {
            const items = document.querySelectorAll('a, [role="link"], button');
            for (let i = 0; i < items.length; i++) {
              const it = items[i];
              if (it.getAttribute(NAV_ATTR) === "1" || it.id === "folder-archive-fab") continue;
              if (it.closest("#" + PAGE_ID)) continue;
              const r = it.getBoundingClientRect();
              if (r.width < 80 || r.height < 22 || r.height > 60) continue;
              const cs = getComputedStyle(it);
              const b = cs.backgroundColor;
              if (!b || b === "transparent" || b === "rgba(0, 0, 0, 0)") continue;
              bg = b; fg = cs.color;
              break;
            }
          } catch (e) {}
        }

        this._navStyleCache = { bg: bg || "rgba(128,128,128,.20)", fg: fg || "" };
        this._navStyleTheme = theme;
        this._navStyleAt = now;
        if (bg) {
          try {
            const saved = JSON.parse(window.localStorage.getItem("fa_nav_style") || "null") || {};
            saved[theme] = { bg: bg, fg: fg || "" };
            window.localStorage.setItem("fa_nav_style", JSON.stringify(saved));
          } catch (e) {}
        }
        try {
          document.documentElement.style.setProperty("--fa-nav-bg", this._navStyleCache.bg);
          if (this._navStyleCache.fg) document.documentElement.style.setProperty("--fa-nav-fg", this._navStyleCache.fg);
        } catch (e) {}
        return this._navStyleCache;
      }

      // 高亮 = 原生的那套工具类，跟系统完全一致；
      // 万一宿主构建里没有编译出这两个类（换版本/改主题方案），量一下发现真没颜色，再用内联色兜底。
      applyNavActive(node, on) {
        if (!node || !node.classList) return;
        const clearInline = (n) => {
          ["background-color", "background-image", "box-shadow", "color"].forEach((k) => {
            try { n.style.removeProperty(k); } catch (e) {}
          });
        };
        const kids = node.querySelectorAll("span, svg");
        if (on) {
          node.classList.add("fa-nav-active");
          NATIVE_ACTIVE_CLASSES.forEach((c) => { try { node.classList.add(c); } catch (e) {} });
          // 清掉旧版本写过的内联色，否则会盖住工具类
          clearInline(node);
          for (let i = 0; i < kids.length; i++) { try { kids[i].style.removeProperty("color"); } catch (e) {} }
          this._ensureActiveVisual(node, kids);
        } else {
          node.classList.remove("fa-nav-active");
          NATIVE_ACTIVE_CLASSES.forEach((c) => { try { node.classList.remove(c); } catch (e) {} });
          clearInline(node);
          for (let i = 0; i < kids.length; i++) { try { kids[i].style.removeProperty("color"); } catch (e) {} }
        }
      }

      _ensureActiveVisual(node, kids) {
        let bg = "";
        try { bg = getComputedStyle(node).backgroundColor; } catch (e) {}
        const empty = !bg || bg === "transparent" || /rgba\(0,\s*0,\s*0,\s*0\)/.test(bg);
        if (!empty) return;
        const st = this.nativeActiveStyle();
        if (!st || !st.bg) return;
        try { node.style.setProperty("background-color", st.bg, "important"); } catch (e) {}
        try { node.style.setProperty("background-image", "none", "important"); } catch (e) {}
        try { node.style.setProperty("box-shadow", "none", "important"); } catch (e) {}
        if (!st.fg) return;
        try { node.style.setProperty("color", st.fg, "important"); } catch (e) {}
        for (let i = 0; i < (kids || []).length; i++) {
          try { kids[i].style.setProperty("color", st.fg, "important"); } catch (e) {}
        }
      }

      // 其它原生菜单项：内联 !important 压住高亮，原始 style 存下来离开时还原
      suppressNavItem(node, on) {
        if (!node || !node.style) return;
        if (on) {
          if (!node.hasAttribute("data-fa-orig-style")) {
            node.setAttribute("data-fa-orig-style", node.getAttribute("style") || "");
          }
          node.style.setProperty("background-color", "transparent", "important");
          node.style.setProperty("background-image", "none", "important");
          node.style.setProperty("box-shadow", "none", "important");
          node.style.setProperty("color", "inherit", "important");
          node.classList.add("fa-no-highlight");
        } else {
          const orig = node.getAttribute("data-fa-orig-style");
          if (orig !== null) {
            if (orig) node.setAttribute("style", orig);
            else node.removeAttribute("style");
            node.removeAttribute("data-fa-orig-style");
          }
          node.classList.remove("fa-no-highlight");
        }
      }

      // ?path=folder 不是内置路径，原生顶部会回退显示「闪念」，这里改「文件夹」
      syncNativeTitle(on) {
        try {
          const labels = ["闪念", "Flash", "Flash Note", "闪念笔记"];
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          let n;
          while ((n = walker.nextNode())) {
            const p = n.parentElement;
            if (!p) continue;
            if (p.closest("#" + PAGE_ID)) continue;
            if (p.closest("a")) continue;
            if (on) {
              if (labels.indexOf((n.nodeValue || "").trim()) === -1) continue;
              let rect;
              try { rect = p.getBoundingClientRect(); } catch (e) { continue; }
              if (!rect || rect.top > 140) continue;
              if (p.__faOrigText === undefined) p.__faOrigText = n.nodeValue;
              n.nodeValue = this.t("fa_title");
            } else if (p.__faOrigText !== undefined) {
              n.nodeValue = p.__faOrigText;
              p.__faOrigText = undefined;
            }
          }
        } catch (e) {}
      }

      hideMobileDetail(hide) {
        try {
          if (hide) {
            if (!this._hiddenDetail) this._hiddenDetail = [];
            const nodes = document.querySelectorAll('button, a, [role="button"]');
            for (let i = 0; i < nodes.length; i++) {
              const n = nodes[i];
              const txt = (n.textContent || "").trim();
              if (txt !== "详情" && !/^详情\s*[↻⟳]?$/.test(txt)) continue;
              const rect = n.getBoundingClientRect();
              if (!rect.width || rect.height > 60) continue;
              if (this._hiddenDetail.some((x) => x.node === n)) continue;
              this._hiddenDetail.push({ node: n, display: n.style.display });
              n.style.display = "none";
            }
          } else {
            (this._hiddenDetail || []).forEach((x) => { x.node.style.display = x.display; });
            this._hiddenDetail = [];
          }
        } catch (e) {}
      }

      injectCss() {
        // 必须强制重建：插件热重载时旧 <style> 还在，提前 return 会导致新样式永远不生效，
        // 表现就是「换了包但界面一点没变」。
        const old = document.getElementById(CSS_ID);
        if (old && old.parentNode) old.parentNode.removeChild(old);
        const st = document.createElement("style");
        st.id = CSS_ID;
        st.textContent =
          // 「文件夹」项高亮：颜色交给 applyNavActive 复用的原生工具类
          // （!bg-primary !text-primary-foreground），CSS 这里不再定任何颜色 ——
          // 以前在这里写死 var(--fa-nav-bg) 而且带 !important，会反过来盖掉系统的高亮色，
          // 深色模式下系统是白色，我这边却是蓝的。
          // 字重也不额外加粗：原生选中项不加粗，加粗反而显得跟别的菜单项不一致。
          ".fa-no-highlight{background-color:transparent !important;background-image:none !important;" +
          "color:inherit !important;box-shadow:none !important;}" +
          ".fa-no-highlight:hover{background-color:rgba(128,128,128,.14) !important;}" +
          // 「文件夹」项自身不显示焦点框：点过之后焦点框会一直挂着，看起来像没取消高亮
          "a[data-folder-archive-nav='1']:focus," +
          "a[data-folder-archive-nav='1']:focus-visible{" +
          "outline:none !important;box-shadow:none !important;}" +
          // 侧栏收起时：注入的「文件夹」项只留图标，不显示竖排文字
          "body.fa-sidebar-collapsed a[data-fa-sidebar-item='1'] .fa-nav-label{display:none !important;}" +
          "body.fa-sidebar-collapsed a[data-fa-sidebar-item='1']{justify-content:center !important;" +
          "padding-left:0 !important;padding-right:0 !important;}" +
          // ===== 布局：网格两栏 + 强制裁剪 =====
          // 之前用 flex + 百分比 + 绝对定位拼，子项宽度失控就互相盖住（三列重叠）。
          // 现在改成 grid：左栏固定 220-320px，右栏 minmax(0,1fr) 吃掉剩余，
          // 每个容器都 min-width:0 / min-height:0 / overflow:hidden，内容再长也只在本栏内滚。
          "#" + PAGE_ID + " .fa-head{flex:0 0 auto;}" +
          "#" + PAGE_ID + " .fa-body{display:grid !important;" +
          "grid-template-columns:minmax(340px,440px) minmax(0,1fr);" +
          "gap:14px;flex:1 1 auto;min-height:0;min-width:0;padding:10px 0 0;box-sizing:border-box;" +
          "overflow:hidden !important;}" +
          "#" + PAGE_ID + " .fa-body.fa-body-collapsed{grid-template-columns:44px minmax(0,1fr);}" +
          "#" + PAGE_ID + " .fa-main{display:flex !important;flex-direction:column;" +
          "min-width:0 !important;min-height:0 !important;overflow:hidden !important;gap:8px;}" +
          "#" + PAGE_ID + " .fa-left{display:flex !important;flex-direction:column;flex:1 1 auto !important;" +
          "width:100% !important;min-width:0 !important;min-height:0 !important;overflow:hidden !important;}" +
          "#" + PAGE_ID + " .fa-body.fa-body-collapsed .fa-left{display:none !important;}" +
          "#" + PAGE_ID + " .fa-body.fa-body-collapsed .fa-nav-rail{display:flex !important;}" +
          "#" + PAGE_ID + " .fa-tree{flex:1 1 auto;min-height:0;overflow-y:auto !important;" +
          "overflow-x:hidden !important;}" +
          "#" + PAGE_ID + " .fa-tree *{min-width:0;box-sizing:border-box;}" +
          // 搜索命中高亮：中性灰底，浅色/深色都成立（不引入新配色）
          "#" + PAGE_ID + " .fa-hit{background:rgba(128,128,128,.28);border-radius:3px;" +
          "padding:0 1px;color:inherit;}" +
          "#" + PAGE_ID + " .fa-note-list{overflow:hidden !important;}" +
          "#" + PAGE_ID + " .fa-note-row{overflow:hidden !important;}" +
          "#" + PAGE_ID + " .fa-preview{display:flex !important;flex-direction:column;" +
          "min-width:0 !important;min-height:0 !important;overflow:hidden !important;" +
          "position:relative;border-left:1px solid rgba(128,128,128,.18);padding-left:14px;}" +
          "#" + PAGE_ID + " .fa-preview.fa-preview-collapsed{display:none !important;}" +
          "#" + PAGE_ID + " .fa-preview-back{display:none;}" +
          "#" + PAGE_ID + " .fa-nav-rail{display:none;align-items:center;justify-content:center;" +
          "flex:1;min-height:80px;cursor:pointer;user-select:none;}" +
          // 详情区滚动修复：主体改成 block 流式布局 + 独立纵向滚动。
          // 之前 display:flex + overflow:auto 会把正文当 flex item 压缩，
          // 内容撑不开容器高度，鼠标滚轮自然没反应。
          "#" + PAGE_ID + " .fa-preview-body{flex:1 1 auto !important;min-height:0 !important;" +
          "display:block !important;overflow-y:auto !important;overflow-x:hidden !important;" +
          "overscroll-behavior:contain !important;touch-action:pan-y !important;padding:8px 2px;}" +
          "#" + PAGE_ID + " .fa-preview-text{min-height:0 !important;}" +
          "#" + PAGE_ID + " .fa-native-editor-host{flex:1 1 auto !important;min-height:0 !important;" +
          "overflow:hidden !important;}" +
          "#" + PAGE_ID + " .fa-native-frame{display:block !important;width:100% !important;" +
          "height:100% !important;min-height:0 !important;border:0 !important;}" +
          // 编辑框：占满详情区剩余高度，不再只有固定 300px
          "#" + PAGE_ID + " .fa-editor{flex:1 1 auto !important;min-height:240px !important;" +
          "width:100% !important;box-sizing:border-box !important;}" +
          // 阅读态 Markdown 样式
          "#" + PAGE_ID + " .fa-preview-text p{margin:0 0 8px;}" +
          "#" + PAGE_ID + " .fa-preview-text h1,#" + PAGE_ID + " .fa-preview-text h2," +
          "#" + PAGE_ID + " .fa-preview-text h3{margin:12px 0 8px;line-height:1.35;font-weight:600;}" +
          "#" + PAGE_ID + " .fa-preview-text h1{font-size:18px;}" +
          "#" + PAGE_ID + " .fa-preview-text h2{font-size:16px;}" +
          "#" + PAGE_ID + " .fa-preview-text h3{font-size:14px;}" +
          "#" + PAGE_ID + " .fa-preview-text ul,#" + PAGE_ID + " .fa-preview-text ol{" +
          "margin:0 0 8px;padding-left:20px;}" +
          "#" + PAGE_ID + " .fa-preview-text li{margin:2px 0;}" +
          "#" + PAGE_ID + " .fa-preview-text code{background:rgba(128,128,128,.16);" +
          "padding:1px 5px;border-radius:4px;font-size:.92em;}" +
          "#" + PAGE_ID + " .fa-preview-text pre{background:rgba(128,128,128,.14);" +
          "padding:10px;border-radius:8px;overflow:auto;}" +
          "#" + PAGE_ID + " .fa-preview-text pre code{background:none;padding:0;}" +
          "#" + PAGE_ID + " .fa-preview-text blockquote{border-left:3px solid rgba(128,128,128,.4);" +
          "margin:0 0 8px;padding:2px 0 2px 10px;opacity:.85;}" +
          "#" + PAGE_ID + " .fa-preview-text a{color:#3b82f6;text-decoration:underline;}" +
          // 正文图片：与原生保持一致。宿主卡片里的图片预览是 180×180（手机 100×100）、object-fit:cover、
          // 8px 间距换行排列（打包源码 ngt：md:h-[180px] md:w-[180px] object-cover，容器 flex-wrap gap-2）。
          // 之前用的 max-width:100% 会把大图拉成整屏宽，看着比原生大很多。
          "#" + PAGE_ID + " .fa-preview-text img{display:inline-block;vertical-align:top;" +
          "width:180px;height:180px;object-fit:cover;border-radius:8px;" +
          "margin:2px 8px 8px 0;background:rgba(128,128,128,.06);}" +
          "#" + PAGE_ID + " .fa-preview-text .fa-md-imgs{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0;}" +
          "#" + PAGE_ID + " .fa-preview-text .fa-md-imgs img{margin:0;}" +
          "#" + PAGE_ID + " .fa-md-atts{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;}" +
          "#" + PAGE_ID + " .fa-md-atts img{margin:0;}" +
          "#" + PAGE_ID + " .fa-preview-text hr{border:0;border-top:1px solid rgba(128,128,128,.3);margin:12px 0;}" +
          // 原生断点是 768px：窄屏用 100×100 小方图
          "@media (max-width:767px){" +
          "#" + PAGE_ID + " .fa-preview-text img{width:100px;height:100px;}" +
          "}" +
          // 手机：单列；详情点开后全屏覆盖，用「返回列表」关闭
          "@media (max-width:820px){" +
          "#" + PAGE_ID + " .fa-body{display:grid !important;grid-template-columns:minmax(0,1fr) !important;" +
          "padding-top:6px !important;}" +
          "#" + PAGE_ID + " .fa-preview{display:none !important;border-left:0 !important;padding-left:0 !important;}" +
          "#" + PAGE_ID + " .fa-preview.fa-preview-open{display:flex !important;position:absolute;inset:0;" +
          // 必须 !important：上面媒体查询里的 .fa-preview{padding-left:0 !important} 会把它压掉，
          // 导致手机端预览四边全顶格（标题、正文都贴着屏幕边）。
          "z-index:60;background:var(--fa-page-bg,#fff);color:var(--heroui-foreground,inherit);padding:12px !important;}" +
          "#" + PAGE_ID + " .fa-preview.fa-preview-open .fa-preview-back{display:inline-block !important;}" +
          "#" + PAGE_ID + " .fa-preview.fa-preview-open .fa-preview-collapse{display:none !important;}" +
          "}";
        (document.head || document.body).appendChild(st);
      }

      // 取一个不透明的背景色：整页必须自己能挡住下面内容，否则会和侧栏/原生内容叠字。
      // 依次尝试 body → 最近的祖先 → html，全都透明就用主题变量兜底。
      // 取「Blinko 内容区真实底色」。
      // 以前从 body 逐级向上找第一个非透明背景——Blinko 的 body 恰好是深色（#000 一类），
      // 结果整页和 iframe 都被刷成黑底，就是用户说的「白色换成黑色」。
      // 现在只从 .layout-container 的子级（即真正的界面区域）取，取不到再按主题明暗判断。
      opaqueBg() {
        const bad = (v) => !v || v === "transparent" || /rgba\(0,\s*0,\s*0,\s*0\)/.test(v);
        try {
          const c = document.querySelector(".layout-container");
          if (c) {
            const kids = c.children;
            for (let i = 0; i < kids.length; i++) {
              if (kids[i].id === PAGE_ID) continue;
              const bg = getComputedStyle(kids[i]).backgroundColor;
              if (!bad(bg)) return bg;
            }
          }
        } catch (e) {}
        // 主题判断兜底：Blinko 暗色主题会给 html 加 .dark
        let dark = false;
        try {
          const h = document.documentElement;
          dark = h.classList.contains("dark") ||
            /dark/i.test(h.getAttribute("data-theme") || "") ||
            /dark/i.test(document.body.className || "");
        } catch (e) {}
        return dark ? "#111113" : "#ffffff";
      }

      mountFolderPage() {
        if (document.getElementById(PAGE_ID)) return;
        this.injectCss();

        // 固定定位铺满视口，再按原生侧栏右边界把左侧让出来（syncPageOffset）。
        // 页面自身必须是 flex 列 + overflow:hidden，子级高度才能一路传到 iframe。
        const page = el("div", {
          position: "fixed",
          top: "0", left: "0", right: "auto", bottom: "0",
          zIndex: "9990",
          display: "flex", flexDirection: "column",
          width: "auto", height: "auto", overflow: "hidden",
          boxSizing: "border-box",
          background: this.opaqueBg(),
          color: "var(--heroui-foreground,var(--foreground,inherit))",
        });
        page.id = PAGE_ID;
        // 把「真实的界面底色」写进变量，供详情区/编辑区兜底，避免任何位置 fallback 到白色
        try {
          document.documentElement.style.setProperty("--fa-page-bg", this.opaqueBg());
        } catch (e) {}
        document.body.appendChild(page);
        // 让位给原生侧栏：整页只占侧栏右侧的内容区，导航栏必须一直可见。
        this.syncPageOffset();
        try {
          const inner = this.renderPanel();
          inner.style.flex = "1 1 auto";
          inner.style.minHeight = "0";
          inner.style.width = "100%";
          inner.style.maxHeight = "none";
          inner.style.border = "none";
          inner.style.boxShadow = "none";
          inner.style.padding = "14px 18px 16px";
          inner.style.boxSizing = "border-box";
          page.appendChild(inner);
        } catch (e) {
          console.error("[fa] renderPage", e);
          page.appendChild(el("div", { padding: "24px", color: "#e00", whiteSpace: "pre-wrap", wordBreak: "break-all" },
            { text: "页面加载出错：" + (e && e.stack ? e.stack : e) }));
        }
        this.overlay = page;
        this.hideMobileDetail(true);
        // 文件夹页内已有「新建闪念/笔记/待办」，悬浮入口多余且会盖住原生加号 → 隐藏
        this._syncFabVisibility(false);
      }

      // 悬浮「文件夹」按钮的显隐。用 style.display 而不是删节点，随时能恢复。
      // 手机端：侧栏抽屉里已经有「文件夹」入口（用户要的原位置），悬浮按钮纯属多余，
      // 还会跟原生黄色加号叠在一起 —— 一律不显示。
      // 只有侧栏入口确实没注入成功时，才用悬浮按钮兜底，并挪开避免压住原生加号。
      _syncFabVisibility(visible) {
        try {
          const fab = document.getElementById("folder-archive-fab");
          if (!fab) return;
          const mobile = (window.innerWidth || document.documentElement.clientWidth) <= 820;
          let show = visible;
          if (mobile) {
            const entry = document.querySelector('a[data-fa-sidebar-item="1"]:not(#folder-archive-fab)');
            show = visible && !entry;
          }
          fab.style.display = show ? "flex" : "none";
          // 兜底显示时上移一截，避开原生加号（通常在右下角 ~76px）
          fab.style.bottom = show && mobile ? "140px" : "76px";
        } catch (e) {}
      }

      unmountFolderPage() {
        this.closeNoteMenu();
        this._hideOpening();
        this._pinned = false;
        this._hideReturnChip();
        // 离开文件夹页立刻熄灭侧栏高亮，不等下一轮巡检（否则会残留半秒到 0.6 秒）
        try { this.syncNavHighlight(false); } catch (e) {}
        if (this._nativeFrameTimer) { clearInterval(this._nativeFrameTimer); this._nativeFrameTimer = null; }
        this._nativeFrame = null;
        this._nativeFrameCover = null;
        this.closeEditorOverlay(false);
        this.hideMobileDetail(false);
        this._syncFabVisibility(true);
        if (this._nativeSidebar) {
          try { this._nativeSidebar.removeAttribute("data-fa-native-sidebar"); } catch (e) {}
          this._nativeSidebar = null;
        }
        const st = document.getElementById(CSS_ID);
        if (st && st.parentNode) st.parentNode.removeChild(st);
        const page = document.getElementById(PAGE_ID);
        if (page && page.parentNode) page.parentNode.removeChild(page);
        this.overlay = null;
        this.panel = null;
        this._navStyleCache = null;
      }

      // ===================== 数据 =====================

      folderOf(note) {
        const m = note && note.metadata;
        if (!m || typeof m.folder !== "string") return "";
        return normalizePath(m.folder);
      }

      // Blinko 笔记类型：0=闪念 1=笔记 2=待办（-1/其它=未分类）
      noteType(note) {
        const t = note && note.type;
        if (t === 0 || t === "0") return "flash";
        if (t === 1 || t === "1") return "note";
        if (t === 2 || t === "2") return "todo";
        return "unknown";
      }

      noteTypeLabel(note) {
        const k = { flash: "fa_typeFlash", note: "fa_typeNote", todo: "fa_typeTodo", unknown: "fa_typeUnknown" };
        return this.t(k[this.noteType(note)] || "fa_typeUnknown");
      }

      async loadNotes() {
        const all = [];
        const size = 200;
        for (let page = 1; page <= 100; page++) {
          const batch = await window.Blinko.api.notes.list.mutate({
            page, size, searchText: "", withFile: false, withoutTag: false,
            isArchived: null, isRecycle: false, orderBy: "desc", type: -1,
            isShare: null, withLink: false, hasTodo: false,
          });
          const arr = Array.isArray(batch) ? batch : (batch && Array.isArray(batch.items) ? batch.items : []);
          all.push.apply(all, arr);
          if (arr.length < size) break;
        }
        this.notes = all;
      }

      async loadFolders() {
        try {
          const cfg = await window.Blinko.api.config.getPluginConfig.query({ pluginName: PLUGIN_NAME });
          const v = cfg && cfg.folders;
          this.folders = Array.isArray(v) ? v.map(normalizePath).filter((x) => x.length > 0) : [];
        } catch (e) { this.folders = []; }
      }

      async saveFolders() {
        try {
          await window.Blinko.api.config.setPluginConfig.mutate({
            pluginName: PLUGIN_NAME, key: "folders", value: this.folders,
          });
        } catch (e) {
          console.error("[fa] save folders", e);
          try { window.Blinko.toast.error(this.t("fa_saveFailed")); } catch (x) {}
        }
      }

      syncFoldersFromNotes() {
        let changed = false;
        this.notes.forEach((n) => {
          const f = this.folderOf(n);
          if (!f) return;
          const parts = f.split("/");
          for (let i = 1; i <= parts.length; i++) {
            const p = parts.slice(0, i).join("/");
            if (this.folders.indexOf(p) === -1) { this.folders.push(p); changed = true; }
          }
        });
        return changed;
      }

      async refreshPanel() {
        const p = this.panel;
        if (!p) return;
        try {
          if (p.hint) p.hint.textContent = this.t("fa_loading");
          await Promise.all([this.loadNotes(), this.loadFolders()]);
          this.syncFoldersFromNotes();
          this.renderTree();
        } catch (e) {
          console.error("[fa] refresh", e);
          if (p.hint) p.hint.textContent = String(e && e.message ? e.message : e);
        }
      }

      // ===================== 面板渲染 =====================

      renderPanel() {
        const self = this;
        const root = el("div", {
          width: "100%", flex: "1 1 auto", minHeight: "0",
          display: "flex", flexDirection: "column",
          fontSize: "13px", lineHeight: "1.5", overflow: "hidden",
        });
        root.setAttribute("data-plugin", PLUGIN_NAME);

        // 顶部标题区：第一行「文件夹 关闭」，第二行左对齐放收拢箭头
        const header = el("div", { className: "fa-head",
          display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "6px",
          padding: "8px 4px 10px", borderBottom: S.border,
        });
        const titleRow = el("div", { display: "flex", alignItems: "center", gap: "8px", width: "100%" });
        titleRow.appendChild(el("strong", { fontSize: "14px" }, { text: this.t("fa_title") }));
        const hint = el("span", Object.assign({}, S.muted, { flex: "1", fontSize: "11px" }));
        titleRow.appendChild(hint);
        // 关闭入口：任何时候都能回到原生页面，不至于被困在插件页里
        titleRow.appendChild(el("button", Object.assign({}, S.btn, { padding: "3px 10px", fontSize: "12px" }), {
          type: "button", text: this.t("fa_close"), title: this.t("fa_close"),
          onclick: () => self.closeFolderPage(),
        }));
        header.appendChild(titleRow);
        const navToggle = el("button", Object.assign({}, S.btn, {
          display: "flex", alignItems: "center", justifyContent: "center",
          flex: "0 0 auto", width: "30px", height: "28px", padding: "0",
          border: "none", background: "transparent",
        }), {
          type: "button", html: ARROW_LEFT_SVG,
          title: this.t("fa_navCollapse"), class: "fa-nav-toggle",
          onclick: () => self.toggleNavPanel(),
        });
        header.appendChild(navToggle);
        root.appendChild(header);

        const body = el("div", { className: "fa-body" });

        // 左栏：搜索/计数/批量工具条 + 文件夹树（笔记内嵌在选中的文件夹下）
        const mainCol = el("div", { className: "fa-main" });
        const left = el("div", { className: "fa-left" });

        // 搜索框：输入即时过滤 + 右侧放大镜按钮（点一下也执行）+ 清除按钮。
        // 以前只有 oninput 改 this.keyword，而 renderTree 里各分组根本没读 keyword，
        // 结果只有「N 篇笔记」数字变、列表不变 —— 看起来就是个空架子。
        const searchWrap = el("div", {
          display: "flex", alignItems: "center", gap: "4px", width: "100%",
        });
        const search = el("input", Object.assign({}, S.input, { flex: "1", width: "0" }), {
          type: "text", placeholder: this.t("fa_search"),
          title: this.t("fa_searchHint"),
        });
        const searchBtn = el("button", Object.assign({}, S.btn, {
          padding: "0", width: "30px", height: "30px", flex: "0 0 auto",
          display: "flex", alignItems: "center", justifyContent: "center",
        }), { type: "button", title: this.t("fa_searchBtn"), html: SEARCH_SVG });
        const searchClear = el("button", Object.assign({}, S.btn, {
          padding: "0", width: "30px", height: "30px", flex: "0 0 auto",
          display: "none", alignItems: "center", justifyContent: "center",
        }), { type: "button", title: this.t("fa_searchClear"), html: CLEAR_SVG });

        const runSearch = (v) => {
          self.applyKeyword(v === undefined ? search.value : v);
        };
        search.addEventListener("input", () => runSearch());
        search.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") { ev.preventDefault(); runSearch(); }
          else if (ev.key === "Escape") {
            ev.preventDefault();
            search.value = "";
            runSearch("");
          }
        });
        searchBtn.addEventListener("click", () => runSearch());
        searchClear.addEventListener("click", () => { search.value = ""; runSearch(""); search.focus(); });

        // 面板重建（比如从编辑器返回、刷新数据）时保持关键字和输入框一致，
        // 否则会出现「列表被过滤着，但输入框是空的」这种诡异状态
        if (this.keyword) {
          search.value = this.keyword;
          searchClear.style.display = "flex";
        }
        searchWrap.appendChild(search);
        searchWrap.appendChild(searchClear);
        searchWrap.appendChild(searchBtn);
        left.appendChild(searchWrap);

        // 搜索状态行：命中多少条 / 没命中提示，避免「打了字没反应」的错觉
        const searchState = el("div", Object.assign({}, S.muted, {
          display: "none", fontSize: "11px", padding: "4px 2px 0",
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        }));
        left.appendChild(searchState);

        // 新建笔记：闪念 / 笔记 / 待办，归属到当前选中的文件夹
        const newNoteBar = el("div", {
          display: "flex", alignItems: "center", gap: "6px", padding: "8px 2px 2px", flexWrap: "wrap",
        });
        newNoteBar.appendChild(el("span", Object.assign({}, S.muted, { fontSize: "11px" }),
          { text: this.t("fa_newNoteHint") }));
        [
          { key: "fa_newBlinko", type: 0 },
          { key: "fa_newNoteType", type: 1 },
          { key: "fa_newTodo", type: 2 },
        ].forEach((it) => {
          newNoteBar.appendChild(el("button", Object.assign({}, S.btn, { padding: "4px 8px" }), {
            type: "button", text: this.t(it.key),
            onclick: () => self.createNote(it.type),
          }));
        });
        left.appendChild(newNoteBar);

        const count = el("div", Object.assign({}, S.muted, { padding: "6px 2px", fontSize: "11px" }));
        left.appendChild(count);

        const selBar = el("div", {
          display: "flex", alignItems: "center", gap: "8px",
          padding: "2px 2px 6px", flexWrap: "wrap",
        });
        left.appendChild(selBar);

        const tree = el("div", { className: "fa-tree", overflowY: "auto", flex: "1", minHeight: "120px" });
        left.appendChild(tree);

        const newRow = el("div", { display: "flex", gap: "4px", paddingTop: "8px" });
        const newInput = el("input", Object.assign({}, S.input, { flex: "1", width: "0" }), {
          type: "text", placeholder: this.t("fa_newHint"),
        });
        newRow.appendChild(newInput);
        newRow.appendChild(el("button", S.btn, {
          type: "button", text: "+", title: this.t("fa_newFolder"),
          onclick: async () => {
            const path = normalizePath(newInput.value);
            if (!path) return;
            if (self.folders.indexOf(path) !== -1) {
              try { window.Blinko.toast.success(self.t("fa_exists")); } catch (e) {}
              return;
            }
            addFolderPath(self.folders, path);
            self.selected = path;
            self.expandedFolders[path] = true;
            newInput.value = "";
            await self.saveFolders();
            self.renderTree();
            try { window.Blinko.toast.success(self.t("fa_created")); } catch (e) {}
          },
        }));
        left.appendChild(newRow);

        // 收拢后只显示的右箭头（点它展开）
        const navRail = el("div", {
          className: "fa-nav-rail", display: "none", flexDirection: "column",
          alignItems: "center", justifyContent: "center", flex: "1", minHeight: "80px",
          cursor: "pointer", userSelect: "none", title: this.t("fa_navExpand"),
        }, { html: ARROW_RIGHT_SVG });
        navRail.addEventListener("click", () => self.toggleNavPanel(false));
        mainCol.appendChild(left);
        mainCol.appendChild(navRail);
        body.appendChild(mainCol);

        // 右栏详情区已停用：点笔记直接跳 Blinko 原生编辑页。
        // 默认收起，让笔记列表占满宽度（不会再出现空白/白块占位）。
        const preview = el("div", { className: "fa-preview fa-preview-collapsed" });
        const previewHead = el("div", {
          display: "flex", alignItems: "center", gap: "8px",
          padding: "2px 2px 8px", borderBottom: S.border,
        });
        const previewTitle = el("strong", {
          flex: "1", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "13px",
        }, { text: this.t("fa_content") });
        previewHead.appendChild(previewTitle);
        // 详情区只读预览，编辑统一跳 Blinko 原生页：一个「编辑」按钮即可。
        const modeBtn = el("button", Object.assign({}, S.btn, { padding: "4px 9px", fontSize: "11px" }), {
          type: "button", text: this.t("fa_modeEdit"), className: "fa-mode-btn",
          onclick: () => { if (self.editingNote) self.openNative(self.editingNote); },
        });
        previewHead.appendChild(modeBtn);
        previewHead.appendChild(el("button", S.btn, {
          type: "button", text: this.t("fa_previewBack"), className: "fa-preview-back",
          onclick: () => self.hidePreview(),
        }));

        preview.appendChild(previewHead);

        const previewBody = el("div", {
          className: "fa-preview-body", display: "block", overflowY: "auto", overflowX: "hidden",
          flex: "1", minHeight: "0", overscrollBehavior: "contain",
          padding: "12px 4px", fontSize: "13px", lineHeight: "1.7",
        });
        const previewEmpty = el("div", Object.assign({}, S.muted, { padding: "32px 8px", textAlign: "center" }),
          { text: this.t("fa_contentHint") });
        const previewMeta = el("div", Object.assign({}, S.muted, { fontSize: "11px", marginBottom: "8px", display: "none" }));
        // 阅读态：插件自己渲染 Markdown（不再内嵌 iframe，也就没有白屏）
        const previewText = el("div", {
          className: "fa-preview-text", display: "none",
          wordBreak: "break-word", fontSize: "13px", lineHeight: "1.85",
        });
        // 编辑工具栏：默认隐藏，点笔记进入编辑时显示
        const editorBar = el("div", {
          display: "none", flexWrap: "wrap", gap: "4px", padding: "0 0 8px",
        });
        TOOLBAR_ITEMS.forEach((it) => {
          editorBar.appendChild(el("button", Object.assign({}, S.btn, {
            padding: "3px 8px", fontSize: "12px", lineHeight: "1.5",
          }), {
            type: "button", text: it.label, title: it.title,
            onclick: () => self.applyFormat(it.before, it.after, it.ph),
          }));
        });
        const editor = el("textarea", {
          className: "fa-editor",
          display: "none", width: "100%", minHeight: "300px", boxSizing: "border-box",
          padding: "10px", border: "1px solid rgba(128,128,128,.28)", borderRadius: "8px",
          background: "transparent", color: "inherit", font: "inherit", lineHeight: "1.7",
          resize: "vertical", outline: "none", whiteSpace: "pre-wrap", wordBreak: "break-word",
        });
        const saveBar = el("div", {
          display: "none", alignItems: "center", gap: "8px", paddingTop: "8px",
          flexWrap: "wrap",
        });
        saveBar.appendChild(el("button", S.btn, {
          type: "button", text: this.t("fa_save"), onclick: () => self.savePreview(false),
        }));
        const saveState = el("span", Object.assign({}, S.muted, { fontSize: "11px" }), {
          text: this.t("fa_autosaveOn"), className: "fa-save-state",
        });
        saveBar.appendChild(saveState);
        previewBody.appendChild(previewEmpty);
        previewBody.appendChild(previewMeta);
        previewBody.appendChild(previewText);
        previewBody.appendChild(editorBar);
        previewBody.appendChild(editor);
        previewBody.appendChild(saveBar);
        // 原生编辑器容器：同源 iframe 加载 Blinko 自带编辑页。
        // 工具栏、快捷键、自动保存全部由 Blinko 原生提供，插件不复制。
        // 底色写死不透明黑：iframe 首帧是一张白文档，黑色容器 + 黑色遮罩挡住它，
        // 用户再也看不到「点笔记闪一下白」。
        const nativeHost = el("div", {
          className: "fa-native-editor-host", display: "none", width: "100%",
          flex: "1 1 auto", minHeight: "420px", overflow: "hidden",
          borderRadius: "8px", background: "#000",
        });
        previewBody.appendChild(nativeHost);
        preview.appendChild(previewBody);
        body.appendChild(preview);

        // 自动保存：输入后 900ms 落库；失焦、切笔记、Ctrl+S 立刻落库。
        let autoTimer = null;
        editor.addEventListener("input", () => {
          self._dirty = true;
          if (saveState) { saveState.textContent = this.t("fa_unsaved"); saveState.style.opacity = ".9"; }
          if (autoTimer) clearTimeout(autoTimer);
          autoTimer = setTimeout(() => { autoTimer = null; self.savePreview(true); }, 900);
        });
        editor.addEventListener("blur", () => {
          if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
          self.savePreview(true);
        });
        editor.addEventListener("keydown", (ev) => {
          if ((ev.ctrlKey || ev.metaKey) && (ev.key === "s" || ev.key === "S")) {
            ev.preventDefault();
            if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
            self.savePreview(false);
          }
        });
        this._clearAutoTimer = () => { if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; } };

        root.appendChild(body);
        this.panel = {
          root, key: "panel", tree, list: null, hint, selBar, count,
          search, searchBtn, searchClear, searchState,
          preview, previewTitle, previewBody, previewEmpty, previewMeta,
          editorBar, editor, saveBar, saveState, modeBtn, body, mainCol, navRail, navToggle,
          nativeHost, previewText,
        };
        this.refreshPanel();
        return root;
      }

      toggleNavPanel(collapsed) {
        const p = this.panel;
        if (!p || !p.body) return;
        const v = collapsed === undefined
          ? !p.body.classList.contains("fa-body-collapsed")
          : !!collapsed;
        p.body.classList.toggle("fa-body-collapsed", v);
        // 动作型箭头：展开态显示 ◀（点它收起），收起态显示 ▶（点它展开）
        if (p.navToggle) {
          p.navToggle.innerHTML = v ? ARROW_RIGHT_SVG : ARROW_LEFT_SVG;
          p.navToggle.title = this.t(v ? "fa_navExpand" : "fa_navCollapse");
        }
        this._navCollapsed = v;
      }

      // ===================== 树渲染 =====================

      // 搜索范围：选中的具体文件夹 = 它自己 + 所有子文件夹，避免「在当前文件夹里搜」
      // 却漏掉子目录里的笔记。选中「全部笔记」「未归档」时按原语义。
      scopeNotes() {
        const sel = this.selected;
        if (sel === "__unfiled__") return this.notes.filter((n) => !this.folderOf(n));
        if (!sel || sel === "__all__") return this.notes;
        return this.notes.filter((n) => {
          const f = this.folderOf(n);
          return f === sel || f.indexOf(sel + "/") === 0;
        });
      }

      // 命中判定：正文 + 标签名。笔记 / 闪念 / 待办都走这一条，类型不参与过滤。
      matchKeyword(note) {
        const kw = this.keyword.toLowerCase();
        if (!kw) return true;
        if (String((note && note.content) || "").toLowerCase().indexOf(kw) !== -1) return true;
        const tags = note && Array.isArray(note.tags) ? note.tags : [];
        for (let i = 0; i < tags.length; i++) {
          const nm = tags[i] && tags[i].name;
          if (nm && String(nm).toLowerCase().indexOf(kw) !== -1) return true;
        }
        return false;
      }

      // 树里要渲染的笔记：没有关键字时是全部笔记（保持原样），有关键字时只剩命中项
      searchMatches() {
        if (!this.keyword) return this.notes;
        return this.scopeNotes().filter((n) => this.matchKeyword(n));
      }

      currentListNotes() {
        if (this.keyword) return this.searchMatches();
        if (this.selected === "__all__") return this.notes.slice();
        if (this.selected === "__unfiled__") return this.notes.filter((n) => !this.folderOf(n));
        return this.notes.filter((n) => this.folderOf(n) === this.selected);
      }

      // 输入框 → 关键字。打字时合并 120ms 再重绘（几千条笔记时每个按键全量渲染会卡）。
      applyKeyword(raw, immediate) {
        const self = this;
        const v = String(raw == null ? "" : raw).trim();
        // 换关键字 = 新的一次搜索，之前手动收起的搜索结果分组不再沿用
        if (v !== this.keyword) this.searchFolded = {};
        this.keyword = v;
        const has = v.length > 0;
        const p = this.panel;
        if (p && p.searchClear) p.searchClear.style.display = has ? "flex" : "none";
        if (this._kwTimer) { clearTimeout(this._kwTimer); this._kwTimer = null; }
        const run = () => { self._kwTimer = null; self.renderTree(); };
        if (immediate || !has) run();
        else this._kwTimer = setTimeout(run, 120);
      }

      renderTree() {
        const p = this.panel;
        if (!p) return;
        clear(p.tree);
        if (p.hint) p.hint.textContent = "";
        p.list = null;

        const self = this;
        const searching = !!this.keyword;
        const matched = this.searchMatches();

        // 搜索时命中的文件夹（含其所有上级），用于只显示有结果的那几支、并自动展开
        const hitFolders = {};
        if (searching) {
          matched.forEach((n) => {
            let f = self.folderOf(n);
            while (f) {
              hitFolders[f] = true;
              const i = f.lastIndexOf("/");
              f = i === -1 ? "" : f.slice(0, i);
            }
          });
        }

        // 通用分组行：带 ▸/▾ 三角，可单独收起；展开时笔记内嵌其下
        const group = (key, label, notes, depth, canDelete) => {
          const selected = self.selected === key;
          // 搜索时默认全部展开，但允许手动收起 —— 用的是临时集合，
          // 不改用户的 expandedFolders（清空关键字后恢复原来的收拢状态）。
          const folded = searching ? !!self.searchFolded[key] : !self.expandedFolders[key];
          const wrap = el("div", { display: "flex", flexDirection: "column" });

          const row = el("div", {
            display: "flex", alignItems: "center", gap: "6px",
            padding: "5px 8px", marginLeft: (depth * 14) + "px",
            borderRadius: "6px", cursor: "pointer",
            background: selected ? S.selected : "transparent",
          });
          row.addEventListener("mouseenter", () => { if (!selected) row.style.background = S.hover; });
          row.addEventListener("mouseleave", () => { row.style.background = selected ? S.selected : "transparent"; });

          // 展开/收拢箭头（SVG，点击区放大到 20×22，避免小圆点/点不中）
          const caret = el("span", {
            className: "fa-caret",
            flex: "0 0 20px", width: "20px", height: "22px",
            display: "flex", alignItems: "center", justifyContent: "center",
            marginLeft: "-4px", marginRight: "-2px", borderRadius: "4px",
            color: "inherit", cursor: "pointer", userSelect: "none",
          }, {
            html: folded ? CARET_RIGHT : CARET_DOWN,
            title: this.t(folded ? "fa_unfoldFolder" : "fa_foldFolder"),
          });
          caret.addEventListener("click", (ev) => {
            ev.stopPropagation();
            if (searching) {
              if (folded) delete self.searchFolded[key];
              else self.searchFolded[key] = true;
            } else {
              if (folded) self.expandedFolders[key] = true;
              else delete self.expandedFolders[key];
            }
            self.renderTree();
          });
          row.appendChild(caret);

          row.appendChild(el("span", {
            flex: "1", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          }, { text: label }));
          // 笔记数量：带单位、和操作按钮拉开距离，避免和「+」挤在一起看不清
          row.appendChild(el("span", Object.assign({}, S.muted, {
            fontSize: "11px", flex: "0 0 auto", marginRight: "10px", paddingLeft: "8px",
            borderLeft: "1px solid rgba(128,128,128,.25)",
          }), { text: notes.length + " " + this.t("fa_count") }));

          if (canDelete) {
            // 「+」在此文件夹下新建子文件夹：父路径自动带好，只需输入子文件夹名
            const plus = el("button", {
              border: "0", background: "transparent", color: "inherit", cursor: "pointer",
              fontSize: "15px", lineHeight: "1", padding: "0 3px", opacity: ".6", flex: "0 0 auto",
            }, { type: "button", text: "+", title: this.t("fa_newSubHint") });
            plus.addEventListener("mouseenter", () => { plus.style.opacity = "1"; });
            plus.addEventListener("mouseleave", () => { plus.style.opacity = ".6"; });
            plus.addEventListener("click", (ev) => {
              ev.stopPropagation();
              // 已展开输入行时，再点一次收起
              for (let i = 0; i < wrap.children.length; i++) {
                const ch = wrap.children[i];
                if (ch.getAttribute && ch.getAttribute("data-fa-newrow") === "1") {
                  wrap.removeChild(ch);
                  return;
                }
              }
              const subRow = el("div", {
                display: "flex", alignItems: "center", gap: "4px",
                margin: "2px 0 6px", marginLeft: (depth * 14 + 20) + "px",
                padding: "4px", borderRadius: "6px", background: "rgba(128,128,128,.10)",
              });
              subRow.setAttribute("data-fa-newrow", "1");
              // 只读前缀：让用户看清会建到哪里
              subRow.appendChild(el("span", Object.assign({}, S.muted, { fontSize: "11px", flex: "0 0 auto" }),
                { text: key + "/" }));
              const subInput = el("input", Object.assign({}, S.input, { flex: "1", width: "0" }),
                { type: "text", placeholder: this.t("fa_subName") });
              subRow.appendChild(subInput);
              const okBtn = el("button", S.btn, { type: "button", text: this.t("fa_create") });
              const cancelBtn = el("button", S.btn, { type: "button", text: this.t("fa_cancel") });
              const doCreate = async () => {
                const name = normalizePath(subInput.value);
                if (!name) return;
                const path = key + "/" + name;
                if (self.folders.indexOf(path) !== -1) {
                  try { window.Blinko.toast.success(self.t("fa_exists")); } catch (e) {}
                  return;
                }
                addFolderPath(self.folders, path);
                self.expandedFolders[key] = true;
                self.selected = path;
                self.expandedFolders[path] = true;
                await self.saveFolders();
                self.renderTree();
                try { window.Blinko.toast.success(self.t("fa_created")); } catch (e) {}
              };
              okBtn.addEventListener("click", (e2) => { e2.stopPropagation(); doCreate(); });
              cancelBtn.addEventListener("click", (e2) => { e2.stopPropagation(); wrap.removeChild(subRow); });
              subInput.addEventListener("keydown", (e2) => {
                if (e2.key === "Enter") { e2.preventDefault(); doCreate(); }
                else if (e2.key === "Escape") { e2.preventDefault(); wrap.removeChild(subRow); }
              });
              subRow.appendChild(okBtn);
              subRow.appendChild(cancelBtn);
              wrap.insertBefore(subRow, row.nextSibling);
              try { subInput.focus(); } catch (e2) {}
            });
            row.appendChild(plus);
            const del = el("button", {
              border: "0", background: "transparent", color: "inherit", cursor: "pointer",
              fontSize: "14px", lineHeight: "1", padding: "0 2px", opacity: ".55", flex: "0 0 auto",
            }, { type: "button", text: "×", title: this.t("fa_delFolder") });
            del.addEventListener("mouseenter", () => { del.style.opacity = "1"; });
            del.addEventListener("mouseleave", () => { del.style.opacity = ".55"; });
            del.addEventListener("click", (ev) => {
              ev.stopPropagation();
              self.confirmDeleteFolder(key);
            });
            row.appendChild(del);
          }

          row.addEventListener("click", () => {
            // 点行 = 选中它 + 展开它（这样每个文件夹点一下都能看到自己的笔记）
            self.selected = key;
            self.expandedFolders[key] = true;
            self.renderTree();
          });
          wrap.appendChild(row);

          // 每个分组的笔记由「自身展开状态」独立控制，不再依赖是否选中。
          // 这样任意文件夹点箭头展开都能看到笔记，不会只有选中项有反应。
          if (!folded) {
            const notesBox = el("div", {
              className: "fa-note-list",
              marginLeft: (depth * 14 + 18) + "px", padding: "2px 0 8px",
            });
            this.renderNoteList(notesBox, notes);
            wrap.appendChild(notesBox);
            p.list = notesBox;
          }
          return wrap;
        };

        const unfiledCount = (searching ? matched : this.notes).filter((n) => !this.folderOf(n)).length;
        // 搜索时没命中的固定分组不占位，结果一眼可见
        if (!searching || matched.length) {
          p.tree.appendChild(group("__all__", this.t("fa_all"), matched, 0, false));
        }
        if (!searching || unfiledCount) {
          p.tree.appendChild(group("__unfiled__", this.t("fa_unfiled"),
            (searching ? matched : this.notes).filter((n) => !this.folderOf(n)), 0, false));
        }
        if (!searching || Object.keys(hitFolders).length) {
          p.tree.appendChild(el("div", Object.assign({}, S.muted, { padding: "8px 8px 3px", fontSize: "11px" }),
            { text: this.t("fa_folders") }));
        }

        const walk = (node, depth) => {
          node.children.forEach((child) => {
            // 搜索时只保留「自己或子孙有命中」的文件夹，其余整支不显示
            if (searching && !hitFolders[child.path]) return;
            const notes = (searching ? matched : this.notes)
              .filter((n) => this.folderOf(n) === child.path);
            p.tree.appendChild(group(child.path, child.name, notes, depth, true));
            if (searching ? !self.searchFolded[child.path] : self.expandedFolders[child.path]) {
              walk(child, depth + 1);
            }
          });
        };
        walk(buildTree(this.folders), 0);

        // 搜索反馈：命中条数 / 零命中提示。没有这一行时，用户打了字看不到任何变化
        // （比如选中的文件夹本身是空的、命中的都在折叠的分组里），会以为搜索没生效。
        const ps = this.panel.searchState;
        if (ps) {
          if (searching) {
            ps.style.display = "block";
            ps.textContent = matched.length
              ? this.t("fa_searchResult", { k: this.keyword, n: matched.length })
              : this.t("fa_searchNone", { k: this.keyword });
          } else {
            ps.style.display = "none";
            ps.textContent = "";
          }
        }

        this.renderToolbar();
      }

      renderToolbar() {
        const p = this.panel;
        if (!p) return;
        const self = this;
        const list = this.currentListNotes();
        // 搜索时这一行会和搜索状态行重复（两个数字不一致会让人犯嘀咕），先让位
        p.count.style.display = this.keyword ? "none" : "block";
        p.count.textContent = list.length + " " + this.t("fa_count");
        clear(p.selBar);

        if (!this.selectMode) {
          p.selBar.appendChild(el("button", S.btn, {
            type: "button", text: this.t("fa_batchEntry"),
            onclick: (ev) => { ev.stopPropagation(); self.selectMode = true; self.renderTree(); },
          }));
          return;
        }

        const allBox = el("input", { width: "15px", height: "15px", cursor: "pointer", margin: "0" },
          { type: "checkbox", title: this.t("fa_selectAll") });
        allBox.checked = list.length > 0 && list.every((n) => this.selectedIds[n.id]);
        allBox.addEventListener("change", () => {
          list.forEach((n) => {
            if (allBox.checked) self.selectedIds[n.id] = true;
            else delete self.selectedIds[n.id];
          });
          self.renderTree();
        });
        const allLabel = el("label", { display: "flex", alignItems: "center", gap: "4px", fontSize: "12px", cursor: "pointer" });
        allLabel.appendChild(allBox);
        allLabel.appendChild(el("span", null, { text: this.t("fa_selectAll") }));
        p.selBar.appendChild(allLabel);

        const selCount = Object.keys(this.selectedIds).filter((id) => this.selectedIds[id]).length;
        p.selBar.appendChild(el("span", Object.assign({}, S.muted, { fontSize: "11px" }),
          { text: this.t("fa_selected") + " " + selCount }));

        const batchBtn = el("button", Object.assign({}, S.btn, { background: selCount ? S.selected : "transparent" }),
          { type: "button", text: this.t("fa_batchMove") });
        batchBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const ids = Object.keys(self.selectedIds).filter((id) => self.selectedIds[id]);
          if (!ids.length) { try { window.Blinko.toast.error(self.t("fa_selectHint")); } catch (e) {} return; }
          self.openBatchMoveDialog(ids);
        });
        p.selBar.appendChild(batchBtn);
        p.selBar.appendChild(el("button", S.btn, {
          type: "button", text: this.t("fa_clearSel"),
          onclick: (ev) => { ev.stopPropagation(); self.selectedIds = {}; self.renderTree(); },
        }));
        p.selBar.appendChild(el("button", S.btn, {
          type: "button", text: this.t("fa_exitSelect"),
          onclick: (ev) => { ev.stopPropagation(); self.selectMode = false; self.selectedIds = {}; self.renderTree(); },
        }));
      }

      renderNoteList(container, notes) {
        clear(container);
        const self = this;
        if (!notes.length) {
          container.appendChild(el("div", Object.assign({}, S.muted, { padding: "16px 4px", textAlign: "center" }),
            { text: this.t("fa_empty") }));
          return;
        }
        const limit = Math.min(notes.length, 200);
        for (let i = 0; i < limit; i++) {
          const n = notes[i];
          const f = this.folderOf(n);
          const row = el("div", {
            className: "fa-note-row",
            display: "flex", alignItems: "center", gap: "8px",
            padding: "6px 8px", borderBottom: "1px solid rgba(128,128,128,.14)",
            borderRadius: "6px", cursor: "pointer", overflow: "hidden",
          });
          row.setAttribute("data-fa-note-id", String(n.id));
          row.addEventListener("mouseenter", () => { row.style.background = S.hover; });
          row.addEventListener("mouseleave", () => { row.style.background = "transparent"; });
          row.addEventListener("click", () => self.showPreview(n));
          row.addEventListener("dblclick", (ev) => { ev.stopPropagation(); self.openNative(n); });
          // 右键 = 原生那套菜单（编辑/多选/置顶/归档/转换/移动/回收站）
          row.addEventListener("contextmenu", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            self.openNoteMenu(n, ev);
          });
          // 手机：长按 520ms 出同一个菜单；一移动就取消，不影响滚动
          let lpTimer = null, lpX = 0, lpY = 0;
          const lpCancel = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };
          row.addEventListener("touchstart", (ev) => {
            if (ev.touches.length !== 1) return;
            lpX = ev.touches[0].clientX;
            lpY = ev.touches[0].clientY;
            lpCancel();
            lpTimer = setTimeout(() => {
              lpTimer = null;
              self.openNoteMenu(n, { clientX: lpX, clientY: lpY });
            }, 520);
          }, { passive: true });
          row.addEventListener("touchmove", (ev) => {
            if (!lpTimer || !ev.touches.length) return;
            const dx = ev.touches[0].clientX - lpX;
            const dy = ev.touches[0].clientY - lpY;
            if (dx * dx + dy * dy > 100) lpCancel();
          }, { passive: true });
          row.addEventListener("touchend", lpCancel);
          row.addEventListener("touchcancel", lpCancel);

          if (this.selectMode) {
            const cb = el("input", {
              width: "15px", height: "15px", cursor: "pointer", margin: "0",
              flex: "0 0 auto", alignSelf: "center",
            }, { type: "checkbox", title: this.t("fa_selectAll") });
            cb.checked = !!this.selectedIds[n.id];
            cb.addEventListener("click", (ev) => ev.stopPropagation());
            cb.addEventListener("change", () => {
              if (cb.checked) self.selectedIds[n.id] = true;
              else delete self.selectedIds[n.id];
              self.renderTree();
            });
            row.appendChild(cb);
          }

          const main = el("div", { flex: "1", minWidth: "0" });
          const titleLine = el("div", {
            display: "flex", alignItems: "center", gap: "6px",
            overflow: "hidden", whiteSpace: "nowrap",
          });
          // 归属标识：闪念 / 笔记 / 待办（统一中性样式，不引入新配色）
          titleLine.appendChild(el("span", {
            flex: "0 0 auto", fontSize: "10px", lineHeight: "1.5",
            padding: "0 5px", borderRadius: "4px",
            border: "1px solid rgba(128,128,128,.32)",
            color: "inherit", opacity: ".8", fontWeight: "500",
          }, { text: this.noteTypeLabel(n) }));
          const titleText = noteTitle(n.content);
          const titleSpan = el("span", {
            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          });
          if (this.keyword) titleSpan.innerHTML = highlightHtml(titleText, this.keyword);
          else titleSpan.textContent = titleText;
          titleLine.appendChild(titleSpan);
          main.appendChild(titleLine);
          // 搜索时补一行命中上下文：标题没含关键字时也能看出命中的是哪段正文
          if (this.keyword) {
            const snip = snippetHtml(n.content, this.keyword);
            if (snip) {
              main.appendChild(el("div", Object.assign({}, S.muted, {
                fontSize: "11px", lineHeight: "1.5", marginTop: "1px",
                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
              }), { html: snip }));
            }
          }
          main.appendChild(el("div", Object.assign({}, S.muted, { fontSize: "11px" }), {
            text: shortTime(n.createdAt) + (f ? "  ·  " + f : ""),
          }));
          row.appendChild(main);
          row.appendChild(el("button", S.btn, {
            type: "button", text: this.t("fa_editNote"), title: this.t("fa_editNote"),
            onclick: (ev) => { ev.stopPropagation(); self.openNative(n); },
          }));
          // 「⋯」= 和右键同一个菜单，鼠标用户不用记右键
          row.appendChild(el("button", Object.assign({}, S.btn, { padding: "2px 9px" }), {
            type: "button", text: "⋯", title: this.t("fa_menu"),
            onclick: (ev) => {
              ev.stopPropagation();
              self.openNoteMenu(n, null, ev.currentTarget);
            },
          }));
          container.appendChild(row);
        }
        if (notes.length > limit) {
          container.appendChild(el("div", Object.assign({}, S.muted, {
            padding: "10px 4px", fontSize: "11px", textAlign: "center",
          }), { text: this.t("fa_limit", { n: notes.length }) }));
        }
      }

      // ===================== 详情 / 直接编辑 =====================

      // 详情区：只读预览。渲染后的正文，不内嵌 iframe、不放编辑器，不会再白屏。
      showPreview(note) {
        const p = this.panel;
        if (!p || !note) return;
        this.editingNote = note;
        p.previewTitle.textContent = noteTitle(note.content) || this.t("fa_content");
        p.previewMeta.textContent = shortTime(note.createdAt) +
          (this.folderOf(note) ? "  ·  " + this.folderOf(note) : "") +
          "  ·  " + this.noteTypeLabel(note);
        p.previewMeta.style.display = "block";
        p.previewEmpty.style.display = "none";
        if (p.previewText) {
          let html = renderMarkdown(note.content) || '<p style="opacity:.55">（空笔记）</p>';
          // Blinko 的图片可以只挂在附件里、不写进正文（正文只有文字时，原卡片仍显示图片）。
          // 只渲染正文会漏掉这些图，所以把「正文没引用到」的图片附件补在下面。
          try {
            const atts = Array.isArray(note.attachments) ? note.attachments : [];
            const body = String(note.content || "");
            const extra = [];
            for (let i = 0; i < atts.length; i++) {
              const a = atts[i];
              if (!a || !a.path) continue;
              const ty = String(a.type || "").toLowerCase();
              const nm = String(a.name || "");
              const isImg = ty.indexOf("image") === 0 || /\.(jpe?g|png|gif|webp|bmp|avif|svg)$/i.test(nm);
              if (!isImg) continue;
              // 正文里已经用 ![](path) 引用过的不重复渲染
              if (body.indexOf(String(a.path)) >= 0 || (nm && body.indexOf(nm) >= 0)) continue;
              extra.push(a);
            }
            if (extra.length) {
              html += '<div class="fa-md-atts">' + extra.map(function (a) {
                const src = fileUrl(a.path).replace(/&/g, "&amp;");
                return '<img class="fa-md-img" src="' + src + '" alt="' +
                  escapeHtml(String(a.name || "")) + '" />';
              }).join("") + "</div>";
            }
          } catch (e) {}
          p.previewText.innerHTML = html;
          // 图片加载失败（文件被删 / 没权限）时别留一个破图，换成可点的提示
          try {
            Array.prototype.forEach.call(p.previewText.querySelectorAll("img"), function (im) {
              im.addEventListener("error", function () {
                const a = document.createElement("a");
                a.href = im.getAttribute("src") || "#";
                a.target = "_blank";
                a.rel = "noreferrer";
                a.textContent = "[图片打不开，点此查看]";
                a.style.cssText = "display:inline-block;font-size:12px;opacity:.75;text-decoration:underline;margin:6px 0;";
                if (im.parentNode) im.parentNode.replaceChild(a, im);
              });
            });
          } catch (e) {}
          p.previewText.style.display = "block";
        }
        if (p.editor) p.editor.style.display = "none";
        if (p.editorBar) p.editorBar.style.display = "none";
        if (p.saveBar) p.saveBar.style.display = "none";
        if (p.nativeHost) p.nativeHost.style.display = "none";
        p.preview.classList.remove("fa-preview-collapsed");
        p.preview.classList.add("fa-preview-open");
        p.previewBody.scrollTop = 0;
      }

      // 源码核对结论（1.8.9 打包代码，逐段读过）：
      //   1) /detail/0?id= 是「分享链接页」，未分享的笔记在那儿什么都不渲染 —— 一片白，不能跳。
      //   2) 卡片 onClick 只在正文超过 textFoldLength（默认 1000 字）时才展开编辑器，
      //      短笔记点一下本来就没反应，所以「设 fullscreenEditorNoteId」那条路对多数笔记无效。
      //   3) 真正打开编辑器的是卡片的 onDoubleClick：它挂在外层 div 上
      //      （{onContextMenu, onDoubleClick} 包着 className 含 group/card 的卡片本体），
      //      handler 里先 curSelectedNote = clone(note)，再调内部 Lg()/AD() 弹出原生编辑器。
      //   4) 原生列表支持按正文过滤：blinkoStore.searchText + forceQuery++ → 后端 notes.list({searchText})。
      // 所以流程是：SPA 回原生「全部」列表（href 就是 "/"）→ 轮询找卡 → 派发 dblclick。
      // 第一页找不到（笔记在更早的分页里）→ 用 searchText 把列表过滤成只剩它，再 dblclick。
      openNative(note) {
        if (!note || note.id === undefined || note.id === null) return;
        // 记住「从哪个目录的哪一条出去的」：回来时要原位恢复，而不是回到全部笔记顶部
        this._lastNav = { folder: this.folderOf(note), id: note.id };
        try { if (this.panel && this.panel.tree) this._lastScroll = this.panel.tree.scrollTop; } catch (e) {}
        this.closeNoteMenu();
        this._pinned = false;
        this.unmountFolderPage();
        // 目标 tab 按笔记类型走（闪念 "/"、笔记 "/?path=notes"、待办 "/?path=todo"）。
        // 以前先回列表再找卡：首屏找不到 → 过滤 → 撤过滤 → 滚动翻页 → 最后才走 detail，
        // 用户看到的就是文件夹/列表来回切三四次。现在 detail 直开是首选：
        // 它按 id 从服务器拉这一条，跟列表分页无关，一次跳转就到唯一卡片。
        const tab = this.nativeTab(note);
        const p = {
          id: String(note.id),
          sig: this.cardSig(note.content),
          tab,
          readyAt: Date.now() + 600,
          tries: 0,
          filtered: false,
          watched: false,
          watching: false,
          deadline: Date.now() + 4200,
          detailFailed: false,
        };
        this._pendingOpen = p;
        this._showOpening();
        if (this._openViaDetail(p)) return;
        // detail 路由连派发都失败（宿主结构大改）才退回老的列表找卡流程
        this._fallbackToList(p);
      }

      // detail 路由没渲染出卡片 / dblclick 没接住时的老路径：
      // 回原生列表 → 找卡 → 过滤 → 滚动。正常流程走不到，只给宿主升级留兜底。
      _fallbackToList(p) {
        if (!p || !this._pendingOpen) return;
        this._stopDetailTicker();
        p.detailTried = false;
        p.detailFailed = true;   // 列表法最终失败时别再回头去 detail，避免死循环
        p.detailDone = true;
        p.watched = false;
        p.watched2 = false;
        p.watching = false;
        p.stage = undefined;
        p.rolls = 0;
        p.tries = 0;
        p.readyAt = Date.now() + 600;
        p.deadline = Date.now() + 4200;
        this._pendingOpen = p;
        this._clearNativeFilter();
        this._goNativeList(p.tab);
        if (this._openTicker) { clearInterval(this._openTicker); this._openTicker = null; }
        this._openTicker = setInterval(() => this._tickOpen(), 250);
      }

      // 打开这条笔记要等列表加载 / 滚动，慢的时候有好几秒。
      // 不给反馈用户就会以为「点了没反应」，所以挂一个轻提示，打开成功或失败立刻撤掉。
      _showOpening() {
        this._hideOpening();
        try {
          const d = el("div", {
            position: "fixed", left: "50%", top: "14px", transform: "translateX(-50%)",
            zIndex: "2147483000", padding: "8px 16px", borderRadius: "999px",
            background: "rgba(0,0,0,.78)", color: "#fff",
            fontSize: "13px", lineHeight: "1.4", pointerEvents: "none",
            boxShadow: "0 6px 20px rgba(0,0,0,.28)", whiteSpace: "nowrap",
          }, { text: this.t("fa_openingTip") });
          d.setAttribute("data-fa-opening", "1");
          document.body.appendChild(d);
          this._openingTip = d;
        } catch (e) {}
      }

      _hideOpening() {
        try {
          if (this._openingTip && this._openingTip.parentNode) this._openingTip.parentNode.removeChild(this._openingTip);
        } catch (e) {}
        this._openingTip = null;
      }

      // 兜底出口：只有「完全认不出编辑弹层」时才会出现，正常流程看不到。
      // 与其把人丢在原生列表里干等，不如给一个能点的「返回文件夹」。
      _showReturnChip() {
        this._hideReturnChip();
        try {
          const d = el("div", {
            position: "fixed", right: "16px", bottom: "88px",
            zIndex: "2147483000", padding: "9px 16px", borderRadius: "999px",
            background: "rgba(0,0,0,.82)", color: "#fff", fontSize: "13px",
            lineHeight: "1.4", cursor: "pointer", userSelect: "none",
            boxShadow: "0 6px 20px rgba(0,0,0,.32)", whiteSpace: "nowrap",
          }, { text: this.t("fa_backToFolder") });
          d.setAttribute("data-fa-return-chip", "1");
          d.addEventListener("click", (ev) => {
            try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
            this._hideReturnChip();
            this._clearNativeFilter();
            this._returnToFolder();
          });
          document.body.appendChild(d);
          this._returnChip = d;
          this._chipTimer = setTimeout(() => this._hideReturnChip(), 25000);
        } catch (e) {}
      }

      _hideReturnChip() {
        try {
          if (this._chipTimer) { clearTimeout(this._chipTimer); this._chipTimer = null; }
          if (this._returnChip && this._returnChip.parentNode) this._returnChip.parentNode.removeChild(this._returnChip);
        } catch (e) {}
        this._returnChip = null;
      }

      // 笔记类型 → 原生列表所在 tab
      nativeTab(note) {
        const k = this.noteType(note);
        if (k === "note") return "notes";
        if (k === "todo") return "todo";
        return "all";
      }

      nativeTabPath(tab) {
        if (tab === "notes") return "/?path=notes";
        if (tab === "todo") return "/?path=todo";
        return "/";
      }

      // 卡片指纹：去掉代码块 / 图片 / 链接地址 / Markdown 符号与空白后的前 12 个字。
      // 既能在 DOM 里认出这张卡，也能直接当 searchText 去过滤原生列表。
      cardSig(content) {
        const txt = String(content == null ? "" : content)
          .replace(/```[\s\S]*?```/g, " ")
          .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
          .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
          .replace(/[`*_>#\-\[\]()!~|]/g, "")
          .replace(/\s+/g, "");
        return txt.slice(0, 12);
      }

      // SPA 回原生「全部」列表。
      // 坑（源码核对）：原生侧栏「全部」的 href 是 "/"，没有 path=all。
      // 之前按 path=all 找不到链接，就退到了 path=notes —— 闪念和笔记全被带进「笔记」页。
      _goNativeList(tab) {
        const t = tab || "all";
        // detail 路由的 URL 是 /detail/<id>?id=，没有 path 参数；
        // 只看 search 会把「停在详情页」误判成「已在闪念列表」，兜底就跳不回去了。
        const onDetail = () => {
          try { return /^\/detail(\/|$)/.test(window.location.pathname); } catch (e) { return false; }
        };
        const isOn = (p) => {
          if (onDetail()) return false;
          if (t === "notes") return p === "notes";
          if (t === "todo") return p === "todo";
          return !p || p === "all" || p === "blinko";
        };
        if (isOn(this.currentPath())) return;

        const sels = t === "notes" ? ['a[href*="path=notes"]']
          : t === "todo" ? ['a[href*="path=todo"]']
            : ['a[href="/"]', 'a[href$="/?path=all"]', 'a[href*="path=all"]'];

        const clickAny = () => {
          const scope = document.querySelector(".layout-container") || document;
          for (let s = 0; s < sels.length; s++) {
            const cands = scope.querySelectorAll(sels[s]);
            for (let i = 0; i < cands.length; i++) {
              const a = cands[i];
              if (a.id === "folder-archive-fab") continue;
              if (a.getAttribute(NAV_ATTR) === "1") continue;
              if (a.closest("#" + PAGE_ID)) continue;
              a.click();
              return true;
            }
          }
          return false;
        };
        if (clickAny()) return;
        // 侧栏被收拢 / 懒渲染时没有链接可用：改 URL 再派发 popstate，同样是 SPA，不整页刷新
        const go = () => {
          try {
            window.history.pushState({}, "", this.nativeTabPath(t));
            window.dispatchEvent(new PopStateEvent("popstate"));
          } catch (e) { console.error("[fa] go tab", t, e); }
        };
        go();
        setTimeout(() => {
          if (!isOn(this.currentPath())) go();
        }, 500);
      }

      // 在原生列表里找卡片。
      // 顺序（从最准到最松）：
      //   ① 用 id 在原生列表数据里定位第几张卡 —— 纯图片/极短笔记的正文指纹是空的，只有这条路可靠；
      //   ② 正文指纹匹配；
      //   ③ 过滤后只剩一张卡；
      //   ④ 过滤后按正文文本找最深元素（宿主换了卡片结构时的兜底）。
      // 绝不再「没指纹就拿第一张卡」—— 那会把纯图片笔记打成别人的卡，
      // 打开的不是这一条 → 判定失败 → 用户看到的就是「不出编辑器，直接跳回文件夹」。
      findNativeCard(p, loose) {
        if (!p || !p.id) return null;
        const cards = this._nativeCards();
        const target = String(p.id);
        // ① 最硬：从卡片的 React 数据里直接读笔记 id，逐张精确比对。
        //    这是唯一在「纯图片 / 极短笔记 / 列表顺序和 DOM 不一致」时都不会打错卡的方式。
        for (let i = 0; i < cards.length; i++) {
          const id = this._cardNoteId(cards[i]);
          if (id !== null && id === target) return cards[i];
        }
        // ② 退而求其次：列表数据里的索引（React 读不到时的兜底）
        const sig = p.sig;
        const norm = (n) => String(n.textContent || "").replace(/\s+/g, "");
        const idx = this._noteIndex(p);
        if (idx >= 0 && cards[idx]) {
          const c = cards[idx];
          const id = this._cardNoteId(c);
          // 只有当这张卡读不出 id（React 结构变了），或读出的 id 正好是目标时才用
          if (id === null || id === target) {
            if (!sig || norm(c).indexOf(sig) >= 0) return c;
          }
        }
        // ③ 正文指纹（host 连 React 都变了时的最后兜底）
        if (sig) {
          for (let i = 0; i < cards.length; i++) {
            if (norm(cards[i]).indexOf(sig) >= 0) return cards[i];
          }
          if (loose && cards.length === 1) return cards[0];
        }
        if (loose) return this._findByTextLoose(sig);
        return null;
      }

      // 从一张原生卡片 DOM 读出它绑定的笔记 id。
      // 宿主卡片组件 pw 的 props 里有 blinkoItem（就是那条笔记），
      // React 把它挂在 DOM 节点的 __reactFiber$xxx 上，沿 fiber 链往上找即可。
      _cardNoteId(node) {
        if (!node) return null;
        let fiber = null;
        try {
          const keys = Object.keys(node);
          for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (k.indexOf("__reactFiber$") === 0 || k.indexOf("__reactInternalInstance$") === 0) {
              fiber = node[k];
              break;
            }
          }
        } catch (e) { return null; }
        let guard = 0;
        while (fiber && guard++ < 40) {
          try {
            const props = fiber.memoizedProps;
            if (props) {
              const item = props.blinkoItem;
              if (item && item.id !== undefined && item.id !== null) return String(item.id);
            }
          } catch (e) {}
          fiber = fiber.return;
        }
        return null;
      }

      _nativeCards() {
        const nodes = document.querySelectorAll('[class*="group/card"]');
        const cards = [];
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          if (n.closest("#" + PAGE_ID)) continue;
          cards.push(n);
        }
        return cards;
      }

      // 目标笔记在当前 tab 的原生列表数据里排第几（blinkoList / noteOnlyList / todoList…）
      _noteIndex(p) {
        if (!p || !p.id) return -1;
        try {
          const st = window.Blinko.store.blinkoStore;
          const pick = (k) => {
            let v = st[k];
            if (v && typeof v === "object" && !Array.isArray(v) && "value" in v) v = v.value;
            return Array.isArray(v) ? v : null;
          };
          const order = p.tab === "notes" ? ["noteOnlyList", "noteList"]
            : p.tab === "todo" ? ["todoList", "noteList"]
              : ["blinkoList", "noteList"];
          const rest = ["noteOnlyList", "todoList", "blinkoList", "noteList"];
          const scan = (k) => {
            const arr = pick(k);
            if (!arr) return -1;
            for (let i = 0; i < arr.length; i++) {
              if (arr[i] && String(arr[i].id) === String(p.id)) return i;
            }
            return -1;
          };
          for (let i = 0; i < order.length; i++) { const r = scan(order[i]); if (r >= 0) return r; }
          for (let i = 0; i < rest.length; i++) { const r = scan(rest[i]); if (r >= 0) return r; }
        } catch (e) {}
        return -1;
      }

      _findByTextLoose(sig) {
        if (!sig) return null;
        const mains = document.querySelectorAll("main");
        const roots = mains.length ? mains : [document.body];
        let outer = null;
        for (let r = 0; r < roots.length; r++) {
          const all = roots[r].querySelectorAll("div, article, li, section");
          for (let i = 0; i < all.length; i++) {
            const n = all[i];
            if (n.closest("#" + PAGE_ID)) continue;
            const t = String(n.textContent || "").replace(/\s+/g, "");
            if (t.indexOf(sig) < 0) continue;
            let childHit = false;
            for (let k = 0; k < n.children.length; k++) {
              const c = String(n.children[k].textContent || "").replace(/\s+/g, "");
              if (c.indexOf(sig) >= 0) { childHit = true; break; }
            }
            if (!childHit) return n;
            if (!outer) outer = n;
          }
        }
        return outer;
      }

      _tickOpen() {
        const p = this._pendingOpen;
        if (!p) { this._stopOpenTicker(); return; }
        // 刚切完 tab，旧 tab 的卡片可能还没卸载 —— 先等列表稳定，别把 dblclick 打到残留卡上
        if (p.readyAt && Date.now() < p.readyAt) return;
        const card = this.findNativeCard(p, p.filtered);
        if (card) {
          this._stopOpenTicker();
          this._fireCardDblclick(card, p);
          return;
        }
        p.tries++;
        if (p.stage === undefined) p.stage = 0;
        // 原生列表数据里根本没有这条 → 首屏再怎么等也等不出来，尽快转去「过滤」
        const dataHas = this._noteIndex(p) >= 0;
        const early = p.stage === 0 && p.tries > 6 && !dataHas;
        if (Date.now() < p.deadline && !early) return;

        // ① 首屏没有 → 用正文片段把列表过滤成只剩这条
        if (p.stage === 0 && p.sig) {
          p.stage = 1;
          p.filtered = true;
          p.deadline = Date.now() + 3500;
          this._filterNativeList(p.sig);
          return;
        }
        // ② 过滤也没命中（搜不到 / 纯图片笔记）→ 撤掉过滤，往下滚让原生加载更多页
        if (p.stage <= 1) {
          p.stage = 2;
          p.filtered = false;
          p.rolls = 0;
          this._clearNativeFilter();
          p.deadline = Date.now() + 900;
          this._scrollNativeList();
          return;
        }
        // ③ 还在更后面的分页里：继续滚，最多 4 次
        if (p.rolls < 4) {
          p.rolls++;
          p.deadline = Date.now() + 900;
          this._scrollNativeList();
          return;
        }
        this._stopOpenTicker();
        this._notifyOpenFail(p);
      }

      // 把原生列表滚到底，触发它自己的无限加载 —— 目标笔记在更早的分页里时只能这样把它渲染出来
      _scrollNativeList() {
        try {
          const cards = this._nativeCards();
          let box = cards.length ? cards[0].parentElement : null;
          while (box && box !== document.body && box !== document.documentElement) {
            if (box.scrollHeight > box.clientHeight + 20) break;
            box = box.parentElement;
          }
          if (!box || box === document.body || box === document.documentElement) {
            box = document.scrollingElement || document.documentElement;
          }
          box.scrollTop = box.scrollHeight;
        } catch (e) {}
      }

      // 用正文片段过滤原生列表（和原生标签点击走同一条查询：notes.list({searchText})）
      _filterNativeList(sig) {
        try {
          const st = window.Blinko && window.Blinko.store && window.Blinko.store.blinkoStore;
          if (!st) return;
          st.searchText = sig;
          st.forceQuery = (Number(st.forceQuery) || 0) + 1;
        } catch (e) { console.error("[fa] filter list", e); }
      }

      _clearNativeFilter() {
        try {
          const st = window.Blinko && window.Blinko.store && window.Blinko.store.blinkoStore;
          if (!st || !st.searchText) return;
          st.searchText = "";
          st.forceQuery = (Number(st.forceQuery) || 0) + 1;
        } catch (e) {}
      }

      // 派发 dblclick：先打在卡片本身上，没反应再往上一层（原生 handler 挂在外层 div）
      // 用短轮询确认，而不是「等 700ms 再看」—— 编辑器一出现就立刻收工，省掉固定等待。
      _fireCardDblclick(card, p) {
        const fire = (node) => {
          try {
            node.dispatchEvent(new MouseEvent("dblclick", {
              bubbles: true, cancelable: true, view: window,
            }));
          } catch (e) { console.error("[fa] dblclick", e); }
        };
        const outer = card.parentElement;
        fire(outer || card);

        const poll = (round) => {
          let n = 0;
          const tick = () => {
            if (this._editorOpen(p)) { this._afterOpen(p); return; }
            n++;
            if (n < 8) { setTimeout(tick, 130); return; }
            if (round === 0) { fire(card); poll(1); return; }
            // detail 页双击没接住 → 退回列表法再试一轮，别把人丢在空白详情页
            if (p.detailTried) { this._fallbackToList(p); return; }
            // 两发都没接住：先别急着报错回家，整轮重来一次
            // （切 tab 后的列表刷得慢、卡片还没换新，是移动端和冷启动最常见的原因）
            if (this._retryOpen(p)) return;
            this._notifyOpenFail(p);
          };
          setTimeout(tick, 130);
        };
        poll(0);
      }

      // 整轮重来：重新回目标 tab、重新等列表、重新找卡。
      // 最多 2 轮，避免在宿主确实打不开时无限循环。
      _retryOpen(p) {
        if (!p) return false;
        p.rounds = (p.rounds || 0) + 1;
        if (p.rounds > 2) return false;
        p.filtered = false;
        p.watched = false;
        p.watched2 = false;
        p.watching = false;
        p.stage = undefined;
        p.rolls = 0;
        p.readyAt = Date.now() + 700;
        p.deadline = Date.now() + 4200;
        this._pendingOpen = p;
        this._clearNativeFilter();
        this._goNativeList(p.tab);
        if (this._openTicker) clearInterval(this._openTicker);
        this._openTicker = setInterval(() => this._tickOpen(), 250);
        return true;
      }

      // 原生编辑器是否已经被唤起。
      // 最硬的信号：原生 handler 接住 dblclick 后第一步就是 curSelectedNote = clone(note)。
      // 只靠 .vditor 判断会被列表顶部的「快速记录」框骗到 —— 那也是个 Vditor。
      _editorOpen(plan) {
        try {
          const sel = window.Blinko.store.blinkoStore.curSelectedNote;
          if (sel && plan && String(sel.id) === String(plan.id)) return true;
        } catch (e) {}
        return this._dialogEditorOpen();
      }

      // 真正的「编辑器开着」信号 —— 认宿主两套编辑器载体，并严格排除 toast / detail 卡片。
      // 宿主事实（已从打包源码核实，DialogStandaloneStore / Qmt 组件）：
      //  · 普通笔记：createPortal 的 fixed inset-0 z-[9999] bg-background；
      //  · 空笔记/新建：Lg() → DialogStandaloneStore 的 z-[2001] pointer-events-none，
      //    桌面端 fixed inset-0、手机端 fixed bottom-0（同一容器两种布局，都要认）；
      //    源码 `m && i ? (...) : (...)`：isOpen=false 时容器不渲染，存在即有内容。
      //  早先「z-[2001] 是 toast」的判断是错的，据此做的排除逻辑已全部废弃。
      // 只用 role=dialog / .vditor 会漏掉默认预览态，导致 sawBusy 永远 false。
      _editorDialogOpen() {
        try {
          const vw = window.innerWidth, vh = window.innerHeight;
          // ① 宿主编辑器的真实载体：createPortal 到 body 的
          //    "fixed inset-0 z-[9999] bg-background overflow-hidden"。
          //    预览态和编辑态都有这层，但它没有 role=dialog，预览态也没有 .vditor /
          //    editor-top-toolbar-*（后者只在 edit 态渲染）——只认那些会在默认预览态
          //    全部落空，sawBusy 永远 false，关掉编辑器只能等宽限超时才回文件夹。
          //    z-[9999] + bg-background + 盖满视口 三条同时满足才认，避免误判别的高层容器。
          const hosts = document.querySelectorAll('[class*="z-[9999]"]');
          for (let i = 0; i < hosts.length; i++) {
            const h = hosts[i];
            if (h.closest("#" + PAGE_ID)) continue;
            const cls = typeof h.className === "string" ? h.className : "";
            if (cls.indexOf("bg-background") < 0) continue;
            const r = h.getBoundingClientRect();
            if (r.width < vw * 0.85 || r.height < vh * 0.85) continue;
            let cs;
            try { cs = getComputedStyle(h); } catch (e) { continue; }
            if (cs.display === "none" || cs.visibility === "hidden") continue;
            return true;
          }
          // ①-b 另一套编辑器：双击卡片走 Lg() → DialogStandaloneStore，
          //    容器是 fixed inset-0 z-[2001] flex ... pointer-events-none（不含 bg-background）。
          //    空笔记/新建笔记默认走这套，之前只认 z-[9999] 会把它当成「没开」→ 2.5s 后跳回文件夹，
          //    用户正在打的字被盖住。必须确认里面有编辑器本体，避免把同层的 toast 误认成编辑器。
          const layers = document.querySelectorAll('[class*="z-[2001]"]');
          for (let i = 0; i < layers.length; i++) {
            const n = layers[i];
            if (n.closest("#" + PAGE_ID)) continue;
            const cls = typeof n.className === "string" ? n.className : "";
            // 这个容器是 DialogStandaloneStore 专用，源码里 `m && i ? ... : ...`：
            // isOpen=false 时整个容器不渲染，所以「容器存在且有内容块」== 编辑器开着。
            // 桌面端是 fixed inset-0、手机端是 fixed bottom-0，两种都要认 —— 不能只看 inset-0。
            if (cls.indexOf("pointer-events-none") < 0) continue;
            // 内容块 pointer-events-auto 或编辑器本体，确认不是空壳。
            const hasBody = n.querySelector('[class*="pointer-events-auto"], .vditor, [contenteditable="true"], [id^="editor-top-toolbar-"], textarea');
            if (!hasBody) continue;
            const r = n.getBoundingClientRect();
            // 手机端 bottom-0 底部抽屉高度可能只占视口一部分，别用 0.4 把它筛掉。
            if (r.width < vw * 0.4 || r.height < vh * 0.12) continue;
            let cs;
            try { cs = getComputedStyle(n); } catch (e) { continue; }
            if (cs.display === "none" || cs.visibility === "hidden") continue;
            return true;
          }
          // ② 非 iOS 的编辑器是标准 HeroUI Modal（源码 Y2）：role=dialog / aria-modal /
          //    data-open。空笔记默认停在预览态，里面没有 .vditor，所以不能强求编辑器本体。
          //    detail 页那张卡片不是 dialog、也不带 data-open，不会被误判。
          const dlgs = document.querySelectorAll('[role="dialog"], [aria-modal="true"], [data-slot="base"][data-open="true"]');
          for (let i = 0; i < dlgs.length; i++) {
            const d = dlgs[i];
            if (d.closest("#" + PAGE_ID)) continue;
            let cs;
            try { cs = getComputedStyle(d); } catch (e) { continue; }
            if (cs.display === "none" || cs.visibility === "hidden") continue;
            const r = d.getBoundingClientRect();
            // ① 先认编辑器本体：一行/空笔记的弹层内容区很矮（可能不足 180px），
            //    必须先看有没有编辑器本体，再做尺寸过滤 —— 顺序反了就会把短笔记筛掉。
            if (d.querySelector('.vditor, [contenteditable="true"], [id^="editor-top-toolbar-"], textarea')) return true;
            // ② 没有编辑器本体时（预览态），用弹层硬信号 + 尺寸认。
            //    高度门槛从 180 降到 60：一行内容的预览弹层也可能很矮。
            if (!(d.hasAttribute("aria-modal") || d.hasAttribute("data-open"))) continue;
            if (r.width < 240 || r.height < 60) continue;
            return true;
          }
          // ② 兜底：不在本页的 .vditor，向上有 fixed 大容器（弹层遮罩）
          const eds = document.querySelectorAll('.vditor');
          for (let i = 0; i < eds.length; i++) {
            const n = eds[i];
            if (n.closest("#" + PAGE_ID)) continue;
            // 关闭后 Tee 实例可能只是隐藏残留，不是真开着 —— 必须查可见性，
            // 否则短笔记关闭后那具「僵尸 Vditor」会让 busy 一直 true、永远回不去文件夹。
            let vis;
            try { vis = getComputedStyle(n); } catch (e) { continue; }
            if (vis.display === "none" || vis.visibility === "hidden") continue;
            const r = n.getBoundingClientRect();
            if (r.width < 200 || r.height < 100) continue;
            let a = n;
            for (let k = 0; k < 20 && a && a !== document.body; k++) {
              let cs;
              try { cs = getComputedStyle(a); } catch (e) { break; }
              if (cs.display === "none" || cs.visibility === "hidden") break;
              if (cs.position === "fixed") {
                const ar = a.getBoundingClientRect();
                if (ar.width > vw * 0.4 && ar.height > vh * 0.3) return true;
                break;
              }
              a = a.parentElement;
            }
          }
        } catch (e) {}
        return false;
      }

      // 诊断用：把当前页面上所有「像编辑器弹层」的节点状态打成快照。
      _editorDiag() {
        const vw = window.innerWidth, vh = window.innerHeight;
        const pick = (sel) => {
          const out = [];
          try {
            const ns = document.querySelectorAll(sel);
            for (let i = 0; i < ns.length; i++) {
              const n = ns[i];
              if (n.closest("#" + PAGE_ID)) continue;
              const r = n.getBoundingClientRect();
              let cs;
              try { cs = getComputedStyle(n); } catch (e) { cs = {}; }
              out.push({
                tag: n.tagName,
                cls: (typeof n.className === "string" ? n.className : "").slice(0, 90),
                w: Math.round(r.width), h: Math.round(r.height),
                disp: cs.display, vis: cs.visibility,
                open: n.getAttribute ? n.getAttribute("data-open") : null,
                modal: n.getAttribute ? n.getAttribute("aria-modal") : null,
                vditor: !!n.querySelector(".vditor"),
                ce: !!n.querySelector('[contenteditable="true"]'),
              });
            }
          } catch (e) {}
          return out;
        };
        return {
          z9999: pick('[class*="z-[9999]"]'),
          z2001: pick('[class*="z-[2001]"]'),
          dialog: pick('[role="dialog"], [aria-modal="true"], [data-slot="base"][data-open="true"]'),
          vditor: pick(".vditor"),
        };
      }

      // 兼容旧调用：全屏/弹层统一收敛到「编辑器 dialog 是否开着」这一个信号
      _fullscreenEditorOpen() { return this._editorDialogOpen(); }
      _syncFullscreenOverlay() { /* 已废弃：不再用 body class 隐藏整页 */ }

      // 兼容旧调用：统一收敛到 _editorDialogOpen（含 z-[2001] 弹层，已排除误判）。
      _dialogEditorOpen() { return this._editorDialogOpen(); }

      // 编辑器还开着吗？统一走 _editorDialogOpen（两套编辑器载体 + 严格排除 toast）。
      // 特意不查 curSelectedNote —— 原生关闭后它可能不清空，会让我们永远等不到「已关闭」。
      _editorBusy(p) {
        // 只认真正的编辑弹层。刻意不用 _heroModalOpen（[data-slot=base] 会把 detail 卡片
        // 误认成弹层，导致永远判不出「已关闭」）；也不用 fullscreenEditorNoteId
        // （宿主部分关闭路径不清空，会永远认为还开着）。
        return this._editorDialogOpen();
      }

      // 宿主所有 Modal 都是 HeroUI：内容容器带 [data-slot="base"]，随弹层一起卸载。
      // 用「内容容器 + 尺寸」判断，不用「含 Vditor」，所以编辑器停在前面的预览态也能认出来。
      // 不用 [data-slot="backdrop"] 单独判断 —— 它可能被别的常驻层复用，会让「已关闭」永远判不出来。
      _heroModalOpen() {
        let nodes;
        try { nodes = document.querySelectorAll('[data-slot="base"]'); } catch (e) { return false; }
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          if (n.closest("#" + PAGE_ID)) continue;
          const r = n.getBoundingClientRect();
          if (r.width < 300 || r.height < 220) continue;
          try {
            const cs = getComputedStyle(n);
            if (cs.display === "none" || cs.visibility === "hidden") continue;
          } catch (e) {}
          return true;
        }
        return false;
      }

      // 兜底识别：不管宿主用什么 class，只要出现「固定定位、盖住大半视口、内含 contenteditable」
      // 的容器，就算编辑器开着。顶部快速记录框贴边且不是 fixed 全屏，不会被它骗到。
      _anyModalEditor() {
        const vw = window.innerWidth, vh = window.innerHeight;
        let nodes;
        try { nodes = document.querySelectorAll('[contenteditable="true"]'); } catch (e) { return false; }
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          if (n.closest("#" + PAGE_ID)) continue;
          const r = n.getBoundingClientRect();
          if (r.width < 220 || r.height < 70) continue;
          if (r.top < 70) continue;
          let a = n.parentElement;
          for (let k = 0; k < 14 && a; k++) {
            let cs;
            try { cs = getComputedStyle(a); } catch (e) { break; }
            if (cs.position === "fixed") {
              const ar = a.getBoundingClientRect();
              if (ar.width > vw * 0.5 && ar.height > vh * 0.4) return true;
              break;
            }
            if (a === document.body) break;
            a = a.parentElement;
          }
        }
        return false;
      }

      // 打开成功后：编辑期间文件夹页保持卸载，把舞台完整让给宿主编辑器；
      // 关闭后由 _guardDetailReturn 把人带回上次目录。
      // 不要再「垫页到弹层下面」—— 宿主真实编辑器是 createPortal 的 z-[9999]，
      // 垫回去的 z-1500 反而会盖住它（用户看到「点编辑被文件夹页盖住」）。
      _afterOpen(p) {
        if (!p || p.watched) return;
        p.watched = true;
        this._hideOpening();
        // 编辑期间文件夹页保持卸载（openNative 里已经 unmount 了），绝不垫回去。
        // 之前把文件夹页垫在「自以为的弹层」下面（z 1500），结果那个层级其实比宿主
        // editor dialog 还高，反而把编辑器盖住；现在尊重宿主的弹层，编辑时彻底让位，
        // 关闭后由下面的守卫把人带回文件夹原位置。
        this._pinned = false;
        try { this.unmountFolderPage(); } catch (e) {}
        this._guardDetailReturn(p);
      }

      // 找出「编辑弹层」这个容器：宿主弹层是 fixed + z-[2001]，里面是 Vditor / 可编辑区。
      // 找不到就返回 null —— 说明这次没法用「垫在下面」这招。
      _findEditorLayer() {
        const vw = window.innerWidth, vh = window.innerHeight;
        let best = null, bestArea = 0;
        const consider = (n) => {
          if (!n || !n.closest) return;
          if (n.closest("#" + PAGE_ID)) return;
          let r;
          try { r = n.getBoundingClientRect(); } catch (e) { return; }
          // 弹窗在宽屏上可能只占两三成宽度（HeroUI size="2xl" 有 max-width），
          // 所以用了「相对视口」和「绝对像素」两个下限取小的那个，别把正常弹窗排除掉。
          const minW = Math.min(vw * 0.45, 380);
          const minH = Math.min(vh * 0.35, 260);
          if (r.width < minW || r.height < minH) return;
          let cs;
          try { cs = getComputedStyle(n); } catch (e) { return; }
          if (cs.display === "none" || cs.visibility === "hidden") return;
          if (cs.pointerEvents === "none" && cs.opacity === "0") return;
          // 透明且不可交互的容器当背景层忽略
          const area = r.width * r.height;
          if (area > bestArea) { bestArea = area; best = n; }
        };
        try {
          const hosts = document.querySelectorAll('[class*="z-[2001]"]');
          for (let i = 0; i < hosts.length; i++) consider(hosts[i]);
        } catch (e) {}
        if (!best) {
          // 退一步：从编辑器本体往上找 fixed 大容器
          try {
            const bodies = document.querySelectorAll(".vditor, [contenteditable='true']");
            for (let i = 0; i < bodies.length; i++) {
              let a = bodies[i];
              for (let k = 0; k < 16 && a && a !== document.body; k++) {
                let cs;
                try { cs = getComputedStyle(a); } catch (e) { break; }
                if (cs.position === "fixed") { consider(a); break; }
                a = a.parentElement;
              }
            }
          } catch (e) {}
        }
        return best;
      }

      // 垫一层：把文件夹页挂回 DOM，但层级压到弹层下面。
      // 注意这里**不动 URL**：编辑期间原生列表还在下面活着（有些笔记的全屏编辑器是渲染在卡片里的，
      // 一旦把 path 改成 folder，列表会重新查询变空、卡片被卸载，正在写的内容就没了）。
      // 等编辑器真的关掉，再把 URL 改回 folder（见下面的 rel 巡检）。
      // 返回 true 表示「垫好了，不用再猜关闭时机」；false 表示这次没用上、走老办法。
      _pinFolderUnderModal(p, layerArg, opts) {
        const confirm = !!(opts && opts.confirm);
        const self = this;

        // 收尾：编辑器已经关了 → 撤过滤、URL 归位、层级恢复。全是幂等的。
        const release = () => {
          if (!self._pinned) return;
          self._pinned = false;
          try { self._clearNativeFilter(); } catch (e) {}
          try {
            window.history.pushState({ folderArchive: true }, "", "/?path=folder");
          } catch (e) {}
          try { self.syncPageOffset(); } catch (e) {}
          try { self.syncNavHighlight(true); } catch (e) {}
          try { self._hideReturnChip(); } catch (e) {}
          try { self._restoreFolderView(); } catch (e) {}
        };

        // 真正动手垫页 + 自检 + 关掉后收尾。
        const install = (layer) => {
          if (!layer || !self._pendingOpen) return false;
          this._pinned = true;
          // 这里故意**不撤原生列表的正文过滤**：有些长笔记的全屏编辑器是渲染在卡片里的，
          // 一撤过滤列表就重新查询、可能把那张卡片卸载掉，用户正在写的内容就没了。
          // 过滤放到编辑器关掉之后再撤（见下面的 rel）。
          try {
            if (!document.getElementById(PAGE_ID)) this.mountFolderPage();
            document.body.classList.add("fa-folder-page");
            this.syncPageOffset();
            this.syncNavHighlight(true);
            this._restoreFolderView();
          } catch (e) { console.error("[fa] pin mount", e); }

          // 自检：万一我们的层级反而盖住了编辑弹层（宿主换了弹层层级），立刻撤回老办法，
          // 绝不能把用户正在写的编辑器压住。
          setTimeout(() => {
            if (!self._pinned) return;
            // 编辑器已经关了（比如打开后马上取消）：这层留着正好，直接收尾
            let alive = false;
            try {
              const r = layer.getBoundingClientRect();
              alive = layer.isConnected && r.width > 0 && r.height > 0;
            } catch (e) {}
            if (!alive) { release(); return; }

            let covered = false;
            try {
              const r = layer.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              covered = !!(hit && hit.closest && hit.closest("#" + PAGE_ID));
            } catch (e) {}
            if (covered) {
              self._pinned = false;
              try { self.unmountFolderPage(); } catch (e) {}
              self._startReturnWatch(p);
              return;
            }
            // 层级对了。之后只做一件事：弹层消失后收尾。
            // 认不出来也没关系（那只是 URL 停在原生的 tab 上），不影响用户看到文件夹页。
            const rel = setInterval(() => {
              if (!self._pinned) { clearInterval(rel); return; }
              // 全屏编辑器（z-[9999] portal）不是弹层，不能当成「已关闭」去 release
              if (self._fullscreenEditorOpen()) return;
              if (self._findEditorLayer()) return;
              clearInterval(rel);
              release();
            }, 700);
            setTimeout(() => clearInterval(rel), 20 * 60 * 1000);
          }, 450);
          return true;
        };

        if (!confirm) return install(layerArg || this._findEditorLayer());

        // 确认模式：编辑器弹层是渐显挂载的，刚双击完那一刻尺寸还没盖满视口。
        // 这会儿就把文件夹页垫上去，它会先露出来（z 1500 盖住 detail 页），
        // 用户看到的就是「先跳回文件夹、编辑器才冒出来」。
        // 所以先等它真的盖满视口（`_dialogEditorOpen` 的严格标准）并稳定几帧，再垫页。
        if (p.pinnedDone) return true;
        p.pinnedDone = true;
        let hits = 0;
        const deadline = Date.now() + 3000;
        const probe = () => {
          if (!self._pendingOpen || self._pinned) return;
          if (self._dialogEditorOpen()) {
            const layer = self._findEditorLayer();
            if (layer) {
              hits++;
              // 连续 3 帧（约 450ms）都是盖满视口的大弹层 → 它稳了，现在垫页用户看不到过程
              if (hits >= 3) { install(layer); return; }
              setTimeout(probe, 150);
              return;
            }
          }
          hits = 0;
          // 弹层还没起来 / 只是渐显中途的假层：继续等；超时就用老办法兜底
          if (Date.now() > deadline) { self._startReturnWatch(p); return; }
          setTimeout(probe, 150);
        };
        probe();
        return true;   // 已接管（确认或老办法兜底），调用方不再另起监听
      }

      // 独立返回守卫：detail 路由打开编辑器后，负责「编辑器关掉 → 回文件夹」。
      // 与垫页(_pinned)完全解耦，避免 _pinned 被 _navLeave/_popHandler 清掉后无人收尾。
      // 判定只用两个硬信号：编辑器曾经真的开过(armed) + 现在弹层确实没了。
      _guardDetailReturn(p) {
        if (!p || p.guardOn) return;
        p.guardOn = true;
        const self = this;
        let armed = false;
        let sawBusy = false;   // 真的观测到编辑弹层出现过（防止「还没挂载就误判关闭」）
        let armedAt = 0;
        let done = false;
        let timer = null;
        // 统一解绑：正常收尾、放弃、15 分钟兜底三条路径都走它，避免监听器累积
        const cleanup = () => {
          if (timer) clearInterval(timer);
          try {
            document.removeEventListener("click", onAct, true);
            document.removeEventListener("keyup", onAct, true);
            document.removeEventListener("touchend", onAct, true);
            window.removeEventListener("popstate", onPop);
          } catch (e) {}
        };
        const finish = () => {
          if (done) return;
          done = true;
          cleanup();
          // 只要认到编辑器真的开过，关掉后就必须回文件夹。
          // 以前这里用 URL 判断「是不是用户主动导航走了」，结果 × 关闭走 history 回退
          // 把 URL 从 detail 改掉 → 被误判成主动导航而放弃 → 卡在 detail 页。
          // 保存关闭不改 URL 所以能回，× 不能回，就是这个差异。
          // 用户的需求本来就是「编辑完/取消都回文件夹」，所以不再看 URL，直接回。
          try { self._clearNativeFilter(); } catch (e) {}
          self._returnToFolder();
        };
        const onAct = () => { setTimeout(check, 120); };
        // × 关闭走 history 回退会派发 popstate —— 这是「关掉了」的硬信号，
        // 比轮询更快，也不会被弹层渐隐残留的 DOM 骗到。
        const onPop = () => { if (armed) setTimeout(check, 120); };
        const check = () => {
          if (done) return;
          // 编辑器还开着吗？走统一的 _editorDialogOpen（两套编辑器载体，严格排除 toast）。
          // 不用 [data-slot=base]：detail 页那张卡片自身就带它，会把「已关闭」永远判成「还开着」。
          let busy = false;
          try { busy = self._editorDialogOpen(); } catch (e) {}
          if (busy) sawBusy = true;
          // 诊断开关：控制台执行 localStorage.setItem('faDiag','1') 后刷新，
          // 守卫每秒打印一次 busy/sawBusy/armed 与当前弹层 DOM 快照，用于定位「关闭后不回」。
          try {
            if (localStorage.getItem("faDiag") === "1" && !p._diagAt) p._diagAt = Date.now();
            if (p._diagAt && Date.now() - p._diagAt >= 1000) {
              p._diagAt = Date.now();
              const snap = self._editorDiag();
              console.log("[fa-diag]", "busy=" + busy, "sawBusy=" + sawBusy, "armed=" + armed,
                "path=" + window.location.pathname, JSON.stringify(snap));
            }
          } catch (e) {}
          // 武装信号：原生双击 handler 第一步就设 curSelectedNote，比弹层渐显更早更准。
          if (!armed) {
            let sel = false;
            try {
              const s = window.Blinko.store.blinkoStore.curSelectedNote;
              sel = !!(s && String(s.id) === String(p.id));
            } catch (e) {}
            if (sel || busy) { armed = true; armedAt = Date.now(); }
          }
          if (busy) return;
          if (!armed) {
            // 还没观测到编辑器真正打开：可能是渐显中途，再给一会儿；
            // 但超过 8 秒都没认出来，说明这次根本没打开，放弃守卫（避免误回文件夹）
            if (Date.now() - (p.guardStart || (p.guardStart = Date.now())) < 8000) return;
            done = true;
            cleanup();
            return;
          }
          // 关键：必须真的看见编辑弹层出现过，才敢判定「已关闭」。
          // 旧逻辑是 armed 后最多等 2.5 秒就放行 —— 空笔记编辑器明明开着、
          // 但那版检测认不出它（非 iOS 走 HeroUI Modal，不是 z-[2001]），
          // 于是 2.5 秒一到就误判成关闭 → 跳回文件夹盖住正在输入的编辑器。
          // 现在：没亲眼看见编辑器出现过，就绝不自动返回。宁可让用户多留在
          // 编辑器页一会儿（还能手动点侧栏文件夹），也不能盖住正在打的字。
          if (!sawBusy) return;
          // 认到过编辑器 + 现在没了 → 关闭，回文件夹。
          // 只留一小拍避开渐隐过渡（DOM 已移除但视觉还在收尾），不再空等半秒。
          // 只解绑监听，done 留给 finish 去置，避免它自己把自己挡掉。
          cleanup();
          setTimeout(finish, 120);
        };
        timer = setInterval(check, 200);
        try {
          document.addEventListener("click", onAct, true);
          document.addEventListener("keyup", onAct, true);
          document.addEventListener("touchend", onAct, true);
          window.addEventListener("popstate", onPop);
        } catch (e) {}
        setTimeout(() => { if (!done) { done = true; cleanup(); } }, 15 * 60 * 1000);
      }

      // 老办法：轮询 + 交互后复检，等编辑器关掉再回文件夹。
      // 只在「认不出弹层」时兜底，正常流程走不到这里。
      _startReturnWatch(p) {
        if (!p || p.watching) return;
        p.watching = true;
        const self = this;
        const start = Date.now();
        let armed = false;
        let done = false;
        let timer = null;

        const onAct = () => { setTimeout(check, 350); };

        const finish = () => {
          if (done) return;
          done = true;
          if (timer) clearInterval(timer);
          try {
            document.removeEventListener("click", onAct, true);
            document.removeEventListener("keyup", onAct, true);
            document.removeEventListener("touchend", onAct, true);
          } catch (e) {}
          self._clearNativeFilter();
          if (armed) { self._returnToFolder(); return; }
          // 从头到尾没认出编辑器开没开：不强行跳（怕盖住正在写的编辑器），
          // 但也不能把人丢在这儿 —— 给一个明确的手动出口。
          self._showReturnChip();
        };

        const check = () => {
          if (self._editorBusy(p)) { armed = true; return; }
          if (!armed && Date.now() - start < 2500) return;
          finish();
        };

        timer = setInterval(check, 600);
        try {
          document.addEventListener("click", onAct, true);
          document.addEventListener("keyup", onAct, true);
          document.addEventListener("touchend", onAct, true);
        } catch (e) {}
        setTimeout(finish, 15 * 60 * 1000);
      }

      // 回到文件夹整页（SPA 切回，不整页刷新）。mount 失败就补一次。
      // 回去后要恢复「上次打开的那条笔记所在的目录 + 列表位置」，而不是丢回全部笔记顶部。
      _returnToFolder() {
        try {
          if (this._folderView() && document.getElementById(PAGE_ID)) {
            this.syncFolderPage();
            this._restoreFolderView();
            return;
          }
          this.openFolderPage();
          this._restoreFolderView();
          setTimeout(() => {
            try {
              if (this.currentPath() !== "folder" || !document.getElementById(PAGE_ID)) this.openFolderPage();
              this._restoreFolderView();
            } catch (e) {}
          }, 400);
        } catch (e) { console.error("[fa] return folder", e); }
      }

      _restoreFolderView() {
        const nav = this._lastNav;
        if (!nav) return;
        if (nav.folder) {
          this.selected = nav.folder;
          const parts = nav.folder.split("/");
          for (let i = 1; i <= parts.length; i++) {
            this.expandedFolders[parts.slice(0, i).join("/")] = true;
          }
        } else {
          this.selected = "__all__";
          this.expandedFolders["__all__"] = true;
        }
        try { this.renderTree(); } catch (e) {}

        const self = this;
        const scrollToNote = (tries) => {
          const p = self.panel;
          if (!p || !p.tree) return;
          const row = p.tree.querySelector('[data-fa-note-id="' + String(nav.id) + '"]');
          if (row) {
            try {
              const tr = p.tree;
              const rr = row.getBoundingClientRect();
              const trr = tr.getBoundingClientRect();
              tr.scrollTop = tr.scrollTop + (rr.top - trr.top) - Math.max(0, trr.height / 2 - rr.height / 2);
            } catch (e) {}
            return;
          }
          if (tries < 8) setTimeout(() => scrollToNote(tries + 1), 250);
        };
        setTimeout(() => scrollToNote(0), 120);
      }

      // 列表里翻不到那条笔记时的最后手段 —— 走 Blinko 原生「详情路由」。
      // 关键（读宿主源码确认）：/detail/* 不是分享页（分享页是 /share/:id），
      // 它的实现是 noteDetail.call({id: 取 ?id=}) 从服务器按 id 拉这条笔记，
      // 再渲染成一张完整的原生卡片（就是带 onDoubleClick=Lg() 的那个组件）。
      // 所以不管笔记在列表第几页、有没有被分页加载过，都能直接打开 —— 最早那条也能开。
      _notifyOpenFail(p) {
        // 只有真的按正文筛过列表才提示「已按正文筛出来」；detail 直开失败是另一种情况
        const filtered = !!(p && p.filtered);
        if (p && p.id !== undefined && p.id !== null && !p.detailTried && !p.detailFailed) {
          if (this._openViaDetail(p)) return;
        }
        this._hideOpening();
        const key = filtered ? "fa_openFailFiltered" : "fa_openFailPlain";
        try { window.Blinko.toast.error(this.t(key)); } catch (e) {}
        // 没打开成功就不该把人丢在原生列表里：稍等 toast 显示后回到文件夹
        setTimeout(() => { try { this._returnToFolder(); } catch (e) {} }, 700);
      }

      // SPA 跳到 /detail/<id>?id=<id>，等宿主把那条笔记渲染成卡片后双击它。
      // detail 页只有这一条笔记，卡片就是目标，绝不会打错。
      _openViaDetail(p) {
        p.detailTried = true;
        this._pendingOpen = p;
        p.detailDone = false;
        try {
          const id = encodeURIComponent(String(p.id));
          const url = "/detail/" + id + "?id=" + id;
          window.history.pushState({ folderArchiveDetail: true }, "", url);
          window.dispatchEvent(new PopStateEvent("popstate"));
        } catch (e) { console.error("[fa] detail route", e); return false; }

        const self = this;
        const deadline = Date.now() + 9000;
        this._showOpening();
        if (this._detailTicker) clearInterval(this._detailTicker);
        this._detailTicker = setInterval(() => {
          if (p.detailDone || !p.detailTried) { self._stopDetailTicker(); return; }
          const card = self._detailTargetCard(p);
          if (card) {
            p.detailDone = true;
            self._stopDetailTicker();
            // detail 页这张卡就是目标笔记：双击它触发宿主 curSelectedNote + Lg()。
            // 走和列表一样的两确认 + 等待逻辑。
            self._fireCardDblclick(card, p);
            return;
          }
          if (Date.now() < deadline) return;
          // detail 路由也没渲染出卡片（宿主结构变了）→ 退回列表法再试一轮
          self._hideOpening();
          self._fallbackToList(p);
        }, 220);
        return true;
      }

      _stopDetailTicker() {
        if (this._detailTicker) { clearInterval(this._detailTicker); this._detailTicker = null; }
      }

      // 在 detail 页找到那条笔记的卡片：优先按 React fiber 里的 id 精确匹配；
      // detail 页通常只渲染一张卡，读不到 id 时若只剩一张也认作目标。
      _detailTargetCard(p) {
        const cards = this._nativeCards();
        const target = String(p.id);
        for (let i = 0; i < cards.length; i++) {
          const id = this._cardNoteId(cards[i]);
          if (id !== null && id === target) return cards[i];
        }
        if (cards.length === 1) return cards[0];
        // 兜底：detail 页卡片结构可能不带 group/card，按正文在 main 里找
        return this._findByTextLoose(p.sig);
      }

      _stopOpenTicker() {
        this._pendingOpen = null;
        if (this._openTicker) { clearInterval(this._openTicker); this._openTicker = null; }
      }

      // ===================== 笔记菜单（右键 / 长按 / ⋯） =====================

      // 菜单挂在 body 上：避开插件页的 overflow 裁剪，也不会被笔记列表挤变形
      openNoteMenu(note, ev, anchorEl) {
        if (!note || note.id === undefined || note.id === null) return;
        const self = this;
        this.closeNoteMenu();

        const menu = el("div", {
          position: "fixed", left: "0px", top: "0px", zIndex: "2147483000",
          minWidth: "188px", padding: "5px", boxSizing: "border-box",
          borderRadius: "10px", background: this.opaqueBg(),
          border: "1px solid rgba(128,128,128,.28)",
          boxShadow: "0 12px 32px rgba(0,0,0,.28)",
          fontSize: "13px", lineHeight: "1.35",
          display: "flex", flexDirection: "column", gap: "1px",
        });
        menu.setAttribute("data-fa-menu", "1");

        const item = (label, icon, onClick, danger) => {
          const row = el("button", {
            display: "flex", alignItems: "center", gap: "9px", width: "100%",
            padding: "7px 9px", boxSizing: "border-box", border: "0",
            borderRadius: "7px", background: "transparent", cursor: "pointer",
            color: danger ? "#ef4444" : "inherit", font: "inherit",
            textAlign: "left", minWidth: "0",
          }, { type: "button" });
          row.appendChild(menuIcon(icon));
          row.appendChild(el("span", {
            flex: "1", minWidth: "0", overflow: "hidden",
            textOverflow: "ellipsis", whiteSpace: "nowrap",
          }, { text: label }));
          row.addEventListener("mouseenter", () => { row.style.background = "rgba(128,128,128,.16)"; });
          row.addEventListener("mouseleave", () => { row.style.background = "transparent"; });
          row.addEventListener("click", (e) => {
            e.stopPropagation();
            self.closeNoteMenu();
            onClick();
          });
          menu.appendChild(row);
          return row;
        };
        const sep = () => menu.appendChild(el("div", {
          height: "1px", margin: "4px 6px", background: "rgba(128,128,128,.24)",
        }));

        item(this.t("fa_menuEdit"), "edit", () => this.openNative(note));
        item(this.t("fa_menuSelect"), "select", () => {
          this.selectMode = true;
          this.selectedIds[note.id] = true;
          this.renderTree();
        });
        sep();
        item(note.isTop ? this.t("fa_menuUnpin") : this.t("fa_menuPin"),
          note.isTop ? "unpin" : "pin",
          () => this.patchNote(note, { isTop: !note.isTop }));
        item(this.t("fa_menuArchive"), "archive",
          () => this.patchNote(note, { isArchived: true }));
        sep();
        // 转换类型：只列「不是当前类型」的选项，点一下直接生效
        const kinds = [
          { type: 0, label: this.t("fa_typeFlash") },
          { type: 1, label: this.t("fa_typeNote") },
          { type: 2, label: this.t("fa_typeTodo") },
        ];
        kinds.forEach((k) => {
          if (Number(note.type) === k.type) return;
          item(this.t("fa_menuConvertTo") + " " + k.label, "convert",
            () => this.patchNote(note, { type: k.type }));
        });
        item(this.t("fa_moveHere"), "folder", () => this.openMoveDialog(note));
        if (this.folderOf(note)) {
          item(this.t("fa_menuRemoveFolder"), "unfile", () => this.moveTo(note, ""));
        }
        sep();
        item(this.t("fa_menuTrash"), "trash", () => this.trashNote(note), true);

        document.body.appendChild(menu);

        // 定位：优先鼠标位置，其次按钮下方；最后夹进视口
        const rect = anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : null;
        let x = (ev && ev.clientX) || (rect ? rect.left : 40);
        let y = (ev && ev.clientY) || (rect ? rect.bottom + 6 : 40);
        const w = menu.offsetWidth, h = menu.offsetHeight;
        x = Math.max(6, Math.min(x, window.innerWidth - w - 6));
        y = Math.max(6, Math.min(y, window.innerHeight - h - 6));
        menu.style.left = x + "px";
        menu.style.top = y + "px";

        const onDown = (e) => { if (!menu.contains(e.target)) self.closeNoteMenu(); };
        const onKey = (e) => { if (e.key === "Escape") self.closeNoteMenu(); };
        const onMove = () => self.closeNoteMenu();
        document.addEventListener("mousedown", onDown, true);
        document.addEventListener("keydown", onKey, true);
        window.addEventListener("scroll", onMove, true);
        window.addEventListener("resize", onMove, true);
        this._menu = {
          el: menu,
          cleanup: () => {
            document.removeEventListener("mousedown", onDown, true);
            document.removeEventListener("keydown", onKey, true);
            window.removeEventListener("scroll", onMove, true);
            window.removeEventListener("resize", onMove, true);
          },
        };
      }

      closeNoteMenu() {
        const m = this._menu;
        if (!m) return;
        this._menu = null;
        try { m.cleanup(); } catch (e) {}
        if (m.el && m.el.parentNode) m.el.parentNode.removeChild(m.el);
      }

      // 局部更新一条笔记：走 Blinko 自己的 upsertNote，和原生「置顶/归档」完全同一条路
      async patchNote(note, patch) {
        try {
          const store = window.Blinko && window.Blinko.store && window.Blinko.store.blinkoStore;
          if (store && store.upsertNote && typeof store.upsertNote.call === "function") {
            await store.upsertNote.call(Object.assign({ id: note.id }, patch));
          } else {
            await window.Blinko.api.notes.upsert.mutate(Object.assign({ id: note.id }, patch));
          }
          try { window.Blinko.globalRefresh(); } catch (e) {}
          if (this.panel) await this.refreshPanel();
          if (this.panel && this.editingNote && String(this.editingNote.id) === String(note.id)) {
            Object.assign(this.editingNote, patch);
          }
        } catch (e) {
          console.error("[fa] patch note", e);
          try { window.Blinko.toast.error(String(e && e.message ? e.message : e)); } catch (x) {}
        }
      }

      async trashNote(note) {
        try {
          await window.Blinko.api.notes.trashMany.mutate({ ids: [note.id] });
          try { window.Blinko.toast.success(this.t("fa_trashed")); } catch (e) {}
          try { window.Blinko.globalRefresh(); } catch (e) {}
          if (this.panel) await this.refreshPanel();
        } catch (e) {
          console.error("[fa] trash note", e);
          try { window.Blinko.toast.error(String(e && e.message ? e.message : e)); } catch (x) {}
        }
      }

      // 有待保存的改动就立刻存
      flushAutoSave() {
        try { if (this._clearAutoTimer) this._clearAutoTimer(); } catch (e) {}
        if (this.editingNote && this._dirty) this.savePreview(true);
      }

      hidePreview() {
        const p = this.panel;
        if (!p) return;
        this.flushAutoSave();
        if (this._nativeFrameTimer) { clearInterval(this._nativeFrameTimer); this._nativeFrameTimer = null; }
        if (this._frameTidyTimer) { clearInterval(this._frameTidyTimer); this._frameTidyTimer = null; }
        if (p.nativeHost) p.nativeHost.style.display = "none";
        p.preview.classList.remove("fa-preview-open");
      }

      closeEditorOverlay(refresh) {
        const wrap = this._editorOverlay || document.getElementById("fa-editor-overlay");
        if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
        this._editorOverlay = null;
        if (refresh) { try { this.refreshPanel(); } catch (e) {} }
      }

      // 在当前选中的文件夹下新建笔记（闪念=0 / 笔记=1 / 待办=2）
      async createNote(type) {
        const self = this;
        try {
          // 归属文件夹：真实文件夹用其路径；"全部"和"未归档"归到未归档
          const folder = (this.selected && this.selected !== "__all__" && this.selected !== "__unfiled__")
            ? this.selected : null;
          const payload = {
            content: "",
            type: type,
            metadata: folder ? { folder: folder } : {},
          };
          const created = await window.Blinko.api.notes.upsert.mutate(payload);
          try { window.Blinko.toast.success(this.t("fa_createdNote")); } catch (e) {}
          try { window.Blinko.globalRefresh(); } catch (e) {}
          await this.refreshPanel();
          if (created && created.id) {
            // 列表里可能还没同步到这条（刚 upsert，查询有延迟），所以用 upsert 返回值兜底，
            // 并把新建时确定的类型和归属文件夹补上，保证编辑器分到正确的 tab、返回时回到当前目录。
            const fresh = this.notes.find((n) => String(n.id) === String(created.id));
            const base = fresh || created;
            const target = Object.assign({}, base, {
              id: created.id,
              type: type,
              metadata: Object.assign({}, base.metadata || {}, folder ? { folder: folder } : {}),
            });
            // 新建后直接打开原生编辑器（闪念 / 笔记 / 待办一致），不再停在只读预览浮层
            this.openNative(target);
          }
        } catch (e) {
          console.error("[fa] create note", e);
          try { window.Blinko.toast.error(this.t("fa_createNoteFailed") + "：" + (e && e.message ? e.message : e)); } catch (x) {}
        }
      }

      // 在编辑框光标处插入 Markdown 语法；有选中文本则包裹，无选中则插入占位提示
      applyFormat(before, after, placeholder) {
        const p = this.panel;
        if (!p || !p.editor) return;
        const ta = p.editor;
        const start = ta.selectionStart === undefined ? ta.value.length : ta.selectionStart;
        const end = ta.selectionEnd === undefined ? start : ta.selectionEnd;
        const selected = ta.value.slice(start, end);
        const body = selected || (placeholder || "");
        const beforeText = before || "";
        const afterText = after || "";
        ta.value = ta.value.slice(0, start) + beforeText + body + afterText + ta.value.slice(end);
        // 光标落在 body 上，方便直接接着输入
        const caret = start + beforeText.length + body.length;
        try { ta.focus(); ta.setSelectionRange(caret, caret); } catch (e) {}
      }

      async savePreview(silent) {
        const p = this.panel;
        if (!p || !this.editingNote || !p.editor) return;
        const note = this.editingNote;
        const content = p.editor.value;
        const old = String(note.content == null ? "" : note.content);
        if (content === old) {
          this._dirty = false;
          if (p.saveState) { p.saveState.textContent = this.t("fa_autosaveOn"); p.saveState.style.opacity = ".65"; }
          if (!silent) { try { window.Blinko.toast.success(this.t("fa_saved")); } catch (e) {} }
          return;
        }
        if (p.saveState) { p.saveState.textContent = this.t("fa_saving"); p.saveState.style.opacity = ".9"; }
        try {
          await window.Blinko.api.notes.upsert.mutate({
            id: note.id, content: content, metadata: note.metadata || {},
          });
          note.content = content;
          // 保存期间用户可能已经切到别的笔记，界面状态不要回写错对象
          if (this.editingNote !== note) { try { window.Blinko.globalRefresh(); } catch (e) {} return; }
          this._dirty = false;
          p.previewTitle.textContent = noteTitle(content) || this.t("fa_content");
          if (p.saveState) {
            p.saveState.textContent = this.t("fa_savedAt", {
              t: new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }),
            });
            p.saveState.style.opacity = ".8";
          }
          if (!silent) { try { window.Blinko.toast.success(this.t("fa_saved")); } catch (e) {} }
          try { window.Blinko.globalRefresh(); } catch (e) {}
          this.renderTree();
        } catch (e) {
          console.error("[fa] save preview", e);
          if (p.saveState) { p.saveState.textContent = this.t("fa_saveNoteFailed"); p.saveState.style.opacity = "1"; }
          try { window.Blinko.toast.error(this.t("fa_saveNoteFailed") + "：" + (e && e.message ? e.message : e)); } catch (x) {}
        }
      }

      // ===================== 进度浮层 =====================

      progressOverlay(titleText, total) {
        const overlay = el("div", {
          position: "fixed", inset: "0", zIndex: "99999", background: "rgba(0,0,0,.45)",
          display: "flex", alignItems: "center", justifyContent: "center", padding: "16px",
        });
        overlay.id = "folder-archive-batch-progress";
        const card = el("div", {
          width: "min(420px,94vw)", padding: "18px", borderRadius: "12px",
          background: "var(--heroui-background,var(--background,#fff))",
          color: "var(--heroui-foreground,var(--foreground,inherit))",
          border: S.border, boxShadow: "0 12px 40px rgba(0,0,0,.3)",
        });
        const title = el("div", { fontSize: "14px", fontWeight: "600", marginBottom: "12px" }, { text: titleText });
        const counter = el("div", Object.assign({}, S.muted, { fontSize: "12px", marginBottom: "8px" }),
          { text: "0 / " + total });
        const track = el("div", { height: "8px", borderRadius: "4px", background: "rgba(128,128,128,.25)", overflow: "hidden" });
        const fill = el("div", { height: "100%", width: "0%", background: "#3b82f6", transition: "width .15s ease" });
        track.appendChild(fill);
        card.appendChild(title); card.appendChild(counter); card.appendChild(track);
        overlay.appendChild(card);
        document.body.appendChild(overlay);
        return {
          set: (done, all) => {
            fill.style.width = Math.round((done / (all || 1)) * 100) + "%";
            counter.textContent = done + " / " + all;
          },
          close: () => { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); },
        };
      }

      // ===================== 移动 / 批量移动 =====================

      folderOptions(box, chosenRef) {
        const self = this;
        const options = el("div", {
          maxHeight: "240px", overflowY: "auto", border: S.border, borderRadius: "8px", padding: "4px",
        });
        const optionEls = [];
        const addOption = (path, label, depth) => {
          const b = el("button", {
            display: "block", width: "100%", textAlign: "left",
            padding: "6px 10px 6px " + (10 + (depth || 0) * 16) + "px",
            border: "0", borderRadius: "6px",
            background: path === chosenRef.value ? S.selected : "transparent",
            color: "inherit", cursor: "pointer", fontSize: "13px",
          }, { type: "button", text: label });
          b.addEventListener("click", () => {
            chosenRef.value = path;
            optionEls.forEach((x) => { x.style.background = "transparent"; });
            b.style.background = S.selected;
          });
          optionEls.push(b);
          options.appendChild(b);
        };
        addOption("", this.t("fa_unfiled") + "（不在任何文件夹）", 0);
        // 按层级缩进显示，子文件夹一眼可辨，移动目标不会选错
        const walk = (nodes, depth) => {
          nodes.forEach((n) => {
            addOption(n.path, n.name, depth);
            if (n.children && n.children.length) walk(n.children, depth + 1);
          });
        };
        walk(buildTree(this.folders).children, 0);
        box.appendChild(options);
      }

      newFolderRow(onCreated) {
        const self = this;
        const box = el("div", {
          display: "flex", flexDirection: "column", gap: "6px",
          border: S.border, borderRadius: "8px", padding: "8px",
        });
        box.appendChild(el("div", Object.assign({}, S.muted, { fontSize: "11px" }),
          { text: this.t("fa_newSub") }));
        const row = el("div", { display: "flex", gap: "6px" });
        // 「新建位置」下拉：选父文件夹后只输子文件夹名，父路径自动拼接
        const sel = el("select", {
          flex: "0 0 auto", maxWidth: "48%", padding: "6px 8px",
          border: "1px solid rgba(128,128,128,.32)", borderRadius: "6px",
          background: "transparent", color: "inherit", fontSize: "12px", outline: "none",
        });
        sel.appendChild(el("option", null, { value: "", text: this.t("fa_unfiled") + "（根目录）" }));
        this.folders.slice().sort((a, b) => a.localeCompare(b, "zh-CN")).forEach((p) => {
          sel.appendChild(el("option", null, { value: p, text: p }));
        });
        row.appendChild(sel);
        const input = el("input", Object.assign({}, S.input, { flex: "1", width: "0" }),
          { type: "text", placeholder: this.t("fa_subName") });
        row.appendChild(input);
        row.appendChild(el("button", S.btn, {
          type: "button", text: this.t("fa_createTarget"),
          onclick: async () => {
            const name = normalizePath(input.value);
            if (!name) return;
            const parent = sel.value;
            const path = parent ? parent + "/" + name : name;
            addFolderPath(self.folders, path);
            await self.saveFolders();
            await onCreated(path);
          },
        }));
        box.appendChild(row);
        return box;
      }

      actionRow(onCancel, onConfirm, confirmLabel) {
        const row = el("div", { display: "flex", justifyContent: "flex-end", gap: "8px", paddingTop: "4px" });
        row.appendChild(el("button", S.btn, { type: "button", text: this.t("fa_cancel"), onclick: () => window.Blinko.closeDialog() }));
        row.appendChild(el("button", Object.assign({}, S.btn, { background: S.selected }),
          { type: "button", text: confirmLabel || this.t("fa_confirm"), onclick: onConfirm }));
        return row;
      }

      async openMoveDialog(note) {
        const self = this;
        try {
          await Promise.all([this.loadNotes(), this.loadFolders()]);
          this.syncFoldersFromNotes();
        } catch (e) {}
        const chosenRef = { value: this.folderOf(note) };
        const box = el("div", { display: "flex", flexDirection: "column", gap: "10px" });
        box.setAttribute("data-plugin", PLUGIN_NAME);
        box.appendChild(el("div", Object.assign({}, S.muted, { fontSize: "12px" }), { text: noteTitle(note.content) }));
        this.folderOptions(box, chosenRef);
        box.appendChild(this.newFolderRow(async (path) => {
          window.Blinko.closeDialog();
          await self.moveTo(note, path);
        }));
        box.appendChild(this.actionRow(null, () => self.moveTo(note, chosenRef.value)));
        window.Blinko.showDialog({ title: this.t("fa_moveTitle"), size: "sm", content: () => box });
      }

      async moveTo(note, path) {
        try {
          // metadata 是整块覆盖写：先把原有键带上，只改 folder，避免冲掉别的数据
          const meta = Object.assign({}, (note && note.metadata) || {}, { folder: path ? path : null });
          await window.Blinko.api.notes.upsert.mutate({ id: note.id, metadata: meta });
          if (path) {
            const before = this.folders.length;
            addFolderPath(this.folders, path);
            if (this.folders.length !== before) await this.saveFolders();
          }
          window.Blinko.closeDialog();
          try { window.Blinko.toast.success(this.t("fa_moved") + (path ? "：" + path : "")); } catch (e) {}
          try { window.Blinko.globalRefresh(); } catch (e) {}
          if (this.panel) await this.refreshPanel();
        } catch (e) {
          console.error("[fa] move", e);
          try { window.Blinko.toast.error(this.t("fa_moveFailed") + "：" + (e && e.message ? e.message : e)); } catch (x) {}
        }
      }

      async openBatchMoveDialog(ids) {
        const self = this;
        try {
          await Promise.all([this.loadNotes(), this.loadFolders()]);
          this.syncFoldersFromNotes();
        } catch (e) {}
        const chosenRef = { value: "" };
        const box = el("div", { display: "flex", flexDirection: "column", gap: "10px" });
        box.setAttribute("data-plugin", PLUGIN_NAME);
        box.appendChild(el("div", Object.assign({}, S.muted, { fontSize: "12px" }),
          { text: this.t("fa_batchTitle") + "：" + ids.length + " " + this.t("fa_count") }));
        this.folderOptions(box, chosenRef);
        box.appendChild(this.newFolderRow(async (path) => {
          window.Blinko.closeDialog();
          await self.batchMoveTo(ids, path);
        }));
        box.appendChild(this.actionRow(null, () => {
          window.Blinko.closeDialog();
          self.batchMoveTo(ids, chosenRef.value);
        }));
        window.Blinko.showDialog({ title: this.t("fa_batchTitle"), size: "sm", content: () => box });
      }

      async batchMoveTo(ids, path) {
        const total = ids.length;
        const prog = this.progressOverlay(this.t("fa_moving") + (path ? "：" + path : ""), total);
        let done = 0, failed = 0;
        for (let i = 0; i < total; i++) {
          const id = ids[i];
          const note = this.notes.find((n) => String(n.id) === String(id)) || { id };
          try {
            const meta = Object.assign({}, (note && note.metadata) || {}, { folder: path ? path : null });
            await window.Blinko.api.notes.upsert.mutate({ id: note.id, metadata: meta });
            done++;
          } catch (e) { failed++; console.error("[fa] batch upsert", id, e); }
          prog.set(i + 1, total); // 真实逐条推进
        }
        if (path) {
          const before = this.folders.length;
          addFolderPath(this.folders, path);
          if (this.folders.length !== before) await this.saveFolders();
        }
        await new Promise((r) => setTimeout(r, 350));
        prog.close();
        this.selectedIds = {};
        this.selectMode = false;
        try { window.Blinko.toast.success(this.t("fa_batchDone") + "：" + done + (failed ? "，失败 " + failed : "")); } catch (e) {}
        try { window.Blinko.globalRefresh(); } catch (e) {}
        if (this.panel) await this.refreshPanel();
      }

      // ===================== 删除文件夹 =====================

      confirmDeleteFolder(path) {
        const self = this;
        const prefix = path + "/";
        const affected = this.notes.filter((n) => {
          const f = this.folderOf(n);
          return f === path || f.indexOf(prefix) === 0;
        });
        const subCount = this.folders.filter((f) => f !== path && f.indexOf(prefix) === 0).length;
        const box = el("div", { display: "flex", flexDirection: "column", gap: "10px" });
        box.setAttribute("data-plugin", PLUGIN_NAME);
        box.appendChild(el("div", { fontSize: "14px", fontWeight: "600" }, { text: this.t("fa_delFolderTitle") + "：" + path }));
        box.appendChild(el("div", Object.assign({}, S.muted, { fontSize: "12px", lineHeight: "1.6" }), {
          text: this.t("fa_delFolderBody") + " " + affected.length + " " + this.t("fa_delFolderUnit") +
            (subCount ? "（含 " + subCount + " 个子文件夹）" : ""),
        }));
        const row = el("div", { display: "flex", justifyContent: "flex-end", gap: "8px", paddingTop: "4px" });
        row.appendChild(el("button", S.btn, { type: "button", text: this.t("fa_cancel"), onclick: () => window.Blinko.closeDialog() }));
        row.appendChild(el("button", Object.assign({}, S.btn, {
          background: "rgba(220,38,38,.15)", color: "#e00", borderColor: "rgba(220,38,38,.4)",
        }), {
          type: "button", text: this.t("fa_delete"),
          onclick: () => { window.Blinko.closeDialog(); self.deleteFolder(path); },
        }));
        box.appendChild(row);
        window.Blinko.showDialog({ title: this.t("fa_delFolderTitle"), size: "sm", content: () => box });
      }

      async deleteFolder(path) {
        const prefix = path + "/";
        const affected = this.notes.filter((n) => {
          const f = this.folderOf(n);
          return f === path || f.indexOf(prefix) === 0;
        });
        const prog = this.progressOverlay(this.t("fa_delFolderTitle") + "：" + path, affected.length);
        let done = 0, failed = 0;
        for (let i = 0; i < affected.length; i++) {
          const n = affected[i];
          try {
            await window.Blinko.api.notes.upsert.mutate({ id: n.id, metadata: { folder: null } });
            done++;
          } catch (e) { failed++; console.error("[fa] delete upsert", n.id, e); }
          prog.set(i + 1, affected.length);
        }
        this.folders = this.folders.filter((f) => f !== path && f.indexOf(prefix) !== 0);
        await this.saveFolders();
        if (this.selected === path || this.selected.indexOf(prefix) === 0) this.selected = "__all__";
        delete this.expandedFolders[path];
        await new Promise((r) => setTimeout(r, 300));
        prog.close();
        try { window.Blinko.toast.success(this.t("fa_deleted") + (failed ? "，失败 " + failed + " 篇" : "")); } catch (e) {}
        try { window.Blinko.globalRefresh(); } catch (e) {}
        if (this.panel) await this.refreshPanel();
      }
    });
  },
}));
