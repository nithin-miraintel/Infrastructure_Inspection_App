'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { assetsApi, inspectionsApi, sensorsApi } from '@/lib/api';
import {
  useComputeWindowMutation,
  useSensorReadingsQuery,
  useSyncCoopsLatestMutation,
  useSyncNdbcLatestMutation,
} from '@/lib/hooks/useSensors';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import type { SensorReading } from '@/types';
import {
  ArrowLeft,
  MapPin,
  ClipboardList,
  Calendar,
  Pencil,
  X,
  Check,
  ChevronDown,
  Navigation,
  RefreshCw,
  Thermometer,
  Wind as WindIcon,
  CloudSun,
} from 'lucide-react';

const PRESET_LOCATIONS = [
  { name: 'Hornsea Wind Farm, UK', lat: 53.885, lng: 1.791 },
  { name: 'Dogger Bank Wind Farm, UK', lat: 54.75, lng: 2.25 },
  { name: 'London Array, UK', lat: 51.628, lng: 1.45 },
  { name: 'Walney Extension, UK', lat: 54.04, lng: -3.52 },
  { name: 'Block Island Wind Farm, US', lat: 41.127, lng: -71.52 },
  { name: 'Vineyard Wind, US', lat: 41.133, lng: -70.6 },
  { name: 'South Fork Wind Farm, US', lat: 40.96, lng: -72.14 },
  { name: 'Dover Harbour, UK', lat: 51.117, lng: 1.32 },
  { name: 'Plymouth Breakwater, UK', lat: 50.33, lng: -4.152 },
  { name: 'Felixstowe Port, UK', lat: 51.957, lng: 1.305 },
];

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function formatNumber(value?: number | null) {
  if (value == null || Number.isNaN(value)) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function getLatestReading(readings?: SensorReading[]) {
  if (!readings || readings.length === 0) return null;

  return readings.reduce((latest, current) => {
    const latestTs = new Date(latest.timestamp_utc).getTime();
    const currentTs = new Date(current.timestamp_utc).getTime();
    return currentTs > latestTs ? current : latest;
  });
}

function getMostRecentTimestamp(values: Array<string | undefined | null>) {
  const valid = values.filter(Boolean) as string[];
  if (valid.length === 0) return null;

  return valid.reduce((latest, current) =>
    new Date(current).getTime() > new Date(latest).getTime() ? current : latest
  );
}

export default function AssetDetailPage() {
  const params = useParams();
  const assetId = params.id as string;
  const queryClient = useQueryClient();

  const [editing, setEditing] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const [weatherActionError, setWeatherActionError] = useState<string | null>(null);

  const [editForm, setEditForm] = useState({
    name: '',
    location_name: '',
    latitude: '',
    longitude: '',
    status: '',
  });

  const { data: asset, isLoading: assetLoading } = useQuery({
    queryKey: ['asset', assetId],
    queryFn: () => assetsApi.get(assetId),
  });

  const { data: inspections = [] } = useQuery({
    queryKey: ['inspections', { asset_id: assetId }],
    queryFn: () => inspectionsApi.list({ asset_id: assetId }),
  });

  const updateMutation = useMutation({
    mutationFn: (data: any) => assetsApi.update(assetId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['asset', assetId] });
      queryClient.invalidateQueries({ queryKey: ['assets'] });
      setEditing(false);
    },
  });

  const sensorAssetId = assetId;

  const latestReadingsWindow = useMemo(() => {
    const end = new Date();
    const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);

    return {
      startUtc: start.toISOString(),
      endUtc: end.toISOString(),
    };
  }, [sensorAssetId]);

  const analyticsWindow = useMemo(() => {
    const now = new Date();
    const start = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
    );
    const end = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
    );

    return {
      startUtc: start.toISOString(),
      endUtc: end.toISOString(),
    };
  }, [sensorAssetId]);

  const temperatureReadingsQuery = useSensorReadingsQuery({
    assetId: sensorAssetId,
    startUtc: latestReadingsWindow.startUtc,
    endUtc: latestReadingsWindow.endUtc,
    sensorType: 'temperature',
  });

  const windReadingsQuery = useSensorReadingsQuery({
    assetId: sensorAssetId,
    startUtc: latestReadingsWindow.startUtc,
    endUtc: latestReadingsWindow.endUtc,
    sensorType: 'wind',
  });

  const syncCoopsMutation = useSyncCoopsLatestMutation();
  const syncNdbcMutation = useSyncNdbcLatestMutation();
  const computeWindowMutation = useComputeWindowMutation();

  useEffect(() => {
    if (!sensorAssetId) return;
    handleSyncLatest();
    const id = setInterval(handleSyncLatest, 5 * 60_000);
    return () => clearInterval(id);
  }, [sensorAssetId]);

  const latestTemperature = getLatestReading(temperatureReadingsQuery.data);
  const latestWind = getLatestReading(windReadingsQuery.data);

  const lastUpdated = getMostRecentTimestamp([
    latestTemperature?.timestamp_utc,
    latestWind?.timestamp_utc,
  ]);

  const isWeatherLoading =
    temperatureReadingsQuery.isLoading || windReadingsQuery.isLoading;

  const hasWeatherError =
    temperatureReadingsQuery.isError || windReadingsQuery.isError;

  const isSyncing =
    syncCoopsMutation.isPending || syncNdbcMutation.isPending;

  const isComputing = computeWindowMutation.isPending;

  async function handleSyncLatest() {
    setWeatherActionError(null);

    try {
      await Promise.all([
        syncCoopsMutation.mutateAsync({ asset_id: sensorAssetId }),
        syncNdbcMutation.mutateAsync({ asset_id: sensorAssetId }),
      ]);
    } catch {
      setWeatherActionError('Failed to sync latest weather data.');
    }
  }

  async function handleRecomputeAnalytics() {
    setWeatherActionError(null);

    try {
      await computeWindowMutation.mutateAsync({
        asset_id: sensorAssetId,
        sensor_type: 'temperature',
        start_utc: analyticsWindow.startUtc,
        end_utc: analyticsWindow.endUtc,
      });

      await computeWindowMutation.mutateAsync({
        asset_id: sensorAssetId,
        sensor_type: 'wind',
        start_utc: analyticsWindow.startUtc,
        end_utc: analyticsWindow.endUtc,
      });
    } catch {
      setWeatherActionError('Failed to recompute analytics for this asset.');
    }
  }

  function startEditing() {
    if (!asset) return;

    setEditForm({
      name: asset.name || '',
      location_name: asset.location_name || '',
      latitude: asset.latitude?.toString() || '',
      longitude: asset.longitude?.toString() || '',
      status: asset.status || 'active',
    });
    setEditing(true);
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();

    const payload: any = {
      name: editForm.name,
      location_name: editForm.location_name || undefined,
      status: editForm.status,
    };

    if (editForm.latitude && editForm.longitude) {
      payload.latitude = parseFloat(editForm.latitude);
      payload.longitude = parseFloat(editForm.longitude);
    } else {
      payload.latitude = null;
      payload.longitude = null;
    }

    updateMutation.mutate(payload);
  }

  function applyPreset(preset: typeof PRESET_LOCATIONS[number]) {
    setEditForm({
      ...editForm,
      location_name: preset.name,
      latitude: preset.lat.toString(),
      longitude: preset.lng.toString(),
    });
    setShowPresets(false);
  }

  if (assetLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-mira-blue border-t-transparent" />
      </div>
    );
  }

  if (!asset) return <div className="text-red-500">Asset not found.</div>;

  return (
    <div>
      <Link
        href="/assets"
        className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-mira-muted hover:text-mira-blue"
      >
        <ArrowLeft size={16} /> Back to Assets
      </Link>

      {/* Asset info card */}
      <div className="mb-6 rounded-xl border border-slate-200 bg-white p-6 shadow-card">
        {!editing ? (
          <>
            <div className="flex items-start justify-between">
              <div>
                <h1 className="text-xl font-bold text-slate-800">{asset.name}</h1>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <span className="rounded-md bg-sky-100 px-2.5 py-1 text-xs font-medium text-sky-700">
                    {asset.infrastructure_type.replace('_', ' ')}
                  </span>
                  <span
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      asset.status === 'active'
                        ? 'bg-emerald-50 text-emerald-700'
                        : asset.status === 'maintenance'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {asset.status}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={startEditing}
                  className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-600 transition-all hover:bg-slate-200"
                >
                  <Pencil size={13} /> Edit
                </button>
                <Link
                  href="/upload"
                  className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-md transition-all hover:shadow-lg"
                >
                  New Inspection
                </Link>
              </div>
            </div>

            <div className="mt-4 space-y-1.5">
              {asset.location_name && (
                <div className="flex items-center gap-2 text-sm text-mira-muted">
                  <MapPin size={14} /> {asset.location_name}
                </div>
              )}

              {asset.latitude != null && asset.longitude != null ? (
                <div className="ml-5 flex items-center gap-2 text-xs font-mono text-mira-faint">
                  {asset.latitude.toFixed(4)}°, {asset.longitude.toFixed(4)}°
                  <Link
                    href="/map"
                    className="ml-1 font-medium font-sans text-sky-500 hover:text-sky-700"
                  >
                    View on Map →
                  </Link>
                </div>
              ) : (
                <div className="mt-2 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-600">
                  <Navigation size={12} />
                  No coordinates set.
                  <button
                    onClick={startEditing}
                    className="font-medium underline hover:text-amber-800"
                  >
                    Add location
                  </button>
                  to see this asset on the map.
                </div>
              )}

              <div className="flex items-center gap-2 text-sm text-mira-faint">
                <Calendar size={14} /> Created{' '}
                {new Date(asset.created_at).toLocaleDateString()}
              </div>
            </div>
          </>
        ) : (
          <form onSubmit={handleSave}>
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-800">Edit Asset</h2>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Asset Name
                </label>
                <input
                  value={editForm.name}
                  onChange={(e) =>
                    setEditForm({ ...editForm, name: e.target.value })
                  }
                  required
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white"
                  placeholder="e.g. Turbine T-12"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Status
                </label>
                <select
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm({ ...editForm, status: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 focus:bg-white"
                >
                  <option value="active">Active</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="decommissioned">Decommissioned</option>
                </select>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <Navigation size={12} /> Location & Coordinates
                  </label>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowPresets(!showPresets)}
                      className="flex items-center gap-1 rounded-md bg-sky-50 px-2.5 py-1 text-[10px] font-semibold text-sky-600 transition-all hover:bg-sky-100 hover:text-sky-800"
                    >
                      Quick Fill <ChevronDown size={10} />
                    </button>

                    {showPresets && (
                      <div className="absolute right-0 top-full z-50 mt-1 max-h-56 w-64 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
                        {PRESET_LOCATIONS.map((p, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => applyPreset(p)}
                            className="w-full border-b border-slate-50 px-3 py-2 text-left text-xs transition-colors last:border-0 hover:bg-sky-50"
                          >
                            <span className="font-medium text-slate-700">
                              {p.name}
                            </span>
                            <span className="mt-0.5 block text-[10px] text-mira-faint">
                              {p.lat.toFixed(3)}°, {p.lng.toFixed(3)}°
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <input
                    value={editForm.location_name}
                    onChange={(e) =>
                      setEditForm({ ...editForm, location_name: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-sky-300"
                    placeholder="Location name, e.g. Hornsea Wind Farm"
                  />

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[10px] font-medium text-mira-faint">
                        Latitude
                      </label>
                      <input
                        value={editForm.latitude}
                        onChange={(e) =>
                          setEditForm({ ...editForm, latitude: e.target.value })
                        }
                        type="number"
                        step="any"
                        min="-90"
                        max="90"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-800 placeholder:text-slate-400 focus:border-sky-300"
                        placeholder="e.g. 53.885"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[10px] font-medium text-mira-faint">
                        Longitude
                      </label>
                      <input
                        value={editForm.longitude}
                        onChange={(e) =>
                          setEditForm({ ...editForm, longitude: e.target.value })
                        }
                        type="number"
                        step="any"
                        min="-180"
                        max="180"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-800 placeholder:text-slate-400 focus:border-sky-300"
                        placeholder="e.g. 1.791"
                      />
                    </div>
                  </div>

                  <p className="text-[10px] text-mira-faint">
                    Use &quot;Quick Fill&quot; to pick from known locations, or enter
                    coordinates from Google Maps.
                  </p>
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  disabled={updateMutation.isPending}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 py-2.5 text-sm font-semibold text-white shadow-md transition-all hover:shadow-lg disabled:opacity-50"
                >
                  <Check size={15} />{' '}
                  {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
                </button>

                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="flex-1 rounded-lg border border-slate-200 py-2.5 text-sm font-medium text-slate-600 transition-all hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>

              {updateMutation.isError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
                  Failed to update. Please try again.
                </p>
              )}
            </div>
          </form>
        )}
      </div>

      {/* Weather section */}
      <div className="mb-6 rounded-xl border border-slate-200 bg-white p-6 shadow-card">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <CloudSun size={18} className="text-sky-600" />
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
                Weather
              </h2>
            </div>
            <p className="mt-1 text-sm text-mira-muted">
              Current conditions for this asset from the last 24 hours.
            </p>
            <p className="mt-1 text-xs text-mira-faint">
              Last updated: {formatDateTime(lastUpdated)}
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              onClick={handleSyncLatest}
              disabled={isSyncing}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-all hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                size={15}
                className={isSyncing ? 'animate-spin' : ''}
              />
              {isSyncing ? 'Syncing...' : 'Sync latest'}
            </button>

            <button
              onClick={handleRecomputeAnalytics}
              disabled={isComputing}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-md transition-all hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                size={15}
                className={isComputing ? 'animate-spin' : ''}
              />
              {isComputing ? 'Computing...' : 'Recompute analytics'}
            </button>
          </div>
        </div>

        {weatherActionError && (
          <div className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
            {weatherActionError}
          </div>
        )}

        {hasWeatherError && !isWeatherLoading && (
          <div className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
            Failed to load weather readings for this asset.
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="mb-3 flex items-center gap-2">
              <Thermometer size={16} className="text-sky-600" />
              <h3 className="text-sm font-semibold text-slate-800">
                Latest Temperature
              </h3>
            </div>

            {isWeatherLoading ? (
              <p className="text-sm text-mira-muted">Loading...</p>
            ) : latestTemperature ? (
              <div className="space-y-1.5 text-sm text-slate-700">
                <p>
                  <span className="font-medium">Value:</span>{' '}
                  {formatNumber(latestTemperature.value?.air_temperature)}{' '}
                  {latestTemperature.units}
                </p>
                <p>
                  <span className="font-medium">Time:</span>{' '}
                  {formatDateTime(latestTemperature.timestamp_utc)}
                </p>
                <p>
                  <span className="font-medium">Source:</span>{' '}
                  {latestTemperature.ingestion_source ?? '—'}
                </p>
                <p>
                  <span className="font-medium">Readings in 24h:</span>{' '}
                  {temperatureReadingsQuery.data?.length ?? 0}
                </p>
              </div>
            ) : (
              <p className="text-sm text-mira-muted">No temperature data available.</p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="mb-3 flex items-center gap-2">
              <WindIcon size={16} className="text-sky-600" />
              <h3 className="text-sm font-semibold text-slate-800">Latest Wind</h3>
            </div>

            {isWeatherLoading ? (
              <p className="text-sm text-mira-muted">Loading...</p>
            ) : latestWind ? (
              <div className="space-y-1.5 text-sm text-slate-700">
                <p>
                  <span className="font-medium">Speed:</span>{' '}
                  {formatNumber(latestWind.value?.wind_speed)} {latestWind.units}
                </p>
                <p>
                  <span className="font-medium">Gust:</span>{' '}
                  {formatNumber(latestWind.value?.wind_gust)} {latestWind.units}
                </p>
                <p>
                  <span className="font-medium">Time:</span>{' '}
                  {formatDateTime(latestWind.timestamp_utc)}
                </p>
                <p>
                  <span className="font-medium">Source:</span>{' '}
                  {latestWind.ingestion_source ?? '—'}
                </p>
              </div>
            ) : (
              <p className="text-sm text-mira-muted">No wind data available.</p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="mb-3 flex items-center gap-2">
              <CloudSun size={16} className="text-sky-600" />
              <h3 className="text-sm font-semibold text-slate-800">
                Weather Sync Status
              </h3>
            </div>

            <div className="space-y-1.5 text-sm text-slate-700">
              <p>
                <span className="font-medium">Sensor asset id:</span> {sensorAssetId}
              </p>
              <p>
                <span className="font-medium">Wind station:</span> 44065
              </p>
              <p>
                <span className="font-medium">Analytics window:</span>{' '}
                {analyticsWindow.startUtc.slice(0, 10)}
              </p>
              <p>
                <span className="font-medium">Temperature loaded:</span>{' '}
                {temperatureReadingsQuery.data?.length ?? 0}
              </p>
              <p>
                <span className="font-medium">Wind loaded:</span>{' '}
                {windReadingsQuery.data?.length ?? 0}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Inspections list */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-card">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-slate-700">
          Inspections ({inspections.length})
        </h2>

        {inspections.length === 0 ? (
          <div className="py-8 text-center">
            <ClipboardList size={32} className="mx-auto mb-2 text-slate-300" />
            <p className="text-sm text-mira-muted">
              No inspections for this asset yet.
            </p>
            <Link
              href="/upload"
              className="mt-1 inline-block text-sm font-medium text-mira-blue hover:underline"
            >
              Upload one
            </Link>
          </div>
        ) : (
          <div className="space-y-2">
            {inspections.map((insp: any) => (
              <Link
                key={insp.id}
                href={`/inspections/${insp.id}`}
                className="flex items-center justify-between rounded-lg border border-transparent px-4 py-3 transition-colors hover:border-slate-100 hover:bg-slate-50"
              >
                <div>
                  <p className="text-sm font-medium text-slate-700">{insp.name}</p>
                  <p className="mt-0.5 text-xs text-mira-faint">
                    {insp.image_count} image{insp.image_count !== 1 ? 's' : ''} ·{' '}
                    {new Date(insp.created_at).toLocaleDateString()}
                  </p>
                </div>

                <span
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    insp.status === 'completed'
                      ? 'bg-emerald-50 text-emerald-700'
                      : insp.status === 'pending'
                        ? 'bg-amber-50 text-amber-700'
                        : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {insp.status}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}