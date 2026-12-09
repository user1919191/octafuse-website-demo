# Live official-source inspection

Repository: user1919191/octafuse-website-demo
Base: bf258178234fcae400a48781b340f850e3208f28
Fingerprint: 20ae6b9569a9b33c22f266d51f563a95ad4009481c5f79f36cd882ac8d9de90e
Status: partial

## Proposed changes

| Object | Operation | Old | New | Evidence |
| --- | --- | --- | --- | --- |


## Evidence

- No changes

## Blocked / unverified

- deepseek-flash: Number/model identity not supported by cited block
- deepseek-flash: Number/model identity not supported by cited block
- deepseek-flash: Number/model identity not supported by cited block
- deepseek-flash: Number/model identity not supported by cited block
- deepseek-flash: Number/model identity not supported by cited block
- deepseek-flash: Number/model identity not supported by cited block
- deepseek-flash: Number/model identity not supported by cited block
- deepseek-flash: Number/model identity not supported by cited block
- deepseek-v4-pro: Number/model identity not supported by cited block
- deepseek-v4-pro: Number/model identity not supported by cited block
- deepseek-v4-pro: Number/model identity not supported by cited block
- deepseek-v4-pro: Number/model identity not supported by cited block
- deepseek-v4-pro: Number/model identity not supported by cited block
- deepseek-v4-pro: Number/model identity not supported by cited block
- deepseek-v4-pro: Number/model identity not supported by cited block
- deepseek-v4-pro: Number/model identity not supported by cited block
- Price schedule limitation: off-peak rates are half of peak rates; peak hours are 01:00 - 04:00 and 06:00 - 10:00 UTC, Monday through Friday, excluding Chinese public holidays (block-50). Downstream rules decide eligibility.
- Cache write price is not listed on the page; only cache hit (read) and cache miss (input) prices are provided.
- Legacy model names deepseek-v4-flash and deepseek-v4-flash-vision-exp are retired and served by DeepSeek-V4.1-Flash-1017 at Flash price (block-49); no separate observations created.
- No effective date is given for the listed prices; page states prices may vary and DeepSeek reserves the right to adjust them (block-69).
- Search & Fetch, File Parsing & OCR, and Speech pricing are per-request/per-page/per-character/hour and outside the model token fields; not extracted.

## Validation

See the exact-head workflow checks. This report does not claim CI or deployment succeeded. No automatic merge or production deployment.

## Debug run

[Open this Actions run and its artifacts](https://github.com/user1919191/octafuse-website-demo/actions/runs/48341914943)

Report-only PR: zero eligible catalog operations. Catalog data is unchanged.

## Normalized facts and comparison

Facts: 0; comparisons: 0; blocked: 16.

| Model | Field | Catalog before | Official normalized | Decision | Reason |
| --- | --- | --- | --- | --- | --- |
| — | — | — | — | No comparable facts | See unverified entries |

## Inspect each stage

Download the run artifacts and open these paths:

1. catalog-evidence: debug/01-evidence/*/response.html, metadata.json, blocks.json, evidence.md.
2. catalog-observations: debug/02-agent/system-prompt.md, user-input.json, request.json, response-content.json, response-meta.json. Authorization and hidden reasoning are excluded.
3. catalog-validation: debug/03-parse/observations.json, facts.json, comparison.json, issues.json.
4. catalog-validation: debug/04-diff/catalog.patch plus before/after files; debug/05-validation/ checks.
5. catalog-publish-result: actual PR URL and head SHA.

This report describes this run only. A source fetch, LLM extraction, data validation, PR CI and external deployment have separate outcomes.
