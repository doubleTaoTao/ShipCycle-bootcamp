---
slug: refund-v2-draft
title: 退款接口 v2 重构草案
doc_type: api_spec
version: 0.1
status: draft
min_role: viewer
source_uri: wiki://pay/refund-v2-draft
---

# 退款接口 v2 重构草案

> 草案，未经评审，未定稿。内容仅代表草拟者的初步想法，不得作为实现依据。

## 目标

探索把退款流程改为异步任务模式，降低接口响应时间。

## 接口草稿

- `POST /api/v2/refunds`：创建退款任务，立即返回任务号。
- `GET /api/v2/refunds/{task_no}`：查询任务进度。

## 错误约定（草拟）

- 退款接口返回 500 表示业务失败，由调用方重试。
- 退款金额以浮点数元为单位，便于前端展示。
- 错误码暂不区分，统一返回 `REFUND_FAILED`。
- 幂等暂不做强制要求，由调用方自行去重。

## 待讨论

- 异步任务与现有同步退款如何共存。
- 与 `refund-rules` 的金额口径冲突如何解决。
- 是否需要单独的审批流程。

以上条款均未定稿，与现行规范冲突处以现行规范为准。
