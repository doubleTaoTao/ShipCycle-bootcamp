"""Demo data for 北辰云商. Idempotent: run as often as you like (python -m shipcycle.seed)."""
from sqlalchemy import select

from shipcycle.store.db import new_session
from shipcycle.store.tables_core import Org, Project, ProjectMember, User

ORG = ("org_beichen", "BEICHEN", "北辰云商")
USERS = [  # id, login, name
    ("usr_henry", "henry", "Henry"),
    ("usr_daniel", "daniel", "Daniel"),
    ("usr_oliver", "oliver", "Oliver"),
    ("usr_guest", "guest", "Guest"),  # deliberately in no project: used to demo 403
]
PROJECTS = [  # id, key, name, description, owner
    ("prj_pay", "PAY", "支付中心", "收单、退款、对账", "usr_henry"),
    ("prj_mall", "MALL", "商城前台", "商品、购物车、下单", "usr_henry"),
    ("prj_log", "LOG", "物流履约", "仓配、运单、签收", "usr_henry"),
]
MEMBERS = [  # project_id, user_id, role
    ("prj_pay", "usr_henry", "owner"), ("prj_pay", "usr_oliver", "maintainer"), ("prj_pay", "usr_daniel", "developer"),
    ("prj_mall", "usr_henry", "owner"),
    ("prj_log", "usr_henry", "owner"),
]


def seed() -> dict:
    s = new_session()
    added = {"orgs": 0, "users": 0, "projects": 0, "members": 0}
    try:
        if s.get(Org, ORG[0]) is None:
            s.add(Org(id=ORG[0], code=ORG[1], name=ORG[2]))
            added["orgs"] += 1
        s.flush()
        for uid, login, name in USERS:
            if s.get(User, uid) is None:
                s.add(User(id=uid, org_id=ORG[0], login=login, name=name))
                added["users"] += 1
        s.flush()
        for pid, key, name, desc, owner in PROJECTS:
            if s.get(Project, pid) is None:
                s.add(Project(id=pid, org_id=ORG[0], key=key, name=name, description=desc, owner_id=owner))
                added["projects"] += 1
        s.flush()
        for pid, uid, role in MEMBERS:
            exists = s.scalar(select(ProjectMember).where(ProjectMember.project_id == pid,
                                                          ProjectMember.user_id == uid))
            if exists is None:
                s.add(ProjectMember(project_id=pid, user_id=uid, role=role))
                added["members"] += 1
        s.commit()
    finally:
        s.close()
    return added


if __name__ == "__main__":
    print("seed:", seed())
