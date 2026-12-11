# Model 自动运维 Agent V2：完整功能与缺陷修复设计

版本：2.1 · 2026-12-11（北京时间）  
实施仓库：`user1919191/octafuse-website-demo`，本地 `E:/javaDemo/octafuse-website-demo`  
状态：待实施设计；本文不表示以下功能已经完成，也不触发代码修改、推送、运行或部署。

## 1. 本版纠正什么

一期目标是：从官方原价页发现 Model，补齐适用的官方证据，维护既有 Model，并把满足现有 catalog 合同的新 Model 写入 JSON，生成最小 diff 与 draft PR。Provider 属于二期，Model 不自动删除。

此前的说明把“方案可行”与“功能已实现”混在一起。旧设计也同时要求维护 Model 新增/更新，又冻结 demo policy、两文件白名单、纯文本单档新增限制和 null/schedule 禁写限制。这使实现即使严格执行旧设计，也只能交付受限子集。V2 直接消除这组冲突，不再把实现限制当成产品需求。

本次设计基于 2026-12-10 的真实故障验收：

- 真实 gh-aw＋Codex run：[`48556555169`](https://github.com/user1919191/octafuse-website-demo/actions/runs/48556555169)，研究和候选阶段成功。
- 3 个 Model 文件注入 9 处故障，可信独立复验只恢复 2 处；Pro 被发现但未新增，其余缺口仍存在。
- 69 个确定性测试符合旧限制，不能视为 69 个业务目标完成，更不能视为 69 次真实 Agent 成功。
- 两项本地无响应代理测试均未按声明时间终止。
- draft [PR #3](https://github.com/user1919191/octafuse-website-demo/pull/3) 最初出现 201 行增删；按现有 Git clean 规则修正后仅有 2 行 JSON 增删，最新 CI 通过。
- 该 PR 由诊断程序交付，原发布 workflow 的 verify/publish 均按默认分支门禁跳过。它不证明原自动发布链路成功。

详细证据：[既有故障报告](https://github.com/user1919191/octafuse-website-demo/actions/runs/48556555169)、[调试总览](https://github.com/user1919191/octafuse-website-demo/actions/runs/48556555169)。原始核验基线为 `02a0dc340524496ea550406642ad75e1f9a8d94b`；实施开始必须重新记录 HEAD 和本地改动，不能假定仓库一直停在该提交。

### 1.1 必须保持与必须修改的边界

| 层次 | V2 要求 |
| --- | --- |
| catalog 数据合同 | 保持现有字段定义、字段类型、币种、计费形态、kind 推导与接口结构，不扩充 Gateway 计费能力 |
| 既有 Model 对象结构 | 默认保持键集合、币种分支、档位个数、尺寸/质量键和计费分支；有证据修改既有槽位，不借维护重塑对象 |
| 新 Model | 允许按既有合法模板构造新对象并追加，复用已有字段和计费形态；这是业务功能，不是修改 schema |
| Agent 实现 policy | 必须修改：移除仅两个文件、禁止所有 live 新增、禁止所有 null 补值、禁止所有 schedule/audio/image 更新等实现限制，替换为能力与证据准入 |
| Agent 操作协议与验证程序 | 必须扩展，以校验现有 catalog 已支持的形态；不能继续只接受 `set_number` 和精确 replay 对象 |
| 数据运行的权限 | 单次研究 Agent 不能修改 policy、受保护适配器、工作流或验收器来放行自己的产物 |
| 工程实施的权限 | 按本设计另行实施、审查与发布 Agent 代码、策略和测试；此类工程修改不混入 Model 数据 PR |

“不改变 JSON 规则”约束网站数据合同，不能再解释成“永久不修正旧 Agent 的实现”。反过来，V2 也不授权数据 Agent 自行扩权。

本文作为新的实施需求基线，替代旧设计中与本节冲突的冻结性措辞。旧设计、可得性统计只作为来源与历史参考；后续须同步修订其冲突说明。未指定字段、身份或计费语义存在歧义时，登记合同问题，不取最宽松的加载器行为自动放行。

## 2. 一期的业务范围与完成定义

### 2.1 必须交付的能力

1. 以官方原价/常规分时定价为入口发现新 Model；GET 模型列表可辅助身份核对，但不能替代价格证据。
2. 自动维护已有 Model 的适用规格、模态和当前计费分支中的合法价格字段。
3. 支持已存在的 LLM、多模态、embedding、音频、图像与分时结构；按类型核验，不要求它们都具有文本四价。
4. 对有充分证据的既有 null 槽位执行修复；合法 null/缺键继续保留。缺键不是默认补键授权。
5. 满足现有模板与准入要求的新 Model 自动追加到对应 vendor/类型文件，进入 draft PR，不停留在 discovery。
6. 只写取得可信证据的 USD/CNY，至少一个币种满足适用价格组要求；不换汇，不编造第二币种。
7. 交付完整覆盖文件、最小文本 diff、结构化变更、证据和实际 PR/CI 回执；没有合格变更时交付准确报告。

### 2.2 保持不做的事项

- 不新增、修改或删除 Provider，不修改 `catalog/providers.json` 或 `catalog/vendors.json`。
- 不创建新 vendor，不自动删除、禁用、改名或填写 Model 的 retired；定价页缺席只报告。
- 不改变已有 Model 的 id/vendor，不把源站别名自动替换为本地 ID。
- 不抓取促销/限时免费作为价格事实，不从折扣反推原价；同页原始快照可被动包含活动信息。
- 不增加 catalog 的来源、TTL、时区、日期、节假日等新字段；取证元数据只留在旁路产物。
- 不修改正式 website、Gateway 或其他仓库，不自动合并或部署。

### 2.3 四个状态分别报告

每个 vendor × Model × 字段/计费组分别记录：

| 维度 | 状态示例 | 禁止混同 |
| --- | --- | --- |
| 证据 | verified、not_published、fetch_failed、parse_failed、conflict、not_visited | 抓取失败不能写成官方未提供 |
| 实现能力 | supported、adapter_missing、contract_unrepresentable | 未写适配器不能写成 JSON 不支持 |
| 操作结果 | unchanged、updated、added、blocked、review_required | 正确拦截不能计为维护成功 |
| 交付 | verified_only、draft_created、ci_passed、ci_failed、publish_failed、skipped | workflow success 不能替代 PR 成功 |

存在有证据、有表示能力的目标，却因 adapter_missing 没有完成时，报告“实现未完成”，不能整体标 no_change。真实缺证或数据合同无法表达可以是合法阻断，但必须记录取证尝试和边界。

## 3. 数据合同与操作能力

### 3.1 合同依据

实施前建立不可变的合同快照，来源包括：

- `catalog/TEMPLATES.md` 和全部 `catalog/models/*.json` 的既有形态；
- `src/lib/catalog.ts` 的加载与 kind 推导、`scripts/check-site.mjs` 的现有接口检查；
- 既有校验器中属于数据合同的规则，例如 tiers 边界、数字范围、vendor/ID 唯一性；
- 仓库已有计费单位/导入文档，无法确认消费端语义时登记缺口。

现有 TypeScript 的 `pricing` 为宽泛对象，能加载并不证明计费合法。反之，`validateNewModel()` 的“纯 text、单档、规格全非空”属于旧 demo 限制，不能作为图片、音频、embedding 的合同。将既有六类合法计费形态编制为受保护的机器可检查合同，复用所有合法特例，并补强缺失的语义验证。

基线盘点必须验证：38 个 Model 文件、208 个 Model 的历史快照仍可被新合同正确解释；数量以实施时重扫为准。发现文档/代码类型冲突时逐项裁定，不能静默改变无关字段。例如 `suggested_provider_model_name` 的文档与 TypeScript 类型存在差异，该字段不纳入 V2 自动编辑，旁路记录即可。

### 3.2 操作矩阵

| 对象/路径 | V2 操作 | 必需条件 |
| --- | --- | --- |
| 既有 context_window/max_tokens 数字 | 定点替换数字 | 同型号、同版本、真实规格概念，非示例/默认值 |
| 既有 context_window/max_tokens null | null→数字 | 该类型适用，官方明确；不能把输入上限、总上下文、最大输出相互替代 |
| 既有可空 cache/image 价格 null | null→数字 | 官方明确独立单价、单位、范围，且落入该既有字段；不从 null 推断免费 |
| 既有数字→null | 一期不自动执行 | 缺证保留；官方计费迁移也不以清空旧价代替结构迁移 |
| 既有 tiers 价格 | 同币种、同边界定点编辑 | 档位关系和作用范围验证，不能按数组序号跨币种配对 |
| 既有 audio/image 价格和最小量 | 编辑当前形态的既有槽位 | 单位、舍入/最小计费量与套餐条件对齐 |
| 既有 schedule 的 start/end/days/factor | 编辑现有条目内的既有字段 | 全部分时语义等价、条目个数保持、时区/日历依据明确 |
| 既有 modalities.input/output | 定点替换获证数组值 | 使用已存在模态枚举；不能导致未经核验的计费类型迁移 |
| 缺失的字段键/币种分支、额外尺寸键 | 默认只报告 | 保持既有对象结构；后续另定义受审查的结构维护需求，不能本轮顺手补键 |
| tiers 增删/边界变化、schedule 条目增删、计费分支迁移 | 结构不匹配报告 | 即使 schema 允许数组，也不能默认重塑已有模型的计费结构 |
| 完整新 Model | `append_model` | 已有 vendor、明确身份、已有合法类型模板、适用字段齐全，至少一个完整价格币种组 |

这里允许 null→数字，是在已有槽位允许的类型内修复数据，不增加键或定义。缺键不等于同一种操作；报告要明确“值修复可做，结构补全未开放”，防止再次承诺所有缺失均可修复。

### 3.3 合法 null、未知与错误 null

中间事实使用以下状态，不将它们全部压缩成 catalog 的 null：

| 状态 | 证据/含义 | 新增与更新处理 |
| --- | --- | --- |
| observed | 官方明确公布适用数值 | 按合同写入或更新 |
| derived_official | 官方明确的精确公式及操作数 | 保存公式、单位和范围后使用，不允许模型估算 |
| published_free | 常规定价明确免费 | 可以写 0；保留免费范围证据，活动免费不准入 |
| not_applicable | 类型本来不适用 | 按模板保留 null/缺键，例如图片不强求文本 max_tokens |
| not_separately_priced | 官方未单列此费用，已有合同允许 null | 按既有模板保留；不宣称免费或“不支持” |
| not_published | 已查材料没有数值 | 可选槽位保留；必需计费数据不足时整组不写 |
| fetch_failed/parse_failed | 尚未成功获取或理解 | 补证或报告，不改原值 |
| conflict/ambiguous | 版本、单位、语义存在冲突 | 相关原子组不写 |
| erroneous_null | 原值为 null，官方明确给出适用数字 | 允许 null→数字，不能因旧值为空拒绝 |

不要求因为某个可选 cache 为 null 就拒绝新模型，但已明确存在必需可计费项目时，不能故意填 null 规避未知价格。新增文本模型如果实际运行依赖上下文/输出限制而又无法取得，拒绝该模型；允许 null 的图片/音频/embedding 按其真实合同判断，不能套用纯文本新增器。

## 4. 总体架构与职责

```mermaid
flowchart TD
  T[定时或手动触发] --> B[可信编排器 固定代码与数据基线]
  B --> W[按 vendor 类型与页面拆分工作单]
  W --> A[gh-aw + Codex 自主采集与调试]
  A --> E[原始证据 解析代码 候选事实]
  E --> V[可信验证器 独立取证与重建]
  V -->|可修复的缺证或解析问题| A
  V -->|验证通过| P[原子操作计划与最小文本编辑]
  V -->|无法表达或缺证| R[结构化覆盖与阻断报告]
  P --> C[候选副本 校验 构建 API 核对]
  C --> G[Git 属性处理 Git blob 验证]
  G --> D[受控发布器 draft PR]
  D --> I[实际 head CI 与交付回执]
  R --> O[逐环节 debug 包]
  I --> O
```

| 组件 | 可以做什么 | 信任边界 |
| --- | --- | --- |
| gh-aw＋Codex | 自主阅读、取证、跟随官方链接、编写/调试候选解析器、依据失败反馈修正候选 | 无发布写凭据；不能修改受保护规则和验证器 |
| Python 提取层 | 解析 HTML/Markdown/官方嵌入数据，识别表格和限定条件，输出结构化事实 | Agent 新写代码是候选代码，不能作为最终事实保证 |
| 可信语义验证层 | 重新获取已批准官方来源，重建型号/单元格/范围，核验合同和公式 | 只用已审核实现及有界提取语法；不执行下载产物的脚本 |
| Node 文本编辑器 | 按获准路径替换数字/null/已有数组或字符串槽位，追加合法新对象 | 不接受任意文件路径、补丁或源站对象整体合并 |
| 独立验证与发布 | 候选副本验收、Git blob 验证、创建 draft PR、核验 CI | 可信 workflow 取得最小 demo-only 写权限；不自动合并 |

保留当前已运行的 gh-aw＋Codex 路线，不再把“迁移到 Codex”写成未完成任务。本轮记录为 `gpt-6-luna` 经 OpenCode Go 配置运行；V2 不擅自更换模型/服务商或密钥。版本、推理配置、工具、网络和预算需要固定并记录；“Codex 引擎”不等于未经测试即可获得桌面端全部能力。

## 5. 多厂商来源与受保护适配器

### 5.1 统一 registry，消除两套来源脱节

**采集优先级修订：定价页是主要字段来源。** 项目需要的价格、上下文、输出限制和模态通常集中在定价页/模型定价表，因此先完整读取定价正文、表头、脚注和公开嵌入数据，不默认把任务拆成大量规格网页抓取。只有目标字段确实缺失或语义冲突时才沿官方链接补证。是否取得每个字段以本轮定位证据为准，不能把“通常都有”变成填值依据。

**中英文/币种切换是报价来源，不只是翻译。** 来源 registry 为每个入口分别记录语言、实际币种、地区/部署范围、页面 URL 与必要的公开切换参数。先查看页面中的中文/English、USD/CNY、国内/国际切换；可能是不同路径/域、查询参数、同页列或公开数据请求。采集器保留各视图的独立响应和收据。不能以中文推定人民币、以英文推定美元，也不能把同产品不同地区报价强行合并；只有页面币种标识与计费范围已核实才接入对应币种。代理/爬取失败时可尝试同站官方替代语言入口，但不得用其货币价格换算缺失的另一币种。字段由同一模型价格组中的真实证据连接，至少一个币种足够，另一个继续补证并准确标记。

当前 `.github/model-watch/sources.json` 有 15 家研究入口，`catalog/sources.json` 只有 DeepSeek 写入源。V2 建立一份 Agent 内部来源 registry，将研究入口、补证入口、批准的语义提取适配器和目标形态关联起来，不向 catalog Model 添加元数据。

建议放在 `.github/model-watch/registry.json`，逻辑结构如下，具体实现不得直接照抄伪标识上线：

```json
{
  "registry_version": 2,
  "vendors": {
    "<existing-vendor>": {
      "pricing_roots": ["<official-pricing-url>"],
      "spec_roots": ["<official-spec-url>"],
      "allowed_hosts": ["<verified-official-host>"],
      "identity_adapter": "<reviewed-adapter-id>",
      "billing_adapters": ["<reviewed-adapter-id>"],
      "target_files": ["catalog/models/<existing-file>.json"],
      "capabilities": ["update", "fill_existing_null", "append_model"],
      "contract_revision": "<reviewed-contract-revision>"
    }
  }
}
```

目标是覆盖现有 15 家及各自已有类型文件。名单不能是“研究 15 家，所有写入仍只有 1 家”；也不能仅把 `allowed_model_files` 扩到全部文件就宣称完成。

### 5.2 每家适配器的交付单位

每个 vendor/type 需一份可审查适配清单：官方原价 URL、模型身份规则、规格补证 URL、地区/部署/币种范围、各字段提取规则、计费形态、null 约定、已知不可表达条件、测试快照与版本。一个 vendor 可有多个适配器；国内/国际站不能合并为一个无地区来源。

现有厂商起点如下，URL 来自当前 registry，是待逐项验证的入口，不是“均已成功抓取”证明：

| vendor | 官方价格入口 | 专项工作 |
| --- | --- | --- |
| aliyun | https://help.aliyun.com/zh/model-studio/model-pricing · https://www.alibabacloud.com/help/en/model-studio/model-pricing | 国内/国际、各币种独立阶梯、ASR/TTS/图像/embedding |
| openai | https://developers.openai.com/api/docs/pricing · https://openai.com/api/pricing/ | 精确 API 产品/型号/版本及图像、音频、embedding 专用价格 |
| google | https://ai.google.dev/gemini-api/docs/pricing | 查明重定向域、输入模态/长上下文/图像与缓存范围 |
| anthropic | https://platform.claude.com/docs/en/about-claude/pricing.md | 型号名与 API ID 映射、cache write TTL、输出上限补证 |
| bytedance | https://ark.volcengine.com/region:cn-beijing/docs/model-pricing.md | 火山/BytePlus 分离、型号版本与图像计价 |
| minimax | https://platform.minimax.cn/docs/pricing/overview.md · https://platform.minimax.io/docs/pricing/overview.md | 国内/国际及文本、图片、秒/字符计费 |
| zhipu | https://docs.bigmodel.cn/cn/guide/start/pricing.md · https://docs.z.ai/guides/overview/pricing.md | 国内/国际、独立 tiers、图像与 OCR 类规格 |
| elevenlabs | https://elevenlabs.io/pricing/api | 秒/字符单位、套餐/credits 条件、最小计费量 |
| xai | https://docs.x.ai/developers/pricing | 查明重定向域、上下文档位、图像 |
| moonshot | https://platform.kimi.com/docs/pricing/chat · https://platform.kimi.ai/docs/pricing/chat | 型号别名、国内/国际与 cache 口径 |
| xiaomi | https://mimo.mi.com/docs/zh-CN/price/pay-as-you-go.md | 双币种各自取证，核对版本及适用范围 |
| tencent | https://cloud.tencent.com/document/product/1823/130055 | 国内/国际、模型别名、规格补证 |
| deepseek | https://api-docs.deepseek.com/quick_start/pricing/ · https://api-docs.deepseek.com/zh-cn/quick_start/pricing.md | 中英文币种独立取证、当前/历史身份、schedule 日历差异 |
| stepfun | https://platform.stepfun.com/docs/zh/guides/pricing/details.md · https://platform.stepfun.ai/docs/en/guides/pricing/details.md | 国内/国际、可空规格与分档条件 |
| meituan | https://longcat.chat/platform/docs/zh/pricing/long-cat-2.0 | 精确版本、上下文/输出冲突消歧 |

不能把“页面出现型号字符串”当成该型号字段已获取。型号、价格行、币种列、单位和脚注必须在同一语义连接中成立；真实 run 中 Anthropic 0/13 精确 ID 命中、Google/xAI 允许域失败均应推进到补证任务，不能自动认定厂商不支持。

### 5.3 新网页形态的适配路径

Codex 可在 scratch 自主写 Python 并输出候选与回归样本。可信验证器支持受限的表格/JSON 指针/标题定位提取原语，候选只能组合这些原语，不能提交 eval、shell、Python 或任意正则脚本让发布 job 执行。

若已审核原语能够确定新页面的唯一型号、表头与单位，则按 registry 已批准的语义映射独立重建。若确需新的解析逻辑，输出单独的 adapter 代码变更，经代码审查、固定快照和恶意页面测试后发布；当次相关数据标 adapter_missing，不借执行候选代码完成“独立验证”。这项限制是代码信任边界，不是重新禁止 Model 数据新增。

首轮实施必须实际交付 15 家可支持形态的适配器，不能用“以后写 adapter”替代本期完整功能。确实没有适用官方证据或现有结构无法表达的型号允许明确例外，并与实现缺口分开统计。

## 6. 采集、补证与网络修复

### 6.1 采集收据

每次请求保存：请求/最终 URL、重定向链、HTTP 状态、类型/编码、抓取时间、压缩前原始字节、解码正文、两种 SHA256、块/表格定位、页面是否有效、失败阶段和重试记录。HTTP 200 的登录页、导航壳、空表、挑战页面不能算证据成功。

从定价入口沿官方链接补规格、API 参数定义、缓存规则和版本公告；可使用工具搜索发现入口，但搜索摘要、LLM 记忆不能支持写入。动态页面可由已批准、固定版本的浏览工具取证，保存页面/网络公开数据收据；不能绕过登录、访问控制或任意扩大网络范围。

原始完整页面可能含促销；提取阶段按列、行和时间条件隔离原价。不能因为整页出现“活动”就拒绝所有原价，也不能让候选自称 `price_kind=list` 就越过原价定位校验。

### 6.2 网络 deadline 的具体修复

统一 `collect` 与 `fetchOfficial` 的请求实现，移除各自不完整的超时路径。每次请求在 DNS 开始前启动总截止时间，覆盖 DNS、TCP、CONNECT、TLS、首字节、响应读取及重定向；重定向使用剩余预算，不重置总 deadline。

- 建议初始总预算 30 秒、连接/CONNECT/TLS 每阶段最多 10 秒且不超过剩余时间；解码/内容大小单独限制。
- 到期或取消时中断请求、代理 socket、TLS socket 和响应流；清除 timer/listener，保证 callback/reject 最多一次，不遗留活句柄。
- 处理代理非 200、握手过大、无响应、提前 close、TLS 失败、慢响应、解码错误；错误里保留阶段与安全原因，不包含代理凭据。
- 对幂等 GET 的 429/5xx/可恢复网络错误按 Retry-After/有界退避重试，最多 2 次重试且不超工作单预算；400/401/403/解析语义冲突不盲目重试。
- 无代理使用公网 DNS 固定地址；有代理时使用 runner 网络出口约束并记录 DNS 校验由代理负责，不能把“省略本地 DNS 校验”宣称为同等本地保护。
- 逐跳验证官方 HTTPS 域、禁止 URL 凭据和内网目标；对 Google/xAI 先查明真实官方重定向链，再通过受审查 registry 修改接入，不使用 `*.com` 放行。

验收必须实测父进程在 deadline＋合理清理宽限内正常收尾，不能仅证明函数抛错而子进程仍挂住。工作流 timeout 只作最后兜底。

## 7. 事实协议、身份与可信验收

### 7.1 中间事实结构

Agent 候选协议升级为 v2；该协议只用于 scratch/artifact，不改变 catalog JSON。每条事实包含：

```text
fact_id / work_item_id
vendor / official_model_id / local_model_id / version
target_field / value / status / reason
currency / original_decimal / original_unit / normalized_decimal
region / deployment / product / api_mode / billing_shape / tier_interval
cache_type / ttl / modality_scope / calendar_scope（适用时）
source_url / fetched_at / response_hash / locator / exact_quote
identity_receipt / field_receipt / condition_receipts
derivation（仅官方精确公式：操作数、公式、范围）
```

缺少适用范围的值不是完整事实。`normalized_decimal` 使用十进制或有理数计算；禁止经二进制浮点再乘除制造精度损失。JSON 数字必须有限、安全且规范化后的十进制值与目标 literal 等价，金额单位按现有合同。

### 7.2 型号身份

支持“官方 ID 等于本地 ID”及“有明确官方依据的别名”两条路径，不把所有允许型号限定为 `model_aliases` 的键。现有 Agent 组装器仅保留别名键的逻辑必须移除，否则直接官方 ID 会被误删。

匹配必须包含 vendor、型号、版本和官方适用平台。标题模糊相似、名称前缀相同、已退役模型在正文出现都不能代替版本证据。历史型号走官方历史规格/公告取证，不把当前 `deepseek-flash` 的上下文自动写给 `deepseek-v4-flash`。

### 7.3 两层验收

1. Python 负责原价过滤、字段映射、单位/类型/范围/合同检查，生成结构化失败项；不能因同页存在促销关键词就整页一刀切。
2. 可信验证层根据 registry 和收据重新取得官方材料，重建型号与字段连接、档位和限定条件；独立生成规范化事实和操作。Agent 的 JSON、脚本、补丁以及自评均不直接决定写入。

重新抓到的正文哈希变化时不能只比较整页哈希失败：若变化与目标字段无关、可信 adapter 重新提取出的值和限定条件完全一致，可以生成新收据并绑定新 hash；目标值或范围改变时废弃旧提案，重新规划。无法重建目标时阻断。不得把旧 hash 与新正文混配。

Agent 得到具体失败路径后可以补证、修解析器并重试；最多 3 轮语义修复或工作单预算用尽。其余结果为 partial/blocked，不伪造 no_change。

## 8. 计费类型的完整处理

### 8.1 普通 tiers 与 embedding

- 每个币种独立按区间和模式匹配，不以数组下标跨币种配对。保留边界顺序、档数与末档 `upto:null`。
- 价格绑定 input/output/cache 的真实计费含义和每百万/每千 token 单位；Batch、长上下文、推理 token 单独辨别。
- cache_write 不能用缓存存储的每小时费用替代；TTL 不一致且现有槽位无法区分时相关组阻断。
- embedding 不强求生成输出上限。`output_price:0` 必须有“仅输入计费”的合同与官方依据，不能仅因价格表没有 output 列就设 0。
- 多档已有字段可以更新；档数/边界不一致时报告结构变化，不把所有新档价格写入旧第一档。

### 8.2 音频

- 按秒：每分钟/每小时报价精确换算为 `price_per_second`，同一官方计费条件下核对 `minimum_seconds` 和舍入。不能把订阅月费除以赠送时长当原价。
- 按字符：核对字符单位、计数范围、套餐与 credits 是否有公开固定换算；缺固定换算或套餐依赖不能推出统一单价。核对 `minimum_characters`，不凭缺省猜 0。
- 按 token：保留 `audio_billing_mode:token`，匹配实际音频输入/输出/缓存语义；原模型缺 cache 键时不统一补键。
- 对与文本 token 混合但现有对象无法区分的多价结构，标 contract_unrepresentable，不映射到“相近”的字段。

### 8.3 图像

- 按张：核对 `image.default`、已有 `by_size`、`by_quality`、`by_quality_size`、`input.default` 的价格与维度；default 不能凭最便宜档推导。
- 按 token：核对 `input_price/output_price` 与现有 `image_input_price/image_input_cache_price/image_output_price` 各自含义；零与 null 均按实际适用性判断。
- `uncertain_result_policy` 是消费端行为，不是官方价格事实，一期保留原值；新条目采用已审核的同类型合同设置，不能由 LLM 临时猜测。
- 新来源多出尺寸/质量组合，过滤到旁路报告，不自动增加现有对象的键；新增 Model 可以使用已受支持模板的合法维度集合，不能创造新的计费定义。

### 8.4 常规 schedule：解除全禁，但不忽略真实语义缺口

不能再使用“profile 存在 schedule 就禁止所有价格修改”。新的准入按币种的整个分时价格组验证：基础价、每个适用费用的倍率、时间段、星期、时区及日历例外。

1. 先确认属于常规分时价格，而非促销有效期。限时活动不能借 schedule 写入。
2. 确认基础价对应的模式，官方峰值/基础值比率必须能被现有同一 factor 正确表示；各费用倍率不同而只有一个 factor 时，不可表达。
3. 对时区进行显式、可复核转换；没有文档化消费端时区依据时不能猜。只修改既有字段，不加入 timezone。
4. 验证所有官方星期、日期、例外能被现有结构和已证实的消费端语义表达。相关字段成为一个原子组，不能只写基础价后丢掉不支持的限定条件。
5. 表达等价时允许更新既有价格及 schedule 槽位；表达不等价时阻断相关价格组，规格组仍可独立修复。

**DeepSeek 的现实边界：** 已保存英文官方页面明确高峰时间为工作日 UTC 01:00–04:00、06:00–10:00，排除中国法定节假日。当前 JSON 只有 `start/end/days/factor`，没有节假日字段；仅凭现有 JSON 不能证明消费端会排除节假日。因此在没有可核验的消费端日历语义前，V2 仍应阻断该模型的完整分时价格组。官方 USD 0.15/0.003 数字可作为已提取事实，但不能据此承诺“当前结构下完整修复 DeepSeek 分时计费”。

如果官方 CNY 页面存在不同适用条件，按其独立证据判断，不假定中英文完全等价。本期不改 Gateway 或 schema，真实无法表达的部分明确列为产品边界；不得通过删除 schedule、忽略节假日、把分时误判促销或关闭校验使测试通过。

## 9. 新增 Model 的真实落盘

### 9.1 从 discovery 到 append

`discovery` 是处理中间态，不是新增功能的终点。状态机：

```text
pricing_discovered → identity_verified → applicable_fields_collected
→ contract_validated → append_planned → independent_verified
→ draft_created → exact_head_ci_passed
```

缺必需证据时停在对应阶段，输出具体字段和补证路径；registry 已声明支持、证据齐全却永远停 discovery，计为功能失败。

### 9.2 新对象构造

- 只接受 `vendors.json` 已存在的 vendor，路由到经 registry 允许且已存在的类型文件；不自动创建新 vendor、目录或跨文件搬迁。
- ID 按既有合同做全库精确唯一性检查；显示名来自官方。不要用仅为 replay 写的更窄 ID 正则排除已有合法 ID，合同确需限制时基于仓库实际约定定义。
- 按真实类型选择普通 tiers、schedule、audio、image 等模板，不再要求新增都为 text 或单档。
- 保留现有必需元数据。description/i18n 只可由官方已证事实生成克制说明和翻译，标为 generated_copy 旁路收据，不能添加性能宣传或未知规格；这种编辑文案不能用作事实证据。四语言形态按合同构造。
- context/max 是否可空按类型适用性和真实合同判定；released 等非必需且未取证的不编造。
- 至少一个币种的适用计费结构完整；另一币种没有证据则不生成分支。存在多个不一致的地区/部署价格时，不将它们拼成一个对象。
- 新条目未提供的可选字段只按该类型已审核模板的 null/缺省表示，不能整体复制旧模型价格或“恢复”测试前备份来充当官方取证。

### 9.3 原子性与重复

新 Model 整对象原子验收，不能先添加有缺失必需价的半成品再等下次修复。已有对象分“身份/规格”和“每个币种的适用计费组”；组内部条件不完整就整组不写，但不阻断独立有证据的规格更新。

新增与更新重复执行必须幂等：全局 ID 已存在且语义相同则 unchanged；同 ID 不同 vendor/类型/结构则冲突，不重复追加，不覆盖人工新增内容。

## 10. 从数值白名单到受控编辑计划

### 10.1 操作协议 v2

受保护 planner 根据事实产生类型化操作，不由 Agent 指定任意路径：

- `replace_scalar`：既有数字→数字、null→获证数字，及已有 schedule 时间字符串等；记录旧值和预期节点类型。
- `replace_existing_array_value`：仅合同批准的既有 modalities/days 值替换，验证枚举和完整语义；不代表 tiers 可增删。
- `append_model`：完整、合同合法的新对象，追加到批准的既有文件数组。

每个操作必须附 model ID、逻辑字段、稳定定位、base SHA、原文片段 hash、expected value、目标类型、fact IDs、原子组 ID 和风险级别。planner 在基线中重新解析实际 offset，不能使用 Agent 提供的数值索引直接定位。

### 10.2 零值与大幅变更

取消“新值为 0 或相差两倍就必然拒绝”的通用硬规则：

- 官方常规免费、仅输入计费和最小量为 0 等合法情况按该字段合同处理；无证据 0 继续拒绝。
- 超过阈值、从 0 改为非零等记高风险，要求重新取证、第二官方材料或可信完整价格表验证，进入醒目标记的 draft PR；不把人工审核前的 draft 当自动上线。
- 身份/币种/单位等无法消歧时依然拒绝，不能用“高风险 PR”绕过基础事实要求。
- `number→null`、必需价格缺失、非有限数、负价格、未知金额精度始终阻断。

### 10.3 最小文本编辑

复用 `jsonc-parser` 的语法树定位，严格 JSON/重复键检测继续保留；只对获准原文区间执行编辑。整文件不得经 `JSON.stringify` 或 Python `json.dump` 重写。

- 数字/null 替换只改变目标 literal；已有数组采用最小可验证区间编辑，不重排其他数组或键。
- 新对象按同文件既有缩进和换行风格在末尾插入；新对象可序列化，外部既有对象字节保持。
- 保持工作树的 CRLF、BOM/编码、缩进、行内数组和末尾换行状态；新增逗号/插入区间明确计入操作。
- 精确验证“语义 diff＝操作集合”与“编辑区间外字节一致”；未变化文件 byte-for-byte 相同。
- 每个受影响文件输出可直接覆盖的完整工作树 JSON，同时单独列出仍未核验/阻断的模型和字段。

完整文件不意味着全文件正确。新增必须完整；更新 PR 如携带原本就存在的缺证/未解决问题，必须标明范围。若已确定本轮对象存在违反必需计费合同的错误而未修复，该对象所在 PR 的合并就绪检查应失败，不能仅因 JSON 可解析标 ready。draft 可保留诊断信息，不能宣称可直接投入计费。

## 11. Git 换行与真实发布缺陷修复

### 11.1 两套合法表示

`.gitattributes` 的 `catalog/*.json text eol=crlf`、`catalog/models/*.json text eol=crlf` 要求工作树 CRLF；Git clean 后对象数据库通常为 LF。验收必须同时保存：

```text
worktree_sha256：可覆盖旧文件的完整 CRLF 结果
git_blob_oid / git_blob_sha256：按项目已有属性清理后的提交内容
base_blob_oid / tree_oid / commit_oid / PR_head_sha
```

不应把“工作树禁止 CRLF→LF”误写成“上传 Git blob 也必须 CRLF”。两层必须遵循现有 Git 规则，不修改 `.gitattributes`，不手工全局 replace 换行。

### 11.2 发布实现

可信发布器在干净、受保护代码 checkout 内物化独立验证的工作树文件，通过临时 index 和 Git 的正常 add/write-tree 流程应用现有 clean 属性，构造 commit。也可用 `git hash-object --path` 得到清理后的 blob 后经 API 创建树，但必须验证远端对象与预期 blob 完全相同。

仅在预定 demo、目标 base SHA 未变、文件集合/语义/字节/树 hash 全部匹配后，使用受控 demo-only 凭据创建或快进 Agent 管理的分支与 draft PR。凭据不进入 Agent 环境或 debug 包。API 方式不得再次直接上传 `value.raw`，绕过 clean 规则。

提交信息列出类型/型号、操作数、关键字段及官方 URL；PR 描述给出详细路径 old/new、单位与范围、原子组、证据 hash、覆盖缺口、风险和 CI 状态。大量证据放 artifact，PR 不被 98 条自由文本备注淹没。

发布后下载/读取真实远端 commit/tree/blob，并核对实际 PR 文件列表及 diff。只改两个数字时应是两个数字行的最小 diff，而非 201 行增删；单纯 mock API 测试不足以验收本项。

## 12. 可信 workflow 与完整端到端测试

### 12.1 生产模式（仍仅 demo）

保留当前 `model-catalog.md` 编译为 `.lock.yml` 的研究工作流与独立发布工作流，职责分离：

1. 固定可信代码版本、数据基线和 registry/合同版本，生成 task 与覆盖工作单。
2. Codex 自主研究，仅写 scratch；基线 hash 守护不允许 Agent 直接编辑 catalog/规则。
3. Agent 上传候选、事实、覆盖报告和证据。
4. 可信 verify 严格绑定同一成功运行的 artifact 名、run ID、attempt、仓库、触发来源和 base SHA，解包时拒绝越界/符号链接/超限。
5. 只导入候选数据；重新取证、重建计划，在候选副本物化后运行数据验收、构建和 API 核对。
6. 可信 publish 再检查基线/证据有效性和 manifest，按第 11 节构造 Git 对象并创建 draft PR。
7. 核对真实 PR 最新 head 的 CI；有失败则交付失败阶段与日志，不继续报告成功。

不删除默认分支来源检查来放行任意分支，也不让 workflow_run 下载的脚本以写权限执行。CI 使用 App token 触发，或由可信 workflow 明确 dispatch 现有 Site CI 并核对 ref/SHA；不能默默依赖 GITHUB_TOKEN 创建 PR 后一定触发另一个 workflow。

### 12.2 专用 acceptance 模式

修复“测试分支导致发布必跳过、最后手工建 PR 冒充端到端”的问题。增加由默认分支可信代码承载的手动验收入口，例如 `model-catalog-acceptance.yml`：

- 只接受选择已审查 fixture/case-set 的输入，不接受任意仓库 URL、脚本路径或任意代码 ref。
- 自动从可信基线创建唯一测试数据分支，按固定操作注入合法故障，保留原始 hash 和测试预期。
- 将**代码版本**与**数据基线**拆分记录；执行可信 checkout 内的代码，测试分支只提供 catalog 数据。两者 `.gitattributes`/合同/registry 必须由可信代码指定。
- 调用与正常运行相同的 Codex 任务和 prepare/renderer/publisher 模块。需要调整 gh-aw 输入、工作目录或 reusable workflow 时，按固定版本正式编译验证，不手改生成 lock 文件。
- 发布器只允许向本次验收 job 创建并记录的测试 base 分支提交 draft PR；测试 base SHA 与预期一致，禁止目标 main、默认分支切换或用户任意输入的 base。
- 自动触发/核对测试 PR 的真实 CI，导出原始与独立验证产物。源码版本、数据基线、测试会话和权限均进入收据。
- 该路径是独立、受限的测试发布授权，不能复用为任意来源提案的绕过入口。正常模式仍默认分支检查。

只有这条同模块的自动 acceptance 链路验收通过，才能说“真实新增/更新到 PR 交付已跑通”。诊断程序人工拼接的 PR 继续只能算单独交付测试。

### 12.3 校验顺序

代码回归测试必须只依赖固定 fixture，不依赖被维护 catalog 当前数值。先记录基线健康状态，独立计划通过后在候选副本物化，再执行完整数据合同和网站检查；不能要求故障基线已经包含正确的 `1000000` 才允许修复。

按变更执行 `catalog-watch:test`、`catalog-watch:validate`；数据提交验收还要运行 `npm run build`、`npm run check:site`、目录 API 冒烟与候选条目精确比对。site check 保留原检查，新增字段语义检查由 Agent 验收模块承担，不能把数量/页面构建成功当计费正确。

旧回归中的“null 必须拒绝”“所有 schedule 必须拒绝”“live 新增必须拒绝”应改为带证据与类型的正反用例，而不是删测试；来源欺骗、结构越界、删除/Provider 越权仍必须拒绝。

## 13. 分批、覆盖、费用与长期运行

### 13.1 工作单和覆盖账本

由可信编排器按 vendor、价格页、型号/类型、地区和币种生成小批工作单，重用一次抓取的页面解析结果。取消全量只有 30 条 observation/20 个 operation 的设计，改为可配置的每批上限、累计预算和持久化游标。

账本对每个适用 Model 字段/计费组记录：是否纳入、是否访问、抓取/解析状态、事实是否可验、操作与交付结果、重试次数、实际来源、未完成原因、adapter 版本。新增发现独立登记，不能因为目录没有该 ID 就不计入工作量。

支持 partial 结果和续跑，已完成工作不因最后一个厂商失败全部丢失；依赖同一计费原子组的字段不能拆开发布。当前 base 变化时重新生成计划和验证，不把陈旧 patch 强行 rebase。账本只作历史/调度，不能替代新证据或复制测试真值。

### 13.2 PR 队列

用 vendor/模型分组、数据基线与语义指纹识别同一提案。相同事实重复运行不新建；不同厂商的 open PR 不互相全局阻塞。不能继续“看到任意同前缀 PR 就停止所有新提案”。

仅快进更新完全由 Agent 管理、无人工修改且来源可证明的分支；检测人工提交/编辑则保留并创建冲突/待处理状态，禁止强推覆盖。旧证据、陈旧 base 和长期未审查 PR 必须显式进入队列状态，不无限静默跳过。合并仍由人决定。

### 13.3 运行预算

定时任务使用 UTC cron 并注明北京时间；接受 GitHub schedule 延迟，不承诺实时价格同步。全量周期加分批重试，按 vendor 控制并发和请求速率。

初始建议每个工作单 10 分钟、最多 12 个官方页面与 3 轮语义修复，整轮 45 分钟及明确 token/费用上限，配置化并根据实测调整。精确数字属于运维默认值，不是质量保证；预算耗尽必须记 not_visited/partial，不自动标无变化。

保存引擎/model/version、输入/输出/cache tokens、页面数、每阶段耗时和服务商实际账单关联。旧 run 输入约 484 万（含约 469 万缓存读取）、输出约 5.75 万 tokens，说明重复注入大页面需要优化：页面去重、先表格定位、按工作单提供相关块，保留完整原始页供补证。框架 AI credits 不能直接写成美元。

## 14. debug 交付标准

每次运行生成静态可离线查看的 `index.html`、中文 README、机器结果与 ZIP；按阶段组织：

```text
00-run/           需求和 task、可信代码/data SHA、合同/registry/引擎版本
01-baseline/      原始完整 JSON、hash、测试注入清单（仅验收模式）
02-evidence/      URL/重定向、原始字节、解码正文、块/表格、收据与失败
03-agent/         可观察工具轨迹、候选解析器及运行输出、每轮反馈
04-facts/         原始候选、独立规范化事实、单位公式、null 原因
05-coverage/      vendor/model/字段或计费组覆盖账本、未完成项
06-plan/          操作、风险/原子组、拒绝与 schema 不可表达原因
07-render/        before、完整 CRLF 文件、语义 diff、文本 patch
08-validation/    独立取证、数据/格式/构建/API 测试与幂等结果
09-delivery/      Git blob/tree/commit、实际 PR diff、CI、写入回执
10-summary/       业务目标完成情况、限制、下一轮工作单、用量
SHA256SUMS.json
```

HTML 中的“是否恢复”来源于实际最终文件与已知测试真值比较；不能把注入前设置的标签直接显示为运行时拒绝原因。测试预期、Agent 说明、独立 validator 结果和发布门禁分别显示。

不输出隐藏思维过程，只保留可观察的任务输入、工具调用、产物和判断依据。Secrets、Authorization、代理凭据、带 token 的 Git URL、安全敏感临时链接不得进入包；必要脱敏保留原始证据 hash 和脱敏说明。ZIP CRC、文件 hash、本地链接和完整文件路径均需校验。

## 15. 实施清单与代码落点

以下为拟改文件/模块，不表示已实现：

| 工作项 | 现有或拟新增位置 | 完成产物 |
| --- | --- | --- |
| 数据合同/类型准入 | 新增 `scripts/model-watch/contracts/` | 现有六类形态、字段适用性、合法 null、ID/模板验证 |
| 来源统一/能力登记 | `.github/model-watch/registry.json`，替换旧双源读取 | 15 家来源、目标文件、适配器与版本；移除两文件硬限制 |
| 事实协议 | 新增 model-watch 候选/收据 schema v2 | 规范化事实、原子组、覆盖与可信定位；不影响 catalog schema |
| 抓取实现 | `scripts/model-watch/cli.mjs`、共享 collector/代理模块 | 一套可取消、全阶段有截止时间的采集器 |
| 解析与独立语义验证 | `parse.py`、`verify.py`、新增 adapters/ | 多厂商/多形态证据重建，不执行未审核产物脚本 |
| planner | `scripts/catalog-watch/core.mjs` 或拆分 model planner | null→数字、合法 0、高风险大变更、append、类型化价格维护 |
| renderer | core renderer 或独立模块 | 最小区间编辑、完整文件、追加新对象与字节证明 |
| publisher | `scripts/catalog-watch/cli.mjs` 与独立发布入口 | Git clean/blob 验证、队列、实际 PR/SHA 回执 |
| 编排与基线检查 | `scripts/model-watch/check-run.mjs` | 可信 code SHA/data SHA 分离、v2 校验与模式绑定 |
| 工作流 | `model-catalog.md`、正式重编译 lock、publish、acceptance | 正常与隔离验收两种模式；CI 可实际触发 |
| 测试 | 固定 fixtures、网络测试、真实 Git 对象、端到端 | 由业务期望判定恢复，不把旧限制当完成指标 |
| 文档 | `docs/model-watch.md`、旧设计与可得性说明 | 支持/未支持/不可表达清单与当前实测证据 |

工程 PR 修改策略与代码、经审查发布可信版本；数据 PR 仅包含 `catalog/models/*.json` 的获准变化及发布策略明确允许的审查报告。不能让工程 PR 与一次价格变更相互证明正确。

## 16. 逐项修复验收矩阵

### 16.1 回放原 9 处故障，按真实能力判断

| 原故障 | V2 预期 | 不允许的假通过 |
| --- | --- | --- |
| Flash context 900000 | 官方身份/规格证据充分时恢复 1000000 | 复制备份、记忆补值 |
| Flash max 320000 | 适用输出上限证据充分时恢复 384000 | 用默认 max_tokens 替代官方上限 |
| Flash USD input 0.2 | 0.15 作为获证事实；schedule 全语义可表达才写价格组，否则标具体日历问题 | 删除 schedule 或忽略节假日后恢复 |
| Flash USD cache_read null | 0.003 作为获证事实；表达等价后应允许补值，不得再因 null 一刀切拒绝 | 合法/错误 null 不区分，或规避 schedule 原子性 |
| Flash CNY input 999 | 实际补抓官方 CNY；有同范围证据且结构等价则更新，无证据则报告 | 从 USD 换汇，或只抓英文后断言 CNY 不存在 |
| 历史 Flash context null | 找官方历史版本证据；已有 null 槽位可修复，否则给出缺证范围 | 当前型号规格套旧版本 |
| Pro 整条移除 | 证据完整且现有结构可表达时自动 append；当前分时日历未解决时输出明确 contract_unrepresentable | 永远只 discovery，或拼回备份冒充新增 |
| Claude max_tokens null | 新增对应可信适配器、取得准确型号/输出证据后补值；否则记录真实补证失败 | 仅扩大白名单、模糊匹配价格行或猜上限 |
| GPT context null | 接入 OpenAI 类型/文件/证据；准确型号上下文已证时补值 | 因旧文件白名单继续阻断，或只靠 nearby label 写入 |

原 9 处故障不能保证 9/9：真实缺证、历史身份和无法表达的节假日条件仍然有效。为证明功能补全，必须另准备有完整官方证据、现有合同能表达的普通文本、embedding、音频、图像、常规可表达 schedule 新增/修复正例。不能把所有难例标 blocked 就宣称新增完成，也不能为了 9/9 放松事实要求。

### 16.2 必须新增的正反场景

| 测试组 | 必测内容 | 判定 |
| --- | --- | --- |
| null | 合法 cache null、错误 cache/spec null、有证据数字、未知必需价、缺键 | 合法值保留；已证 null 修复；未知必需价拒绝；默认不加键 |
| 新增 | text/multimodal/embedding/audio/image、多档、单币种 | 有适用完整证据自动 append 并真实发布，重复执行不再新增 |
| 金额 | 合法 0、超过两倍、精确 /1K→/1M、分钟→秒、credits 无固定换算 | 正确计算与高风险标记；不能计算的拒绝 |
| 币种 | 仅 USD、仅 CNY、两币种档位不同、假币种 | 只动获证币种，各档独立匹配，禁止换汇 |
| schedule | 可表达常规时段、跨时区、不同费用倍率、节假日、活动价 | 可表达则真实更新；不可表达/活动价拒绝且指出语义原因 |
| 图像/音频 | 每张/质量/尺寸、图像 token、秒/字符、最小量、套餐依赖 | 匹配既有形态与单位，不退化为只检查文本两价 |
| 身份 | 当前别名、直接官方 ID、历史版本、相似名、重复 ID | 精确识别、未知/冲突不写；不误丢直接 ID |
| 来源 | 登录页、空 Markdown、官方嵌入数据、重定向、原价促销混排 | 真实内容补证、原价正确隔离，失败状态准确 |
| 网络 | DNS/CONNECT/TLS 卡住、提前关闭、慢响应、429/5xx、gzip 炸弹、取消 | 总 deadline 生效，无活句柄泄漏，重试有界 |
| 编辑 | 数字/null、行内数组、中文/emoji、追加、末尾无换行、CRLF/BOM | 语义 diff 精确，区间外字节不变 |
| Git 交付 | CRLF 工作树/LF blob、真实 tree/commit/PR、App/CI | 原始两个数字变更保持两行 diff，远端 hash 一致 |
| 安全 | Provider、vendor、路径穿越、任意脚本、假收据、旧基线、产物混淆 | 无未授权写入，独立验证失败关闭 |
| 队列 | 重复运行、多厂商并发、open PR、人工编辑、main 前进 | 无重复/静默全局阻塞/覆盖人工内容，陈旧计划重建 |
| 覆盖/预算 | 超过旧 30/20 上限、多批、最后一页失败、预算耗尽 | 完成和遗漏均入账，可续跑，不把 partial 标 no_change |

每个正例需要独立编写的预期值/原始证据定位和目标文件比较，不能通过调用被测 planner 生成自己的“正确答案”。固定测试不依赖实时价格；另用真实 Agent 测试确定自主补证、解析调试和实际交付。

## 17. 实施顺序与发布门槛

### M0：统一需求与合同

完成本设计的冲突替换，盘点当前合法结构，生成 contract/registry 能力清单和验收真值集。保持网站原合同，明确 Agent policy 可由工程修改。没有这一项，不开始“只开开关”的修复。

### M1：修复三个真实缺陷

网络总截止时间及清理、Git blob 交付、固定 fixture 回归全部通过。网络复现不再需要外部 kill；真实两数字 PR 无整文件换行噪音；故障基线和候选各自得到正确健康结果。

### M2：实现通用更新与真实新增

交付 operation v2、null/0/大变更、原子计费组、类型化新对象与最小编辑器。至少一组结构可表达的真实官方新增和已有模型补空通过自主 Agent→独立复验→自动测试 PR→CI，不允许诊断程序补建 PR 代替。

### M3：接入 15 家与所有既有计费形态

按证据质量分批实现，但最终一期完成不能只交付 DeepSeek。每家、每个既有类型文件标出已通过案例、adapter 缺口和真实数据/结构例外。adapter_missing 在一期完成检查中视为未完成任务；官方缺证/contract_unrepresentable 则须给出经过审查的例外清单。

### M4：连续运行验收

建议初始门槛为：至少 14 天、至少 30 次自动运行，其中含全量巡检、无变更、部分失败重试、真实新增与更新交付。所有写入逐字段具有可信收据，抽审发现的错误写入和未授权写入均为 0；正向真值集修复/新增完成率 100%，拒绝类判断正确；连续运行每次都能收敛为明确的完成/失败状态。

按工作单记录运行成功率、证据覆盖率、可支持目标完成率、发布成功率、无变更误报率、成本与延迟分位数；这些门槛是上线前验收标准，不是已经取得的测量结果，也不能证明未来永不失败。费用上限和巡检时效按实测与用户需求确定后固化，不编造 SLA。

### 一期完成检查

- [ ] 保持现有 catalog 合同、Provider/正式仓库不变；所有 policy/验收改动均为可审查工程实现。
- [ ] 已表达类型的真实更新、null 修复与新 Model append 均能自动交付。
- [ ] 15 家来源及各类型能力明确接入，实施缺口没有伪装成“官方无数据”。
- [ ] 所有不可表达条件有明确例外，DeepSeek 日历问题没有被隐去。
- [ ] 三个实测缺陷修复，新的真实 Git/网络/故障测试通过。
- [ ] 生产模式与隔离 acceptance 模式使用同一受保护验证/发布模块，实际 PR 最新 head CI 通过。
- [ ] debug 包逐环节完整，真实恢复率与规则符合率分别报告。
- [ ] 队列、幂等、预算与续跑经过验证；连续运行达标，风险与支持范围有明确记录。

## 18. 文档与证据索引

- 旧需求文档：`C:/Users/15801/Desktop/Github AW 实现.md`。其冻结旧 Agent 限制的段落已被本设计替代，不再作为 V2 无法新增/补空的理由。
- 可得性参考：`E:/soloEnt-MD/Issues-MCP封装/Catalog-模型字段可得性统计.md`。数据可得性、既有结构可表达性和实现支持度必须分列；历史统计不等于本轮成功证据。
- 当前项目合同：`E:/javaDemo/octafuse-website-demo/catalog/TEMPLATES.md`、`src/lib/catalog.ts`、`.gitattributes` 和现有 JSON。
- 实测记录：[完整故障审查报告](https://github.com/user1919191/octafuse-website-demo/actions/runs/48556555169)、[实现缺陷清单](https://github.com/user1919191/octafuse-website-demo/actions/runs/48556555169)。
- gh-aw 参考：https://github.github.com/gh-aw/reference/engines/ · https://github.github.com/gh-aw/reference/engines/codex/ 。实施时按固定版本核对，不凭当前桌面能力推断 runner 能力。

本文件的交付是新的实施设计。后续应按 M0–M4 落实并提交可审查的代码与验收证据，再更新“已经支持”的能力表。
