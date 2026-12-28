import {
  ResultSetHeader,
} from 'mysql2';

import mysql from '../../database/mysql';

import {
  UpdateProfileRequest,
} from './profile.types';
import {isPlaceholderMobile} from '../auth/auth.repository';



const ensurePostalColumn = async () => {
  try {
    await mysql.query(`ALTER TABLE users ADD COLUMN postal_code TEXT`);
  } catch {
    // The column is already on the table.
  }
};

export const ensureRegionColumn = async () => {
  try {
    await mysql.query(`ALTER TABLE users ADD COLUMN region TEXT`);
  } catch {
    // The column is already on the table.
  }
};

const ensureShivaLingaReorderColumn = async () => {
  try {
    await mysql.query(
      `ALTER TABLE users ADD COLUMN allow_shiva_linga_reorder INTEGER NOT NULL DEFAULT 0`,
    );
  } catch {
    // The column is already on the table.
  }
};

class ProfileRepository {


  async getProfile(
    userId: number,
  ) {


    await ensurePostalColumn();
    await ensureRegionColumn();
    await ensureShivaLingaReorderColumn();
    const rows =
      await mysql.query<any[]>(
        `
        SELECT

          u.id,

          u.user_code AS userCode,

          u.firebase_uid AS firebaseUid,

          u.mobile_number AS mobileNumber,

          u.mobile_country_code AS mobileCountryCode,

          u.full_name AS fullName,

          u.email,

          u.gender,

          u.date_of_birth AS dateOfBirth,


          u.country_id AS countryId,

          c.name AS countryName,


          u.state_id AS stateId,

          s.name AS stateName,


          u.city_id AS cityId,

          ci.name AS cityName,


          u.preferred_language_id AS preferredLanguageId,

          l.name AS preferredLanguageName,


          u.profile_photo AS profilePhoto,

          u.address,

          u.postal_code AS postalCode,

          u.marital_status AS maritalStatus,

          u.spouse_name AS spouseName,

          u.spouse_dob AS spouseDob,

          u.anniversary_date AS anniversaryDate,

          u.gothram,

          u.nakshatram,

          u.region,

          u.profile_completed AS profileCompleted,

          IFNULL(u.allow_shiva_linga_reorder, 0) AS allowShivaLingaReorder,

          u.role


        FROM users u


        LEFT JOIN countries c
        ON u.country_id = c.id


        LEFT JOIN states s
        ON u.state_id = s.id


        LEFT JOIN cities ci
        ON u.city_id = ci.id


        LEFT JOIN languages l
        ON u.preferred_language_id = l.id


        WHERE u.id = ?

        AND u.deleted_at IS NULL

        LIMIT 1
        `,
        [
          userId,
        ],
      );


    if (!rows.length) {
      return null;
    }

    const row = rows[0];
    const rawMobile = row.mobileNumber ?? row.mobile_number ?? '';
    const firebaseUid = row.firebaseUid ?? row.firebase_uid ?? '';
    if (isPlaceholderMobile(firebaseUid, rawMobile)) {
      row.mobileNumber = '';
      row.mobile_number = '';
      mysql
        .query(
          'UPDATE users SET mobile_number = \'\', mobile_country_code = \'\' WHERE id = ?',
          [userId],
        )
        .catch(() => undefined);
    }

    const idNum = Number(row.id ?? userId ?? 0);
    if (!row.userCode && idNum > 0) {
      row.userCode = `BPJS${String(idNum).padStart(2, '0')}`;
    }

    return row;

  }





  async updateProfile(
    userId: number,
    data: UpdateProfileRequest,
  ): Promise<void> {
    await ensurePostalColumn();
    await ensureRegionColumn();
    await mysql.query<ResultSetHeader>(
      `
      UPDATE users
      SET
        mobile_number = COALESCE(?, mobile_number),
        mobile_country_code = COALESCE(?, mobile_country_code),
        gender = COALESCE(?, gender),
        date_of_birth = COALESCE(?, date_of_birth),
        country_id = COALESCE(?, country_id),
        state_id = COALESCE(?, state_id),
        city_id = COALESCE(?, city_id),
        preferred_language_id = COALESCE(?, preferred_language_id),
        profile_photo = COALESCE(?, profile_photo),
        address = COALESCE(?, address),
        marital_status = COALESCE(?, marital_status),
        spouse_name = COALESCE(?, spouse_name),
        spouse_dob = COALESCE(?, spouse_dob),
        anniversary_date = COALESCE(?, anniversary_date),
        gothram = COALESCE(?, gothram),
        nakshatram = COALESCE(?, nakshatram),
        postal_code = COALESCE(?, postal_code),
        region = COALESCE(NULLIF(TRIM(?), ''), region),
        profile_completed = 1,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      AND deleted_at IS NULL
      `,
      [
        data.mobileNumber ?? null,
        data.mobileCountryCode
          ? String(data.mobileCountryCode).replace(/\D/g, '') || null
          : null,
        data.gender ?? null,
        data.dateOfBirth ?? null,
        data.countryId ?? null,
        data.stateId ?? null,
        data.cityId ?? null,
        data.preferredLanguageId ?? null,
        data.profilePhoto ?? null,
        data.address ?? null,
        data.maritalStatus ?? null,
        data.spouseName ?? null,
        data.spouseDob ?? null,
        data.anniversaryDate ?? null,
        data.gothram ?? null,
        data.nakshatram ?? null,
        data.postalCode ?? null,
        data.region ?? null,
        userId,
      ],
    );
    if (data.preferredLanguageId) {
      try {
        const langRows = await mysql.query<any[]>(
          `SELECT code FROM languages WHERE id = ? LIMIT 1`,
          [data.preferredLanguageId],
        );
        const code = String(langRows[0]?.code || '').trim().toLowerCase();
        if (code) {
          await mysql.query(
            `UPDATE user_settings SET language_code = ? WHERE user_id = ?`,
            [code, userId],
          );
        }
      } catch {
        // Keep resilient
      }
    }
  }

  async updatePhoto(userId: number, profilePhoto: string): Promise<void> {
    await mysql.query<ResultSetHeader>(
      `
      UPDATE users
      SET profile_photo = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      AND deleted_at IS NULL
      `,
      [profilePhoto, userId],
    );
  }

  async listAddresses(userId: number) {
    const [saved, profile, previous] = await Promise.all([
      mysql.query<any[]>(
        `
        SELECT id, address, created_at AS createdAt
        FROM user_addresses
        WHERE user_id = ?
        ORDER BY id DESC
        `,
        [userId],
      ),
      mysql.query<any[]>(
        `
        SELECT address
        FROM users
        WHERE id = ?
        LIMIT 1
        `,
        [userId],
      ),
      mysql.query<any[]>(
        `
        SELECT address, created_at AS createdAt
        FROM bana_lingam
        WHERE user_id = ?
        AND address IS NOT NULL
        AND TRIM(address) != ''
        ORDER BY id DESC
        `,
        [userId],
      ),
    ]);

    const seen = new Set<string>();
    const addresses: Array<{address: string; createdAt?: string}> = [];
    const push = (value?: string, createdAt?: string) => {
      const address = String(value || '').trim();
      const key = address.toLowerCase();
      if (!address || seen.has(key)) {
        return;
      }
      seen.add(key);
      addresses.push({address, createdAt});
    };

    (saved || []).forEach(item => push(item.address, item.createdAt));
    push(profile?.[0]?.address);
    (previous || []).forEach(item => push(item.address, item.createdAt));
    return addresses;
  }

  /**
   * Save a delivery address into user_addresses AND fill profile address fields
   * (address / PIN / region / city / state) so Personal Details & admin blanks clear.
   */
  async saveAddress(
    userId: number,
    address: string,
    extras?: {
      postalCode?: string | null;
      region?: string | null;
      cityName?: string | null;
      cityId?: number | null;
      stateId?: number | null;
      countryId?: number | null;
    },
  ) {
    const next = String(address || '').trim();
    if (!next) {
      return this.listAddresses(userId);
    }

    await ensurePostalColumn();
    await ensureRegionColumn();

    const existing = await mysql.query<any[]>(
      `
      SELECT id
      FROM user_addresses
      WHERE user_id = ?
      AND lower(trim(address)) = lower(trim(?))
      LIMIT 1
      `,
      [userId, next],
    );
    if (!existing?.[0]?.id) {
      await mysql.query(
        `
        INSERT INTO user_addresses (user_id, address)
        VALUES (?, ?)
        `,
        [userId, next],
      );
    }

    const pinFromText =
      String(extras?.postalCode || '').replace(/\D/g, '').slice(0, 6) ||
      (next.match(/\b(\d{6})\b/g) || []).slice(-1)[0] ||
      '';
    let cityId = Number(extras?.cityId) || null;
    let stateId = Number(extras?.stateId) || null;
    let countryId = Number(extras?.countryId) || null;
    let region = String(extras?.region || '').trim();

    // Prefer PIN lookup so city/state names resolve for profile + admin.
    if (pinFromText && /^[0-9]{6}$/.test(pinFromText)) {
      try {
        const master = await import('../master/master.service');
        const masterService = master.default;
        let place =
          String(extras?.cityName || '').trim() || master.cityFromSavedAddress(next);
        if (!place && cityId) {
          const rows = await mysql.query<any[]>(
            `SELECT name FROM cities WHERE id = ? LIMIT 1`,
            [cityId],
          );
          place = String(rows?.[0]?.name || '');
        }
        const lookedUp = await masterService.lookupPincode(pinFromText, place);
        cityId = Number(lookedUp.cityId) || cityId;
        stateId = Number(lookedUp.stateId) || stateId;
        countryId = Number(lookedUp.countryId) || countryId || 1;
        if (!region) {
          region = String(lookedUp.cityName || '').trim();
        }
      } catch {
        // Keep whatever structured extras we already have.
      }
    }

    // Always set recent address on profile (not only when blank).
    await mysql.query(
      `
      UPDATE users
      SET
        address = ?,
        postal_code = CASE
          WHEN ? <> '' THEN ?
          ELSE postal_code
        END,
        region = CASE
          WHEN ? <> '' THEN ?
          ELSE region
        END,
        city_id = COALESCE(?, city_id),
        state_id = COALESCE(?, state_id),
        country_id = COALESCE(?, country_id),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [
        next,
        pinFromText,
        pinFromText,
        region,
        region,
        cityId,
        stateId,
        countryId,
        userId,
      ],
    );
    return this.listAddresses(userId);
  }

  async updateAddress(userId: number, oldAddress: string, newAddress: string) {
    const prev = String(oldAddress || '').trim();
    const next = String(newAddress || '').trim();
    if (!next) {
      return this.listAddresses(userId);
    }
    if (!prev || prev.toLowerCase() === next.toLowerCase()) {
      return this.saveAddress(userId, next);
    }

    await mysql.query(
      `
      DELETE FROM user_addresses
      WHERE user_id = ?
        AND lower(trim(address)) = lower(trim(?))
      `,
      [userId, prev],
    );

    await mysql.query(
      `
      UPDATE users
      SET address = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
        AND lower(trim(IFNULL(address, ''))) = lower(trim(?))
      `,
      [next, userId, prev],
    );

    return this.saveAddress(userId, next);
  }


  private fcmColumnReady = false;

  private async ensureFcmColumn() {
    if (this.fcmColumnReady) {
      return;
    }
    this.fcmColumnReady = true;
    try {
      await mysql.query(`ALTER TABLE users ADD COLUMN fcm_token TEXT NULL`);
    } catch {
      // Column already exists.
    }
  }

  async savePushToken(
    userId: number,
    fcmToken: string,
    platform?: string,
  ) {
    await this.ensureFcmColumn();
    const token = String(fcmToken || '').trim();
    if (!token) {
      return {ok: false};
    }

    await mysql.query(
      `
      UPDATE users
      SET fcm_token = NULL
      WHERE fcm_token = ?
        AND id <> ?
      `,
      [token, userId],
    );

    await mysql.query(
      `
      UPDATE users
      SET fcm_token = ?,
          device_type = CASE
            WHEN ? IN ('IOS', 'ANDROID') THEN ?
            ELSE device_type
          END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [token, platform || '', platform || '', userId],
    );

    return {ok: true};
  }


}


export default new ProfileRepository();