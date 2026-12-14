/**
 * 构建 release/ 目录（Blinko 插件的发布产物）。
 *
 * 官方约定（server/routerTrpc/plugin.ts 的 installPlugin）：
 *   安装时下载 https://github.com/<owner>/<repo>/releases/download/v<version>/release.zip
 *   把 zip 里的条目**原样解压**到 .blinko/plugins/<name>/，再加载 /plugins/<name>/index.js。
 *   （blinko-cli 打包用的是 addLocalFolder('release')，即 zip 根目录 = release/ 的内容）
 *
 * 仓库里 index.js 是唯一源码；这个脚本负责：
 *   1. 校验 plugin.json 必填字段 + 语义化版本 + 仓库名；
 *   2. 校验 index.js 是 SystemJS 插件，且内部元数据与 plugin.json 一致；
 *   3. 生成 release/（index.js 在根），本地跑 blinko-cli 打包时用得上。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const fail = (msg) => {
  console.error("[build] " + msg);
  process.exit(1);
};

// ---------- 1. plugin.json ----------
const plugin = JSON.parse(read("plugin.json"));
for (const key of ["name", "author", "url", "version", "minAppVersion"]) {
  if (!plugin[key] || typeof plugin[key] !== "string") fail(`plugin.json 缺少必填字段：${key}`);
}
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(plugin.version)) {
  fail(`plugin.json 的 version 必须是语义化版本，当前：${plugin.version}`);
}
if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(plugin.name)) {
  fail(`plugin.json 的 name 不符合 Blinko 的插件名规则（字母数字开头、只含 - _）：${plugin.name}`);
}
if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(plugin.url)) {
  fail(`plugin.json 的 url 必须是 https://github.com/<owner>/<repo>：${plugin.url}`);
}
if (!plugin.displayName?.default || !plugin.description?.default) {
  fail("plugin.json 需要 displayName.default 与 description.default");
}

const repo = plugin.url.replace(/\/$/, "");
// 安装时用仓库名当插件名（Install from GitHub 取 repoName），对不上会装到另一个目录
const repoName = repo.split("/").pop();
if (repoName !== plugin.name) {
  fail(`仓库名（${repoName}）必须与插件名（${plugin.name}）一致，否则 GitHub 安装会装到别的目录`);
}

// ---------- 2. 源码校验 ----------
const source = read("index.js");
if (!source.includes("System.register")) fail("index.js 不是 SystemJS 模块（缺少 System.register）");
if (!source.includes('_export("default"')) fail('index.js 没有导出插件类（缺少 _export("default"）');

const grabbed = (re, label) => {
  const m = source.match(re);
  if (!m) fail(`index.js 里找不到 ${label}，无法校验元数据`);
  return m[1];
};
const srcName = grabbed(/const PLUGIN_NAME\s*=\s*"([^"]+)"/, "PLUGIN_NAME");
const srcVersion = grabbed(/version:\s*"([^"]+)"/, "version");
const srcAuthor = grabbed(/author:\s*"([^"]*)"/, "author");
const srcUrl = grabbed(/url:\s*"([^"]+)"/, "url");

// 插件名是配置/数据的落脚点，改了等于用户数据搬家，这里直接拦住
if (srcName !== plugin.name) fail(`源码 PLUGIN_NAME（${srcName}）与 plugin.json 的 name（${plugin.name}）不一致`);
if (srcVersion !== plugin.version) fail(`源码 version（${srcVersion}）与 plugin.json（${plugin.version}）不一致`);
if (srcAuthor !== plugin.author) fail(`源码 author（${srcAuthor}）与 plugin.json（${plugin.author}）不一致`);
if (srcUrl.replace(/\/$/, "") !== repo) fail(`源码 url（${srcUrl}）与 plugin.json 的 url（${repo}）不一致`);

// package.json 的版本建议同步（官方生态的通行做法），不一致只警告不拦截
try {
  const pkg = JSON.parse(read("package.json"));
  if (pkg.version && pkg.version !== plugin.version) {
    console.warn(`[build] 警告：package.json 的 version（${pkg.version}）与 plugin.json（${plugin.version}）不一致`);
  }
} catch (e) {}

// ---------- 3. 产物 ----------
const releaseDir = path.join(root, "release");
fs.rmSync(releaseDir, { recursive: true, force: true });
fs.mkdirSync(releaseDir, { recursive: true });

for (const file of ["index.js", "plugin.json", "README.md", "README_zh.md"]) {
  const from = path.join(root, file);
  if (fs.existsSync(from)) fs.copyFileSync(from, path.join(releaseDir, file));
}

const size = fs.statSync(path.join(releaseDir, "index.js")).size;
console.log(`[build] ${plugin.name} v${plugin.version}`);
console.log(`[build] release/ -> ${fs.readdirSync(releaseDir).join(", ")}`);
console.log(`[build] release/index.js ${(size / 1024).toFixed(1)} KB`);
console.log("[build] OK：release.zip 里 index.js 必须在根目录");
