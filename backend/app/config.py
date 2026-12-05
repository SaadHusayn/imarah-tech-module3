from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://imarah:imarah@localhost:5433/imarah_m3"

    jwt_secret: str = "change-me"
    session_hours: int = 168
    cookie_secure: bool = False
    cookie_name: str = "imarah_m3_session"

    admin_email: str = "admin@imarah.tech"
    admin_password: str = "change-me-please"
    admin_name: str = "Admin"

    device_id: str = "node-1"
    device_name: str = "Sensor node 1"
    device_location: str = "Test rig"
    device_key: str = "change-me-device-key"

    weather_enabled: bool = True
    weather_lat: float = 24.86
    weather_lon: float = 67.01
    weather_interval_min: int = 30

    offline_after_s: int = 60
    # An open alert resolves only after the value has been normal this long.
    alert_clear_after_s: int = 60


@lru_cache
def get_settings() -> Settings:
    return Settings()
