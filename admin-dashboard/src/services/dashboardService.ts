import { apiClient } from '../api/client';
import type { DashboardStatistics } from '../types/rag';

export const dashboardService = {
  async getStats(): Promise<DashboardStatistics> {
    const { data } = await apiClient.get<DashboardStatistics>('/api/v1/admin/dashboard/stats');
    return data;
  },

  async getCropDistribution(): Promise<{ distribution: { crop: string; label: string; count: number; indexed: number }[] }> {
    const { data } = await apiClient.get('/api/v1/admin/dashboard/crop-distribution');
    return data;
  },

  async getProcessingStats(): Promise<{
    total: number;
    indexed: number;
    processing: number;
    uploaded: number;
    failed: number;
    total_tables: number;
    total_ocr_pages: number;
  }> {
    const { data } = await apiClient.get('/api/v1/admin/dashboard/processing-stats');
    return data;
  },
};
