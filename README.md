# 运营分析助手 / Operations Analysis Assistant

工作用。管理多个产品的每日投放和变现数据，核对后保存，结合近期数据生成运营分析。

## 下载与使用

在 [Releases](https://github.com/Dingyu-Liu/operations-analysis-assistant/releases) 下载 Mac 通用版压缩包。解压后先阅读 [启动之前必看](docs/启动之前必看.txt)，其中包含使用配套脚本清除隔离标记的步骤。

支持多产品、粘贴识别、用户确认后固定记录、按日期删除与重新录入、填写下一天、近期变化分析、多个自定义 AI 配置、备份与导出。数据日期固定在表格左侧。分析报告下方提供 AI 工作区，可携带报告上下文连续追问、生成行动清单或汇报，并保存与导出对话。

## 环境

原生 macOS AppKit + WKWebView 应用，macOS 12+，Universal 2（Intel / Apple Silicon）。运行时只依赖系统框架，不需要 Node、Python 或 Electron。

## 构建

安装 Apple Command Line Tools 后（`xcode-select --install`），在源码目录执行：

```sh
/bin/bash build.sh
```

应用生成到 `dist/运营分析助手.app`。也可为脚本指定一个新的输出目录。默认使用 ad-hoc 签名；正式公开发行应使用开发者自己的 Developer ID 证书签名并公证。

## 代码

- `native/Main.swift`：本机桥接、原子持久化、钥匙串、URLSession、文件导入导出、原生窗口。
- `web/core.js`：指标规范、表格解析、计算与协议适配。
- `web/app.js`、`web/styles.css`：产品、日报、分析、AI 设置界面。
- `web/workspace.js`：按报告独立保存的 AI 对话、模型上下文、停止/重试和保存恢复。
- `resources/`：Info.plist 和独立应用图标。
- `tests/core.test.js`：无需依赖的核心逻辑测试，使用 `node --test tests/core.test.js`。
- `tests/ui.test.js`、`tests/workspace.test.js`、`tests/deletion.test.js`：可选 Playwright 界面测试。先运行 `mkdir -p build`、`npm install --no-save playwright`，再运行 `node tests/ui.test.js`、`node tests/workspace.test.js` 和 `node tests/deletion.test.js`。默认使用 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`；也可用 `CHROME_PATH` 指定本机浏览器。
- `scripts/清除隔离标记-脚本`：仅清除指定应用的下载隔离属性。
- `docs/启动之前必看.txt`：首次启动、API 配置、备份及指标口径教学。

构建脚本不需要测试依赖，也不需要 make_icon.py。图标已经包含在 resources 中。

数据保存在用户的 Application Support 目录，密钥使用系统钥匙串或会话内存。导出备份不包含 AI 配置和密钥。应用中没有内置 API Key、测试产品或默认日报。

界面和本机桥接的验证使用模拟 AI 服务，未连接真实付费模型。Intel 实机已启动验证；arm64 已交叉编译并检查，未在 Apple 芯片实机执行。

## 1.1.1

“每日数据”的每个日期旁新增“删除”按钮，横向滚动时仍然可见。确认产品和日期后删除对应日报，可以重新录入同一日期；取消或保存失败时保留原数据。

删除后刷新最新数据和后续分析。历史报告及 AI 对话保留原始快照，涉及已删除或重新录入数据时，界面、导出和 AI 上下文都会说明需要重新分析；备份恢复也保留这一关系，不会把历史数据重新写回每日数据。

## 1.1.0

分析报告的“AI 分析与运营建议”下方新增 AI 工作区。用户可以持续追问、整理计划和汇报，回答支持表格、列表和代码块。每份报告单独保存对话，支持切换模型、停止回答、失败重试、导出对话以及备份恢复。

请求携带本报告的数据、计算结果和最近最多12轮成功对话（按总字数保留完整轮次）。工作区不会修改已确认日报。旧版数据无需手动迁移，替换应用后可以继续使用。

## 1.0.1

修复无表头粘贴数据在连续空备注列后被 AI 截断的问题。完整的本机解析结果直接填入草稿，复杂文字才使用模型识别。草稿显示识别到的数值项数。新增包含已配置 AI 场景的回归测试。
