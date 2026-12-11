# Model Watch V2

只在 `user1919191/octafuse-website-demo` 运行。网站 catalog 的字段、计费形态和 Provider 数据不变；Agent 的旧两文件写入限制由 V2 的类型合同与来源注册替代。旧 `collect/parse/prepare/publish` 仍保留用于旧 replay 回归，新工作流统一调用 `v2-*`。

## 执行

```sh
node scripts/model-watch/cli.mjs v2-inspect
node scripts/model-watch/cli.mjs v2-collect
node scripts/model-watch/cli.mjs v2-prepare
node scripts/model-watch/cli.mjs v2-check-baseline
```

候选格式为 `{"schema_version":2,"requests":[]}`。空 requests 读取 registry 的各定价视图；可选择具体 `{vendor,url}` 分批采集。`selected_models` 可限定本批操作，但覆盖报告始终保留其他模型的未处理状态，不能用缩小集合冒充全量完成。所有事实由可信 `tables.py` 重新解析官方表格；候选不能直接提交任意数值或补丁进入 catalog。

`.github/model-watch/registry.json` 保留每个语言/地区视图。先从定价页提取，不默认四处爬规格；语言只作为视图标记，实际币种必须由表格、单元格或邻近单位说明证明。国内/国际、不同币种分别取得证据，禁止换汇。补充官方页面可研究；未经 registry 定义计费范围的来源不能单独成为价格写入授权。

采集器还会跟随同一官方域、同产品路径中的中文/English 和 USD/CNY 链接（语言路径或 `lang/locale/currency` 参数），独立保存响应；不同产品、地区参数变化、外部域名不自动继承价格范围，需要 registry 分别登记。失败的一个视图不会抹掉另一视图取得的证据。

现有 null→官方数字可以修复，合法 cache null 保留；缺键和缺币种默认不补。完整新条目需要可信身份、模态、适用规格和至少一种完整价格结构；新文本模型缺上下文/输出证据不能添加。仅更新已存在的合法字段，Provider、vendor、模型 ID 和档位个数不改。

## 可信链路

Codex 采集、补证、调试候选解析器；独立 verify/publish 不执行 Agent 写的脚本，只取候选请求重新获取官方原始数据，以同一可信适配器重建事实和操作。Git 提交通过已有 `.gitattributes` 的 clean 规则生成 blob，验证远端树里的 blob OID；完整覆盖文件仍保持工作树 CRLF。当前数据 PR 不自动合并、部署。

## 能力与限制必须区分

V2 已有中英文 HTML/Markdown 表格、规格数字/null、完整 text/embedding 对象构造、普通单/多档 token 价格、按秒/字符和基础按张合同、独立币种、证据冲突和越界拦截。实际某页面是否可处理，以 `research/facts.json` 和 `coverage.json` 为准；generic adapter 并不意味着 15 家所有页面布局都已验收。

`adapter_missing/parse_failed` 表示实现/布局缺口；`fetch_failed` 表示访问失败；不应写成官方未提供。规格页和特殊图像/音频 Token、尺寸/质量、schedule 迁移仍需要具体类型的充分证据。现有 schedule 的节假日/时区如果不能精确表达则阻断价格组，不能忽略条件写入；规格可独立修复。不要用整体构建成功替代价格正确性。

产物包括原始响应、metadata、bundle、独立 facts、plan、覆盖、完整文件和 patch、Git/PR 回执。`changes_ready` 只表示有获准操作，不代表所有字段已修复。新增、更新和阻断分别统计。

验证：`npm run catalog-watch:test`、`npm run catalog-watch:validate`；数据候选还需要网站 build/check:site/API smoke。当前不把一次本地通过或 mock 发布称为远端 Agent 长期稳定。
