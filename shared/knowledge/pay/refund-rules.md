---
slug: refund-rules
title: 退款业务规则
doc_type: other
version: 2026.11
status: active
min_role: viewer
source_uri: wiki://pay/refund-rules
---

# 退款业务规则

支付中心退单相关的业务口径，接口实现与客服操作都以本文为准。

## 退款金额

- 退款金额不得超过可退余额；可退余额按 `paid_amount - refunded_amount` 计算。
- 超额退回返回 422 与 `REFUND_AMOUNT_EXCEEDED`，余额保持不变。
- 退回金额必须为正整数分，0 与负数一律拒绝，返回 422 与 `REFUND_AMOUNT_INVALID`。
- 金额比较在整数分上完成，不做浮点换算。

## 多次部分退款

- 同一订单可多次部分退款，累计退回金额不得超过实付金额。
- 每次退回单独生成一条 `pay_refunds` 记录，不合并。
- 退回成功后累加 `pay_orders.refunded_amount`，累加与退单写入在同一事务内完成。
- 部分退回不影响订单剩余条目的状态推导，条目状态与退回金额分开维护。

## 退款落库

- 退回成功后写 `pay_refunds`：`refund_no`、`amount`、`status = succeeded`、`finished_at`。
- 退回失败保留记录，`status = failed` 并写 `failure_code`，不删除、不覆盖。
- 重复提交由 `idempotency_key` 唯一约束拦截，同一键返回首次结果。

## 客服操作

- 客服发起退回前先查可退余额，余额不足时提示用户而非强行提交。
- 退回完成后在会话里保留退单号，便于用户查询。
- 对同一订单的连续请求，优先复用已有幂等键，避免重复退回。
