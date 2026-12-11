# 当前入口：Model V2

当前实现与新工作流使用 [Model Watch V2](model-watch-v2.md)。下列为旧 V1 历史说明；其中两文件白名单、live 新增禁用、null 全禁不适用于 v2-* 入口，旧 replay 命令仍保留回归。

# Model 自动运维（demo，一期）

本实现以 `docs/model-watch/design.md` 为需求依据，
`docs/model-watch/availability.md` 为官方来源与字段缺口参考。
两者是 2026-12-10 的本地文档快照。运行只操作
`user1919191/octafuse-website-demo`，Provider 留到二期。

## 执行路径

1. `.github/workflows/model-catalog.md` 经 gh-aw 编译为同名 `.lock.yml`。
   每日定时或手动启动 Codex；可读取文件、执行 Python/终端、访问配置的官方域名，
   自主抓取、补证、编写候选解析器和调试。它没有发布目录数据的写入凭据。
2. `.github/model-watch/sources.json` 提供15个厂商的价格入口和官方域名。
   Agent 用 `fetch` 工具记录原始字节、解码正文、URL、时间、SHA256、文档块和失败原因。
   这些是研究入口，不扩大 `catalog/sources.json` 或原有 policy 的写入授权。
3. `parse.py` 提供当前 DeepSeek HTML 表格的可复现解析基线；Codex 可以在 scratch
   写其他候选解析器。输出的 `candidate.json` 是事实建议，不是待执行代码或补丁。
4. `verify.py` 用 Python 标准库过滤未知字段、活动价格、伪造引用、币种不匹配和
   无价格证据的规格候选。合法的旧 null 不要求补值；只有 USD 或 CNY 之一有证据即可。
5. 原有 Node `plan` / `render` 对新抓取的获准来源独立检查表头、型号、数值、单位、
   policy和基线，再生成完整候选文件、文本diff、事实与比较结果；没有改原校验器。
6. Agent 完成后，独立 `Model Catalog Publish` 工作流在默认分支的可信代码上运行。
   它只从该次成功运行的 artifact 取候选JSON，不执行其中的脚本，也不使用其补丁。
   它重新抓取原有获准来源、执行 Python 与 Node 检查，只有存在合格 Model 修改时
   才调用原有发布器创建 demo draft PR。零修改只保留报告，不生成调试报告 PR。
7. PR 由现有 Site CI 完成测试、构建与目录API核对，人工决定合并。

新发布路径使用 `[model-catalog]` PR前缀和独立分支名，避免旧DeepSeek调试PR阻挡新数据提案。
复用原发布器时显式指定 `--model-only true`，只接受 live Model 数值操作；原replay入口行为不变。
已有同前缀未关闭PR时保留它、不覆盖人工审查内容，回执会注明 existing_pr。

## 不变的边界

- 不改 catalog JSON 结构、现有值、policy、observations schema、原有校验函数或源配置。
- 当前只允许两个 Model 文件；live新增禁用；null→数字、档位变化、分时/audio/image
  分支、部分换算占位记录的写入仍受原有规则限制。可以研究和发现，不能自动开放。
- 不自动删除/改名，不编辑 Provider，不转换币种，不根据促销反推原价。
- 只取原价和常规分时价，促销/限时免费过滤。混排表没有可独立验证的原价引用时，
  Python保守阻断，Agent需补取原价证据；不能靠自称 `price_kind=list` 绕过。
- 只选择既有字段，不合并源对象；保留其他币种、null/缺键、CRLF、键序与行内格式。
- 现有字段不能表达时只报告，绝不新增节假日、TTL或来源字段到catalog。
- 阻断、预算耗尽或来源失败不是“全量无变化”；报告须标出逐vendor/model/field范围。

## 启用与验证

先将本地修改经过审查合入 **demo 默认分支**，再启动 `Model Catalog Agent`。
本次实现没有推送、运行远端工作流、修改Secrets或发布网站。

在 demo Actions Secrets 配置 `CODEX_API_KEY` 或 `OPENAI_API_KEY` 之一。
原有 `DEEPSEEK_API_KEY` 不适用于 Codex 原生引擎；桌面订阅登录不会自动提供此凭据。
可在 Markdown 的 `engine` 中明确配置获支持的模型；默认使用固定版本Codex引擎的
默认模型，不自动沿用桌面模型。工具缺失或认证失败按失败交付，不回退DeepSeek。

发布沿用 `CATALOG_APP_ID` / `CATALOG_APP_PRIVATE_KEY` 的 demo-only App（可选）。
App token 可触发 PR CI；无 App 时回退 GITHUB_TOKEN，生成 PR 的自动CI触发可能受限，
需通过现有 CI 手动入口核验后再合并。发布权限仅 Contents/Pull requests 于demo。

本次使用经 checksums 校验的 gh-aw **v1.4.8**，框架actions固定为
`8320375318b28229673a6b518c5208d774f7f30c`，Codex默认pin为0.172.0，容器按编译结果固定digest。
重新编译命令（需要已安装 gh-aw 的 GitHub CLI，或对应独立二进制）：

```sh
gh aw compile model-catalog --action-mode release --action-tag 8320375318b28229673a6b518c5208d774f7f30c
```

编译器首次提示的 CODEX_API_KEY / OPENAI_API_KEY 是此选型需要的认证引用；本实现已检查
生成路径，推理密钥只提供给框架的凭据隔离代理，不写进源码/候选或传给页面抓取器。
编译器添加的框架actions与容器为生成的固定引用，没有引入外部生产仓库写入动作。
编译仍提示无法从公开元数据核验Codex发布年龄；本地编译成功不证明远端引擎已执行。
旧版actionlint可能不认识编译器生成的新Actions字段，不手工修改生成文件规避检查。

## 本地调试

需要 Node（`.nvmrc`）、Python3.12和现有 npm 依赖。Windows Python 不在PATH时，
将 `MODEL_WATCH_PYTHON` 设置为Python可执行文件的绝对路径。

```sh
node scripts/model-watch/cli.mjs inspect
node scripts/model-watch/cli.mjs collect
node scripts/model-watch/cli.mjs parse
node scripts/model-watch/cli.mjs prepare
node scripts/model-watch/cli.mjs check-baseline
npm run catalog-watch:test
npm run catalog-watch:validate
```

`collect` / `prepare` 会访问官方获准来源，`prepare` 重新取证，不信任旧正文。
其他厂商研究例子：

```sh
node scripts/model-watch/cli.mjs fetch --vendor tencent --url https://cloud.tencent.com/document/product/1823/130055
```

默认 scratch 为 `.catalog-watch/model-agent/`（已被gitignore）：

| 路径 | 内容 |
| --- | --- |
| `task.json` | 模型全量盘点、现有规则/来源、基线hash与不可突破边界 |
| `debug/01-evidence/` | 官方研究原始响应、解码正文、URL/时间/hash、文档块或失败原因 |
| `approved/debug/01-evidence/` | 独立原有采集器实际抓取的获准写入证据 |
| `candidate.json` | Agent/解析器提出的事实、发现及待证说明 |
| `approved/filter-report.json` | Python接受/拒绝/过滤的原因、report-only新型号 |
| `approved/debug/03-parse/` | 原始观察、归一化事实、比较与阻断 |
| `approved/debug/04-diff/` | 原有编辑器生成的before/after与catalog.patch |
| `debug/04-diff/complete-files/` | 可覆盖的完整Model文件，无修改时字节相同 |
| `result.json` / `report.md` | changes_ready / blocked / no_change与实际范围 |
| `approved/publish-result.json` | 真正发布时的draft PR链接/commit回执 |

Agent运行下载 `model-agent-proposals`，独立复验运行下载 `model-independent-validation`，
有数据PR时还会保存 `model-publish-receipt`。另有 gh-aw 自带工具调用/引擎日志。
这些日志记录可观察动作和工具结果，不要求也不保存隐藏思维链。

原有 `Demo Catalog Watch` 暂保留为旧DeepSeek/replay回归入口，没有将它伪装为Codex。
它不会被新的工作流调用；新流程不调用Provider新增的replay发布路径。
