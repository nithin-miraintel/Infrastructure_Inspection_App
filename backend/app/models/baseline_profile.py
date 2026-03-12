import uuid
from sqlalchemy import Column, String, DateTime, JSON, Index
from sqlalchemy.sql import func
from app.database import Base


class BaselineProfile(Base):
    """
    Schema: baseline_profiles (recommended baseline store)
    """
    __tablename__ = "baseline_profiles"

    baseline_profile_id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    asset_id = Column(String, nullable=False, index=True)
    sensor_type = Column(String, nullable=False, index=True)
    sensor_id = Column(String, nullable=False, index=True)

    baseline_window_start_utc = Column(DateTime(timezone=True), nullable=False)
    baseline_window_end_utc = Column(DateTime(timezone=True), nullable=False)

    stats = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (
        Index("ix_baseline_profiles_lookup", "asset_id", "sensor_type", "sensor_id"),
    )