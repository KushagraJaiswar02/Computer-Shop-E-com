import { api } from '../api';
import type { HardwareEnquiry } from '../../types';
import { ProductRequest, RequestsService } from './contracts';

// Enquiries are stored by the shop; nothing is kept in the browser.
export const requestsService: RequestsService = {
  async listProductRequests() {
    const { enquiries } = await api<{ enquiries: HardwareEnquiry[] }>('/api/enquiries/mine');
    return enquiries.map((row): ProductRequest => ({ id: row.id, userId: null, createdAt: row.createdAt, message: row.message, productName: row.product?.name, status: row.status, isMock: false }));
  },
  submitProductRequest: (input, requestId) => api<{ id: string }>('/api/enquiries', 'POST', { ...input, requestId }),
};
