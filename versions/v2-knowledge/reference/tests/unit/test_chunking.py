from shipcycle.knowledge.chunking import chunk_markdown


def test_headings_build_path_and_line_numbers():
    body = "# 退款规范\n\n## 1 退款规则\n\n金额不能超过可退余额。\n\n## 2 错误码\n\n超额返回 REFUND_AMOUNT_EXCEEDED。\n"
    chunks = chunk_markdown(body)
    assert [c.heading_path for c in chunks] == ["退款规范 > 1 退款规则", "退款规范 > 2 错误码"]
    assert chunks[0].content == "金额不能超过可退余额。"
    assert (chunks[0].line_start, chunks[0].line_end) == (5, 5)
    assert (chunks[1].line_start, chunks[1].line_end) == (9, 9)


def test_empty_or_heading_only_body_yields_nothing():
    assert chunk_markdown("") == []
    assert chunk_markdown("# 只有标题\n\n## 还是没有正文\n") == []


def test_long_section_splits_at_paragraphs_under_limit():
    paras = [f"第{i}段" + "内容" * 60 for i in range(6)]
    body = "# 规范\n\n" + "\n\n".join(paras) + "\n"
    chunks = chunk_markdown(body, max_chars=400)
    assert len(chunks) >= 2
    assert all(len(c.content) <= 400 for c in chunks)
    assert all(c.heading_path == "规范" for c in chunks)
    # every paragraph is preserved verbatim, in order
    joined = "".join(c.content.replace("\n\n", "") for c in chunks)
    assert joined == "".join(paras)


def test_single_oversized_paragraph_splits_with_overlap():
    line = "甲" * 50
    body = "# 长段\n\n" + "\n".join(line for _ in range(20)) + "\n"
    chunks = chunk_markdown(body, max_chars=200, overlap_chars=40)
    assert len(chunks) > 1
    assert all(len(c.content) <= 200 for c in chunks)
    assert chunks[0].content[-40:] == chunks[1].content[:40]  # overlap


def test_fenced_code_block_is_not_split_mid_block():
    code = "```python\n" + "\n".join(f"x{i} = {i}" for i in range(40)) + "\n```"
    body = "# 代码规范\n\n示例：\n\n" + code + "\n"
    chunks = chunk_markdown(body, max_chars=120)
    assert len(chunks) >= 1
    assert all(c.content.count("```") in (0, 2) for c in chunks)
