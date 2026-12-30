import {
  randomUUID,
} from 'crypto';

import {
  CreateOrderRequest,
  OrderStatus,
  PaymentStatus,
} from './order.types';

import orderRepository from './order.repository';
import AppError from '../../utils/appError';
import {parseOrderCreatedMs} from '../../utils/orderCreatedMs';

class OrderService {

  async create(
    data: CreateOrderRequest & {numberPrefix?: string},
  ) {

    const {numberPrefix, ...order} = data;

    // Product orders: one open (non-delivered) order blocks all new product orders.
    // Homam / Annadanam seva rows are excluded.
    const orderType = String(order.orderType || '').toUpperCase();
    const isSevaRow =
      orderType === 'NITHYA_HOMAM' ||
      orderType === 'ANNADANAM' ||
      orderType === 'TEMPLE_PRATHISTA_YANTRA';
    if (order.userId && order.orderType && !isSevaRow) {
      // Admin Order Blocked Users — hard block until unblocked.
      try {
        const {
          getActiveOrderBlockForUser,
          adminOrderBlockMessage,
        } = await import('../admin/orderBlockedUsers.service');
        const adminBlock = await getActiveOrderBlockForUser(order.userId);
        if (adminBlock) {
          throw new AppError(adminOrderBlockMessage(adminBlock), 403);
        }
      } catch (err) {
        if (err instanceof AppError) {
          throw err;
        }
        // Table/query issues should not hard-crash order create; log and continue.
        console.warn('Order blocked-users check failed:', err);
      }

      const activeOrder = await orderRepository.findAnyActiveProductOrder(
        order.userId,
      );
      if (activeOrder) {
        throw new AppError(
          `Already one order (${activeOrder.orderNumber}) is in progress. You can order another once your previous order is delivered.`,
          400,
        );
      }

      // Homa / Pooja Bhasmam: block reorder for 30 days from last non-cancelled
      // order (includes soft-deleted — hide from My Orders must not clear cooldown).
      if (orderType === 'HOMA_BHASMA' || orderType === 'GOU_MAYA_BHASMA') {
        const recent = await orderRepository.findRecentBhasmamOrder(
          order.userId,
          orderType as 'HOMA_BHASMA' | 'GOU_MAYA_BHASMA',
          30,
        );
        if (recent) {
          const orderedMs = parseOrderCreatedMs(recent.createdAt);
          const item =
            orderType === 'GOU_MAYA_BHASMA' ? 'Pooja Bhasmam' : 'Homa Bhasmam';
          if (orderedMs > 0) {
            const available = new Date(orderedMs + 30 * 24 * 60 * 60 * 1000);
            const orderedLabel = new Date(orderedMs).toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: 'Asia/Kolkata',
            });
            const availableLabel = available.toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: 'Asia/Kolkata',
            });
            throw new AppError(
              `You ordered ${item} on ${orderedLabel}. You can order again after 30 days, on ${availableLabel}.`,
              400,
            );
          }
          throw new AppError(
            `You ordered ${item} recently. You can order again after 30 days.`,
            400,
          );
        }
      }
    }

    const orderNumber = await orderRepository.getNextOrderNumber(numberPrefix);

    const id =
      await orderRepository.create(
        order,
        orderNumber,
      );

    return {
      id,
      orderNumber,
    };

  }

  async getById(
    id: number,
  ) {
    // Refresh DTDC status when devotee opens order details.
    try {
      const {
        syncOrderCourierTracking,
        ensureOrderCourierColumns,
      } = await import('./orderShipping.service');
      await ensureOrderCourierColumns();
      const latest = await orderRepository.getById(id);
      const awb = String(latest?.courierAwb || '').trim();
      const status = String(latest?.orderStatus || '')
        .trim()
        .toUpperCase()
        .replace(/[-\s]+/g, '_');
      const received = Boolean(latest?.userReceived);
      // Sync any open AWB (not only SHIPPED) so DTDC cancel/booked updates reach the app.
      if (
        awb &&
        status !== 'CANCELLED' &&
        status !== 'CANCELED' &&
        !(status === 'DELIVERED' && received)
      ) {
        await syncOrderCourierTracking(id, {notifyOnDelivered: true});
      }
    } catch (err) {
      console.warn('[dtdc] getById sync skipped', id, err);
    }

    const order =
      await orderRepository.getById(
        id,
      );

    if (!order) {

      throw new Error(
        'Order not found',
      );

    }

    return order;

  }

  async getUserOrders(
    userId: number,
  ) {
    const rows = await orderRepository.getUserOrders(userId);
    const {
      mapCourierRow,
      userFacingCourierLabel,
      blankCourierFields,
      syncOrderCourierTracking,
    } = await import('./orderShipping.service');
    const {buildDtdcPublicTrackUrl} = await import(
      '../../services/dtdc.service'
    );

    // Best-effort live refresh for a few open shipped AWBs (keeps list statuses current).
    const toRefresh = (rows || [])
      .filter((row: any) => {
        const awb = String(row.courierAwb || row.courier_awb || '').trim();
        const status = String(row.orderStatus || '')
          .trim()
          .toUpperCase()
          .replace(/[-\s]+/g, '_');
        const received = Boolean(row.userReceived || row.user_received);
        return (
          awb &&
          status !== 'CANCELLED' &&
          status !== 'CANCELED' &&
          !(status === 'DELIVERED' && received)
        );
      })
      .slice(0, 5);
    if (toRefresh.length) {
      await Promise.all(
        toRefresh.map((row: any) =>
          syncOrderCourierTracking(Number(row.id), {
            notifyOnDelivered: true,
          }).catch(() => undefined),
        ),
      );
    }
    const freshRows =
      toRefresh.length > 0
        ? await orderRepository.getUserOrders(userId)
        : rows;

    return (freshRows || []).map((row: any) => {
      const courier = mapCourierRow(row || blankCourierFields());
      const awb = courier.courierAwb;
      const trackingUrl =
        courier.courierTrackingUrl ||
        (awb ? buildDtdcPublicTrackUrl(awb) : '');
      const status = String(row.orderStatus || '')
        .trim()
        .toUpperCase();
      const courierLabel = userFacingCourierLabel(
        status,
        courier.courierStatus,
        courier.courierRawStatus,
      );
      return this.withOutOfDtdcUserTracking(row, {
        ...row,
        awbNumber: awb,
        trackingNumber: awb,
        courierAwb: awb,
        courierName: courier.courierName || (awb ? 'DTDC' : ''),
        courierStatus: courier.courierStatus,
        courierRawStatus: courier.courierRawStatus,
        trackingUrl,
        courierTrackingUrl: trackingUrl,
        currentStatus:
          status === 'SHIPPED' || status === 'DELIVERED'
            ? courierLabel || undefined
            : undefined,
      });
    });
  }

  async updateOrderStatus(
    id: number,
    status: OrderStatus,
  ) {

    await orderRepository.updateOrderStatus(
      id,
      status,
    );

    return {

      success: true,

    };

  }

  async getTracking(id: number) {
    // Refresh DTDC status for open consignments (best-effort, non-blocking on failure).
    try {
      const {
        syncOrderCourierTracking,
        ensureOrderCourierColumns,
      } = await import('./orderShipping.service');
      await ensureOrderCourierColumns();
      const latest = await orderRepository.getById(id);
      const awb = String(latest?.courierAwb || '').trim();
      const status = String(latest?.orderStatus || '')
        .trim()
        .toUpperCase()
        .replace(/[-\s]+/g, '_');
      const received = Boolean(latest?.userReceived);
      if (
        awb &&
        status !== 'CANCELLED' &&
        status !== 'CANCELED' &&
        !(status === 'DELIVERED' && received)
      ) {
        await syncOrderCourierTracking(id, {notifyOnDelivered: true});
      }
    } catch (err) {
      console.warn('[dtdc] getTracking sync skipped', id, err);
    }

    const order = await this.getById(id);
    const created = new Date(order.createdAt || Date.now());
    const PENDING_LABEL = 'Update soon';

    /** Real calendar day in IST — never invents a future/guessed date. */
    const formatDay = (raw: Date | string | number | null | undefined) => {
      if (raw == null || raw === '') {
        return '';
      }
      const date = raw instanceof Date ? raw : new Date(raw);
      if (Number.isNaN(date.getTime())) {
        return '';
      }
      return date.toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    };

    let eventMap: Record<string, Date> = {};
    try {
      eventMap = await orderRepository.getStatusEventMap(id);
    } catch {
      eventMap = {};
    }

    const firstOf = (...codes: string[]) => {
      for (const code of codes) {
        if (eventMap[code]) {
          return eventMap[code];
        }
      }
      return null;
    };

    /**
     * Phase date rules (strict):
     * - Use only recorded admin status-event timestamps.
     * - Order Placed / Under Review may use real order created_at if no event yet.
     * - Never copy order.updatedAt or invent dates for other phases.
     * - Not reached / no real date → "Update soon".
     */
    const phaseDate = (
      done: boolean,
      statuses: string[],
      opts?: {allowCreatedFallback?: boolean},
    ) => {
      if (!done) {
        return PENDING_LABEL;
      }
      const fromEvent = firstOf(...statuses);
      if (fromEvent) {
        return formatDay(fromEvent) || PENDING_LABEL;
      }
      if (opts?.allowCreatedFallback) {
        return formatDay(created) || PENDING_LABEL;
      }
      return PENDING_LABEL;
    };

    const status = String(order.orderStatus || 'UNDER_REVIEW').toUpperCase();
    const type = String(order.orderType || '').toUpperCase();
    const item = String(order.itemName || '').toLowerCase();
    const number = String(order.orderNumber || '')
      .replace(/^#/, '')
      .toUpperCase();
    const isBooksOrBhasmam =
      type === 'GOU_MAYA_BHASMA' ||
      type === 'HOMA_BHASMA' ||
      type === 'RAMAKOTI_BOOKS' ||
      type === 'SHIVAKOTI_BOOKS' ||
      type === 'BIRAVA_PENDANT' ||
      type === 'YANTRAS' ||
      type === 'TEMPLE_PRATHISTA_YANTRA' ||
      number.startsWith('PB') ||
      number.startsWith('GM') ||
      number.startsWith('HB') ||
      number.startsWith('RK') ||
      number.startsWith('SK') ||
      number.startsWith('BP') ||
      number.startsWith('YT') ||
      number.startsWith('TPY') ||
      item.includes('pooja bhasmam') ||
      item.includes('pooja bhasma') ||
      item.includes('gou maya') ||
      (item.includes('homa') && item.includes('bhasma')) ||
      item.includes('ramakoti') ||
      item.includes('shivakoti') ||
      item.includes('siva koti') ||
      item.includes('yantra');
    const isBaanalingam =
      !isBooksOrBhasmam &&
      (type === 'BANA_LINGAM' ||
        number.startsWith('BL-') ||
        item.includes('baanalingam') ||
        item.includes('banalingam'));

    if (status === 'CANCELLED' || status === 'CANCELED') {
      const courier = await this.withCourierTrackingFields(order, status, {
        defaultShippedLabel: 'Cancelled',
      });
      // Cancelled orders: show only Cancelled (no packing/shipped timeline).
      const steps = [
        {
          key: 'cancelled',
          label: 'Cancelled',
          date: phaseDate(true, ['CANCELLED', 'CANCELED'], {
            allowCreatedFallback: true,
          }),
          done: true,
        },
      ];
      return {
        ...order,
        ...courier,
        orderStatus: 'CANCELLED',
        status: 'CANCELLED',
        currentStatus: 'Cancelled',
        eta: 'Cancelled',
        steps,
        canMarkReceived: false,
        userReceived: Boolean(order.userReceived),
        userReceivedAt: order.userReceivedAt || null,
      };
    }

    if (isBaanalingam) {
      const rank =
        status === 'DELIVERED'
          ? 7
          : status === 'SHIPPED'
            ? 6
            : status === 'PACKING'
              ? 5
              : status === 'CONFIRMED' ||
                  status === 'PROCESSING' ||
                  status === 'READY'
                ? 4
                : status === 'SANKALP_TAKEN'
                  ? 3
                  : status === 'CALLED_TALKED' || status === 'CALLED_DEVOTEE'
                    ? 2
                    : 1;
      const isUnderReview = status === 'UNDER_REVIEW' || status === 'PENDING';
      const steps = [
        {
          key: 'under_review',
          label: isUnderReview ? 'Under Review' : 'Order Placed',
          date: phaseDate(rank >= 1, ['UNDER_REVIEW', 'PENDING'], {
            allowCreatedFallback: true,
          }),
          done: rank >= 1,
        },
        {
          key: 'called',
          label: 'Called and talked with devotee',
          date: phaseDate(rank >= 2, ['CALLED_TALKED', 'CALLED_DEVOTEE']),
          done: rank >= 2,
        },
        {
          key: 'sankalp',
          label: 'Sankalp taken by devotee',
          date: phaseDate(rank >= 3, ['SANKALP_TAKEN']),
          done: rank >= 3,
        },
        {
          key: 'confirmed',
          label: 'Order confirmation',
          date: phaseDate(rank >= 4, ['CONFIRMED', 'PROCESSING', 'READY']),
          done: rank >= 4,
        },
        {
          key: 'packing',
          label: 'Packing',
          date: phaseDate(rank >= 5, ['PACKING']),
          done: rank >= 5,
        },
        {
          key: 'shipped',
          label: 'Shipped',
          date: phaseDate(rank >= 6, ['SHIPPED']),
          done: rank >= 6,
        },
        {
          key: 'delivered',
          label: 'Delivered',
          date: phaseDate(rank >= 7, ['DELIVERED']),
          done: rank >= 7,
        },
      ];
      const currentStatus =
        rank >= 7
          ? 'Delivered'
          : rank >= 6
            ? 'Out for delivery'
            : rank >= 5
              ? 'Packing'
              : rank >= 4
                ? 'Order confirmation'
                : rank >= 3
                  ? 'Sankalp taken by devotee'
                  : rank >= 2
                    ? 'Called and talked with devotee'
                    : 'Under Review';
      const courier = await this.withCourierTrackingFields(order, status, {
        defaultShippedLabel: currentStatus,
      });
      const shippedStep = steps.find(step => step.key === 'shipped');
      if (shippedStep && rank >= 6 && rank < 7 && courier.currentStatus) {
        shippedStep.label = courier.currentStatus;
      }
      return {
        ...order,
        ...courier,
        currentStatus: courier.currentStatus || currentStatus,
        eta:
          rank >= 7
            ? phaseDate(true, ['DELIVERED']) === PENDING_LABEL
              ? 'Delivered'
              : phaseDate(true, ['DELIVERED'])
            : PENDING_LABEL,
        steps,
        canMarkReceived:
          (status === 'SHIPPED' || status === 'DELIVERED') && !order.userReceived,
        userReceived: Boolean(order.userReceived),
        userReceivedAt: order.userReceivedAt || null,
      };
    }

    const rank =
      status === 'DELIVERED'
        ? 5
        : status === 'SHIPPED'
          ? 4
          : status === 'PACKING'
            ? 3
            : status === 'CONFIRMED' || status === 'PROCESSING' || status === 'READY'
              ? 2
              : 1;
    const isUnderReview = status === 'UNDER_REVIEW' || status === 'PENDING';
    const steps = [
      {
        key: 'under_review',
        label: isUnderReview ? 'Under Review' : 'Order Placed',
        date: phaseDate(rank >= 1, ['UNDER_REVIEW', 'PENDING'], {
          allowCreatedFallback: true,
        }),
        done: rank >= 1,
      },
      {
        key: 'confirmed',
        label: 'Order Confirmed',
        date: phaseDate(rank >= 2, ['CONFIRMED', 'PROCESSING', 'READY']),
        done: rank >= 2,
      },
      {
        key: 'packing',
        label: 'Packing',
        date: phaseDate(rank >= 3, ['PACKING']),
        done: rank >= 3,
      },
      {
        key: 'shipped',
        label: 'Shipped',
        date: phaseDate(rank >= 4, ['SHIPPED']),
        done: rank >= 4,
      },
      {
        key: 'delivered',
        label: 'Delivered',
        date: phaseDate(rank >= 5, ['DELIVERED']),
        done: rank >= 5,
      },
    ];
    const defaultStatus =
      rank >= 5
        ? 'Delivered'
        : rank >= 4
          ? 'Out for delivery'
          : rank >= 3
            ? 'Packing'
            : rank >= 2
              ? 'Order Confirmed'
              : 'Under Review';
    const courier = await this.withCourierTrackingFields(order, status, {
      defaultShippedLabel: defaultStatus,
    });
    const shippedStep = steps.find(step => step.key === 'shipped');
    if (shippedStep && rank >= 4 && rank < 5 && courier.currentStatus) {
      shippedStep.label = courier.currentStatus;
    }
    return {
      ...order,
      ...courier,
      currentStatus: courier.currentStatus || defaultStatus,
      eta:
        rank >= 5
          ? phaseDate(true, ['DELIVERED']) === PENDING_LABEL
            ? 'Delivered'
            : phaseDate(true, ['DELIVERED'])
          : PENDING_LABEL,
      steps,
      canMarkReceived:
        (status === 'SHIPPED' || status === 'DELIVERED') && !order.userReceived,
      userReceived: Boolean(order.userReceived),
      userReceivedAt: order.userReceivedAt || null,
    };
  }

  private async withCourierTrackingFields(
    order: any,
    status: string,
    opts: {defaultShippedLabel: string},
  ) {
    const {
      mapCourierRow,
      userFacingCourierLabel,
      blankCourierFields,
    } = await import('./orderShipping.service');
    const {buildDtdcPublicTrackUrl} = await import('../../services/dtdc.service');
    const courier = mapCourierRow(order || blankCourierFields());
    const awb = courier.courierAwb;
    const trackingUrl =
      courier.courierTrackingUrl || (awb ? buildDtdcPublicTrackUrl(awb) : '');
    const courierLabel = userFacingCourierLabel(
      status,
      courier.courierStatus,
      courier.courierRawStatus,
    );
    const normalized = String(status || '')
      .trim()
      .toUpperCase()
      .replace(/[-\s]+/g, '_');
    const currentStatus =
      normalized === 'SHIPPED' ||
      normalized === 'DELIVERED' ||
      normalized === 'CANCELLED' ||
      normalized === 'CANCELED'
        ? courierLabel || opts.defaultShippedLabel
        : opts.defaultShippedLabel;
    return this.withOutOfDtdcUserTracking(order, {
      awbNumber: awb,
      trackingNumber: awb,
      courierAwb: awb,
      courierName: courier.courierName || (awb ? 'DTDC' : ''),
      courierStatus: courier.courierStatus,
      courierRawStatus: courier.courierRawStatus,
      trackingUrl,
      courierTrackingUrl: trackingUrl,
      currentStatus,
    });
  }

  /**
   * Out of DTDC track IDs stay off courier_awb so DTDC sync is unchanged.
   * The devotee card uses the saved platform name, track ID, and tracking URL.
   */
  private withOutOfDtdcUserTracking(
    row: any,
    courier: Record<string, any>,
  ): Record<string, any> {
    const channel = String(row?.shippingChannel || row?.shipping_channel || '')
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    const trackId = String(
      row?.outDtdcTrackId || row?.out_dtdc_track_id || '',
    ).trim();
    const platformName = String(
      row?.outDtdcPlatformName || row?.out_dtdc_platform_name || '',
    ).trim();
    const platformId =
      Number(row?.outDtdcPlatformId || row?.out_dtdc_platform_id || 0) || null;
    const shippingChannel =
      channel === 'OUT_OF_DTDC' ||
      channel === 'OUTSIDE_DTDC' ||
      channel === 'NON_DTDC'
        ? 'OUT_OF_DTDC'
        : channel === 'DTDC' || courier.awbNumber
          ? 'DTDC'
          : '';
    const base: Record<string, any> = {
      ...courier,
      shippingChannel,
      outDtdcPlatformId: platformId,
      outDtdcPlatformName: platformName,
      outDtdcTrackId: trackId,
    };
    if (shippingChannel !== 'OUT_OF_DTDC' || !trackId) {
      return base;
    }
    const savedUrl = String(
      row?.courierTrackingUrl ||
        row?.courier_tracking_url ||
        courier.courierTrackingUrl ||
        courier.trackingUrl ||
        '',
    ).trim();
    return {
      ...base,
      trackingNumber: trackId,
      courierName: platformName || base.courierName,
      trackingUrl: savedUrl,
      courierTrackingUrl: savedUrl,
    };
  }

  async markReceivedByUser(id: number, userId: number) {
    return orderRepository.markReceivedByUser(id, userId);
  }

  async deleteForUser(id: number, userId: number) {
    return orderRepository.deleteForUser(id, userId);
  }

  async cancelForUser(id: number, userId: number, reason: string) {
    return orderRepository.cancelForUser(id, userId, reason);
  }

  async updatePaymentStatus(
    id: number,
    status: PaymentStatus,
  ) {

    await orderRepository.updatePaymentStatus(
      id,
      status,
    );

    return {

      success: true,

    };

  }

}

export default new OrderService();