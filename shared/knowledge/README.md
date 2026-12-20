# 北辰云商 知识语料

企业内部资料的离线副本，供 ShipCycle 知识服务入库与评估使用。每个 Markdown 文件是**一份可检索的文档**，目录名即项目 key 的小写（`pay/` → 项目 `PAY`）。

## 文件格式

文件顶部是逐行的 front matter，从第一行 `---` 开始，到下一行 `---` 结束；正文从 front matter 之后的第一行起算行号（第 1 行）。

```text
---
slug: refund-rules
title: 退款业务规则
doc_type: other
version: 2026.11
status: active
min_role: viewer
source_uri: wiki://pay/refund-rules
---
```

| 字段 | 取值 | 说明 |
|---|---|---|
| `slug` | `^[a-z0-9][a-z0-9-]{1,63}$` | 项目内唯一；评估问题集的 `gold.doc` 用它指向文档 |
| `title` | 任意文本 | 展示用标题 |
| `doc_type` | `api_spec` / `db_dictionary` / `coding_standard` / `incident` / `other` | 类型筛选 |
| `version` | 任意短文本，如 `2026.11` | 文档版本 |
| `status` | `draft` / `active` / `deprecated` | **只有 `active` 参与检索** |
| `min_role` | `viewer` / `developer` / `maintainer` / `owner` | 读取该文档所需的最低项目角色 |
| `source_uri` | 任意文本，可空 | 来源标识 |

`slug`、`title`、`doc_type`、`version`、`status`、`min_role` 必填；缺少任一字段时导入失败。

正文用 `#`～`######` 分级标题组织。导入时按标题切分为片段，片段记录标题路径（如 `3 错误响应 > 3.2 错误码`）与正文行号；检索命中后可以据此定位原文。

## 目录

```text
shared/knowledge/
├── pay/                              支付中心 PAY
│   ├── api-standards.md              支付中心 REST API 规范
│   ├── db-dictionary.md              支付中心数据库字典
│   ├── coding-standards.md           后端编码规范
│   ├── refund-rules.md               退款业务规则
│   ├── incident-2026-09-duplicate-refund.md  故障复盘：2026-09 重复退款
│   ├── settlement-secrets.md         对账与密钥管理 SOP（maintainer 专属）
│   ├── refund-api-v1-deprecated.md    旧版退款接口 v1（已废弃）
│   ├── refund-v2-draft.md            退款接口 v2 重构草案（未定稿）
│   └── eval/questions.json           评估问题集
├── mall/                             商城前台 MALL
│   └── product-api-standards.md      商城商品 API 规范
└── log/                              物流履约 LOG
    └── waybill-status.md             物流运单状态字典
```

## 每份文档的用途与权限意图

| 文件 | 类型 | 状态 | 最低角色 | 用途 |
|---|---|---|---|---|
| `pay/api-standards.md` | `api_spec` | active | viewer | 路径、分页、错误结构、幂等与数值约定；接口设计类问题的首要依据 |
| `pay/db-dictionary.md` | `db_dictionary` | active | viewer | 订单与退款表字段、金额口径；「可退余额怎么算」类问题的依据 |
| `pay/coding-standards.md` | `coding_standard` | active | viewer | 分层、错误码集中定义、测试覆盖、合并前检查 |
| `pay/refund-rules.md` | `other` | active | viewer | 退款金额上限、多次部分退款、退款落库规则 |
| `pay/incident-2026-09-duplicate-refund.md` | `incident` | active | viewer | 重复退款故障的根因与修复措施 |
| `pay/settlement-secrets.md` | `other` | active | **maintainer** | 对账密钥轮换与保管；developer 检索不到，用于验证角色过滤 |
| `pay/refund-api-v1-deprecated.md` | `api_spec` | **deprecated** | viewer | 旧版退款接口；验证废弃文档不参与检索 |
| `pay/refund-v2-draft.md` | `api_spec` | **draft** | viewer | 未定稿的 v2 草案，含与现行规范冲突的说法；验证草案不参与检索 |
| `mall/product-api-standards.md` | `api_spec` | active | viewer | 商城 SKU 与公网只读约定；验证跨项目隔离 |
| `log/waybill-status.md` | `db_dictionary` | active | viewer | 运单状态枚举；验证跨项目隔离 |

## 评估问题集

`<项目>/eval/questions.json` 的结构：

```json
{"project": "PAY", "questions": [
  {"id": "q1", "question": "问句", "k": 5, "as_login": "daniel",
   "gold": [{"doc": "refund-rules", "heading": "退款金额"}],
   "required_facts": ["REFUND_AMOUNT_EXCEEDED"], "forbidden_facts": ["500"],
   "forbidden_docs": [], "expect_gap": false, "expect_denied": false}
]}
```

- `as_login`：以哪个身份检索（缺省为发起评估的人）。非成员时该题记为「被拒绝」。
- `gold`：命中依据。命中片段所属文档的 `slug` 等于 `doc`，且 `heading` 出现在标题路径里，即算找到这条依据。
- `expect_gap`：期望检索返回知识缺口（资料确实不存在，或对当前身份不可见）。
- `expect_denied`：期望以非成员身份被拒绝。
- `forbidden_docs`：这些文档的任何命中都算泄漏。
- `required_facts` / `forbidden_facts`：答案级检查用，检索评估阶段只留档不打分。

评估在种子语料上的基线：`leak_count = 0`、`gap_accuracy = 1.0`、全部题目通过。阈值与措辞相关，改动语料后需重跑 `POST /projects/PAY/knowledge/eval` 复核。

## 导入

```bash
cd versions/v2-knowledge/reference
python -m shipcycle.seed      # 幂等：新增 / 内容变更重建 / 未变跳过
```

导入使用当前 Embedding 适配器（默认 `EMBEDDING_PROVIDER=fake`，离线可用）。更换 embedding 模型后需要重新导入，片段向量不会自动迁移。
