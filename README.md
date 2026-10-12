# 中文数字单位（dsh-chinese-numerical-unit）

一个 DeepSeek Harness 插件：把 dsh 里 **Token 用量** 的数字改成中国习惯的万分位单位（万 / 亿 / 兆），保留一位小数。

```
123,456,789 tok   ->   1.2亿 tok
```

其他任何数字显示（轮次、步数、百分比、耗时、工具输出里的数字）都不受影响。

## 效果示例

| 原始显示 | 改写后 |
|---|---|
| `123,456,789 tok` | `1.2亿 tok` |
| `12,000,000 tok` | `1200万 tok` |
| `1,234,567 tok` | `123.5万 tok` |
| `12.3K tok`（对话下方工具栏的紧凑写法） | `1.2万 tok` |
| `10,000 tok` | `1万 tok` |
| `9,999 tok` / `1,000 tok` / `517 tok` | 原样保留（不足一万，无万位可分） |
| `12.5K tok/s`（速率） | 原样保留 |

## 生效范围

只改写三类页面元素，其他一律不碰：

1. `[data-composer-stat]` 用量胶囊里的 `N tok` 文本；
2. Token 用量对话框（`[data-turn-usage-details]`、`[data-session-stats-usage]`、`[data-session-stats-details]`，或标题含「Token 用量」的面板）里的精确数字；
3. 对话下方操作栏按钮里的裸紧凑读数（如 `1.2M`），且整段文本只能是这一个读数。

**明确不改**：右侧栏的 Markdown / 代码预览属于「用户正在阅读的文档」，其中 `123,456,789 tok -> 1.2亿 tok` 这类源码行保持原样；`<pre>`、`<code>` 内的文本、普通段落正文、以及 `tok/s` 速率都不会被改写。

## 安装

由 dsh 的 `plugin_manager` 安装本目录（bundle 安装会把本目录链接进 profile 并写入 profile 的 patch）：

```
install_bundle  target = <本目录的绝对路径>
```

安装后刷新一次 dsh Web 页面即可生效；禁用或卸载插件会立即还原原始显示（改写前会记录原值，`ctx.effect` 清理时回滚）。

## 文件说明

| 文件 | 作用 |
|---|---|
| `package.json` | bundle 清单：`dsh.bundle.patch` 与 `dsh.client`（浏览器半边） |
| `cordis.patch.yml` | 插入 Loader 行 `chinese-numerical-unit` |
| `index.js` | Host 半边（空实现，全部工作在页面里） |
| `client.js` | 核心：万分位格式化规则 + 页面改写逻辑 |
| `locale/en.json`、`locale/zh.json` | 插件页显示用的标题与描述 |
| `icon.svg` | 插件图标（自绘） |
| `test/format-check.cjs` | 数字规则的独立校验脚本 |
| `test/dom-check.cjs` | 改写范围的独立校验脚本（哪些文本允许被改写） |
| `AGENTS.md` | 改动本仓库前应遵守的约定 |

## 数字规则

`chineseUnitDigits(value)`：

1. 小于 10000：返回 `null`，即保持 dsh 原本的显示（不足万位）；
2. 否则取「不超过该数值的最大单位」（兆 / 亿 / 万），换算成该单位后四舍五入到一位小数；
3. 若换算结果达到 10000，说明它其实够得上更大的单位，则升一级重新换算（`99,999,999` 显示为 `1亿`，而不是 `10000万`）；
4. 结果是整数时不带小数点（`12,000,000` 显示为 `1200万`）。

单位识别：精确写法（`123,456,789 tok`）与紧凑写法（`12.3K tok`）都会转换；`tok/s` 速率、`1.2M-token` 这类连字符复合词、以及 `1.2M tokens` 这类复数都不会被当成用量。

## 为什么用文本改写而不是纯 slot 渲染

dsh 里 token 数的格式规则是 `dsh-client-ui-chat` / `dsh-client-ui-conversation` 内部的私有函数，文案走它们自己的 locale 字典；而 Client locale 服务对同一个 `(命名空间, 语言)` 第二次 `register` 会直接抛错，插件无法覆盖。因此本插件只用一个挂在 `conversation.composer.dock` 的组件持有 `MutationObserver` 生命周期，在渲染结果上做限定范围的文本改写，并在卸载时回滚。

## 自测

```powershell
node --check client.js
node test/format-check.cjs   # 数字规则
node test/dom-check.cjs      # 改写范围（文档 / 代码 / 正文不被误改）
```
