import uuid
from sqlalchemy import Column, String, DateTime, JSON, Integer, Float, Index
from sqlalchemy.sql import func
from app.database import Base


class AssetSensorMetadata(Base):
    """
    Schema: asset_sensor_metadata (required configuration)
    """
    __tablename__ = "asset_sensor_metadata"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    asset_id = Column(String, nullable=False, index=True)
    sensor_type = Column(String, nullable=False, index=True)

    sensor_id = Column(String, nullable=False, index=True)
    sensor_location = Column(String, nullable=True)

    expected_reporting_interval_seconds = Column(Integer, nullable=True)
    expected_units = Column(String, nullable=True)

    valid_min = Column(Float, nullable=True)
    valid_max = Column(Float, nullable=True)

    baseline_profile_id = Column(String(36), nullable=True)

    thresholds = Column(JSON, nullable=True)  # schema: thresholds JSON
    config_version = Column(String, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (
        Index("ix_asset_sensor_metadata_lookup", "asset_id", "sensor_type", "sensor_id"),
    )