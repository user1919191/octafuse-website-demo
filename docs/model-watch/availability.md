# Catalog 模型字段可得性与自动运维范围（按现有 JSON 规则重写）

> 核验日期：2026-12-10（北京时间）。以 `E:\javaDemo\octafuse-website-demo` 现有 JSON 规则、结构及校验结果为准，允许既有合法 null/缺省；USD/CNY 至少一个有适用官方证据即可进入写入判定，没有证据不写、不换汇。本文不授权改变任何项目规则或 JSON 结构。
>
> 本次同步本统计与桌面 `Github AW 实现.md`，不修改 catalog、校验器、policy、demo 工作流或 website 仓库。本文区分来源可接入与当前已获准自动写入，不代表现有 demo 已实现全部厂商。

> 价格范围：仅原价/常规刊例价和常规分时价格；活动价、促销折扣、限时免费等不采集为价格事实。源端额外字段在提取时过滤，不进入候选 JSON，不改变结果结构。缺字段汇总见 §5.2。

## 一、核心结论：允许合理 null 后，维护范围显著扩大

**现有数据并不要求所有模型的缓存读写价、上下文、最大输出和两个币种都非空。应按模型实际计费形态判断完整性。**

- DeepSeek 的 `cache_write_price: null` 是现有模板允许的表示，不再成为整模型拒绝维护的理由。其输入、输出、缓存命中、规格和分时价格可分别取证；分时与历史型号仍需专项处理。
- 智谱、阶跃、腾讯、xAI 等不能仅因 write 为 null 被排除。没有独立 write 报价时，先保留该字段，维护有证据的适用报价；不得从“未找到”推定免费。
- ElevenLabs、图片、ASR、TTS、embedding 不是因为缺文本四价就不能维护。catalog 已有按字符、按秒、按张和输入 token 的结构，应使用相应适配器。
- **USD/CNY 有证据抓取到才写，至少一个币种有适用证据即可新增/修改判定。** 另一币种未抓到证据不写、不换汇、不编造；已有无新证据的分支只在完整文件中原样保留，不算本轮已核验。
- **允许 null 不等于允许未知必需价。** 有 token tiers 时，每档输入价与输出价必须有合法数字；其他计费模式的必需价格、模型身份、计费单位和适用条件也不能靠 null 或 0 凑齐。

本轮适配建议：阿里云、字节、DeepSeek、MiniMax、Moonshot、小米、智谱、阶跃、腾讯共 **9 家**有已取得的 token 价格/规格材料，可优先接入其中可核验的型号与币种；美团已有 `longcat-2.0` 双币种价格，可先维护该价格组；ElevenLabs 可按秒/字符另接适配器。OpenAI 的替代官方页面已取得含价格的响应，仍需准确定位 API 区块、型号与规格；Google、Anthropic、xAI 的本轮相关请求仍失败，属于待补取证，不能宣称不可自动化。

以上是供应商/计费形态的接入判断，不是“上述厂商全部存量型号已验证”。本轮没有给 208 条模型逐一重新完成所有官方字段溯源，因此不提供一个虚构的“自动可维护模型总数”。

## 二、判断依据：区分模板、加载器、校验器和 Agent 策略

本次读取的本地依据：

| 依据 | 实际含义 | 不应据此推导的结论 |
| --- | --- | --- |
| [catalog/TEMPLATES.md](/E:/javaDemo/octafuse-website-demo/catalog/TEMPLATES.md) 与现有 JSON | 从现有数据整理的字段/计费形态约定；cache 可 null、规格可缺省 | 文档中的“现有字段”不等于已被完整 JSON Schema 强制，也不证明数值正确 |
| [src/lib/catalog.ts](/E:/javaDemo/octafuse-website-demo/src/lib/catalog.ts) | `context_window`/`max_tokens` 类型允许可选或 null，`pricing` 是宽泛对象；按内容推导 kind | TypeScript 类型和成功加载不证明运行时计费完整 |
| [scripts/check-site.mjs](/E:/javaDemo/octafuse-website-demo/scripts/check-site.mjs) | 核对构建后的目录接口数量、顺序、vendor、kind 等 | 它没有完整验证价格结构、null 的业务含义或 Gateway 计费行为 |
| [scripts/catalog-watch/core.mjs](/E:/javaDemo/octafuse-website-demo/scripts/catalog-watch/core.mjs) 的 `validateCatalog()` | tiers 非空、边界顺序正确；非 null 的价格为非负有限数；input/output 为数字 | 校验通过不能证明缓存存储已正确映射、币种可信或 schedule 完整 |
| 同文件的 `validateNewModel()`、常规更新分支及 policy | 当前 demo 的保守实现限制，明显窄于 catalog 能表达的范围 | 不能把“此 demo 分支暂不支持”写成“官方拿不到”或“JSON 不允许” |

运行现有 `validateCatalog()` 只读验证结果为 **93 个 Provider、208 个 Model，通过**。这说明含大量 null 的当前数据能通过现有目录校验，不能进一步证明 Gateway 导入、扣费或上下文行为已通过验收。本轮未检查或修改 Gateway 实现。

## 三、全量盘点：38 个文件、208 个模型、15 个有数据的厂商

7 个空数组文件为 baichuan、baidu、cohere、meta、mistral、perplexity、stability，不计入 15 家和 208 条。Provider 的 44 个不同 vendor_key 也不是本次 Model 统计分母。

下表按 `resolveModelKind()` 的现有代码逻辑计算，不按文件后缀猜类型：

| vendor | 总数 | llm | image | asr | tts | embedding |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| aliyun | 52 | 20 | 6 | 14 | 9 | 3 |
| anthropic | 13 | 13 | 0 | 0 | 0 | 0 |
| bytedance | 13 | 10 | 3 | 0 | 0 | 0 |
| deepseek | 4 | 4 | 0 | 0 | 0 | 0 |
| elevenlabs | 11 | 0 | 0 | 3 | 8 | 0 |
| google | 21 | 15 | 5 | 0 | 0 | 1 |
| meituan | 1 | 1 | 0 | 0 | 0 | 0 |
| minimax | 13 | 6 | 4 | 1 | 2 | 0 |
| moonshot | 7 | 7 | 0 | 0 | 0 | 0 |
| openai | 36 | 19 | 7 | 7 | 0 | 3 |
| stepfun | 4 | 4 | 0 | 0 | 0 | 0 |
| tencent | 5 | 5 | 0 | 0 | 0 | 0 |
| xai | 9 | 7 | 2 | 0 | 0 | 0 |
| xiaomi | 7 | 7 | 0 | 0 | 0 | 0 |
| zhipu | 12 | 11 | 1 | 0 | 0 | 0 |
| 合计 | 208 | 129 | 28 | 25 | 19 | 7 |

其中部分音频 token 模型即使名称含 TTS，也因加载器的音频计费优先级被推为 asr。这是当前代码的分类结果，不是本次对模型业务用途的新判定，更不是允许 Agent 自动改 kind。

### 3.1 null 和缺键的真实分布

| 字段与计数单位 | 数字 | 显式 null | 缺键 |
| --- | ---: | ---: | ---: |
| `context_window`，按 208 个模型 | 140 | 29 | 39 |
| `max_tokens`，按 208 个模型 | 134 | 35 | 39 |
| `input_price`，按 411 个价格 tier | 411 | 0 | 0 |
| `output_price`，按 411 个价格 tier | 411 | 0 | 0 |
| `cache_read_price`，同上 | 341 | 52 | 18 |
| `cache_write_price`，同上 | 172 | 221 | 18 |

411 是所有币种、所有 token tiers 的合计，不是模型数。18 个缺 cache 键的档位来自 9 个音频 token 模型的两个币种。不能因为有的条目省略键，就在批量维护时统一补 null 或重排格式。

129 个 llm 中，128 个有数值 context、126 个有数值 max_tokens。`step-3.5-flash` 两项为 null，`step-1o-turbo-vision` 和 `glm-ocr` 的 max_tokens 为 null。它们说明结构允许这些值；不能由此推断“任意新增文本模型不需要规格”。

### 3.2 币种与计费形态

CNY 有 208 个模型，USD 有 205 个；缺 USD 的是 `doubao-seed-2-1-pro-260915`、`doubao-seed-2-1-lite-260915`、`glm-5v-turbo`。因此现有目录不满足、也不应被描述为强制双币种。

| 计费形态 | 模型数 | USD profile 数 | CNY profile 数 |
| --- | ---: | ---: | ---: |
| 普通 `tiers`，无其他计费标记 | 133 | 130 | 133 |
| `tiers + schedule` | 3 | 3 | 3 |
| `audio_billing_mode: per_second + audio` | 16 | 16 | 16 |
| `audio_billing_mode: per_character + audio` | 19 | 19 | 19 |
| `audio_billing_mode: token + tiers` | 9 | 9 | 9 |
| `image_billing_mode: per_image + image` | 14 | 14 | 14 |
| `image_billing_mode: token + tiers` | 14 | 14 | 14 |
| 合计 | 208 | 205 | 208 |

前三个 DeepSeek 型号使用 schedule。币种的档数可以不同；不能按“第几个 tier”跨币种直接配对，必须按各币种自己的上下限与模式匹配。

## 四、新的准入规则：按适用性完整，不追求每个槽位都有数字

### 4.0 固定边界：严格遵照现有规则与结构

不改变项目规则、JSON 结构或校验结果的判定方式；不新增字段定义，不改变字段类型/层级、计费分支、kind 推导、档位选择或单位；不放宽校验、改变 policy 或扩大白名单以便写入。新增模型只复用现有规则与 policy 已支持且获准的合法模板。已有模型只定点编辑获准路径，保留原来的 null、缺键、币种、档位和格式，不自动做结构补全或分支转换。

来源出现现有 JSON 无法表达的条件，或操作被当前 policy 禁止时，只输出事实、待审建议和阻断原因。不得以“适配器还没实现”为由改 JSON 结构，也不得把抓取成功等同于已获准写入。解析器可以在工作目录开发调试，但验收基线不由 Agent 修改。

### 4.0.1 价格范围：原价与常规分时价格，过滤活动价

**只采集官方原价/常规刊例价，以及分时间段执行的常规价格；不采集活动价格。** DeepSeek 的常规高峰/空闲定价属于允许范围，阶梯价仍按现有 tiers 条件核验；首发/新用户折扣、优惠券、试用、返现、赠送额度、限时免费、限时促销倍率均排除。

同页有原价和活动价时只取原价列，不提取活动列的价格数字、不计算活动折扣、不由活动价反推原价，也不主动访问活动入口。只有活动价而没有原价的币种不算已取得有效价格证据；至少一个币种取得原价/常规分时证据才满足币种条件。无法确认某时间条件是常规分时还是促销有效期时，保留原值并报告待证。

原始官方页面为保持证据上下文可能被动包含促销文字，不代表将活动价纳入事实：过滤后的结构化事实、diff、候选文件不能含所提取的活动价格。报告仅说明被过滤的类别/原因，不把其数值当可维护字段。常规分时/阶段条件若超出现有 schedule 表达能力，只报告，不增加日期、时区、节假日等字段。

### 4.0.2 字段过滤：只输出原 JSON 规则和结构允许的字段

按现有 JSON 规则、当前模型计费分支和获准编辑路径建立字段集合；先映射/选择目标字段，再生成候选对象。源页面或 LLM 返回的其他字段一律过滤，不能直接合并整个源对象到 catalog，不能把新信息自动变成新键、嵌套层级、计费分支或额外尺寸/质量档位。

例如工具费、搜索费、缓存存储费、活动标签、训练参数、套餐元数据和额外参数维度，若不属于现有获准字段，不进入候选 JSON。单位、地区、TTL、来源 URL 等只通过现有证据报告辅助核验，不在 catalog 新建来源/条件字段；也不把不能表达的费用折算到“相近”字段。

过滤只作用于新抓取结果，**不删除原文件已有内容**。原有但本轮未获准修改的字段、null、缺键和格式保留；已有 image.by_size 等也只能匹配现有且获准的键。最终校验字段、类型、路径与基线结构一致，JSON 结果只包含符合规则的最小值变更；新增只能使用当前允许的模板。

### 4.1 各形态实际需要的数据

| 形态 | 自动维护所需证据 | 可以 null/缺省或不能强求的项目 |
| --- | --- | --- |
| 文本/多模态 token tiers | 型号、币种、每个适用档位上下限、input/output 单价、单位、范围；更新规格时有对应规格证据 | cache 允许按下文规则保留 null/缺键；不必同时有两个官方币种 |
| embedding | 输入 token 价格、输入限制/维度等实际适用规格、embedding 输出模态 | 无生成输出计费时按已确认约定填 output=0；不强求文本生成 max_tokens、cache 四价 |
| image per_image | 每张价及适用尺寸/质量/输入图价格，原有 `image` 分支与 fallback/不确定结果策略 | 文本上下文、输出 token 和通用 cache 价通常不适用；默认价不能凭空代替未公布的细分价格 |
| image token | 文本输入/输出以及适用的 image input/cache/output token 价格和单位 | 不适用的输出/缓存项依现有模板处理；不能只检查通用 input/output 就漏掉实际收费项 |
| audio per_second | 每秒价、官方时长单位、取整及最小计费规则 | 不强求 token tiers、cache、文本 max_tokens；minimum_seconds 也不能从价格页缺项猜出 |
| audio per_character | 每字符价、字符计数和最小计费规则、套餐范围 | 不强求 token 四价；按 credits/千字符的报价须先证明换算关系 |
| audio token | 模型实际音频 token 计费、输入/输出单位与原有 profile | 沿用对应 token 字段，不额外强制补两个 cache 键 |
| schedule | 基础价、时段、倍率作用范围、时区、星期及节假日/账户条件 | 当前字段无法表达的条件不能忽略；有 schedule 结构不等于任何分时规则都能无损落地 |

`upto: null` 是最终档位上限哨兵，合法且无需补数字；它不表示模型拥有无限上下文。`output_price: 0` 在仅输入计费等适用场景可以合法，但必须来自官方计费规则或已确认的目标语义，不能把抓不到的输出价格改成免费。

### 4.2 cache 为 null 时如何处理

| 情况 | 是否影响其他可维护字段 | 处理 |
| --- | --- | --- |
| 现有值 null/缺键，官方只列 input/output/cache hit，未列独立 write | 不因这个可选槽位单独否决整个模型 | 保留原样；报告“所查来源未单列 write”，不要宣称已证明不支持或免费 |
| 官方明确不支持或该形态不适用 | 不影响其他适用字段 | 记录原文与 not_applicable/unsupported；新增按模板写 null 或省略，更新保留现有风格 |
| 官方常规缓存写入价明确为免费 | 0 可为原价事实，null 与0不同 | 核验范围并遵守现有 null→数字限制；限时免费不属于此行，活动价直接过滤 |
| 只公布缓存写入限时免费，未取得常规价 | 活动不能作为 write 数值证据 | 不提取该活动价格；保留原 null/值，报告“常规写入价待证” |
| 官方有独立 write 计费，但抓取/解析失败 | 不能用 null 掩盖实际已知的计费缺口 | 重试/补证；新增所需计费分支阻断，更新的相关价格组保留原值并报告 |
| 官方只有每小时缓存存储价 | null 不会消除未表达的存储费用 | 其他 token 基础价可单独比较；若声称覆盖全部账单费用则阻断，不能映射成一次性 write |
| 现有有数值，官方新页面不再列出 | 缺席不足以证明应清除旧值 | 不自动数值→null；检查历史规则、缓存模式、版本，形成需审核的结构/语义提案 |

保留一个未知的可选 null，只表示本轮没有把它改成数字；不表示已核实该费用不存在。报告继续区分 fetch_failed、parse_failed、not_published、not_applicable、conflict、schema_mismatch。**null、免费 0、字段缺省和取证失败是四种不同信息。**

### 4.3 新增与更新的差别

新增须满足现有模板、实际新增校验器与 policy，至少一个币种的适用价格有官方证据；只写有证据的币种，不补另一个币种。已解释的可选 null 仅在所选既有模板和当前校验允许时采用，不能因为别的型号能填 null 就绕过当前新增规则。规格单位有歧义时补证/报告，不能猜值。图片/音频等不适用的 token 规格不额外强求，但当前新增分支尚不支持的类型不能自动写入。

更新按现有获准字段及相关计费组形成最小提案：同币种、同模式的 tiers 边界与价格一起核验，不能混配档位或时段。至少一个币种有证据即可进入修改判定，另一币种没有证据不写。已有可选 null 不妨碍核验；null→数字、缺键补全、档位/分支变化仍遵守现有操作限制，不自动开放。未涉及且未核实的字段原样保留并说明范围；身份、单位或必需价格冲突只对有关组给出阻断，任何实际发布都必须服从当前 policy，不为本次提案修改策略。

这替代上一版“一个可选字段拿不到，就整条模型不能维护”的统一拒绝方式。它不授权 Agent 扩大字段白名单、删除模型或修改其他内容。

### 4.4 币种策略

1. **USD/CNY 至少一个存在适用的官方原价/常规分时证据，即满足币种维度的可写条件。** 活动价不算。身份、必需价格、单位、结构和 policy 仍须通过，只有一个币种时也不能缺该形态必需计费数据。
2. 只取得 USD 就只写获准 USD 数据，只取得 CNY 就只写获准 CNY 数据；两者都有则分别核验写入；两者都没有就不生成价格写入提案。另一币种缺证据本身不应成为已有证据币种的否决理由。
3. 新增不生成无证据的币种分支；修改不写、不删除无新证据的分支，只在完整文件里原样保留，报告“未核验/可能过期”。不把完整文件包含旧值误称为本轮写入新价格。
4. **不做自动汇率换算或联动补价。** 历史 ×7 占位、两个数字的比值、LLM 记忆和第三方聚合价不能替代官方币种证据。即使历史文案有换算说明，本轮也不依此更新无证据分支，不新增汇率策略。
5. 官方给出的同币种、同范围精确计价倍率可作为证据计算并保留公式；它不能用于生成未取得官方证据的另一币种报价。现有记录缺少某分支或当前 policy 不支持该操作时，遵从原限制，不通过补键/改规则来强行写入。

## 五、15 家供应商重新评估

“可接入”指已有取证路径且 catalog 有对应表达方式，仍需逐型号、币种、模式校验；“待补证”不是“不能自动化”。厂商总数仅是存量规模，不能当作已验证覆盖率。

| vendor | 本次结论 | 可自动维护的方向 | 仍需单独处理 |
| --- | --- | --- | --- |
| aliyun，52 | 可优先接入有证据子集 | 文本原价 tiers、读/写价、规格和模态；image、embedding、ASR/TTS 按已有 profile 核验 | 地区/部署/缓存模式；活动价过滤；qwen4 缓存例外不能通用乘1.25 |
| anthropic，13 | 规则允许，来源待补抓 | USD input/output/read、5m 或 1h write、规格可做专用适配；无需先拿到官方 CNY 才开始 | 本轮入口超时/此前地区限制；不能声称 13 条已核实；TTL 与存量换算价分开 |
| bytedance，13 | 可优先接入国内有价型号 | 火山定价 MD＋模型 MD/目录联合取证；文本和图片分别维护，可只维护 CNY | 国内/BytePlus 型号映射、阶梯/分时；按小时缓存存储不是 write，托管第三方价格不覆盖源厂商价 |
| deepseek，4 | 从旧版排除改为可接入 | input/output/cache hit、上下文与输出、峰谷事实；write=null 保留 | 现行别名、历史版本、schedule 节假日与倍率范围；当前 demo 尚不自动改 schedule 价格组 |
| elevenlabs，11 | 从“token schema 不适用”改为可接入其原生计费 | 3 个 ASR 用 per_second，8 个 TTS 用 per_character；公开模型/价格入口可用 | 各套餐、最低用量、字符系数与 credits 换算；按小时→秒和千字符→字符需精确规则；CNY 占位单列 |
| google，21 | 规则允许，来源待补抓 | 文本/embedding/image 按已有形态维护；cache null 可保留，USD 单币种可作为来源 | 本轮价格/模型请求失败；缓存创建/读取/按小时存储区分；不能沿用未经证实的 cache_write 数字 |
| meituan，1 | 可先维护现有 longcat-2.0 原价组 | 已取页面包含 CNY/USD 原价 input/output/cache hit，write=null 不阻断 | 只取原价列、过滤限时折扣；不套给2.5；精确规格另补证 |
| minimax，13 | 可优先接入有证据子集 | 国内和本轮补抓的国际 overview 可取价格；文本、图片、ASR/TTS 分形态 | 当前与历史型号区分；缓存文档公式未单列 write，不从 input 倍率猜写价；视频按秒若无对应 catalog 分支则另评审 |
| moonshot，7 | 可优先接入当前有价型号 | K3/K3.1 Pro 等双币种表、规格、模态和不同 TTL 写入价；旧模型 null 不一票否决 | 定价 MD 空表需 HTML 内嵌数据；write token 计数避免重复收费；旧 K2 不从当前 K3 价迁移 |
| openai，36 | 规则允许，取证适配需补齐 | token、image、ASR、embedding 均有现成 JSON 形态，不再被无 CNY/write 拦住 | 主文档 403；替代官方页面返回含 API 价格的内嵌响应，需型号/列头/API 区块定位；不能把订阅/套餐价混入 |
| stepfun，4 | 从旧版排除改为可接入 | 国内/国际定价与模型 MD，可维护适用的 input/output/read、已核实规格 | write=null 保留；旧账户 cache hit 费率可能不同；某些存量规格为 null，不凭网页缺席清除旧数值 |
| tencent，5 | 可接入国内有原价子集 | 解压官方 gzip HTML 后可取 Hy4/Hy4 flash 的 CNY 原价 input/output/read，缓存写列为“-”；规格页可读 | 活动折扣过滤；USD 另取证；只取自有型号，下线只报告，1M/64k须明确 |
| xai，9 | 规则允许，来源待补抓 | 7 个 llm 与 2 个 image 分形态；write=null 不再阻断 | 本轮相关请求超时；长短上下文价、图片计费方式、官方 USD 与存量换算 CNY 分开 |
| xiaomi，7 | 可接入当前3款 v2.6 的常规价格 | 同页双币种 input/output/read、规格和模态；write=null 可保留 | 限时免费过滤，常规write价未证实；max输出与旧128000有差异，旧型号单独取证 |
| zhipu，12 | 从旧版排除改为可接入 | 国内/国际定价与模型概览，11 个 llm 与 1 个 image 分形态维护 | “缓存存储限时免费”不是“写入 0”；地区/上下文阶梯、OCR 规格和单币种型号分别处理 |

较合适的实施顺序：先做 DeepSeek 的非结构性事实核验和智谱/阶跃的普通 token 价格，再扩展腾讯 CNY、小米当前型号、阿里/字节/MiniMax/Moonshot 的复杂分支；图片/音频以专用适配器并行规划。此处是方案顺序，不代表本次已编写或部署这些适配器。

### 5.1 接入清单：具体型号、可保留的 null 与待确定字段

以下是“来源可以接入后核验什么”的分点清单。标注的 null/缺键来自本轮全量 catalog 扫描，不代表官方已明确不支持；待确定项是尚未解决的证据/语义问题，不能据此填新值。当前 demo 写入仅允许的文件、字段和操作仍有效，未开放者只交付报告，不改规则开放。

**优先接入有价来源的型号/子集：**

- **DeepSeek：`deepseek-v4.1-flash`、`deepseek-v4-pro`。** 可接入官方 input/output/cache hit、规格与峰谷事实；两币种现有 `cache_write_price` 均为 null，保留即可。待确定：Flash 1017 与本地 ID 的身份映射、时区/节假日和 schedule 倍率语义；不改 schedule 结构。`deepseek-v4-flash`、`deepseek-v3.2` 是历史取证组，当前主价格表不足以更新其全部字段，不套用现价、不删除。
- **智谱：`glm-5`、`glm-5.1`、`glm-5.2`、`glm-5.3`、`glm-5.4`、`glm-5.3-flash`、`glm-5.3-flashx`、`glm-5.3-flashx-legal` 等逐型号匹配。** 可接入价格/规格索引；现有 llm 的 write 均为 null，可保留。`glm-5v-turbo` 仅 CNY，有 CNY 证据即可，不补 USD。`glm-ocr` 的 max_tokens、cache_read、cache_write 均为 null；保留这些字段，价格与 OCR 计费/规格另核验。待确定：每个版本的现行页、地区/阶梯范围；“存储限时免费”不代表 write=0。`glm-5-turbo` 等未在已取证价格表逐条确认的型号继续待证。
- **阶跃：`step-3.7-flash`、`step-5-preview`、`step-3.5-flash`、`step-1o-turbo-vision`。** 可接入中/英文价格和模型页，write 均为 null。`step-3.5-flash` 的 context_window/max_tokens 都为 null；`step-1o-turbo-vision` 的 max_tokens 为 null，均不因这些旧值拒绝有证据的价格核验。待确定：精确规格、Preview 历史账户命中费率。当前不允许的 null 补全只报告，不自行改校验。
- **腾讯：先接 `hy4-flash`、`hy4` 的官方 CNY 原价组。** write 为 null，官方写入列为“-”，保留 null；USD 无证据不写。活动折扣过滤，只核原价。待确定：1M/64k 精确口径。`hy4-preview` 下线只报告；`hy3`、`hy3-preview` 历史价格/版本另查，不从 Hy4 继承。
- **小米：`mimo-v2.6-pro`、`mimo-v2.6-flash`、`mimo-v2.6-pro-ultraspeed`。** 现有7条中的当前有价3条，可接入双币种常规 input/output/read 与模态。三款 write 为 null，保留；页面“限时免费”属于活动，过滤，不作为 write=0 事实。待确定：常规写入价、context 1M 的整数定义、131072与存量max=128000的语义映射。旧型号补历史原价，不套 v2.6。
- **阿里云：先接 `qwen3.7-max`、`qwen3.7-plus` 的已取证模型卡与指定地区价格组。** 这两款存量 cache 已有数字，不能因其他型号可 null 就清空它们。可保留 null 的例子：`qwen3.8-max-prime` 的 read/write 均为 null，`qwen3.5-flash` 的 write 为 null；这些型号只有匹配其自己的官方证据后才接入写入判定。待确定：区域/部署、缓存模式、K/M 档位口径；`qwen4-max` 的现有 write 数字不以通用125%规则重算，继续查型号专属价。
- **字节：按官方目录返回的精确型号链接接入，重点核验有价格的 Doubao Seed 型号。** 如 `doubao-seed-2-0-mini-260428`、`doubao-seed-2-1-turbo-260628` 等存量 write 为 null，保留；`doubao-seed-2-1-pro-260915`、`doubao-seed-2-1-lite-260915` 仅 CNY，有该币种证据即可，不能为了双币种补 USD。待确定：快照日期、国内/BytePlus 对应型号、计价档位；每小时存储费不写进 write。
- **MiniMax：优先匹配 `minimax-m4`、`minimax-m3.1-flash`、`minimax-m3` 的当前国内/国际价格。** 这三款 write 为 null；`minimax-m2.5`、`minimax-m2.7` 也至少有一币种 write 为 null，可原样保留但历史型号须补证。`minimax-m2.7-highspeed` 现有 write 有数值，不能因新页面未列就清除。待确定：官方大小写/型号映射、最大输出与推理限制、旧版单价；任一币种先有证据即可进入判定。
- **Moonshot：先接 `kimi-k3`、`kimi-k3.1-pro`，`kimi-k3.1-pro-highspeed` 已有价格但独立规格仍待核验。** K3 系列存量 read/write 有数值，不能套用“cache 可 null”清空；待确定 TTL5m/1h 选择、输出 token 定义和 usage 去重。`kimi-k2.5`、`kimi-k2.6`、`kimi-k2.7-code`、`kimi-k2.7-code-highspeed` 的 write 均为 null，可保留；其旧版本价格另取证，不套 K3 价。
- **美团：`longcat-2.0`。** 已取到 USD/CNY 原价 input/output/cache hit，write 为 null，保留；只选原价列、不提取限时折扣。精确规格仍待证，不拿此表新增其他 LongCat 型号。只取到一个币种原价也可进入核验。

**可沿用已有非文本结构接入，但当前写入操作仍受 policy 限制：**

- **ElevenLabs：3 个 ASR 与8个 TTS，例 `elevenlabs-scribe-v2`、`elevenlabs-scribe-v2-medical`、`elevenlabs-scribe-v2-realtime`、`elevenlabs-v4`。** ASR 使用现有 per_second，TTS 使用现有 per_character；context_window/max_tokens 原本缺省，通用 cache 字段也不适用，不补键。可先接官方 USD；CNY 无证据不写、不按7换算。待确定：具体套餐、字符/credits 规则、最小计费和取整。
- **阿里 embedding：`qwen3.7-text-embedding`、`qwen3.7-text-embedding-flash` 的 context_window/max_tokens/read/write 均为 null；`text-embedding-v4` 的 max_tokens/read/write 为 null。** 按已有仅输入 token 模板核验价格，不补文本生成上限。阿里/字节的 per_image 型号如 `qwen-image-3.0-pro`、`doubao-seedream-5-0-flash`，context/max 为 null，不阻断按张报价核验；待确定尺寸、质量、输入图与默认价规则。当前不支持的分支不写，只报告，不转换为 tiers。

**结构可承载，但先补齐官方证据再进入可写判定：**

- **OpenAI：现有 `gpt-5.2`、`gpt-5.4`、`gpt-5.4-mini`、`gpt-5.4-nano`、`gpt-5.5` 的 write 为 null；`gpt-5.5-pro`、`gpt-5.4-pro`、`gpt-5.2-pro` 的 read/write 均为 null。** 可保留 null，不必取得官方 CNY。待确定 API 价格区块和型号/列头映射、所查页面是否覆盖各版本；`text-embedding-3-small/large` 等的 max_tokens/read/write 为 null，按既有 embedding 规则处理。来源未核实前不因库里已有数字就写入。
- **Google：`gemini-4-neon`、`gemini-4-hydrogen`、`gemini-4-carbon`、`gemini-4-argon` 的 write 为 null；`gemini-embedding-2` 的 context/max/read/write 均为 null。** JSON 允许这些形态，可先接有证据的 USD；待确定是本轮官方页面访问、逐版本规格/价格、缓存创建与小时存储含义。其他已有 write 数字的型号不据此清空或重算。
- **Anthropic：现有13条的 cache 均有数字，不属于“必须保留 null”组。** 可以只用官方 USD 接入，缺 CNY 不阻断；待确定是访问限制、精确型号证据、5m/1h缓存价及现有分支对应关系。不能用“都填了数字”替代证据，也不从 USD 生成 CNY。
- **xAI：`grok-build-0.1`、`grok-4.20-0309-reasoning`、`grok-4.20-0309-non-reasoning`、`grok-4.7`、`grok-4.6`、`grok-4.5`、`grok-4.3` 的 write 均为 null。** 不因 null 拒绝来源接入；先补官方价格/规格访问，再核实各版本、长短上下文与币种。两款 `grok-imagine-image-*` 的 context/max 为 null，走原有 image 结构，不改成文本四价。

“待确定”不一律等于整模型不可接入：若仅为现有可空且本轮不改的字段，可原样保留并核验其他获准字段；若影响本次身份、必需报价、计费范围或操作合法性，则相关组只报告不写。是否获准实际写入仍按第七节列出的当前 demo 限制判断。

### 5.2 哪些 vendor 尚未取得 JSON 所需字段

下表逐厂商列出截至同日已保存官方材料中的缺口，按本轮“只取原价/常规分时、过滤活动与额外字段”口径重新判定。**“本轮未取到”不等于“官方永远不提供”。** 可选缓存字段缺数值、另一币种缺证据、该类型不适用，与真正缺少当前拟写组的必需字段，必须分开。

| vendor | 未取到/未确定的 JSON 字段或映射 | 缺口性质 | 对接入/写入的影响 |
| --- | --- | --- | --- |
| aliyun | `qwen4-max` 等例外型号的精确 `cache_write_price`/同模式读价尚未完成证实；部分阶梯 `upto` 的K/M整数口径待核对 | 特定型号/模式证据不足，不是全厂商无价格 | 已核验 qwen3.7 子集可继续；不覆盖未证实cache数值，不用通用倍率凑价；不为新档位改结构 |
| anthropic | 本轮未重新取得可用官方型号对应的 `context_window`、`max_tokens`、各 `tiers` 常规价格及模态全套证据 | 请求超时/地区访问失败 | JSON允许接入，但不能仅用库中旧数字自动更新；待可用官方渠道补证。CNY缺证据本身不阻断有证据USD |
| bytedance | 所查国内页面的按小时存储价格不能提供可直接映射的一次性 `cache_write_price`；部分型号USD及精确版本规格未逐条证实 | 可选写价未取得/单位不匹配；型号与币种待证 | 可取到的CNY input/output/read 可核验；write旧null保留，不把存储费折算进write；缺USD不阻断CNY |
| deepseek | 所查官方表未单列独立 `cache_write_price`；历史 `deepseek-v3.2` 等旧版本价格/规格未完成当前溯源；schedule条件不能完整落到现有键 | 合法可选null、历史证据缺口、分时映射受限 | 当前已匹配型号的三价/规格可核验；write null不阻断，历史和分时受限组只报告，不添节假日/时区字段 |
| elevenlabs | 各型号 `minimum_seconds` / `minimum_characters`、字符计数/credits规则与原价套餐映射未逐条核实 | 实际音频计费条件待证 | 每秒/字符单价来源可接入；声称完整音频计费可写前须核对实际必需条件。context/max/cache对这些分支不适用，不计为缺口；CNY无证据不写 |
| google | 本轮相关官方价格/规格入口未成功，未取得各型号 `tiers`/image原价、context/max、模态的当前对应证据 | 抓取失败，不是已证明字段未公布 | 结构可表达，先补证再写；已存cache数字不能当官方证据，小时存储费也不能映射write；不强求CNY |
| meituan | `longcat-2.0` 的精确 `context_window`、`max_tokens`、完整模态对应尚未核实；所查原价表未给独立 `cache_write_price` | 规格待证，可选write未单列 | 已取到两币种原价三项可比较；write null保留；新型号完整条目所需规格不能由2.0表或宣传推定 |
| minimax | 所查缓存材料未给当前文本型号独立 `cache_write_price`；各历史版的 `max_tokens` 与现行API映射、音频最小计费规则未逐条证实 | 可选写价缺口、型号/音频条件待证 | 已有常规input/output/read及图片/音频来源可接入；write null保留，已有数值不清空；待证组不写 |
| moonshot | `kimi-k3.1-pro-highspeed` 的独立最大输出/模态尚未完整核实；旧K2型号未逐条完成全部规格/价格证据；`cache_write_price` 的TTL选择与 `max_tokens` 推理含义待映射 | 型号子集/字段语义待证 | K3/K3.1 Pro有价证据可继续；不能把两种TTL塞同一write或向旧型号继承；有数字不等于语义已验收 |
| openai | 主价格文档403；替代页面的API原价数字仍需逐型号列头对应，`context_window`/`max_tokens`/modalities及各图片/音频必需价未逐条完成证据链 | 访问限制与解析/对应未完成 | 有官方入口但暂不能声明36条自动可写；仅取得某型号USD原价时不要求CNY；现有可选cache null不构成额外拒绝 |
| stepfun | `step-3.5-flash` 的context/max、`step-1o-turbo-vision` 的max尚无已核定可写整数；独立 `cache_write_price` 未在所查表单列 | 存量允许null、可选写价缺口、规格待证 | 可核验已有普通原价三项；旧null原样保留。`step-5-preview` 账户费率条件需核对，不能把旧账户价当统一原价 |
| tencent | 本轮未证实USD分支；`context_window`/`max_tokens` 的1M/64k整数口径待确认；独立write列为“-”无数值 | 币种缺口、单位待证、可选write无单价 | Hy4等CNY原价可核验；不写USD、不换汇，write null保留；只改有证据且获准组，旧型号另补证 |
| xai | 本轮价格/模型入口超时，未取得各版本原价、精确context/max及image分支所需价格的当前完整证据 | 抓取失败 | 先补官方证据，再逐型号判写；write null允许，CNY缺证据不否决有证据USD，不能据此声称9条全部可写 |
| xiaomi | 过滤限时免费后，当前3款v2.6的常规 `cache_write_price` 未取到；context整数口径、max_tokens与生成参数定义仍需确认 | 活动已排除、常规写价待证、规格语义待证 | input/output/read常规价仍可核验；write null保留、不改0；规格未确认则不改相应字段，不把活动当缺口的补值 |
| zhipu | 所查价格的“缓存存储限时免费”不能提供常规 `cache_write_price`；`glm-ocr.max_tokens` 与部分旧型号的精确限制尚未核实 | 活动/额外费用已过滤，可选写价与规格待证 | 已取得的适用原价组可核验；write和OCR旧null保留；不得用存储免费或活动价写0，另一币种待证不自动否决 |

由此可见，**本轮仍没有完整来源证据链的主要厂商是 Google、Anthropic、xAI，OpenAI 尚有API原价/型号映射缺口**；其余多数是型号或字段子集待证，并非整个vendor不能接入。DeepSeek、智谱、阶跃等“未单列write”是可保留null的可选项问题，不应伪装成必需字段失败；音频最小计费、真实必需原价或身份映射缺失则必须明确报告，不能用“允许null”放过。

## 六、几个决定实际交付范围的具体例子

### 6.1 DeepSeek：允许 null 后仍不能忽略分时条件

现有 4 条模型、8 个币种 tier 全部 write=null。官方缓存说明描述默认启用、命中/未命中输入 token；官方价格表明确列出 input/output/cache hit。三项价格就可以构成有依据的价格组，没必要为了 write 去找一个不存在于已查表格的单价。

当前英文定价的 off-peak Flash 三价为 **0.15 / 0.6 / 0.003 USD/百万 tokens**（输入/输出/命中），与对应存量基本价一致；peak 为各自两倍。可以报告核验结果，而不是因 write=null 报整模型不完整。

但目前官网还明确：

- `deepseek-flash` 对应 DeepSeek-V4.1-Flash-1017；catalog 的 `deepseek-v4.1-flash` 需要经过配置的身份/版本映射，不能只按名字近似匹配。
- 高峰为工作日 UTC 01:00–04:00、06:00–10:00，**排除中国公共节假日**。现有 schedule 只有北京时间两段、周一至周五和 factor=2，没有节假日字段或显式时区。
- `deepseek-v4-flash` 已属于被新模型承接的历史别名，`deepseek-v3.2` 不在当前这张主价格表；不能用当前 Flash 表自动复写旧型号的全部规格与定价，也不自动删除旧模板。

因此：基本价/规格事实可自动收集和比较，当前规则获准且已核验身份的非结构更新才可推进。现有 schedule 无法完整表达官网条件时只报告，不添加字段或改变规则；不宣称完整分时覆盖。当前 demo 的 schedule 阻断不得删除绕过。

### 6.2 腾讯：此前是抓取解码问题，不是字段不存在

本次响应虽然请求了 identity，原始字节仍为 gzip。解压后价格页有完整表头：输入、输出、缓存命中、缓存写入5min、缓存写入1h。例如 Hy4 flash 的 CNY 原价为 0.5 / 2 / 0.02，写入两列为“-”；这可支持维护三项价格并保留现有 write=null，不应把“-”推成 0。

规格页列出了上下文、最大输入、最大输出和能力；Hy4 preview 还标注了2026-12-07下线。价格页仍列它不能证明继续可用，仅报告不删除。Hy4/Hy4 flash 页面活动信息过滤，始终只选原价，不提供“切换到折扣价”的维护路径。

### 6.3 小米：现有 3 款 v2.6 就在 catalog 中

当前价格页列出 `mimo-v2.6-pro`、`mimo-v2.6-flash`、`mimo-v2.6-pro-ultraspeed`；全量扫描确认 **这 3 款已经包含在现有 7 条里**，不是待新增的 3 个型号。上一版把它们与存量当成不同集合的描述不准确，应改为“现有 7 条中的当前可核验子集”。

官方API最大生成上限为131072，存量三款max_tokens为128000；需确认推理token语义后才提出规格修改。context只写1M时不猜整数。write目前为null，页面限时免费属于活动，过滤、不作为0的证据；常规写入价待证，旧null保留。

### 6.4 美团：旧型号有价格，不等于能替新型号补价格

`long-cat-2.0` 入口返回的两币种表混排原价和折扣，本流程只取原价列，丢弃活动价格；现有型号正是 `longcat-2.0`。快速开始提到2.5不否决2.0原价核验，但也不能拿2.0价新增2.5。价格组可维护与新型号完整取证是两个判断。

### 6.5 音频/图片/embedding：按已有结构维护

ElevenLabs 的 ASR 文件已有 `audio_billing_mode=per_second`、`price_per_second`、`minimum_seconds`；TTS 已有 per_character 的价格和最小字符数。因此旧版“非 token 不适用，所以不能维护”需要取消。真正要验证的是套餐/单位、最低用量、取整与字符计数，不能只取网页一个价格就放行。

阿里图片已有 image.default、by_size、input.default；embedding 已有 output_price=0、context/max=null。它们不需要补齐文本缓存四价，但仍须验证所改尺寸/质量键和价格的对应关系。实际费用若引入当前结构无法表达的参数维度，应报告 schema_mismatch，不能为了继续自动化将其折算成随意的默认价。

## 七、现有 demo 的能力限制不能写成“来源不可得”

| 现有实现 | 实际限制 | 现有约束下的处理，不改规则 |
| --- | --- | --- |
| sources 仅配置 `deepseek-pricing` | 尚未接入 15 家采集 | 按厂商/地区/profile 配置官方来源，gh-aw＋Codex 使用工具取证 |
| policy 只允许 anthropic.json、deepseek.json | 其他文件即使有证据也不能由当前 demo 更新 | 可采集/比较并交付报告；不扩大白名单、不承诺已可自动写入 |
| live_structure_enabled=false | live 新增/结构变化未启用 | 只形成事实/建议，不开启开关，不宣称已自动新增 |
| 常规分支要求旧值为有限数字 | null→数字、缺键补全不走常规更新；观察类型也没有独立的 null 语义变更协议 | 保留 null；补全/清除只报告，不改规则开放 |
| 常规价格分支拒绝 schedule、audio/image mode | JSON 能表示这些形态，但当前自动更新不支持 | 采集并比较原有分支，只报告被禁止的写入，不转换分支或删检查 |
| validateNewModel 只支持正整数规格、纯 text、单 tier、仅 input/output | 该新增分支不等于完整 catalog schema，也不接受含 cache 键的新条目 | 严格运行现有新增规则，未支持类型不写，不通过改校验放行 |
| 更新分支检测到 ×7/换算文案就要求关联结构提案 | 有证据的单一币种可能仍被当前实现阻断 | 不联动换汇、不删旧分支、不改 policy；报告“币种证据已齐，当前操作受限” |

gh-aw＋Codex 可自主抓取、补证、编写与修复候选解析器；Python 按这些**类型化的规则**验收。仅将“所有值必须非 null”改成“不检查 null”仍然不够，必须保留必需价、身份、单位、范围和文本 diff 检查。

## 八、实施边界、交付与设计同步

持续保留：原价/常规分时价格驱动发现，活动价不采集；源端额外字段过滤，JSON结果结构不变；GET models只辅助规格/身份；不自动删除Model；Provider人工维护；官方证据；获准字段定点编辑，CRLF/键序/行内格式保持；完整文件、最小diff、draft PR与人工合并。代码/依赖变更与数据变更分别审查。

报告按“厂商 → 模型 → 币种 → 计费 profile → 字段/档位”记录结果；将有证据的事实、未改字段、可选 null、结构阻断和源访问失败分开。新增、更新、未变化、待审核均是可交付状态。不要用“有15家”推导“208条每次都更新”，也不要把无法表达的收费条件隐藏在 null 中。

桌面 `Github AW 实现.md` 已在本轮同步：严格沿用现有 JSON 规则与结构、合法 null/缺省、至少一个币种有证据即可进入写入判定、无证据币种不写不换汇，以及现有 policy 限制。gh-aw＋Codex 引擎、官方证据和最小编辑要求保留；不再使用“双币种四价全部非空”的旧设计，也不改任何项目规则来迎合来源。

复核材料：全量只读扫描 `scan.json` 保留了每个 catalog 文件的 SHA-256、模型类型/profile、字段统计；同日官方响应清单和快照记录成功、失败及最终 URL。腾讯原始 gzip 字节与解压后的 HTML 分别保存，不能用未解压的乱码文本判缺失。旧统计中的 53/66 仅为价格数值填充量，已不作为可维护率使用。

## 九、各厂商官方价格、规格与缓存 URL

以下列出来源入口，**列入清单不等于本轮每个 URL 都访问成功**。除明确说明已取到的响应外，其余可作为 Agent 的补证入口；不要把 models API 当成独立价格来源。CNY/USD、平台、区域、型号版本与套餐范围需分别核验。

### 9.1 阿里云 / aliyun

- 国内价格：https://help.aliyun.com/zh/model-studio/model-pricing
- 国际价格：https://www.alibabacloud.com/help/en/model-studio/model-pricing
- 模型索引：https://help.aliyun.com/zh/model-studio/models
- 规格示例：https://help.aliyun.com/zh/model-studio/qwen3-7-max 、https://help.aliyun.com/zh/model-studio/qwen3-7-plus
- 缓存规则：https://help.aliyun.com/zh/model-studio/context-cache
- qwen4 显式缓存：https://help.aliyun.com/zh/model-studio/explicit-cache-qwen4

### 9.2 OpenAI / openai

- API 定价主入口：https://developers.openai.com/api/docs/pricing （本轮403）
- 官方替代价格入口：https://openai.com/api/pricing/ （本轮跳转 https://openai.com/business/pricing/#api ，返回内容包含内嵌 API 价格，须定位具体区块）
- 模型规格：https://developers.openai.com/api/docs/models
- Prompt caching：https://developers.openai.com/api/docs/guides/prompt-caching
- 更新记录：https://developers.openai.com/api/docs/changelog

### 9.3 Google / google

- Gemini API 定价：https://ai.google.dev/gemini-api/docs/pricing
- 模型规格：https://ai.google.dev/gemini-api/docs/models
- 缓存计费与能力：https://ai.google.dev/gemini-api/docs/caching
- 更新记录：https://ai.google.dev/gemini-api/docs/changelog
- 本轮相关价格入口请求超时，以上是待补证渠道；Vertex 另属服务范围，不能直接替代 Gemini API 价格。

### 9.4 Anthropic / anthropic

- API 定价：https://platform.claude.com/docs/en/about-claude/pricing
- Markdown 入口：https://platform.claude.com/docs/en/about-claude/pricing.md
- 模型规格：https://platform.claude.com/docs/en/about-claude/models/overview
- 缓存规则：https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- 本轮新入口超时，旧 docs 路由曾跳地区不可用页；补证时核实 API 范围与5m/1h，不能用订阅套餐页代替。

### 9.5 字节 / bytedance

- 国内定价：https://ark.volcengine.com/region:cn-beijing/docs/model-pricing.md
- 模型目录与 markdownUrl：https://ark.volcengine.com/models.json
- 单模型文档模式：https://ark.volcengine.com/models/{name}.md （使用目录实际返回的名称/链接）
- 文档索引：https://ark.volcengine.com/llms.txt
- BytePlus 定价入口：https://docs.byteplus.com/en/docs/ModelArk/model-pricing.md （本轮超时）
- 另一文档路由：https://docs.byteplus.com/docs/en/modelark/model-pricing.md （需验证当前跳转与内容）

### 9.6 MiniMax / minimax

- 国内现行价格：https://platform.minimax.cn/docs/pricing/overview.md
- 原入口：https://platform.minimaxi.com/docs/guides/pricing-paygo.md （本轮同日已见跳到现行价格）
- 国际现行价格：https://platform.minimax.io/docs/pricing/overview.md （本轮成功取得）
- 模型规格索引：https://platform.minimaxi.com/docs/guides/models-intro.md
- 缓存规则：https://platform.minimaxi.com/docs/api-reference/text-prompt-caching.md
- 文档索引：https://platform.minimaxi.com/docs/llms.txt 、https://platform.minimax.io/docs/llms.txt

### 9.7 智谱 / zhipu

- 国内定价：https://docs.bigmodel.cn/cn/guide/start/pricing.md
- 国际定价：https://docs.z.ai/guides/overview/pricing.md
- 模型规格：https://docs.bigmodel.cn/cn/guide/start/model-overview.md
- 国内/国际索引：https://docs.bigmodel.cn/llms.txt 、https://docs.z.ai/llms.txt
- 发布记录：https://docs.bigmodel.cn/cn/update/new-releases.md
- 缓存存储说明已含在上述价格页中，不能只截“免费”两个字映射 write=0。

### 9.8 ElevenLabs / elevenlabs

- API 价格：https://elevenlabs.io/pricing/api
- 模型规格：https://elevenlabs.io/docs/models
- 更新记录：https://elevenlabs.io/docs/changelog
- 模型 API：https://api.elevenlabs.io/v1/models （需要相应鉴权，仅辅助规格/身份）
- 取证时记录具体套餐、credits/字符/时长单位和最低用量，不把订阅总价当作每字符价。

### 9.9 xAI / xai

- 定价：https://docs.x.ai/developers/pricing
- 模型规格：https://docs.x.ai/developers/models
- 旧模型入口：https://docs.x.ai/docs/models
- 更新入口：https://docs.x.ai/docs/release-notes
- 本轮相关入口超时；Markdown 后缀不保证在该站可用，需继续官方渠道补证。

### 9.10 Moonshot / moonshot

- 国内定价 HTML：https://platform.kimi.com/docs/pricing/chat
- 国际定价 HTML：https://platform.kimi.ai/docs/pricing/chat
- 模型索引：https://platform.kimi.com/docs/models.md
- K3 规格：https://platform.kimi.com/docs/guide/kimi-k3-quickstart.md
- K3.1 Pro 规格：https://platform.kimi.com/docs/guide/kimi-k3-1-pro-quickstart.md
- 缓存规则：https://platform.kimi.com/docs/guide/context-caching.md 、https://platform.kimi.ai/docs/guide/context-caching.md
- 官方索引：https://platform.kimi.com/docs/llms.txt
- 定价 `.md` 本轮表格为空，HTML 内嵌数据有表头及 rows，不能仅换域名或猜 chat-k3 子页路径。

### 9.11 小米 / xiaomi

- 同页双币种价格：https://mimo.mi.com/docs/zh-CN/price/pay-as-you-go.md
- 模型规格：https://mimo.mi.com/docs/en-US/quick-start/summary/model.md
- 精确生成参数：https://mimo.mi.com/docs/en-US/api/chat/openai-api-post.md
- 图片理解：https://mimo.mi.com/docs/en-US/quick-start/usage-guide/multimodal-understanding/image-understanding.md
- 音频理解：https://mimo.mi.com/docs/en-US/quick-start/usage-guide/multimodal-understanding/audio-understanding.md
- 视频理解：https://mimo.mi.com/docs/en-US/quick-start/usage-guide/multimodal-understanding/video-understanding.md
- 官方索引：https://mimo.mi.com/llms.txt

### 9.12 腾讯 / tencent

- 国内价格：https://cloud.tencent.com/document/product/1823/130055
- 国内规格：https://cloud.tencent.com/document/product/1823/130051
- 国际价格入口：https://www.tencentcloud.com/document/product/1823/130055 （待有效正文核验）
- 国内本轮两页成功取到 gzip 响应并解压；只提取腾讯自有型号的对应表，不把同平台第三方模型混入。

### 9.13 DeepSeek / deepseek

- CNY 价格与规格：https://api-docs.deepseek.com/zh-cn/quick_start/pricing.md
- USD 价格与规格：https://api-docs.deepseek.com/quick_start/pricing.md
- 缓存规则：https://api-docs.deepseek.com/guides/kv_cache.md
- 视觉能力：https://api-docs.deepseek.com/guides/vision.md
- 更新记录：https://api-docs.deepseek.com/zh-cn/updates/
- 站点地图：https://api-docs.deepseek.com/sitemap.xml
- 主价格表包含高峰/空闲条件与历史别名脚注，需与表头一起保存。

### 9.14 阶跃 / stepfun

- 国内定价：https://platform.stepfun.com/docs/zh/guides/pricing/details.md
- 国际定价：https://platform.stepfun.ai/docs/en/guides/pricing/details.md
- 模型规格：https://platform.stepfun.com/docs/zh/guides/models/list.md
- 价格调整公告：https://platform.stepfun.com/docs/zh/announcements/step-5-preview-price-adjustment.md
- 模型下线：https://platform.stepfun.com/docs/zh/guides/models/deprecations.md
- 官方索引：https://platform.stepfun.com/docs/llms.txt

### 9.15 美团 / meituan

- 现有 longcat-2.0 双币种定价：https://longcat.chat/platform/docs/zh/pricing/long-cat-2.0
- 文档/支持模型入口：https://longcat.chat/platform/docs/zh/
- FAQ：https://longcat.chat/platform/docs/zh/faq
- 本轮定价 HTML 成功且包含原价/限时折扣；给入口追加 `.md` 曾返回错误，不能假定所有文档站都支持此方式。

### 9.16 七个空文件厂商的后续调研入口

这些仅是后续来源线索，本轮没有非空模型或新增验证，不纳入前文覆盖结论，也不授权自动新增厂商。

| 空文件厂商 | 官方价格/模型入口 |
| --- | --- |
| baichuan | https://platform.baichuan-ai.com/prices 、https://platform.baichuan-ai.com/docs-v2/api |
| baidu | https://cloud.baidu.com/doc/qianfan/s/wmh4sv6ya 、https://cloud.baidu.com/doc/qianfan/s/Kmh4stnjp |
| cohere | https://docs.cohere.com/docs/models （价格可沿具体模型页补证） |
| meta | https://www.llama.com/models/ 、https://llama.developer.meta.com/docs/pricing （需核实当前可访问范围） |
| mistral | https://docs.mistral.ai/getting-started/models/models_overview/ （沿模型卡寻找价格） |
| perplexity | https://docs.perplexity.ai/guides/pricing 、https://docs.perplexity.ai/docs/agent-api/models |
| stability | https://docs.stability.ai/pricing 、https://docs.stability.ai/api-reference |
