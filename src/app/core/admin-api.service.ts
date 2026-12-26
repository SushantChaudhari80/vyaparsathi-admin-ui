import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from './api-config';

export interface AdminOrder {
  id: number;
  orderNumber: string;
  retailerName: string;
  retailerMobile: string;
  orderStatus: string;
  paymentStatus: string;
  grandTotal: number;
  placedAt?: string | null;
  city?: string | null;
}

export interface AdminOrderDetail {
  id: number;
  orderNumber: string;
  orderStatus: string;
  paymentMethod: string;
  paymentStatus: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  deliveryCharge: number;
  grandTotal: number;
  paidAmount: number;
  customerNote?: string | null;
  distributorNote?: string | null;
  placedAt?: string | null;
  retailer: { businessName: string; contactName: string; mobileNumber: string };
  deliveryAddress?: {
    addressLabel: string;
    contactName: string;
    mobileNumber: string;
    addressLine1: string;
    addressLine2?: string | null;
    villageCity: string;
    district: string;
    state: string;
    pincode?: string | null;
  } | null;
  items: Array<{
    productName: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    unitSymbol?: string;
  }>;
  statusHistory: Array<{
    oldStatus?: string | null;
    newStatus: string;
    changedByName?: string | null;
    remarks?: string | null;
    createdAt?: string | null;
  }>;
}

export interface Product {
  id: number;
  categoryId?: number;
  unitId?: number;
  productName: string;
  description?: string;
  brandName?: string;
  sellingPrice: number;
  categoryName?: string;
  unitName?: string;
  unitSymbol?: string;
  image?: string;
}

export interface AdminCategory {
  id: number;
  parentId: number;
  name: string;
  description: string;
  active: boolean;
}

export interface Retailer {
  id: number;
  businessName: string;
  contactName: string;
  mobileNumber: string;
  villageCity: string;
  district: string;
  addressLine1?: string;
  active: boolean;
}

export interface PaymentEntry {
  entryType: string;
  entryId: string;
  paymentId?: number;
  orderId?: number;
  retailerId: number;
  retailerName: string;
  amount: number;
  paymentMethod?: string;
  paymentDate?: string;
  referenceNumber?: string;
  notes?: string;
  collectedByName?: string;
  orderNumbers: string;
}

export interface RetailerDue {
  retailerId: number;
  retailerName: string;
  totalBilled: number;
  totalPaid: number;
  outstandingDue: number;
}

export interface AdminNotification {
  id: number;
  eventType: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  createdAt: string;
  readAt: string | null;
  read: boolean;
}

export interface NotificationPage {
  items: AdminNotification[];
  total: number;
  unreadCount: number;
  limit: number;
  offset: number;
}

export interface AnnouncementResponse {
  announcementId: number;
  title: string;
  body: string;
  recipientCount: number;
  message: string;
}

@Injectable({ providedIn: 'root' })
export class AdminApiService {
  private readonly http = inject(HttpClient);

  notifications(limit = 20, offset = 0, unreadOnly = false): Observable<NotificationPage> {
    const params = new HttpParams()
      .set('limit', limit)
      .set('offset', offset)
      .set('unreadOnly', unreadOnly);
    return this.http.get<NotificationPage>(`${API_BASE_URL}/notifications`, { params });
  }

  markNotificationRead(notificationId: number): Observable<{ notificationId: number; read: boolean }> {
    return this.http.patch<{ notificationId: number; read: boolean }>(
      `${API_BASE_URL}/notifications/${notificationId}/read`,
      null,
    );
  }

  markAllNotificationsRead(): Observable<{ updatedCount: number }> {
    return this.http.patch<{ updatedCount: number }>(
      `${API_BASE_URL}/notifications/read-all`,
      null,
    );
  }

  publishAnnouncement(title: string, body: string): Observable<AnnouncementResponse> {
    return this.http.post<AnnouncementResponse>(`${API_BASE_URL}/admin/announcements`, {
      title,
      body,
    });
  }

  orders(): Observable<AdminOrder[]> {
    return this.http.get<AdminOrder[]>(`${API_BASE_URL}/admin/orders`);
  }

  order(id: number): Observable<AdminOrderDetail> {
    return this.http.get<AdminOrderDetail>(`${API_BASE_URL}/admin/orders/${id}`);
  }

  updateOrderStatus(id: number, status: string, remarks: string): Observable<void> {
    return this.http.patch<void>(`${API_BASE_URL}/admin/orders/${id}/status`, {
      status,
      remarks: remarks.trim() || 'NA',
    });
  }

  recordOrderPayment(id: number, amount: number): Observable<Record<string, unknown>> {
    return this.http.post<Record<string, unknown>>(
      `${API_BASE_URL}/admin/orders/${id}/payments`,
      { amount },
    );
  }

  products(): Observable<Product[]> {
    return this.http.get<Product[]>(`${API_BASE_URL}/products`);
  }

  categories(): Observable<Array<{ id: number; name: string }>> {
    return this.http.get<Array<{ id: number; name: string }>>(`${API_BASE_URL}/categories`);
  }

  adminCategories(): Observable<AdminCategory[]> {
    return this.http.get<AdminCategory[]>(`${API_BASE_URL}/admin/categories`);
  }

  createCategory(payload: Pick<AdminCategory, 'name' | 'parentId' | 'description'>): Observable<{ id: number }> {
    return this.http.post<{ id: number }>(`${API_BASE_URL}/admin/categories`, payload);
  }

  updateCategory(
    id: number,
    payload: Pick<AdminCategory, 'name' | 'parentId' | 'description'>,
  ): Observable<{ message: string }> {
    return this.http.put<{ message: string }>(`${API_BASE_URL}/admin/categories/${id}`, payload);
  }

  deleteCategory(id: number): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${API_BASE_URL}/admin/categories/${id}`);
  }

  saveProduct(
    payload: Record<string, unknown>,
    image: File | null,
    id?: number,
  ): Observable<Record<string, unknown>> {
    const form = new FormData();
    form.append('product', new Blob([JSON.stringify(payload)], { type: 'application/json' }));
    if (image) form.append('image', image, image.name);
    return id
      ? this.http.put<Record<string, unknown>>(`${API_BASE_URL}/admin/products/${id}`, form)
      : this.http.post<Record<string, unknown>>(`${API_BASE_URL}/admin/products`, form);
  }

  deleteProduct(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/admin/products/${id}`);
  }

  retailers(): Observable<Retailer[]> {
    return this.http.get<Retailer[]>(`${API_BASE_URL}/admin/retailers`);
  }

  addRetailer(payload: Omit<Retailer, 'id' | 'active'> & { password: string }): Observable<unknown> {
    return this.http.post(`${API_BASE_URL}/admin/retailers`, payload);
  }

  updateRetailer(id: number, payload: Omit<Retailer, 'id' | 'active'>): Observable<unknown> {
    return this.http.put(`${API_BASE_URL}/admin/retailers/${id}`, payload);
  }

  deleteRetailer(id: number): Observable<unknown> {
    return this.http.delete(`${API_BASE_URL}/admin/retailers/${id}`);
  }

  reactivateRetailer(id: number): Observable<{ retailerId: number; message: string }> {
    return this.http.patch<{ retailerId: number; message: string }>(
      `${API_BASE_URL}/admin/retailers/${id}/reactivate`,
      null,
    );
  }

  payments(from = '', to = ''): Observable<PaymentEntry[]> {
    let params = new HttpParams().set('limit', 500).set('offset', 0);
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<PaymentEntry[]>(`${API_BASE_URL}/admin/payments`, { params });
  }

  retailerPayments(retailerId: number, from = '', to = ''): Observable<PaymentEntry[]> {
    let params = new HttpParams().set('limit', 500).set('offset', 0);
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<PaymentEntry[]>(
      `${API_BASE_URL}/admin/retailers/${retailerId}/payments`,
      { params },
    );
  }

  dues(): Observable<RetailerDue[]> {
    return this.http.get<RetailerDue[]>(`${API_BASE_URL}/admin/payments/dues`);
  }

  retailerDue(retailerId: number): Observable<RetailerDue> {
    return this.http.get<RetailerDue>(
      `${API_BASE_URL}/admin/retailers/${retailerId}/payments/dues`,
    );
  }

  collectPayment(
    retailerId: number,
    payload: {
      amount: number;
      paymentMethod: string;
      paymentDate: string;
      referenceNumber?: string;
      notes?: string;
    },
  ): Observable<Record<string, unknown>> {
    return this.http.post<Record<string, unknown>>(
      `${API_BASE_URL}/admin/retailers/${retailerId}/payments`,
      payload,
    );
  }
}
