# OctaFuse demo：Model Catalog Agent

新增的一期 Model 运维实现为 **gh-aw＋Codex**：见
[Model 运维说明](docs/model-watch.md) 与 `.github/workflows/model-catalog.md`。
该实现自主取证、Python过滤、原有规则独立验收，真实新增和未获准分支仍只报告。
下面保留旧 DeepSeek/replay 流程的使用说明，作为回归入口；它不是新的Codex工作流。

独立测试仓库：`user1919191/octafuse-website-demo`。抓取、LLM、提案、CI 和 PR 仅操作本 demo，不操作正式 website、Gateway 或生产托管项目。

## 架构

```text
collect：官方 URL → 原始 HTML → 文档块/完整表格 → 证据包
  ↓
extract：Markdown 指令 + 证据 → DeepSeek API → observations.json
  ↓
validate：证据检查 → 单位归一化 → catalog 对比 → 提案 → 最小编辑 → build/API 检查
  ↓
publish：独立重建补丁 → 仅在 demo 创建 draft PR
```

Agent 指令在 `.github/agents/catalog-extractor.md`，普通 Actions 调用受信 Node 包装器，Markdown 是实际读取的 system prompt。默认 DeepSeek 官方模型 `deepseek-flash`；Claude/gh-aw 编译产物已移除。模型没有 shell、GitHub 工具或自由网络工具。

## 在 GitHub 真实运行

在本 demo Actions Secrets 配置 `DEEPSEEK_API_KEY`，打开 Actions → **Demo Catalog Watch** → Run workflow。

| 输入 | 用途 |
| --- | --- |
| mode=live | 抓批准的真实官方来源，当前为 DeepSeek 定价页 |
| use_agent=true | 使用真实 DeepSeek 提取；live 不允许固定 fixture |
| model=deepseek-flash | 实际官方模型 ID |
| debug=true | 保存每个阶段并在 PR 附调试报告 |
| create_pr=true | 独立校验后在本 demo 创建 draft PR |

debug=true 而没有合格数据变更时，生成**仅调试报告**的 PR，文件为 `debug/catalog-watch/latest.md`，明确写出零项目录修改、unchanged/blocked 与原因。有合格数据变更时，同时包含允许的 catalog 文件。所有 PR 都是 draft，不自动合并或外部部署。

默认使用本仓库 `GITHUB_TOKEN`，需要仓库/组织允许 Actions 创建 PR。机器人 PR 的 CI 可能等待人工批准。也支持仅安装在 demo 的 App：`CATALOG_APP_ID` / `CATALOG_APP_PRIVATE_KEY`，Contents 和 Pull requests 读写。

## Debug：逐阶段看什么

在对应 run 下载以下 artifact：

| artifact | 文件 | 内容 |
| --- | --- | --- |
| catalog-evidence | `debug/01-evidence/deepseek-pricing/response.html` | URL 实际返回的原始 HTML |
| catalog-evidence | 同目录 `metadata.json`、`blocks.json`；`debug/01-evidence/evidence.md` | 来源、时间、hash、文档块与完整表格 |
| catalog-observations | `debug/02-agent/system-prompt.md`、`user-input.json`、`request.json` | DeepSeek 实际读取的指令、证据、schema 和请求参数 |
| catalog-observations | `response-content.json`、`response-meta.json` | 实际 JSON 返回、模型、finish reason、tokens、耗时 |
| catalog-validation | `debug/03-parse/observations.json`、`facts.json` | 原始提取与归一化事实 |
| catalog-validation | `comparison.json`、`issues.json` | catalog 原值、官方值、unchanged/changed/blocked 和原因 |
| catalog-validation | `debug/04-diff/catalog.patch`、`before/`、`after/` | 拟发布的真实 diff 与前后文件 |
| catalog-validation | `debug/05-validation/*.log` | 测试、build、站点及 API 内容检查 |
| catalog-validation | `report.md`、`proposal.json`、`validated-manifest.json` | 报告、获准操作、基线与 hash |
| catalog-publish-result | `publish-result.json` | 实际 PR URL 和 head SHA |

失败步骤也会尽量上传已有调试产物。请求 artifact 不含 Authorization、key、cookie 或隐藏 reasoning，错误仅保留安全 status/code。原始 HTML 只保存不执行。保留期 7 天。

## 当前维护规则

- 已有数值字段按精确模型 ID 或已审核 alias 定位；币种、region、plan、mode 分离，不做汇率换算。
- 来源配置声明 K=1000 / M=1000000 后才能换算；金额运算由十进制脚本完成。
- 保留整个表格以理解模型列与价格行。当前官方 `deepseek-flash` 显式映射到 demo 的 `deepseek-v4.1-flash`，其他名称不模糊匹配。
- 现有值相同记 unchanged；schedule、档位或计费结构不完整的变更记 blocked，不静默丢弃。
- live 新 Model/Provider 与退休候选保留在 unverified；真实结构新增适配仍待扩展，回放已覆盖新增路径。
- 固定主键不改名，不自动删除；最小编辑保留格式，不操作余额/路由/密钥。

## 本地运行

需要 `.nvmrc` 对应 Node 和 Git，origin 必须是本 demo。

```bash
npm ci --cache .catalog-watch/npm-cache
npm run catalog-watch:test
npm run catalog-watch:validate
npm run catalog-watch:replay
npm run catalog-watch:demo
```

replay 只生成 `.catalog-watch/run/` 中的提案。demo 暂时应用三个明确的合成操作，执行真实网站构建/API 检查，结束后恢复 catalog 字节。`dist/` 是最近的测试构建，重新 `npm run build` 可恢复普通构建。

本地真实提取：

```bash
node scripts/catalog-watch/cli.mjs collect --mode live --debug-report true
# 安全地注入 DEEPSEEK_API_KEY 环境变量之后：
npm run catalog-watch:extract
node scripts/catalog-watch/cli.mjs prepare
```

key 不放入代码、命令历史或仓库。CI Secret 只在 extraction 步骤注入。单次最多 12000 输出 tokens、240 秒超时、输入长度有限；不自动重试付费推理。

## 发布范围

CI 只构建并保存 demo 静态产物，不调用 Cloudflare 或正式站点部署接口。外部托管需另建独立 demo 项目、只关联本仓库、设置实际 `DEMO_SITE_URL`，输出 `dist/`。不得绑定正式域名或 Pages 项目。

目录 PR、CI 成功、合并和外部发布是不同状态。报告不会将其混写成已上线。
