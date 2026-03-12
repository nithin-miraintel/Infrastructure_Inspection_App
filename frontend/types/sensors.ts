export type SensorType = 'temperature' | 'wind';

export interface SensorReadingValue {
  air_temperature?: number | null;
  wind_speed?: number | null;
  wind_gust?: number | null;
  wind_direction_deg?: number | null;
  [key: string]: unknown;
}

export interface SensorReadingMetadata {
  sensor_id?: string;
  station_id?: string;
  location?: string;
  product?: string;
  raw_flags?: string;
  time_zone?: string;
  units_mode?: string;
  source_url?: string;
  columns_present?: string[];
  [key: string]: unknown;
}

export interface SensorReading {
  asset_id: string;
  timestamp_utc: string;
  sensor_type: SensorType;
  value: SensorReadingValue;
  units: string;
  metadata: SensorReadingMetadata;
  quality_flag?: string | null;
  ingestion_source?: string | null;
  reading_id: string;
  created_at: string;
  sensor_id?: string | null;
}

export interface SensorSummaryMetrics {
  count: number;
  mean: number | null;
  min: number | null;
  max: number | null;
  last: number | null;
  rate_of_change_per_hour?: number | null;
  gust_peak?: number | null;
  [key: string]: unknown;
}

export interface SensorSummary {
  summary_id: string;
  asset_id: string;
  sensor_type: SensorType;
  window_start_utc: string;
  window_end_utc: string;
  metrics: SensorSummaryMetrics;
  score?: number | null;
  computed_at: string;
  version?: string | null;
}

export interface SensorFinding {
  finding_id?: string;
  asset_id?: string;
  sensor_type?: SensorType;
  event_type?: string;
  event_time_utc?: string;
  severity_score?: number | null;
  evidence?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface ContextBundleResponse {
  asset_id: string;
  window_start_utc: string;
  window_end_utc: string;
  sensor_type?: SensorType;
  summaries: SensorSummary[];
  findings: SensorFinding[];
  input_confidence_score?: number | null;
}

export interface GetSensorReadingsParams {
  assetId: string;
  startUtc: string;
  endUtc: string;
  sensorType?: SensorType;
}

export interface GetContextBundleParams {
  assetId: string;
  startUtc: string;
  endUtc: string;
  sensorType?: SensorType;
}

export interface ComputeWindowPayload {
  asset_id: string;
  sensor_type: SensorType;
  start_utc: string;
  end_utc: string;
  [key: string]: unknown;
}

export interface ComputeWindowResponse {
  summary: SensorSummary;
  finding: SensorFinding | null;
}

export interface AssetSensorMetadataPayload {
  asset_id: string;
  sensor_type: string;
  sensor_id?: string;
  sensor_location?: string;
  expected_reporting_interval_seconds?: number;
  expected_units?: string;
  valid_min?: number;
  valid_max?: number;
  baseline_profile_id?: string;
  thresholds?: Record<string, unknown>;
  config_version?: string;
  [key: string]: unknown;
}

export interface SyncCoopsLatestParams {
  asset_id: string;
}

export interface SyncCoopsRangeParams {
  asset_id: string;
  begin_yyyymmdd: string;
  end_yyyymmdd: string;
}

export interface SyncCoopsRangeResponse extends SyncCoopsLatestResponse {}

export interface SyncCoopsLatestResponse {
  station_id: string;
  inserted: number;
  skipped_duplicates: number;
  temp_rows: number;
  wind_rows: number;
  last_temp_keys: string[] | null;
  last_wind_keys: string[] | null;
  last_wind_speed_s: number | null;
  last_wind_error: string | null;
}

export interface SyncNdbcLatestParams {
  asset_id: string;
  station_id?: string;
}

export interface SyncNdbcRangeParams {
  asset_id: string;
  begin_yyyymmdd: string;
  end_yyyymmdd: string;
}

export interface SyncNdbcRangeResponse extends SyncNdbcLatestResponse {}

export interface SyncNdbcLatestResponse {
  station_id: string;
  inserted: number;
  skipped_duplicates: number;
  timestamp_utc: string;
  wind_speed_mps: number | null;
  source_url?: string;
}