import logging

from sqlalchemy import func, select

from app.config import get_settings
from app.db import SessionLocal
from app.models import Device, User
from app.security import hash_device_key, hash_password

log = logging.getLogger("imarah.bootstrap")


def bootstrap() -> None:
    """Create the first admin and the configured sensor node; keep the device key in sync."""
    s = get_settings()
    with SessionLocal() as db:
        if not db.scalar(select(func.count()).select_from(User)):
            db.add(
                User(
                    email=s.admin_email.lower(),
                    full_name=s.admin_name,
                    password_hash=hash_password(s.admin_password),
                )
            )
            log.warning(
                "Created admin user %s. Change its password after first login.", s.admin_email
            )

        device = db.get(Device, s.device_id)
        if device is None:
            db.add(
                Device(
                    id=s.device_id,
                    name=s.device_name,
                    location=s.device_location,
                    key_hash=hash_device_key(s.device_key),
                )
            )
            log.info("Registered device %s", s.device_id)
        else:
            device.key_hash = hash_device_key(s.device_key)
        db.commit()

    if s.jwt_secret == "change-me" or s.device_key == "change-me-device-key":
        log.warning("Default secrets in use. Set JWT_SECRET and DEVICE_KEY in backend/.env.")
