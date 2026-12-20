"""Refund rules for paid orders."""
from dataclasses import dataclass


class RefundError(Exception):
    def __init__(self, code: str, status: int = 400):
        super().__init__(code)
        self.code = code
        self.status = status


@dataclass
class Order:
    id: str
    paid: int  # amount actually paid, in cents
    refunded: int = 0  # amount already refunded, in cents


def refund(order: Order, amount: int) -> Order:
    """Refund part or all of an order."""
    if amount <= 0:
        raise RefundError("REFUND_AMOUNT_INVALID", status=422)
    order.refunded += amount
    return order
