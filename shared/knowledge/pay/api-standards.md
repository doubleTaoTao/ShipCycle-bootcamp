---
slug: api-standards
title: 支付中心 REST API 规范
doc_type: api_spec
version: 2026.11
status: active
min_role: viewer
source_uri: wiki://pay/api-standards
---

# 支付中心 REST API 规范

本文约定支付中心所有对外与内部 HTTP 接口的统一写法。新增接口、修改契约前先读本文；评审时按本文逐条对照。

## 1 命名与路径

- 路径使用复数名词，例如 `/api/v1/refunds`、`/api/v1/orders`，不用 `/api/v1/refund`。
- 资源层级用斜杠表达归属，例如 `/api/v1/orders/{order_id}/refunds`。
- 路径与查询参数一律蛇形命名（`page_size`、`order_id`），不使用驼峰。
- 版本前缀固定 `/api/v1`，破坏性变更走新版本前缀，不在同一路径上改语义。
- 动词不进路径：创建用 `POST`，更新用 `PUT` / `PATCH`，删除用 `DELETE`，查询用 `GET`。

## 2 分页与筛选

- 列表接口的分页参数固定为 `page` 与 `page_size`。
- `page` 从 1 开始，缺省 1。
- `page_size` 默认 20，最大 100；超过 100 按 100 处理，不报错。
- 时间范围筛选用 `created_from` / `created_to`，取值为 RFC 3339 时间字符串。
- 列表响应统一返回 `{"items": [...], "page": 1, "page_size": 20, "total": 137}`。
- 需要稳定排序时在文档里写明默认排序字段与方向，不依赖数据库默认顺序。

## 3 错误响应

### 3.1 错误结构

所有非 2xx 响应使用统一错误结构：

```json
{"error": {"code": "REFUND_AMOUNT_EXCEEDED", "message": "金额超过可退余额"}}
```

- `error.code` 是稳定标识，供调用方判断分支；`error.message` 面向人，允许中文，不保证稳定。
- 不在响应体里返回堆栈、SQL、内部路径。
- 校验失败的分支必须使用 422，不使用 400；400 只留给无法解析的请求体。

### 3.2 错误码

- 失败码使用大写下划线风格，例如 `REFUND_AMOUNT_EXCEEDED`、`REFUND_AMOUNT_INVALID`、`ORDER_NOT_FOUND`。
- 失败码在代码里集中维护，不在业务函数里手写字符串。
- 常见 HTTP 状态码映射：业务校验失败 422；鉴权失败 401；权限不足 403；资源不存在 404；并发冲突或已存在 409；服务内部错误 500。
- 幂等冲突返回 409，错误码 `DUPLICATE_REQUEST`。

## 4 幂等

- 所有会产生资金或状态变更的写操作，必须支持幂等请求头 `Idempotency-Key`。
- 调用方对同一次业务意图复用同一个 Key；服务端以 Key 做唯一约束，重复请求返回首次结果而不是再次执行。
- Key 长度 8～64，字符集 `[A-Za-z0-9_-]`。
- 缺少 `Idempotency-Key` 的资金类写操作一律拒绝，返回 422 与错误码 `IDEMPOTENCY_KEY_REQUIRED`。

## 5 数值与时间

- 金额以整数分表示，字段名以 `_amount` 结尾，不使用浮点数，避免精度损失。
- 时间使用 RFC 3339 字符串，服务端输出统一带 UTC 时区标记，例如 `2026-11-03T08:12:44Z`。
- 布尔字段用 `is_` / `has_` 前缀，避免与数量字段混淆。
- 枚举字段在文档里列出全部取值，新增取值视为兼容性变更。
