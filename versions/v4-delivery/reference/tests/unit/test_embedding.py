import math

import pytest

from shipcycle.knowledge.embedding import EmbeddingError, FakeEmbedding, cosine


def test_fake_embedding_is_deterministic_and_normalised():
    e = FakeEmbedding()
    a1, a2 = e.embed(["退款金额上限校验"])[0], e.embed(["退款金额上限校验"])[0]
    assert a1 == a2 and len(a1) == 1024
    assert abs(math.sqrt(sum(x * x for x in a1)) - 1.0) < 1e-6
    assert e.model == "fake-hash-1024"


def test_fake_embedding_similar_text_scores_higher():
    e = FakeEmbedding()
    q, near, far = e.embed(["退款金额超过可退余额返回 REFUND_AMOUNT_EXCEEDED",
                            "退款金额超过可退余额时返回 422 和 REFUND_AMOUNT_EXCEEDED",
                            "运单签收状态与配送员签收时间"])
    assert cosine(q, near) > cosine(q, far) + 0.2


def test_cosine_zero_vector_is_zero():
    assert cosine([0.0, 0.0], [1.0, 0.0]) == 0.0


def test_cosine_dimension_mismatch_raises():
    with pytest.raises(EmbeddingError):
        cosine([1.0, 0.0], [1.0, 0.0, 0.0])
