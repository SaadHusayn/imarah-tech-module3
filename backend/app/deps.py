from typing import Annotated

from fastapi import Cookie, Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import Device, User
from app.security import decode_session_token, device_key_matches

DB = Annotated[Session, Depends(get_db)]


def current_user(
    db: DB,
    session: Annotated[str | None, Cookie(alias=get_settings().cookie_name)] = None,
) -> User:
    user_id = decode_session_token(session) if session else None
    user = db.get(User, user_id) if user_id is not None else None
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def authenticate_device(db: Session, device_id: str, key: str | None) -> Device:
    device = db.get(Device, device_id)
    if device is None or not key or not device_key_matches(key, device.key_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Unknown device or wrong device key")
    return device


DeviceKey = Annotated[str | None, Header(alias="X-Device-Key")]


def get_device_or_404(db: Session, device_id: str) -> Device:
    device = db.get(Device, device_id)
    if device is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Device not found")
    return device
