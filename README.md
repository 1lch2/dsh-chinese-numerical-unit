# 中文数字单位（dsh-chinese-numerical-unit）

一个 DeepSeek Harness 插件：把 Web UI 里的 **Token 用量** 显示成中文万分位（万 / 亿 / 兆），默认保留一位小数。

```
123,456,789 tok   ->   1.2亿 tok
```

## 主要行为

- 按数值选择最大的单位，四舍五入到设定的小数位；默认 1 位，设置里可改 0–3 位。
- 小于 10000 的数字保持 dsh 原样（`517 tok`）。
- 每轮用量卡片和输入框下方的会话用量胶囊使用详情里的精确总量，因此与点开的弹窗一致。
- 只改写 Token 用量；轮次、耗时、百分比、普通正文、Markdown 与代码预览都不受影响。

## 设置

设置 → 通用 → 显示 → **Token 用量小数位**：滑块选择 0–3 位，改动立即生效，不需要保存。设置保存在浏览器本地，刷新后仍有效。

## 安装

用 dsh 的 `plugin_manager` 安装本目录，安装后刷新页面生效；禁用或卸载插件会恢复原始显示。

## 自测

```powershell
node --check client.js
node test/format-check.cjs
node test/dom-check.cjs
```
