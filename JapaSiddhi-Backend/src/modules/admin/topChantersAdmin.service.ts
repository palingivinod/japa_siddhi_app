import mysql from '../../database/mysql';
import {
  getPublishedTopChantersDate,
  getTopChantersForAdminDate,
  publishTopChantersDate,
  publishedReportDate,
  TOP_CHANTERS_PICK_HOUR_IST,
  unpublishTopChantersDate,
} from '../japa/topChanters.service';

/**
 * Admin "Top 10 List": the Top 10 chanters of a chosen date, each with the
 * member's profile details. Read-only: it never changes japa counts or users.
 */

export class TopChantersDateError extends Error {
  statusCode = 400;
}

export type AdminTopChanter = {
  rank: number;
  userId: number;
  userCode: string;
  name: string;
  mobile: string;
  city: string;
  address: string;
  postalCode: string;
  stateName: string;
  japaCount: number;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isRealDate = (iso: string) => {
  const parsed = new Date(`${iso}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === iso
  );
};

const text = (value: unknown) => String(value ?? '').trim();

export const getAdminTopChanters = async (dateInput: unknown) => {
  const latest = publishedReportDate();
  const date = text(dateInput) || latest;

  if (!ISO_DATE.test(date) || !isRealDate(date)) {
    throw new TopChantersDateError('Choose a valid date.');
  }
  if (date > latest) {
    throw new TopChantersDateError(
      `The Top 10 for this date is ready after ${
        TOP_CHANTERS_PICK_HOUR_IST - 12
      } PM IST. Latest available date: ${latest}.`,
    );
  }

  const {report, source} = await getTopChantersForAdminDate(date);
  const ids = report.chanters.map(item => item.userId).filter(id => id > 0);

  const profiles = new Map<number, any>();
  if (ids.length > 0) {
    const rows = await mysql.query<any[]>(
      `
      SELECT
        u.id,
        u.user_code AS userCode,
        u.full_name AS fullName,
        u.mobile_country_code AS mobileCountryCode,
        u.mobile_number AS mobileNumber,
        u.address,
        u.postal_code AS postalCode,
        s.name AS stateName,
        ci.name AS cityName
      FROM users u
      LEFT JOIN states s ON u.state_id = s.id
      LEFT JOIN cities ci ON u.city_id = ci.id
      WHERE u.id IN (${ids.map(() => '?').join(', ')})
      `,
      ids,
    );
    for (const row of rows || []) {
      profiles.set(Number(row.id), row);
    }
  }

  const members: AdminTopChanter[] = report.chanters.map(item => {
    const row = profiles.get(item.userId) || {};
    const country = text(row.mobileCountryCode).replace(/\D/g, '');
    const number = text(row.mobileNumber).replace(/\D/g, '');
    return {
      rank: item.rank,
      userId: item.userId,
      userCode:
        text(row.userCode) ||
        `BPJS${String(item.userId).padStart(2, '0')}`,
      name: text(row.fullName) || item.name,
      mobile: number ? (country ? `+${country} ${number}` : number) : '',
      city: text(row.cityName) || item.city,
      address: text(row.address),
      postalCode: text(row.postalCode),
      stateName: text(row.stateName),
      japaCount: item.total,
    };
  });

  const publishedDate = await getPublishedTopChantersDate();

  return {
    date,
    latestDate: latest,
    pickedAtHour: report.pickedAtHour,
    source,
    publishedDate: publishedDate || null,
    isPublished: publishedDate === date,
    members,
  };
};

export const publishAdminTopChanters = async (dateInput: unknown) => {
  const latest = publishedReportDate();
  const date = text(dateInput) || latest;
  if (!ISO_DATE.test(date) || !isRealDate(date)) {
    throw new TopChantersDateError('Choose a valid date.');
  }
  if (date > latest) {
    throw new TopChantersDateError(
      `The Top 10 for this date is ready after ${
        TOP_CHANTERS_PICK_HOUR_IST - 12
      } PM IST. Latest available date: ${latest}.`,
    );
  }
  const report = await publishTopChantersDate(date);
  return {
    date: report.date,
    published: true,
    publishedDate: report.date,
    chanterCount: report.chanters.length,
  };
};

export const unpublishAdminTopChanters = async (dateInput?: unknown) => {
  const date = text(dateInput);
  if (date && (!ISO_DATE.test(date) || !isRealDate(date))) {
    throw new TopChantersDateError('Choose a valid date.');
  }
  const result = await unpublishTopChantersDate(date || undefined);
  return {
    date: result.date || null,
    published: result.published,
    publishedDate: result.published
      ? await getPublishedTopChantersDate()
      : null,
  };
};
