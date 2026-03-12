import uuid
from sqlalchemy import Column, String, DateTime, JSON, UniqueConstraint, Index
from sqlalchemy.sql import func
from app.database import Base


class SensorReading(Base):
    """
    Schema: sensor_readings (Layer 0)
    Required fields per schema:
      asset_id, timestamp_utc, sensor_type, value, units, metadata, quality_flag, ingestion_source
    """
    __tablename__ = "sensor_readings"

    reading_id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    asset_id = Column(String, nullable=False, index=True)
    timestamp_utc = Column(DateTime(timezone=True), nullable=False, index=True)
    sensor_type = Column(String, nullable=False, index=True)   # e.g. "temperature", "wind"
    value = Column(JSON, nullable=False)                       # numeric or structured JSON
    units = Column(String, nullable=False)
    reading_metadata = Column("metadata", JSON, nullable=False)                    
    quality_flag = Column(String, nullable=False)              # enum recommended
    ingestion_source = Column(String, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # To support schema-recommended de-dup, store sensor_id explicitly (mirrors metadata.sensor_id)
    sensor_id = Column(String, nullable=True, index=True)

    __table_args__ = (
        UniqueConstraint(
            "asset_id", "sensor_type", "timestamp_utc", "ingestion_source", "sensor_id",
            name="uq_sensor_reading_tick"
        ),
        Index("ix_sensor_readings_window", "asset_id", "timestamp_utc"),
    )