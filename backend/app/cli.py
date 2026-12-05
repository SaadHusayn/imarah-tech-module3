"""User admin from the terminal.

uv run python -m app.cli create-user someone@example.com "Full Name"
uv run python -m app.cli set-password someone@example.com
uv run python -m app.cli list-users
"""

import argparse
import getpass
import sys

from sqlalchemy import func, select

from app.db import SessionLocal
from app.models import User
from app.security import hash_password


def _ask_password() -> str:
    pw = getpass.getpass("Password (min 8 chars): ")
    if len(pw) < 8 or pw != getpass.getpass("Repeat: "):
        sys.exit("Passwords too short or do not match.")
    return pw


def main() -> None:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create-user")
    c.add_argument("email")
    c.add_argument("full_name")
    s = sub.add_parser("set-password")
    s.add_argument("email")
    sub.add_parser("list-users")
    args = p.parse_args()

    with SessionLocal() as db:
        if args.cmd == "list-users":
            for u in db.scalars(select(User).order_by(User.id)):
                print(
                    f"{u.id:3}  {u.email:35} {u.full_name}{'' if u.is_active else '  (disabled)'}"
                )
            return
        email = args.email.lower()
        user = db.scalar(select(User).where(func.lower(User.email) == email))
        if args.cmd == "create-user":
            if user:
                sys.exit("A user with that email already exists.")
            db.add(
                User(
                    email=email,
                    full_name=args.full_name,
                    password_hash=hash_password(_ask_password()),
                )
            )
        else:
            if not user:
                sys.exit("No such user.")
            user.password_hash = hash_password(_ask_password())
        db.commit()
        print("Done.")


if __name__ == "__main__":
    main()
