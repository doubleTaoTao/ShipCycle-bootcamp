---
slug: db-dictionary
title: 支付中心数据库字典
doc_type: db_dictionary
version: 2026.10
status: active
min_role: viewer
source_uri: wiki://pay/db-dictionary
---

# 支付中心数据库字典

支付中心的核心表与关键字段口径。字段名以数据库实际列名为准，金额一律为整数分。

## pay_orders

订单主表，一行代表一笔支付订单。

- `id`：订单主键，字符串。
- `order_no`：对外订单号，唯一。
- `paid_amount`：实付金额，整数分。用户实际支付到达的总金额，不含优惠券抵扣。
- `refunded_amount`：已退金额，整数分。该订单累计成功退回的金额，退回成功时累加。
- `status`：订单状态，取值 `pending` / `paid` / `refunding` / `closed`。
- `paid_at`：支付完成时间，RFC 3339；未支付时为空。
- `created_at`：创建时间。

## 可退余额

可退余额 = `paid_amount - refunded_amount`，即实付金额减去已退金额。

- 可退余额不单独存列，按公式实时计算，避免双写不一致。
- 所有退回金额的上限校验都使用这个口径。
- 实付金额、已退金额、可退余额三个词在代码、响应与报表里含义固定，以本节为准。

## pay_refunds

退单表，一行代表一次退单请求（含失败）。本节列出与退款相关的数据库字段。

- `id`：主键。
- `refund_no`：退单号，对外展示用，唯一。
- `order_id`：关联 `pay_orders.id`。
- `amount`：本次退单金额，整数分。
- `status`：取值 `created` / `processing` / `succeeded` / `failed`。
- `failure_code`：失败原因，与失败码同名字符串；成功时为空。
- `idempotency_key`：幂等键，唯一约束，用于拦截重复提交。
- `created_at` / `finished_at`：创建与完成时间。

只有 `status = succeeded` 的退单计入 `pay_orders.refunded_amount`；`failed` 与 `processing` 不影响余额。

## pay_order_items

订单明细表，一行代表一个条目。

- `order_id`：关联 `pay_orders.id`。
- `item_code`：条目代码。
- `quantity`：数量。
- `item_amount`：该行金额，整数分。
- 明细金额之和应等于 `paid_amount`；不一致视为脏数据，需要人工核对。

## pay_channel_files

渠道文件登记表。

- `provider`：渠道标识。
- `business_date`：账期，日期字符串。
- `file_checksum`：文件校验值。
- `status`：`uploaded` / `matched` / `differed`。
- 差异不从本表删除，保留历史以便追溯。
