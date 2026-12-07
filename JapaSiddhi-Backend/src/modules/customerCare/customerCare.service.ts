import {CreateTicketRequest, TicketStatus} from './customerCare.types';
import customerCareRepository from './customerCare.repository';
import emailOtpService from '../../services/emailOtp.service';
import mysql from '../../database/mysql';

class CustomerCareService {
  private async resolveUserContact(userId: number) {
    try {
      const rows = await mysql.query<
        Array<{
          fullName?: string;
          mobileNumber?: string;
          mobileCountryCode?: string;
        }>
      >(
        `
        SELECT
          full_name AS fullName,
          mobile_number AS mobileNumber,
          mobile_country_code AS mobileCountryCode
        FROM users
        WHERE id = ?
        LIMIT 1
        `,
        [userId],
      );
      const row = rows?.[0];
      const fullName =
        String(row?.fullName || '').trim() || `User #${userId}`;
      const digits = String(row?.mobileNumber || '').replace(/\D/g, '');
      const code =
        String(row?.mobileCountryCode || '').replace(/\D/g, '') || '91';
      // +91XXXXXXXXXX so mobile email apps can tap-to-call.
      const phone = digits
        ? `+${code}${digits}`
        : '-';
      return {fullName, phone};
    } catch {
      return {fullName: `User #${userId}`, phone: '-'};
    }
  }

  async create(data: CreateTicketRequest, mediaBaseUrl?: string) {
    // Keep Order / Service in the stored message for older admin clients, but
    // email the original description separately so it is not listed twice.
    const storedMessage = data.orderService
      ? `${data.message}\n\nOrder / Service: ${data.orderService}`
      : data.message;
    const id = await customerCareRepository.create({
      ...data,
      message: storedMessage,
    });
    const rawScreenshot = String(data.screenshotUrl || '').trim();
    const screenshotLink = !rawScreenshot
      ? '-'
      : /^https?:\/\//i.test(rawScreenshot)
        ? rawScreenshot
        : `${mediaBaseUrl || ''}${rawScreenshot}`;
    const {fullName, phone} = await this.resolveUserContact(data.userId);

    await emailOtpService.notifyAdmin(
      'New customer care ticket',
      [
        'A new support ticket was raised.',
        `User ID: ${data.userId}`,
        `User Name: ${fullName}`,
        `Phone Number: ${phone}`,
        `Subject: ${data.subject}`,
        `Order / Service: ${data.orderService || '-'}`,
        `Message: ${data.message}`,
        `Screenshot: ${screenshotLink}`,
        `Ticket ID: ${id}`,
      ].join('\n'),
    );

    return {id, screenshotUrl: data.screenshotUrl || null};
  }

  async getById(id: number) {
    const ticket = await customerCareRepository.getById(id);
    if (!ticket) {
      throw new Error('Support ticket not found');
    }
    return ticket;
  }

  async getUserTickets(userId: number) {
    return customerCareRepository.getUserTickets(userId);
  }

  async getAll() {
    return customerCareRepository.getAll();
  }

  async reply(id: number, reply: string, status: TicketStatus) {
    const ticket = await customerCareRepository.getById(id);
    if (!ticket) {
      throw new Error('Support ticket not found');
    }

    const cleanReply = String(reply || '').trim();
    if (!cleanReply) {
      throw Object.assign(new Error('Reply message is required.'), {
        statusCode: 400,
      });
    }

    const nextStatus: TicketStatus =
      status === 'RESOLVED' || status === 'CLOSED'
        ? 'RESOLVED'
        : status === 'IN_PROGRESS'
          ? 'IN_PROGRESS'
          : 'OPEN';

    await customerCareRepository.reply(id, cleanReply, nextStatus);

    const userId = Number(ticket.userId);
    const ticketCode = `TK${id}`;
    const solved = nextStatus === 'RESOLVED';
    const title = solved
      ? 'Support ticket solved'
      : 'Support replied to your ticket';
    const message = solved
      ? `Your ticket ${ticketCode} was marked solved. Reply: ${cleanReply}`
      : `Support replied on ${ticketCode}: ${cleanReply}`;

    let queueId = 0;
    try {
      const {nowIstStamp} = await import('../admin/adminNotification.service');
      const now = nowIstStamp();
      const q = await mysql.query<any>(
        `INSERT INTO admin_notification_queue (
          title, message, target_group, category, action_type, send_at, status, recipient_count, created_at
        ) VALUES (?, ?, 'selected_users', 'general', 'SUPPORT_TICKET_REPLY', ?, 'SENDING', 1, ?)`,
        [title, message, now, now],
      );
      queueId = Number((q as any)?.insertId ?? (q as any)?.id ?? 0);
    } catch (qErr) {
      console.warn('Support reply queue insert failed:', qErr);
    }

    try {
      const notificationService = (
        await import('../notification/notification.service')
      ).default;
      await notificationService.create({
        userId,
        title,
        message,
        notificationType: 'SYSTEM',
        actionType: 'SUPPORT_TICKET_REPLY',
        actionId: id,
        extraData: {
          ticketId: id,
          status: nextStatus,
          ...(queueId ? {broadcastId: queueId, queuedId: queueId} : {}),
        },
      });

      if (queueId) {
        const {nowIstStamp} = await import('../admin/adminNotification.service');
        const now = nowIstStamp();
        await mysql.query(
          `UPDATE admin_notification_queue SET status = 'SENT', recipient_count = 1, processed_at = ? WHERE id = ?`,
          [now, queueId],
        ).catch(() => {});
      }
    } catch (error) {
      console.warn('Support reply in-app notification failed:', error);
    }

    try {
      const tokenRows = await mysql.query<any[]>(
        `
        SELECT fcm_token AS fcmToken
        FROM users
        WHERE id = ?
          AND deleted_at IS NULL
        LIMIT 1
        `,
        [userId],
      );
      const token = String(tokenRows?.[0]?.fcmToken || '').trim();
      if (token) {
        const {sendPushToTokens} = await import(
          '../admin/adminNotification.service'
        );
        await sendPushToTokens(
          [token],
          title,
          message,
          'SUPPORT_TICKET_REPLY',
        );
      }
    } catch (error) {
      console.warn('Support reply FCM push failed:', error);
    }

    return {
      success: true,
      id,
      status: nextStatus,
      adminReply: cleanReply,
    };
  }

  async getConfig() {
    const settings = await mysql.query<any[]>(
      `
      SELECT setting_key, setting_value
      FROM app_settings
      WHERE setting_key IN ('support_phone', 'support_email')
      `,
    );
    const map: Record<string, string> = {};
    (settings || []).forEach(item => {
      map[item.setting_key] = item.setting_value;
    });

    // Canonical customer-care number for Call and WhatsApp. Older placeholders
    // are ignored so both options always open this line after deploy.
    const SUPPORT_PHONE = '+919849535599';
    const stored = String(map.support_phone || '').replace(/[^\d]/g, '');
    const isPlaceholder =
      !stored ||
      stored === '9999999999' ||
      stored === '917349483937' ||
      stored === '7349483937' ||
      stored === '916281585599' ||
      stored === '6281585599';
    const phone = isPlaceholder ? SUPPORT_PHONE : String(map.support_phone);
    const digits = phone.replace(/[^\d]/g, '');
    return {
      supportPhone: phone.startsWith('+') ? phone : `+${digits}`,
      supportEmail: map.support_email || 'bilvapatratrust@gmail.com',
      whatsappUrl: `https://wa.me/${digits}`,
      hours: '9 AM – 6 PM',
    };
  }

  async getFaqs() {
    try {
      return await mysql.query<any[]>(
        `
        SELECT id, question, answer, display_order AS displayOrder
        FROM support_faqs
        ORDER BY display_order ASC
        `,
      );
    } catch {
      return [
        {
          id: 1,
          question: 'How does Japa work?',
          answer:
            'Japa counts each valid tap against your selected mantra and daily goal.',
        },
        {
          id: 2,
          question: 'How are Japa counts protected?',
          answer:
            'Each session is saved to your account so progress stays with you across devices.',
        },
        {
          id: 3,
          question: 'How do I donate Annadanam?',
          answer:
            'Open Seva, choose Annadanam, pick Japa or General offering, then complete payment.',
        },
        {
          id: 4,
          question: 'How do I track my order?',
          answer: 'Open Orders, tap VIEW, then use Track Order.',
        },
        {
          id: 5,
          question: 'How do I change language?',
          answer: 'Go to Profile > Settings > Language.',
        },
      ];
    }
  }

  async delete(id: number) {
    const ticket = await customerCareRepository.getById(id);
    if (!ticket) {
      throw new Error('Support ticket not found');
    }
    await customerCareRepository.delete(id);
    return {id};
  }
}

export default new CustomerCareService();
