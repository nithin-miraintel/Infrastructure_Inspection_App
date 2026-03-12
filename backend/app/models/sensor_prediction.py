import uuid
from sqlalchemy import Column, String, DateTime, JSON, Float, Index
from sqlalchemy.sql import func
from app.database import Base


class SensorPrediction(Base):
    """
    Schema: sensor_predictions (Layer 3)
    (We will stub this table; model inference comes later.)
    """
    __tablename__ = "sensor_predictions"

    prediction_id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    asset_id = Column(String, nullable=False, index=True)

    window_start_utc = Column(DateTime(timezone=True), nullable=False, index=True)
    window_end_utc = Column(DateTime(timezone=True), nullable=False, index=True)

    model_name = Column(String(100), nullable=False)
    metrics = Column(JSON, nullable=True)
    risk_score = Column(Float, nullable=True)  # standardize later (0–1 or 0–100)
    recommended_action = Column(String, nullable=True)
    prediction_confidence = Column(Float, nullable=True)
    explanations = Column(JSON, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (
        Index("ix_sensor_predictions_window", "asset_id", "window_start_utc", "window_end_utc"),
    )