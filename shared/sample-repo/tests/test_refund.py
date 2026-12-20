import pytest

from orders.refund import Order, RefundError, refund


def test_partial_refund():
    o = refund(Order("o1", paid=1000), 300)
    assert o.refunded == 300


def test_rejects_non_positive_amount():
    with pytest.raises(RefundError) as e:
        refund(Order("o1", paid=1000), 0)
    assert e.value.code == "REFUND_AMOUNT_INVALID"
