---
slug: waybill-status
title: 物流运单状态字典
doc_type: db_dictionary
version: 2026.08
status: active
min_role: viewer
source_uri: wiki://log/waybill-status
---

# 物流运单状态字典

物流履约（LOG）运单状态与字段口径，仅适用于物流项目。

## 运单状态枚举

- `created`：运单已创建，等待揽收。
- `picked_up`：已揽收，包裹在站点。
- `in_transit`：运输中，已离开揽收站点。
- `delivered`：已签收，终端状态。
- `returned`：已退回，终端状态。

状态只能按 `created → picked_up → in_transit → delivered` 或 `created → picked_up → in_transit → returned` 单向流转，不允许回退。

## waybill 表关键字段

- `waybill_no`：运单号，唯一。
- `order_no`：关联订单号。
- `status`：运单状态枚举。
- `picked_up_at` / `delivered_at`：揽收与签收时间，RFC 3339。
- `carrier`：承运商编码。
- `return_reason`：退回原因，仅 `returned` 时填写。

## 时效口径

- 揽收时效从运单创建到 `picked_up` 计算。
- 签收时效从 `picked_up` 到 `delivered` 计算。
- 超过 72 小时未更新的 `in_transit` 运单进入异常列表。

## 签收规则

- 签收需要记录签收人与签收时间。
- 代收点签收视为 `delivered`，后续取件不改变运单状态。
- 退回运单不重新进入运输流程，需要重新下单。
