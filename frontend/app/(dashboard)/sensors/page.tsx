'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  CalendarRange,
  Info,
  MapPin,
  Search,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
  useComputeWindowMutation,
  useContextBundleQuery,
  useSyncCoopsRangeMutation,
} from '@/lib/hooks/useSensors';
import { sensorsApi } from '@/lib/api';
import type { GetContextBundleParams, SensorFinding, SensorSummary, SensorSummaryMetrics, SensorType } from '@/types';

type ExtendedSensorType = SensorType | 'sea_level' | 'tidal';

const ASSET_OPTIONS = [
  {
    id: 'GOV_ISLAND_WEATHER',
    label: 'Governors Island Weather',
    note: 'Working demo dataset',
    latitude: 40.6895,
    longitude: -74.0168,
  },
  {
    id: 'BATTERY_WEATHER',
    label: 'The Battery Weather',
    note: 'Placeholder option',
    latitude: 40.7033,
    longitude: -74.017,
  },
  {
    id: 'PIER_17_WEATHER',
    label: 'Pier 17 Weather',
    note: 'Placeholder option',
    latitude: 40.706,
    longitude: -74.0027,
  },
] as const;

const SENSOR_OPTIONS: Array<{ value: ExtendedSensorType; label: string; disabled?: boolean }> = [
  { value: 'temperature', label: 'Air Temperature' },
  { value: 'wind', label: 'Wind Speed' },
  { value: 'sea_level', label: 'Sea Level' },
  { value: 'tidal', label: 'Tidal' },
];

type TemperatureUnit = 'C' | 'F';
type WindUnit = 'm/s' | 'km/h' | 'mph' | 'kn';

function formatForInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function toUtcIso(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function formatMetric(value?: number | null) {
  if (value == null || Number.isNaN(value)) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function normalizeConfidenceScore(value?: number | null): number | null {
  if (value == null || Number.isNaN(value)) return null;
  // Backend may return either 0-1 or 0-100; normalize to 0-1 for UI consistency.
  if (value > 1) return value / 100;
  return value;
}

function formatConfidenceScore(value?: number | null): string {
  const normalized = normalizeConfidenceScore(value);
  if (normalized == null) return '—';
  return `${normalized.toFixed(2)} (${Math.round(normalized * 100)}%)`;
}

function toTemperatureUnit(value: number | null, unit: TemperatureUnit): number | null {
  if (value == null) return null;
  if (unit === 'F') return value * (9 / 5) + 32;
  return value;
}

function toWindUnit(value: number | null, unit: WindUnit): number | null {
  if (value == null) return null;
  switch (unit) {
    case 'km/h':
      return value * 3.6;
    case 'mph':
      return value * 2.236936;
    case 'kn':
      return value * 1.943844;
    default:
      return value;
  }
}

function displayUnitLabel(sensorType: ExtendedSensorType, temperatureUnit: TemperatureUnit, windUnit: WindUnit) {
  if (sensorType === 'temperature') return `°${temperatureUnit}`;
  if (sensorType === 'wind') return windUnit;
  return 'm';
}

function isNoaaSensorType(sensorType: ExtendedSensorType): sensorType is SensorType {
  return sensorType === 'temperature' || sensorType === 'wind';
}

type OpenMeteoMarineData = {
  updatedAt: string | null;
  startValue: number | null;
  endValue: number | null;
  startRange: number | null;
  endRange: number | null;
  daily: Array<{ date: string; min: number | null; max: number | null; range: number | null }>;
};

async function fetchOpenMeteoMarine(
  latitude: number,
  longitude: number,
  startUtc: string,
  endUtc: string
): Promise<OpenMeteoMarineData> {
  const startDate = startUtc.slice(0, 10);
  const endDate = endUtc.slice(0, 10);
  const url =
    `https://marine-api.open-meteo.com/v1/marine?latitude=${latitude}&longitude=${longitude}` +
    `&hourly=sea_level_height_msl&timezone=UTC&start_date=${startDate}&end_date=${endDate}`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Open-Meteo marine request failed (${response.status})`);
  }

  const payload = await response.json();
  const times = Array.isArray(payload?.hourly?.time) ? (payload.hourly.time as string[]) : [];
  const values = Array.isArray(payload?.hourly?.sea_level_height_msl)
    ? (payload.hourly.sea_level_height_msl as Array<number | null>)
    : [];

  const points = times
    .map((time, idx) => ({ time, value: values[idx] }))
    .filter((p): p is { time: string; value: number } => typeof p.value === 'number' && !Number.isNaN(p.value));

  const dailyMap = new Map<string, number[]>();
  for (const point of points) {
    const day = point.time.slice(0, 10);
    if (!dailyMap.has(day)) dailyMap.set(day, []);
    dailyMap.get(day)!.push(point.value);
  }

  const daily = Array.from(dailyMap.entries())
    .map(([date, vals]) => {
      const min = vals.length > 0 ? Math.min(...vals) : null;
      const max = vals.length > 0 ? Math.max(...vals) : null;
      return {
        date,
        min,
        max,
        range: min != null && max != null ? max - min : null,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const nearestValue = (targetIso: string): number | null => {
    const target = new Date(targetIso).getTime();
    if (points.length === 0 || Number.isNaN(target)) return null;

    let best = points[0];
    let bestDelta = Math.abs(new Date(points[0].time).getTime() - target);
    for (const p of points) {
      const delta = Math.abs(new Date(p.time).getTime() - target);
      if (delta < bestDelta) {
        best = p;
        bestDelta = delta;
      }
    }
    return best.value;
  };

  const startDay = startUtc.slice(0, 10);
  const endDay = endUtc.slice(0, 10);
  const startDaily = daily.find((d) => d.date === startDay);
  const endDaily = daily.find((d) => d.date === endDay);
  const updatedAt = points.length > 0 ? points[points.length - 1].time : null;

  return {
    updatedAt,
    startValue: nearestValue(startUtc),
    endValue: nearestValue(endUtc),
    startRange: startDaily?.range ?? null,
    endRange: endDaily?.range ?? null,
    daily,
  };
}

function severityStyle(score?: number | null) {
  if (score == null) return 'bg-slate-100 text-slate-600';
  if (score >= 90) return 'bg-red-100 text-red-700';
  if (score >= 60) return 'bg-amber-100 text-amber-700';
  return 'bg-emerald-100 text-emerald-700';
}

function severityLabel(score?: number | null) {
  if (score == null) return 'Unknown';
  if (score >= 90) return 'Critical';
  if (score >= 60) return 'Watch';
  return 'Normal';
}

function getApiErrorMessage(error: any) {
  const detail = error?.response?.data?.detail;

  if (typeof detail === 'string') {
    return detail;
  }

  if (Array.isArray(detail)) {
    const msgs = detail.map((item) => {
      if (typeof item === 'string') return item;
      if (item?.msg && typeof item.msg === 'string') return item.msg;
      return JSON.stringify(item);
    });

    return msgs.join(' | ');
  }

  if (detail && typeof detail === 'object') {
    if ('msg' in detail && typeof detail.msg === 'string') {
      return detail.msg;
    }
    return JSON.stringify(detail);
  }

  return error?.message || 'Failed to compute and fetch results.';
}

type DailyMetric = {
  date: string;
  min: number | null;
  max: number | null;
};

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && !Number.isNaN(value) ? value : null;
}

function getDailyMetrics(metrics: SensorSummaryMetrics): DailyMetric[] {
  const rawDaily = metrics.daily;
  if (!rawDaily || typeof rawDaily !== 'object') return [];

  return Object.entries(rawDaily as Record<string, unknown>)
    .map(([date, rawVals]) => {
      const vals = (rawVals ?? {}) as Record<string, unknown>;
      return {
        date,
        min: asNumber(vals.min),
        max: asNumber(vals.max),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

function SummaryMetrics({
  summary,
  temperatureUnit,
  windUnit,
}: {
  summary: SensorSummary;
  temperatureUnit: TemperatureUnit;
  windUnit: WindUnit;
}) {
  const metrics = summary.metrics;
  const unit = displayUnitLabel(summary.sensor_type, temperatureUnit, windUnit);
  const convertValue = (value: number | null) =>
    summary.sensor_type === 'temperature'
      ? toTemperatureUnit(value, temperatureUnit)
      : toWindUnit(value, windUnit);

  const minValue = convertValue(metrics.min ?? null);
  const maxValue = convertValue(metrics.max ?? null);

  const dailyMetrics = getDailyMetrics(metrics).map((d) => ({
    date: d.date,
    min: convertValue(d.min),
    max: convertValue(d.max),
  }));

  const minSeries = dailyMetrics
    .flatMap((d) => [d.min, d.max])
    .filter((v): v is number => v != null);
  const seriesMin = minSeries.length > 0 ? Math.min(...minSeries) : null;
  const seriesMax = minSeries.length > 0 ? Math.max(...minSeries) : null;
  const seriesSpan =
    seriesMin != null && seriesMax != null && seriesMax > seriesMin
      ? seriesMax - seriesMin
      : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Minimum</p>
          <p className="mt-1 text-2xl font-bold text-slate-800">
            {formatMetric(minValue)}{minValue != null ? ` ${unit}` : ''}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Maximum</p>
          <p className="mt-1 text-2xl font-bold text-slate-800">
            {formatMetric(maxValue)}{maxValue != null ? ` ${unit}` : ''}
          </p>
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Each card below shows one day. Min and Max are the operating range for that day in {unit}.
      </p>

      <div>
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Daily min/max
        </p>

        {dailyMetrics.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">
            No day-level min/max values returned for this window.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {dailyMetrics.map((d) => {
              const minPct =
                d.min != null && seriesMin != null && seriesSpan != null
                  ? ((d.min - seriesMin) / seriesSpan) * 100
                  : null;
              const maxPct =
                d.max != null && seriesMin != null && seriesSpan != null
                  ? ((d.max - seriesMin) / seriesSpan) * 100
                  : null;

              return (
                <div key={d.date} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-800">{d.date}</p>
                  <div className="mt-1 grid grid-cols-2 gap-2 text-sm">
                    <p className="text-slate-700">
                      <span className="font-semibold">Min:</span> {formatMetric(d.min)}
                      {d.min != null ? ` ${unit}` : ''}
                    </p>
                    <p className="text-slate-700">
                      <span className="font-semibold">Max:</span> {formatMetric(d.max)}
                      {d.max != null ? ` ${unit}` : ''}
                    </p>
                  </div>

                  <div className="mt-3 rounded-full bg-slate-200 p-1">
                    <div className="relative h-2 rounded-full bg-gradient-to-r from-sky-300 to-blue-500">
                      {minPct != null && maxPct != null && (
                        <span
                          className="absolute top-1/2 h-1 -translate-y-1/2 rounded bg-blue-700/40"
                          style={{
                            left: `${Math.min(minPct, maxPct)}%`,
                            width: `${Math.abs(maxPct - minPct)}%`,
                          }}
                        />
                      )}
                      {minPct != null && (
                        <span
                          className="absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border border-white bg-sky-700"
                          style={{ left: `calc(${minPct}% - 6px)` }}
                        />
                      )}
                      {maxPct != null && (
                        <span
                          className="absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border border-white bg-emerald-600"
                          style={{ left: `calc(${maxPct}% - 6px)` }}
                        />
                      )}
                    </div>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Low</span>
                    <span>High</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function FindingsList({ findings }: { findings: SensorFinding[] }) {
  const dailyFindings = Object.values(
    findings.reduce((acc, finding) => {
      const eventTime = finding.event_time_utc ?? '';
      const dayKey = eventTime.includes('T') ? eventTime.split('T')[0] : eventTime.slice(0, 10);
      if (!dayKey) return acc;

      const existing = acc[dayKey];
      if (!existing) {
        acc[dayKey] = finding;
        return acc;
      }

      const existingSeverity = existing.severity_score ?? -1;
      const currentSeverity = finding.severity_score ?? -1;
      if (currentSeverity > existingSeverity) {
        acc[dayKey] = finding;
        return acc;
      }

      if (currentSeverity === existingSeverity) {
        const existingTime = existing.event_time_utc ? new Date(existing.event_time_utc).getTime() : 0;
        const currentTime = finding.event_time_utc ? new Date(finding.event_time_utc).getTime() : 0;
        if (currentTime > existingTime) {
          acc[dayKey] = finding;
        }
      }

      return acc;
    }, {} as Record<string, SensorFinding>)
  ).sort((a, b) => {
    const aTime = a.event_time_utc ? new Date(a.event_time_utc).getTime() : 0;
    const bTime = b.event_time_utc ? new Date(b.event_time_utc).getTime() : 0;
    return aTime - bTime;
  });

  if (dailyFindings.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">
        No Layer 1 findings returned for this window.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">
        Showing one reading per day (highest severity for that day).
      </p>
      {dailyFindings.map((finding, index) => {
        const evidence = finding.evidence as any || {};
        const lastVal = evidence.last_value ?? evidence.value ?? '—';
        const start = evidence.window_start_utc;
        const end = evidence.window_end_utc;
        const thresholds = evidence.thresholds || {};

        return (
          <div
            key={finding.finding_id ?? `${finding.event_type}-${index}`}
            className="rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-800">
                  {finding.event_type ?? 'sensor_finding'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Event time: {formatDateTime(finding.event_time_utc)}
                </p>
              </div>

              <span
                className={`inline-flex w-fit rounded-full px-3 py-1 text-xs font-semibold ${severityStyle(
                  finding.severity_score
                )}`}
              >
                {severityLabel(finding.severity_score)} · {finding.severity_score ?? '—'}
              </span>
            </div>

            {/* key metadata row */}
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <div className="flex items-center gap-2">
                {finding.sensor_type === 'temperature' ? (
                  <Thermometer size={20} className="text-sky-600" />
                ) : (
                  <Wind size={20} className="text-sky-600" />
                )}
                <p className="text-lg font-bold text-slate-800">
                  {lastVal}
                </p>
              </div>

              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Window start
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  {formatDateTime(start)}
                </p>
              </div>

              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Window end
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  {formatDateTime(end)}
                </p>
              </div>
            </div>

            {/* optional threshold info */}
            {thresholds && Object.keys(thresholds).length > 0 && (
              <div className="mt-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Thresholds
                </p>
                <ul className="mt-1 ml-4 list-disc text-sm text-slate-700">
                  {Object.entries(thresholds).map(([k, v]) => (
                    <li key={k}>
                      {k.replace(/_/g, ' ')}: {v}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SensorReadingsOverview({
  summary,
  sensorType,
  sensorLabel,
  startUtc,
  endUtc,
  temperatureUnit,
  windUnit,
}: {
  summary?: SensorSummary;
  sensorType: SensorType;
  sensorLabel: string;
  startUtc: string;
  endUtc: string;
  temperatureUnit: TemperatureUnit;
  windUnit: WindUnit;
}) {
  if (!summary) {
    return (
      <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">
        No readings summary available for this window.
      </div>
    );
  }

  const unit = displayUnitLabel(sensorType, temperatureUnit, windUnit);
  const convertValue = (value: number | null) =>
    sensorType === 'temperature'
      ? toTemperatureUnit(value, temperatureUnit)
      : toWindUnit(value, windUnit);

  const dailyMetrics = getDailyMetrics(summary.metrics).map((d) => ({
    date: d.date,
    min: convertValue(d.min),
    max: convertValue(d.max),
  }));

  const startDateKey = new Date(startUtc).toISOString().slice(0, 10);
  const endDateKey = new Date(endUtc).toISOString().slice(0, 10);

  const startDay = dailyMetrics.find((d) => d.date === startDateKey);
  const endDay = dailyMetrics.find((d) => d.date === endDateKey);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {sensorLabel} on start date
          </p>
          <p className="mt-1 text-xs text-slate-500">{startDateKey}</p>
          {startDay ? (
            <div className="mt-2 space-y-1 text-sm text-slate-700">
              <p>
                <span className="font-semibold">Min:</span> {formatMetric(startDay.min)} {unit}
              </p>
              <p>
                <span className="font-semibold">Max:</span> {formatMetric(startDay.max)} {unit}
              </p>
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-500">No data for this day.</p>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {sensorLabel} on end date
          </p>
          <p className="mt-1 text-xs text-slate-500">{endDateKey}</p>
          {endDay ? (
            <div className="mt-2 space-y-1 text-sm text-slate-700">
              <p>
                <span className="font-semibold">Min:</span> {formatMetric(endDay.min)} {unit}
              </p>
              <p>
                <span className="font-semibold">Max:</span> {formatMetric(endDay.max)} {unit}
              </p>
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-500">No data for this day.</p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SensorsPage() {
  const now = new Date();
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [selectedAssetId, setSelectedAssetId] = useState<string>('GOV_ISLAND_WEATHER');
  const [selectedSensorType, setSelectedSensorType] = useState<ExtendedSensorType>('temperature');
  const [selectedTemperatureUnit, setSelectedTemperatureUnit] = useState<TemperatureUnit>('C');
  const [selectedWindUnit, setSelectedWindUnit] = useState<WindUnit>('m/s');
  const [startInput, setStartInput] = useState<string>(formatForInput(oneDayAgo));
  const [endInput, setEndInput] = useState<string>(formatForInput(now));
  const [submittedParams, setSubmittedParams] = useState<GetContextBundleParams | null>(null);
  const [formError, setFormError] = useState<string>('');

  // derived labels for UI (after submittedParams exists)
  const sensorLabel =
    selectedSensorType === 'temperature'
      ? 'Temperature'
      : selectedSensorType === 'wind'
        ? 'Wind Speed'
        : selectedSensorType === 'sea_level'
          ? 'Sea Level'
          : 'Tidal';
  const selectedDisplayUnit = displayUnitLabel(
    selectedSensorType,
    selectedTemperatureUnit,
    selectedWindUnit
  );
  const startDateLabel = submittedParams
    ? new Date(submittedParams.startUtc).toLocaleDateString()
    : '';

  const computeWindowMutation = useComputeWindowMutation();
  const coopsRangeMutation = useSyncCoopsRangeMutation();

  const noaaSubmittedParams =
    submittedParams && isNoaaSensorType(submittedParams.sensorType as ExtendedSensorType)
      ? (submittedParams as GetContextBundleParams)
      : null;

  const contextBundleQuery = useContextBundleQuery(
    noaaSubmittedParams ?? {
      assetId: '',
      startUtc: '',
      endUtc: '',
      sensorType: 'temperature',
    }
  );

  const summaries = contextBundleQuery.data?.summaries ?? [];
  const findings = contextBundleQuery.data?.findings ?? [];
  const selectedSummary = summaries.find((s) => s.sensor_type === selectedSensorType) ?? summaries[0];
  const selectedAssetMeta = ASSET_OPTIONS.find((asset) => asset.id === selectedAssetId);
  const openMeteoQuery = useQuery({
    queryKey: [
      'open-meteo-marine',
      selectedAssetId,
      submittedParams?.startUtc,
      submittedParams?.endUtc,
      selectedSensorType,
    ],
    queryFn: () =>
      fetchOpenMeteoMarine(
        selectedAssetMeta!.latitude,
        selectedAssetMeta!.longitude,
        submittedParams!.startUtc,
        submittedParams!.endUtc
      ),
    enabled:
      Boolean(submittedParams) &&
      Boolean(selectedAssetMeta) &&
      (selectedSensorType === 'sea_level' || selectedSensorType === 'tidal'),
  });

  async function handleRun() {
    setFormError('');

    const startUtc = toUtcIso(startInput);
    const endUtc = toUtcIso(endInput);

    if (!startUtc || !endUtc) {
      setFormError('Please enter a valid start and end time.');
      return;
    }

    if (new Date(startUtc).getTime() >= new Date(endUtc).getTime()) {
      setFormError('End time must be later than start time.');
      return;
    }

    try {
      if (isNoaaSensorType(selectedSensorType)) {
        // Keep existing NOAA flow for temperature and wind.
        const [coopsRes, ndbcRes] = await Promise.all([
          coopsRangeMutation.mutateAsync({
            asset_id: selectedAssetId,
            begin_yyyymmdd: startInput.slice(0, 10).replace(/-/g, ''),
            end_yyyymmdd: endInput.slice(0, 10).replace(/-/g, ''),
          }),
          sensorsApi.syncNdbcRange({
            asset_id: selectedAssetId,
            begin_yyyymmdd: startInput.slice(0, 10).replace(/-/g, ''),
            end_yyyymmdd: endInput.slice(0, 10).replace(/-/g, ''),
          }),
        ]);
        console.log('coops sync result', coopsRes);
        console.log('ndbc sync result', ndbcRes);

        await computeWindowMutation.mutateAsync({
          asset_id: selectedAssetId,
          sensor_type: selectedSensorType,
          start_utc: startUtc,
          end_utc: endUtc,
        });
      }

      setSubmittedParams({
        assetId: selectedAssetId,
        startUtc,
        endUtc,
        sensorType: selectedSensorType as SensorType,
      });
    } catch (error: any) {
      setFormError(getApiErrorMessage(error));
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-card">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-sky-100 p-2 text-sky-700">
            <BarChart3 size={18} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-800">Sensor Data</h1>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-card">
        <div className="mb-5 flex items-center gap-2">
          <Search size={16} className="text-sky-600" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
            Query Controls
          </h2>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
              Location / Asset
            </label>
            <select
              value={selectedAssetId}
              onChange={(e) => setSelectedAssetId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 focus:bg-white"
            >
              {ASSET_OPTIONS.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-slate-500">
              {selectedAssetMeta?.note ?? 'Select a location'}
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
              Sensor Type
            </label>
            <select
              value={selectedSensorType}
              onChange={(e) => setSelectedSensorType(e.target.value as ExtendedSensorType)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 focus:bg-white"
            >
              {SENSOR_OPTIONS.map((sensor) => (
                <option key={sensor.value} value={sensor.value} disabled={sensor.disabled}>
                  {sensor.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
              Unit
            </label>
            {selectedSensorType === 'temperature' ? (
              <select
                value={selectedTemperatureUnit}
                onChange={(e) => setSelectedTemperatureUnit(e.target.value as TemperatureUnit)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 focus:bg-white"
              >
                <option value="C">Celsius (°C)</option>
                <option value="F">Fahrenheit (°F)</option>
              </select>
            ) : selectedSensorType === 'wind' ? (
              <select
                value={selectedWindUnit}
                onChange={(e) => setSelectedWindUnit(e.target.value as WindUnit)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 focus:bg-white"
              >
                <option value="m/s">Meters/sec (m/s)</option>
                <option value="km/h">Kilometers/hour (km/h)</option>
                <option value="mph">Miles/hour (mph)</option>
                <option value="kn">Knots (kn)</option>
              </select>
            ) : (
              <input
                value="Meters (m)"
                disabled
                className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm text-slate-600"
              />
            )}
            <p className="mt-1 text-xs text-slate-500">Selected unit: {selectedDisplayUnit}</p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
              Start Time
            </label>
            <input
              type="datetime-local"
              value={startInput}
              onChange={(e) => setStartInput(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 focus:bg-white"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
              End Time
            </label>
            <input
              type="datetime-local"
              value={endInput}
              onChange={(e) => setEndInput(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 focus:bg-white"
            />
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-slate-500">
            This runs compute/window first, then loads the matching context bundle.
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button
              onClick={handleRun}
              disabled={
                (isNoaaSensorType(selectedSensorType) &&
                  (computeWindowMutation.isPending || coopsRangeMutation.isPending)) ||
                openMeteoQuery.isFetching
              }
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md transition-all hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Search size={15} />
              {(computeWindowMutation.isPending || coopsRangeMutation.isPending || openMeteoQuery.isFetching)
                ? 'Loading...'
                : 'Load readings and summary'}
            </button>
          </div>
        </div>

        {formError && (
          <div className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
            {formError}
          </div>
        )}
      </div>

      {submittedParams && (
        <div className="grid gap-4 md:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-card">
            <div className="flex items-center gap-2">
              <MapPin size={15} className="text-sky-600" />
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Location
              </p>
            </div>
            <p className="mt-2 text-sm font-semibold text-slate-800">
              {selectedAssetMeta?.label ?? submittedParams.assetId}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-card">
            <div className="flex items-center gap-2">
              {submittedParams.sensorType === 'temperature' ? (
                <Thermometer size={15} className="text-sky-600" />
              ) : (
                <Wind size={15} className="text-sky-600" />
              )}
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {sensorLabel} sensor
              </p>
            </div>
            <p className="mt-2 text-sm font-semibold text-slate-800">
              {sensorLabel} ({selectedDisplayUnit})
            </p>
          </div>

          <div className="rounded-xl border border-slate-200.bg-white p-4 shadow-card">
            <div className="flex items-center gap-2">
              <CalendarRange size={15} className="text-sky-600" />
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Start
              </p>
            </div>
            <p className="mt-2 text-sm font-semibold text-slate-800">
              {formatDateTime(submittedParams.startUtc)}
            </p>
          </div>

<div className="rounded-xl border border-slate-200 bg-white p-4 shadow-card">
            <div className="flex items-center gap-2">
              <CalendarRange size={15} className="text-sky-600" />
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                End
              </p>
            </div>
            <p className="mt-2 text-sm font-semibold text-slate-800">
              {formatDateTime(submittedParams.endUtc)}
            </p>
          </div>
        </div>
      )}

      {/* layer1+2 blocks follow exactly same as earlier weather page... */}
      {/* swap layer order: findings first */}
      <div className="rounded-xl border border-sky-200 bg-gradient-to-r from-sky-50 via-cyan-50 to-white px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-sky-900">
            <Info size={13} className="text-sky-700" />
            Severity legend
          </span>
          <span className="rounded-full border border-emerald-200 bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">
            Normal &lt; 60
          </span>
          <span className="rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">
            Watch 60+
          </span>
          <span className="rounded-full border border-red-200 bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
            Critical 90+
          </span>
        </div>

        <div className="mt-2 grid gap-2 text-[11px] text-slate-600 md:grid-cols-2">
          <div className="rounded-md border border-slate-200 bg-white/80 px-2 py-1">
            <p className="font-semibold text-slate-700">Threshold meaning:</p>
            <ul className="mt-1 ml-4 list-disc space-y-0.5">
              <li>Normal min: lower safe operating limit.</li>
              <li>Normal max: upper safe operating limit.</li>
              <li>Critical max: emergency upper limit requiring immediate attention.</li>
            </ul>
          </div>
          <div className="rounded-md border border-slate-200 bg-white/80 px-2 py-1">
            <p className="font-semibold text-slate-700">Confidence score (0-1 scale):</p>
            <ul className="mt-1 ml-4 list-disc space-y-0.5">
              <li>High: 0.80 and above.</li>
              <li>Medium: 0.60 to 0.79.</li>
              <li>Low: below 0.60.</li>
            </ul>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-card">
        <div className="mb-4 flex items-center gap-2">
          <AlertTriangle size={16} className="text-sky-600" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
              {sensorLabel} readings{submittedParams ? ` (${startDateLabel})` : ''}
            </h2>
        </div>

        {contextBundleQuery.isLoading || contextBundleQuery.isFetching ? (
          <p className="text-sm text-slate-500">Loading findings...</p>
        ) : !submittedParams ? (
          <p className="text-sm text-slate-500">
            Choose a location, sensor type, and time range, then load results.
          </p>
        ) : selectedSensorType === 'sea_level' || selectedSensorType === 'tidal' ? (
          openMeteoQuery.isLoading ? (
            <p className="text-sm text-slate-500">Loading readings...</p>
          ) : openMeteoQuery.isError ? (
            <p className="text-sm text-red-600">Failed to load Open-Meteo marine data.</p>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {sensorLabel} on start date
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{submittedParams.startUtc.slice(0, 10)}</p>
                  <p className="mt-2 text-sm text-slate-700">
                    <span className="font-semibold">Value:</span>{' '}
                    {formatMetric(
                      selectedSensorType === 'sea_level'
                        ? openMeteoQuery.data?.startValue ?? null
                        : openMeteoQuery.data?.startRange ?? null
                    )}{' '}
                    m
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {sensorLabel} on end date
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{submittedParams.endUtc.slice(0, 10)}</p>
                  <p className="mt-2 text-sm text-slate-700">
                    <span className="font-semibold">Value:</span>{' '}
                    {formatMetric(
                      selectedSensorType === 'sea_level'
                        ? openMeteoQuery.data?.endValue ?? null
                        : openMeteoQuery.data?.endRange ?? null
                    )}{' '}
                    m
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-500">Last updated: {formatDateTime(openMeteoQuery.data?.updatedAt)}</p>
            </div>
          )
        ) : (
          <SensorReadingsOverview
            summary={selectedSummary}
            sensorType={selectedSensorType as SensorType}
            sensorLabel={sensorLabel}
            startUtc={submittedParams.startUtc}
            endUtc={submittedParams.endUtc}
            temperatureUnit={selectedTemperatureUnit}
            windUnit={selectedWindUnit}
          />
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-card">
        <div className="mb-4 flex items-center gap-2">
          <BarChart3 size={16} className="text-sky-600" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
              {sensorLabel} summary{submittedParams ? ` (${startDateLabel})` : ''}
            </h2>
        </div>

        <p className="mb-4 text-sm text-slate-600">
          This section shows the daily operating range for the selected days using {selectedDisplayUnit}.
        </p>

        {contextBundleQuery.isLoading || contextBundleQuery.isFetching ? (
          <p className="text-sm text-slate-500">Loading summaries...</p>
        ) : !submittedParams ? (
          <p className="text-sm text-slate-500">
            Choose a location, sensor type, and time range, then load results.
          </p>
        ) : selectedSensorType === 'sea_level' || selectedSensorType === 'tidal' ? (
          openMeteoQuery.isLoading ? (
            <p className="text-sm text-slate-500">Loading summaries...</p>
          ) : openMeteoQuery.isError ? (
            <p className="text-sm text-red-600">Failed to load Open-Meteo marine data.</p>
          ) : !openMeteoQuery.data || openMeteoQuery.data.daily.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">
              No daily data returned for this window.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 p-4">
                <p className="text-sm font-semibold text-slate-800">{sensorLabel} Summary</p>
                <p className="mt-1 text-xs text-slate-500">Source: Open-Meteo Marine API</p>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {openMeteoQuery.data.daily.map((d) => (
                    <div key={d.date} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-xs font-semibold text-slate-800">{d.date}</p>
                      <p className="mt-1 text-sm text-slate-700">
                        <span className="font-semibold">Min:</span> {formatMetric(d.min)} m
                      </p>
                      <p className="text-sm text-slate-700">
                        <span className="font-semibold">Max:</span> {formatMetric(d.max)} m
                      </p>
                      <p className="text-sm text-slate-700">
                        <span className="font-semibold">Range:</span> {formatMetric(d.range)} m
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )
        ) : summaries.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">
            No Layer 2 summaries returned for this window.
          </div>
        ) : (
          <div className="space-y-4">
            {summaries.map((summary) => (
              <div key={summary.summary_id} className="rounded-xl border border-slate-200 p-4">
                <div className="mb-4 flex flex-col gap-2 md:flex-row md:items_center md:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">
                      {summary.sensor_type === 'temperature' ? 'Temperature Summary' : 'Wind Summary'}
                    </p>
                  </div>

                  <div className="text-xs text-slate-500">
                    Confidence score:{' '}
                    <span className="font-semibold text-slate-700">
                      {formatConfidenceScore(contextBundleQuery.data?.input_confidence_score)}
                    </span>
                  </div>
                </div>

                <SummaryMetrics
                  summary={summary}
                  temperatureUnit={selectedTemperatureUnit}
                  windUnit={selectedWindUnit}
                />
              </div>
            ))}
          </div>
        )}
      </div>

    </div>
  );
}