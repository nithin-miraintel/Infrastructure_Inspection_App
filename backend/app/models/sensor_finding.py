import uuid
from sqlalchemy import Column, String, DateTime, JSON, Integer, Float, Index
from sqlalchemy.sql import func
from app.database import Base


class SensorFinding(Base):
    """
    Schema: sensor_findings (Layer 1)
    Required fields per schema:
      asset_id, sensor_type, event_type, (event_time_utc OR start/end), severity_score, evidence, source
    """
    __tablename__ = "sensor_findings"

    finding_id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    asset_id = Column(String, nullable=False, index=True)
    sensor_type = Column(String, nullable=False, index=True)
    event_type = Column(String, nullable=False, index=True)

    event_time_utc = Column(DateTime(timezone=True), nullable=True, index=True)
    start_time_utc = Column(DateTime(timezone=True), nullable=True)
    end_time_utc = Column(DateTime(timezone=True), nullable=True)

    # Schema table shows 0–5, but schema also recommends primary 0–100 numeric severity_score.
    severity_score = Column(Integer, nullable=False)

    confidence_score = Column(Float, nullable=True)
    evidence = Column(JSON, nullable=False)
    source = Column(String, nullable=False, default="rule_v1")

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (
        Index("ix_sensor_findings_window", "asset_id", "event_time_utc"),
    )