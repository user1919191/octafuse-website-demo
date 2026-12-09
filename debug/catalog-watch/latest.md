# Live official-source inspection

Repository: user1919191/octafuse-website-demo
Base: 2de3b4748f9e3e35511bc85d7436ab6fe2addad5
Fingerprint: f839d6330e16526990609c45db632cdceed956ef52a95a8b671abe03533f8460
Status: no_change

## Proposed changes

| Object | Operation | Old | New | Evidence |
| --- | --- | --- | --- | --- |


## Evidence

- No changes

## Blocked / unverified

- Price schedule limitation: off-peak rates are half of peak rates; peak hours are 01:00 - 04:00 and 06:00 - 10:00 UTC, Monday through Friday, excluding Chinese public holidays (block-50). Catalog base mode is off-peak; downstream rules decide eligibility.
- Cache write price is not listed on the pricing page; only cache hit (read) and cache miss (input) prices are provided.
- Legacy model names deepseek-v4-flash and deepseek-v4-flash-vision-exp are retired and served by DeepSeek-V4.1-Flash-1017 at Flash price (block-49); no separate pricing rows exist for them.
- No effective date is given for the listed prices; page states prices may vary and DeepSeek reserves the right to adjust them (block-69).
- Search & Fetch, File Parsing & OCR, and Speech API prices are per-request/page/character/hour and outside the model token fields; not extracted as model observations.

## Validation

See the exact-head workflow checks. This report does not claim CI or deployment succeeded. No automatic merge or production deployment.

## Debug run

[Open this Actions run and its artifacts](https://github.com/user1919191/octafuse-website-demo/actions/runs/48343316418)

Report-only PR: zero eligible catalog operations. Catalog data is unchanged.

## Normalized facts and comparison

Facts: 16; comparisons: 16; blocked: 0.

| Model | Field | Catalog before | Official normalized | Decision | Reason |
| --- | --- | --- | --- | --- | --- |
| deepseek-v4.1-flash | context_window [standard] | 1000000 | 1000000 | unchanged |  |
| deepseek-v4.1-flash | max_tokens [standard] | 384000 | 384000 | unchanged |  |
| deepseek-v4.1-flash | usd.cache_read_price [off-peak] | 0.003 | 0.003 | unchanged |  |
| deepseek-v4.1-flash | usd.cache_read_price [peak] | — | 0.006 | not_comparable | Schedule-mode price retained as a fact; compare full schedule/calendar semantics with a dedicated adapter |
| deepseek-v4.1-flash | usd.input_price [off-peak] | 0.15 | 0.15 | unchanged |  |
| deepseek-v4.1-flash | usd.input_price [peak] | — | 0.3 | not_comparable | Schedule-mode price retained as a fact; compare full schedule/calendar semantics with a dedicated adapter |
| deepseek-v4.1-flash | usd.output_price [off-peak] | 0.6 | 0.6 | unchanged |  |
| deepseek-v4.1-flash | usd.output_price [peak] | — | 1.2 | not_comparable | Schedule-mode price retained as a fact; compare full schedule/calendar semantics with a dedicated adapter |
| deepseek-v4-pro | context_window [standard] | 1000000 | 1000000 | unchanged |  |
| deepseek-v4-pro | max_tokens [standard] | 384000 | 384000 | unchanged |  |
| deepseek-v4-pro | usd.cache_read_price [off-peak] | 0.022 | 0.022 | unchanged |  |
| deepseek-v4-pro | usd.cache_read_price [peak] | — | 0.044 | not_comparable | Schedule-mode price retained as a fact; compare full schedule/calendar semantics with a dedicated adapter |
| deepseek-v4-pro | usd.input_price [off-peak] | 0.66 | 0.66 | unchanged |  |
| deepseek-v4-pro | usd.input_price [peak] | — | 1.32 | not_comparable | Schedule-mode price retained as a fact; compare full schedule/calendar semantics with a dedicated adapter |
| deepseek-v4-pro | usd.output_price [off-peak] | 1.98 | 1.98 | unchanged |  |
| deepseek-v4-pro | usd.output_price [peak] | — | 3.96 | not_comparable | Schedule-mode price retained as a fact; compare full schedule/calendar semantics with a dedicated adapter |

## Inspect each stage

Download the run artifacts and open these paths:

1. catalog-evidence: debug/01-evidence/*/response.html, metadata.json, blocks.json, evidence.md.
2. catalog-observations: debug/02-agent/system-prompt.md, user-input.json, request.json, response-content.json, response-meta.json. Authorization and hidden reasoning are excluded.
3. catalog-validation: debug/03-parse/observations.json, facts.json, comparison.json, issues.json.
4. catalog-validation: debug/04-diff/catalog.patch plus before/after files; debug/05-validation/ checks.
5. catalog-publish-result: actual PR URL and head SHA.

This report describes this run only. A source fetch, LLM extraction, data validation, PR CI and external deployment have separate outcomes.
