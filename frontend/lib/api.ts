import axios from 'axios';
import { getToken, clearAuth } from './auth';
import type {
  AuthToken,
  Asset,
  Inspection,
  ImageRecord,
  AnalysisResult,
  DashboardOverview,
  SensorReading,
  ContextBundleResponse,
  GetSensorReadingsParams,
  GetContextBundleParams,
  ComputeWindowPayload,
  ComputeWindowResponse,
  AssetSensorMetadataPayload,
  SyncCoopsLatestParams,
  SyncCoopsLatestResponse,
  SyncNdbcLatestParams,
  SyncNdbcLatestResponse,
} from '@/types';

const api = axios.create({ baseURL: '/api/v1' });

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (r) => r,
  (error) => {
    if (error.response?.status === 401) {
      clearAuth();
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// Auth
export const authApi = {
  login: (email: string, password: string) =>
    api.post<AuthToken>('/auth/login', { email, password }).then((r) => r.data),

  register: (email: string, password: string, full_name?: string) =>
    api.post<AuthToken>('/auth/register', { email, password, full_name }).then((r) => r.data),

  me: () => api.get('/auth/me').then((r) => r.data),
};

// Dashboard
export const dashboardApi = {
  overview: () => api.get<DashboardOverview>('/dashboard/overview').then((r) => r.data),
};

// Assets
export const assetsApi = {
  list: (params?: { infrastructure_type?: string; status?: string }) =>
    api.get<Asset[]>('/assets', { params }).then((r) => r.data),

  get: (id: string) => api.get<Asset>(`/assets/${id}`).then((r) => r.data),

  create: (data: Partial<Asset>) =>
    api.post<Asset>('/assets', data).then((r) => r.data),

  update: (id: string, data: Partial<Asset>) =>
    api.patch<Asset>(`/assets/${id}`, data).then((r) => r.data),

  delete: (id: string) => api.delete(`/assets/${id}`),
};

// Inspections
export const inspectionsApi = {
  list: (params?: { asset_id?: string }) =>
    api.get<Inspection[]>('/inspections', { params }).then((r) => r.data),

  get: (id: string) => api.get<Inspection>(`/inspections/${id}`).then((r) => r.data),

  create: (data: Partial<Inspection>) =>
    api.post<Inspection>('/inspections', data).then((r) => r.data),

  update: (id: string, data: Partial<Inspection>) =>
    api.patch<Inspection>(`/inspections/${id}`, data).then((r) => r.data),

  delete: (id: string) => api.delete(`/inspections/${id}`),
};

// Images
export const imagesApi = {
  upload: (inspectionId: string, files: File[], componentType?: string) => {
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    if (componentType) form.append('component_type', componentType);

    return api
      .post(`/inspections/${inspectionId}/images/upload`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data);
  },

  list: (inspectionId: string) =>
    api.get<ImageRecord[]>(`/inspections/${inspectionId}/images`).then((r) => r.data),

  get: (id: string) => api.get<ImageRecord>(`/images/${id}`).then((r) => r.data),
};

// Analysis
export const analysisApi = {
  analyze: (imageId: string) =>
    api.post<AnalysisResult>(`/images/${imageId}/analyze`).then((r) => r.data),

  getDetections: (imageId: string) =>
    api.get(`/images/${imageId}/detections`).then((r) => r.data),
};

// Sensors / Weather
export const sensorsApi = {
  getReadings: ({ assetId, startUtc, endUtc, sensorType }: GetSensorReadingsParams) =>
    api
      .get<SensorReading[]>('/sensors/readings', {
        params: {
          asset_id: assetId,
          start_utc: startUtc,
          end_utc: endUtc,
          ...(sensorType ? { sensor_type: sensorType } : {}),
        },
      })
      .then((r) => r.data),

  getContextBundle: ({ assetId, startUtc, endUtc, sensorType }: GetContextBundleParams) =>
    api
      .get<ContextBundleResponse>('/sensors/context_bundle', {
        params: {
          asset_id: assetId,
          start_utc: startUtc,
          end_utc: endUtc,
          ...(sensorType ? { sensor_type: sensorType } : {}),
        },
      })
      .then((r) => r.data),

  computeWindow: (data: ComputeWindowPayload) =>
  api.post<ComputeWindowResponse>('/sensors/compute/window', null, {
    params: {
      asset_id: data.asset_id,
      sensor_type: data.sensor_type,
      start_utc: data.start_utc,
      end_utc: data.end_utc,
    },
  }).then((r) => r.data),

  upsertAssetSensorMetadata: (data: AssetSensorMetadataPayload) =>
    api.put<unknown>('/sensors/asset_sensor_metadata', data).then((r) => r.data),

  syncCoopsLatest: ({ asset_id }: SyncCoopsLatestParams) =>
    api
      .post<SyncCoopsLatestResponse>('/sensors/noaa_coops/sync/latest', null, {
        params: { asset_id },
      })
      .then((r) => r.data),

  syncCoopsRange: ({ asset_id, begin_yyyymmdd, end_yyyymmdd }: SyncCoopsRangeParams) =>
    api
      .post<SyncCoopsRangeResponse>('/sensors/noaa_coops/sync/range', null, {
        params: { asset_id, begin_yyyymmdd, end_yyyymmdd },
      })
      .then((r) => r.data),

  syncNdbcLatest: ({ asset_id, station_id }: SyncNdbcLatestParams) =>
    api
      .post<SyncNdbcLatestResponse>('/sensors/noaa_ndbc/sync/latest', null, {
        params: {
          asset_id,
          ...(station_id ? { station_id } : {}),
        },
      })
      .then((r) => r.data),

  syncNdbcRange: ({ asset_id, begin_yyyymmdd, end_yyyymmdd }: SyncNdbcRangeParams) =>
    api
      .post<SyncNdbcRangeResponse>('/sensors/noaa_ndbc/sync/range', null, {
        params: { asset_id, begin_yyyymmdd, end_yyyymmdd },
      })
      .then((r) => r.data),
};

export default api;