---
slug: product-api-standards
title: 商城商品 API 规范
doc_type: api_spec
version: 2026.11
status: active
min_role: viewer
source_uri: wiki://mall/product-api-standards
---

# 商城商品 API 规范

商城前台（MALL）商品相关接口的约定，仅适用于商城项目。

## SKU 编码

- 商品 SKU 编码为 `SKU-` 前缀加 12 位数字，例如 `SKU-000123456789`。
- SKU 全局唯一，创建后不可修改；废弃商品保留 SKU 不复用。
- SKU 与支付订单里的 `sku` 字段使用同一编码，跨系统对账按 SKU 匹配。

## 接口约定

- 商品接口公网只读：`GET /api/v1/products` 与 `GET /api/v1/products/{sku}` 无需登录。
- 商品写接口只在后台开放，公网网关拒绝所有写方法。
- 列表分页同样使用 `page` 与 `page_size`，默认 20，最大 100。
- 商品价格以整数分表示，字段名 `price_amount`。

## 商品状态

- 状态取值 `draft` / `on_sale` / `off_shelf`。
- 只有 `on_sale` 的商品出现在公网列表。
- 下架商品仍可通过 SKU 查询详情，用于订单历史展示。

## 图片与描述

- 商品图片走 CDN，接口只返回相对路径。
- 描述文本长度上限 4000 字符。
- 价格变更保留历史记录，不覆盖旧价格。
