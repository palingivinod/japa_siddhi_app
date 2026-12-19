export type OrderType =
  | 'BANA_LINGAM'
  | 'RAMAKOTI_BOOKS'
  | 'HOMA_BHASMA'
  | 'BIRAVA_PENDANT'
  | 'SHIVAKOTI_BOOKS'
  | 'GOU_MAYA_BHASMA'
  | 'YANTRAS'
  | 'TEMPLE_PRATHISTA_YANTRA'
  | 'SEVA_HUB'
  | 'SPIRITUAL_PRODUCT'
  | 'ANNADANAM'
  | 'NITHYA_HOMAM'
  /** Custom Seva Hub categories use Hub_* keys as order_type. */
  | (string & {});

export type OrderSource =
  | 'PURCHASE'
  | 'CHALLENGE'
  | 'MILESTONE'
  | 'ADMIN_GIFT';

export type PaymentStatus =
  | 'PENDING'
  | 'SUCCESS'
  | 'FAILED'
  | 'REFUNDED';

export type OrderStatus =
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'CALLED_TALKED'
  | 'SANKALP_TAKEN'
  | 'CONFIRMED'
  | 'PROCESSING'
  | 'READY'
  | 'PACKING'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'ACTIVE'
  | 'INACTIVE';

export interface CreateOrderRequest {

  userId: number;

  orderType: OrderType;

  orderSource: OrderSource;

  itemName: string;

  quantity: number;

  paymentId?: number | null;

  orderStatus?: OrderStatus;

  remarks?: string | null;

}

export interface UpdateOrderStatusRequest {

  orderStatus: OrderStatus;

}

export interface UpdatePaymentStatusRequest {

  paymentStatus: PaymentStatus;

}

export interface OrderResponse {

  id: number;

  userId: number;

  orderNumber: string;

  orderType: OrderType;

  orderSource: OrderSource;

  itemName: string;

  quantity: number;

  paymentId: number | null;

  paymentStatus: PaymentStatus;

  orderStatus: OrderStatus;

  remarks: string | null;

  createdAt: Date;

  updatedAt: Date;

}