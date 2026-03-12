'use client';

import { useMemo } from 'react';
import {
  useSensorReadingsQuery,
  useContextBundleQuery,
} from '@/lib/hooks/useSensors';

export default function WeatherTestPage() {
  const assetId = 'GOV_ISLAND_WEATHER';

  const range = useMemo(() => {
    const end = new Date();
    const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);

    return {
      startUtc: start.toISOString(),
      endUtc: end.toISOString(),
    };
  }, []);

  const temperatureReadings = useSensorReadingsQuery({
    assetId,
    startUtc: range.startUtc,
    endUtc: range.endUtc,
    sensorType: 'temperature',
  });

  const windReadings = useSensorReadingsQuery({
    assetId,
    startUtc: range.startUtc,
    endUtc: range.endUtc,
    sensorType: 'wind',
  });

  const windContext = useContextBundleQuery({
    assetId,
    startUtc: '2026-03-06T00:00:00+00:00',
    endUtc: '2026-03-07T00:00:00+00:00',
    sensorType: 'wind',
  });

  const latestTemp = temperatureReadings.data?.[temperatureReadings.data.length - 1];
  const latestWind = windReadings.data?.[windReadings.data.length - 1];
  const latestSummary = windContext.data?.summaries?.[0];

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Weather Sensor Smoke Test</h1>
          <p className="text-sm text-gray-600">
            Milestone 1 check: API client + hooks + auth + query wiring
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <h2 className="mb-2 font-semibold text-gray-900">Latest Temperature</h2>
            {temperatureReadings.isLoading ? (
              <p className="text-sm text-gray-500">Loading...</p>
            ) : temperatureReadings.error ? (
              <p className="text-sm text-red-600">Failed to load temperature readings</p>
            ) : latestTemp ? (
              <div className="space-y-1 text-sm text-gray-700">
                <p>
                  <span className="font-medium">Value:</span>{' '}
                  {String(latestTemp.value?.air_temperature ?? 'N/A')} {latestTemp.units}
                </p>
                <p>
                  <span className="font-medium">Time:</span> {latestTemp.timestamp_utc}
                </p>
                <p>
                  <span className="font-medium">Source:</span>{' '}
                  {latestTemp.ingestion_source ?? 'N/A'}
                </p>
              </div>
            ) : (
              <p className="text-sm text-gray-500">No temperature data</p>
            )}
          </div>

          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <h2 className="mb-2 font-semibold text-gray-900">Latest Wind</h2>
            {windReadings.isLoading ? (
              <p className="text-sm text-gray-500">Loading...</p>
            ) : windReadings.error ? (
              <p className="text-sm text-red-600">Failed to load wind readings</p>
            ) : latestWind ? (
              <div className="space-y-1 text-sm text-gray-700">
                <p>
                  <span className="font-medium">Speed:</span>{' '}
                  {String(latestWind.value?.wind_speed ?? 'N/A')} {latestWind.units}
                </p>
                <p>
                  <span className="font-medium">Gust:</span>{' '}
                  {String(latestWind.value?.wind_gust ?? 'N/A')} {latestWind.units}
                </p>
                <p>
                  <span className="font-medium">Time:</span> {latestWind.timestamp_utc}
                </p>
              </div>
            ) : (
              <p className="text-sm text-gray-500">No wind data</p>
            )}
          </div>

          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <h2 className="mb-2 font-semibold text-gray-900">Wind Context Bundle</h2>
            {windContext.isLoading ? (
              <p className="text-sm text-gray-500">Loading...</p>
            ) : windContext.error ? (
              <p className="text-sm text-red-600">Failed to load context bundle</p>
            ) : latestSummary ? (
              <div className="space-y-1 text-sm text-gray-700">
                <p>
                  <span className="font-medium">Count:</span>{' '}
                  {String(latestSummary.metrics?.count ?? 'N/A')}
                </p>
                <p>
                  <span className="font-medium">Mean:</span>{' '}
                  {String(latestSummary.metrics?.mean ?? 'N/A')}
                </p>
                <p>
                  <span className="font-medium">Last:</span>{' '}
                  {String(latestSummary.metrics?.last ?? 'N/A')}
                </p>
                <p>
                  <span className="font-medium">Gust peak:</span>{' '}
                  {String(latestSummary.metrics?.gust_peak ?? 'N/A')}
                </p>
              </div>
            ) : (
              <p className="text-sm text-gray-500">No summary data</p>
            )}
          </div>
        </div>

        <div className="rounded-lg border bg-white p-4 shadow-sm">
          <h2 className="mb-2 font-semibold text-gray-900">Debug</h2>
          <pre className="overflow-auto rounded bg-gray-100 p-3 text-xs text-gray-800">
{JSON.stringify(
  {
    temperatureCount: temperatureReadings.data?.length ?? 0,
    windCount: windReadings.data?.length ?? 0,
    findingsCount: windContext.data?.findings?.length ?? 0,
    inputConfidenceScore: windContext.data?.input_confidence_score ?? null,
  },
  null,
  2
)}
          </pre>
        </div>
      </div>
    </div>
  );
}