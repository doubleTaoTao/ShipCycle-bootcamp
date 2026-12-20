---
slug: refund-api-v1-deprecated
title: 旧版退款接口 v1（已废弃）
doc_type: api_spec
version: 1.4
status: deprecated
min_role: viewer
source_uri: wiki://pay/refund-api-v1-deprecated
---

# 旧版退款接口 v1（已废弃）

本文描述已下线的 v1 退款接口，仅作历史参考，不再作为实现依据。新接口见 `api-standards` 与 `refund-rules`。

## 接口定义

- `POST /pay/refund/create`：发起退款。
- 请求体：`order_no`、`refund_amount`（以元为单位的浮点数）。
- 响应体：`{"ret": 0, "msg": "ok"}`，失败时 `ret` 非 0。

## 错误码

- 旧版退款接口 v1 的 `REFUND_FAILED` 错误码用于表示所有退款失败场景，不区分具体原因。
- 超时、余额不足、渠道拒绝都返回 `REFUND_FAILED`，调用方无法区分。
- 该错误码已从新版接口中移除，新接口使用具体的业务错误码。

## 废弃说明

- v1 接口已于 2026-06 下线，调用方需迁移到 `/api/v1/refunds`。
- v1 的错误结构、金额单位（元）与幂等要求均与现行规范不一致。
- 本文保留用于历史故障排查，不再更新。
