'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sensorsApi } from '@/lib/api';
import type {
  AssetSensorMetadataPayload,
  ComputeWindowPayload,
  GetContextBundleParams,
  GetSensorReadingsParams,
  SyncCoopsLatestParams,
  SyncNdbcLatestParams,
} from '@/types';

export const sensorKeys = {
  all: ['sensors'] as const,

  readings: () => [...sensorKeys.all, 'readings'] as const,
  readingsByParams: (params: GetSensorReadingsParams) =>
    [...sensorKeys.readings(), params] as const,

  contextBundles: () => [...sensorKeys.all, 'context_bundle'] as const,
  contextBundleByParams: (params: GetContextBundleParams) =>
    [...sensorKeys.contextBundles(), params] as const,
};

export function useSensorReadingsQuery(params: GetSensorReadingsParams) {
  return useQuery({
    queryKey: sensorKeys.readingsByParams(params),
    queryFn: () => sensorsApi.getReadings(params),
    enabled: Boolean(params.assetId && params.startUtc && params.endUtc),
  });
}

export function useContextBundleQuery(params: GetContextBundleParams) {
  return useQuery({
    queryKey: sensorKeys.contextBundleByParams(params),
    queryFn: () => sensorsApi.getContextBundle(params),
    enabled: Boolean(params.assetId && params.startUtc && params.endUtc),
  });
}

export function useComputeWindowMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: ComputeWindowPayload) => sensorsApi.computeWindow(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: sensorKeys.all });
    },
  });
}

export function useUpsertThresholdsMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: AssetSensorMetadataPayload) =>
      sensorsApi.upsertAssetSensorMetadata(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: sensorKeys.all });
    },
  });
}

export function useSyncCoopsLatestMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: SyncCoopsLatestParams) => sensorsApi.syncCoopsLatest(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: sensorKeys.all });
    },
  });
}

export function useSyncCoopsRangeMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: SyncCoopsRangeParams) => sensorsApi.syncCoopsRange(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: sensorKeys.all });
    },
  });
}

export function useSyncNdbcLatestMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: SyncNdbcLatestParams) => sensorsApi.syncNdbcLatest(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: sensorKeys.all });
    },
  });
}