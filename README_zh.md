# 文件夹 · Blinko 插件

按自定义文件夹归档、浏览 Blinko 笔记。文件夹树、批量移动、文件夹内搜索，编辑始终走 **Blinko 原生编辑器**。

- 插件名（`plugin.json` 的 `name`）：`blinko-folder-archive`
- 版本：1.0.0
- 仓库：<https://github.com/jinghua1126/blinko-folder-archive>

## 功能

- **多级文件夹树**：每层可单独展开/收起，行尾 `+` 直接建子文件夹，`×` 删除（里面的笔记会回到「未归档」，笔记本身不删）。
- **归属跟笔记走**：文件夹路径写在笔记的 `metadata.folder`，文件夹清单存在插件配置里，随 Blinko 备份/升级保留。
- **批量移动**：多选后一次移到目标文件夹，或新建文件夹并移入。
- **就地新建**：在当前文件夹里一键新建闪念 / 笔记 / 待办，建完直接打开原生编辑器。
- **搜索**：搜正文和标签，选中某个文件夹时连同它的子文件夹一起搜；命中处高亮，并显示命中上下文。
- **原生编辑**：点「编辑」/双击笔记 → 打开 Blinko 自己的编辑器；关闭（保存或 ×）后自动回到文件夹并回到原来的位置。
- **只读预览**：Markdown 与图片按原生卡片的规格显示（180×180，手机 100×100）。
- **跟随系统**：深浅色、侧栏高亮、手机单列布局都沿用 Blinko 原生样式，没有引入额外配色。

## 安装

### 方式一：从 GitHub 安装（官方入口）

1. 打开 Blinko → **设置 → 插件设置**。
2. 切到 **插件市场（All Plugins / Marketplace）** 标签页，点 **Install from GitHub**。
3. 填入仓库地址：`https://github.com/jinghua1126/blinko-folder-archive`，点安装。

Blinko 会读取该仓库 **最新 Release** 的 tag 作为版本号（`v1.0.0` → `1.0.0`），然后下载：

```
https://github.com/jinghua1126/blinko-folder-archive/releases/download/v1.0.0/release.zip
```

解压到 `.blinko/plugins/blinko-folder-archive/`，加载其中的 `index.js`。
所以仓库必须**公开**，且必须存在对应的 Release（本仓库的 GitHub Actions 会自动创建）。

### 方式二：插件市场

提交到 [blinko-plugin-marketplace](https://github.com/blinko-space/blinko-plugin-marketplace) 并通过审核后，可直接在市场列表里搜索「文件夹」安装。

### 安装后

刷新页面（插件代码按模块缓存），侧栏会出现「文件夹」入口。

## 使用

- 侧栏点「文件夹」进入整页。
- 先在底部输入框建一个文件夹（支持 `工作/项目A` 这样直接建多级）。
- 把已有笔记归进去：笔记行右侧 `⋯` 或右键 → **移到文件夹…**；也可以先勾选多篇再「批量移动到…」。
- 点笔记行看只读预览；点「编辑」或双击进入 Blinko 原生编辑器。

数据位置：文件夹路径写在每篇笔记的 `metadata.folder`，文件夹清单写在 Blinko 插件配置的 `folders` 键。卸载插件不会删除笔记，只会让它们失去文件夹归属（回到「未归档」）。

## 已知限制

- 「编辑器是否已经打开」是依据宿主 DOM 信号做的启发式判断（`z-[2001]` 弹层、HeroUI `role="dialog"`、`.vditor` 等）。宿主大改版或用户自定义 CSS 时可能判断偏差，表现为返回文件夹的时机不准。
- 笔记右键菜单是插件自绘的（复刻原生能力：编辑/多选/置顶/归档/转换/移动/回收站），**无法把其他插件注册的菜单项合并进来**——宿主没有开放菜单扩展点。
- 搜索是拿到笔记数据后在内存里过滤（启动时按 200 条/页拉全量）。笔记量特别大时首次进入会慢一些。
- 手机端没有全屏按钮，这是 Blinko 原生编辑器的响应式设计（`min-width: 768px` 才显示），不是插件缺功能。

## 开发与发布

```bash
npm run build      # 校验 plugin.json/源码元数据，生成 release/index.js
```

发布走官方链路（等价于官方模板的 `bun release:publish`）：

```bash
npx blinko-cli release plugin     # 需要本机已安装并登录 gh（GitHub CLI）
```

它会打包 `release/` 为 `release.zip`、创建 `v<version>` 的 GitHub Release、并到插件市场仓库提交上架 Issue。

本仓库另外配了 GitHub Actions（`.github/workflows/release.yml`）：推到 `main` 或推 `v*` tag 时，如果 `plugin.json` 的版本还没发过 Release，就自动建 Release 并上传 `release.zip`，不依赖本地 gh 登录。

发新版本时三处版本号必须一致，`npm run build` 会校验：

- `plugin.json` 的 `version`
- `package.json` 的 `version`（建议同步）
- `index.js` 里插件类的 `version`

## 许可

尚未指定许可证。在补充 LICENSE 之前，保留所有权利（仓库公开可读，但不代表授权再分发）。
