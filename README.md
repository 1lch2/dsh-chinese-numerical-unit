# 中文数字单位（dsh-chinese-numerical-unit）

一个 DeepSeek Harness 插件：把 dsh Web UI 里 **Token 用量** 的数字显示为中国万分位单位（万 / 亿 / 兆），默认保留一位小数，可在设置里改为 0–3 位。

```
123,456,789 tok   ->   1.2亿 tok
```

其他数字（轮次、步数、百分比、耗时、工具输出里的数字）保持 dsh 原样。

## 显示规则

- 单位按数值大小选择：`兆`（10¹²）、`亿`（10⁸）、`万`（10⁴）。
- 换算到所选单位后四舍五入到设定的小数位（默认 1 位），并且**始终显示这些位**：1 位时 `1200.0万`、`1.0万`，0 位时 `1200万`、`1万`。
- 小于 10000 的数字没有万位可分，保持 dsh 原样（`9,999 tok`、`517 tok`）。
- 换算结果若达到 10000，则改用更大单位：`99,999,999 tok` 显示为 `1.0亿 tok`，而不是 `10000.0万 tok`。

| 原始显示 | 插件显示 |
|---|---|
| `123,456,789 tok` | `1.2亿 tok` |
| `12,000,000 tok` | `1200.0万 tok` |
| `1,234,567 tok` | `123.5万 tok` |
| `10,000 tok` | `1.0万 tok` |
| `9,999 tok` / `517 tok` | 保持原样 |
| `12.3K tok` | `1.2万 tok` |
| `用量 25.7M tok`（该轮精确总量 25,682,000） | `用量 2568.2万 tok` |
| `2.4M tok`（会话精确总量 2,418,325） | `241.8万 tok` |
| `12.5K tok/s`（速率） | 保持原样 |

## 设置

设置 → 通用 → 显示 → **Token 用量小数位**：拖动滑块选择 0–3 位小数，右侧直接显示「保留 N 位小数」。改动立即生效，不需要保存；设置保存在浏览器本地（`localStorage`，键 `dsh-chinese-numerical-unit:fractionDigits`），刷新后仍然有效。

## 数据来源

插件对每类用量显示读取对应的数据，再做单位换算：

| 显示位置 | 数据来源 |
|---|---|
| 每条回复下方的用量入口（`用量 … tok`） | Chat 快照中该轮的精确总量 `tokenUsage.totalTokens`，与点开后的对话框同源，因此两处数字一致 |
| Token 用量对话框（本轮用量 / 会话统计） | dsh 提供的精确用量数字 |
| 输入框下方的会话用量胶囊 | 会话 `tokenUsage` 投影的精确总量，与点开后的对话框同源，因此两处数字一致 |

插件在挂载时会对页面上已渲染的用量区域处理一次，此后随 DOM 更新与 Chat 快照变化继续同步。

## 生效范围

只改写以下区域，其他一律不碰：

1. `[data-composer-stat="usage"]` 会话用量胶囊的读数（与它点开后的详情同值），以及其他 `[data-composer-stat]` 胶囊中的读数；
2. Token 用量对话框（`[data-turn-usage-details]`、`[data-session-stats-usage]`、`[data-session-stats-details]`，或标题含「Token 用量」的面板）中的数字；
3. 回复下方操作栏中的用量入口，需位于按钮内、数字使用表格数字样式，且数字前只有一小段不含数字的标签。

保持不变的内容：

- 右侧栏 Markdown / 代码预览（包括 `123,456,789 tok -> 1.2亿 tok` 这类源码行）；
- `<pre>`、`<code>` 中的文本与普通段落正文；
- 数字前有过长前缀（如 `本轮对话合计消耗 1.2M tok`）的文本；
- `tok/s` 速率、`1.2M-token` 这类连字符复合词、`1.2M tokens` 这类复数；
- 从单词或路径中间开始的数字（如 `abc1.2M`）。

## 实现方式

插件在 `conversation.composer.dock` 注册一个组件，由它持有页面级 `MutationObserver`，并且只改写上述区域内匹配到的文本节点；每次改写都会记录原值，插件卸载或禁用时恢复。用量入口的精确总量通过该槽位提供的 `useChat` 选择器从 Chat 快照读取；输入框下方用量胶囊的精确总量通过同一槽位的 `useProjection('tokenUsage')` 读取，两者都与各自对话框的数据同源。小数位设置行注册在 `settings.general.group.display.item` 槽位；滑块改动后重跑一次改写扫描，所有读数（含已改写过的文本）按新精度重新生成。

## 安装

由 dsh 的 `plugin_manager` 安装本目录：

```
install_bundle  target = <本目录的绝对路径>
```

安装后刷新一次 dsh Web 页面即可生效；禁用或卸载插件会恢复原始显示。

## 文件说明

| 文件 | 作用 |
|---|---|
| `package.json` | bundle 清单：`dsh.bundle.patch` 与 `dsh.client`（浏览器半边） |
| `cordis.patch.yml` | 插入 Loader 行 `chinese-numerical-unit` |
| `index.js` | Host 半边（空实现，全部工作在页面里） |
| `client.js` | 单位换算规则、显示区域识别与页面改写逻辑 |
| `locale/en.json`、`locale/zh.json` | 插件列表中的标题与描述 |
| `icon.svg` | 插件图标（自绘） |
| `test/format-check.cjs` | 单位换算规则的校验脚本 |
| `test/dom-check.cjs` | 显示区域识别与精确值来源的校验脚本 |
| `AGENTS.md` | 改动本仓库的约定 |
| `LICENSE` | MIT 许可 |

## 自测

```powershell
node --check client.js
node test/format-check.cjs   # 单位换算规则
node test/dom-check.cjs      # 显示区域识别、精确值来源与排除规则
```
