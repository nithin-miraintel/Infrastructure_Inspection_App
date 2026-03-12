import uuid
from sqlalchemy import Column, String, DateTime, JSON, Integer, Index
from sqlalchemy.sql import func
from app.database import Base


class SensorSummary(Base):
    """
    Schema: sensor_summaries (Layer 2)
    Required fields per schema:
      asset_id, sensor_type, window_start_utc, window_end_utc, metrics, computed_at
    """
    __tablename__ = "sensor_summaries"

    summary_id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    asset_id = Column(String, nullable=False, index=True)
    sensor_type = Column(String, nullable=False, index=True)

    window_start_utc = Column(DateTime(timezone=True), nullable=False, index=True)
    window_end_utc = Column(DateTime(timezone=True), nullable=False, index=True)

    metrics = Column(JSON, nullable=False)
    score = Column(Integer, nullable=True)          # optional (1–10)
    computed_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    version = Column(String, nullable=True, default="agg_v1")

    __table_args__ = (
        Index("ix_sensor_summaries_window", "asset_id", "window_start_utc", "window_end_utc"),
    )