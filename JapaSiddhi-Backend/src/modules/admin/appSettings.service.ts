import mysql from '../../database/mysql';

let tableReady = false;

/** Class card auto-hides for users after this IST wall-clock time (20:30). */
export const MEETING_AUTO_OFF_IST_MINUTES = 20 * 60 + 30;
/** Weekday auto-show on Home (countdown) from this IST time (18:30). */
export const MEETING_AUTO_ON_IST_MINUTES = 18 * 60 + 30;
/** Join button / LIVE start IST time (19:30) — 1 hour after auto-on. */
export const MEETING_JOIN_IST_MINUTES = 19 * 60 + 30;

const MEETING_WEEKDAY_AUTO_ON_YMD_KEY = 'meeting_weekday_auto_on_ymd';
/** When '1', Mon–Fri auto schedule + auto meeting notify are paused. */
const MEETING_WEEKDAY_AUTO_STOPPED_KEY = 'meeting_weekday_auto_stopped';

/** Current IST hour*60+minute from a UTC instant (default: now). */
export const getIstMinutesOfDay = (date = new Date()): number => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find(p => p.type === 'hour')?.value || 0);
  const minute = Number(parts.find(p => p.type === 'minute')?.value || 0);
  // en-GB can yield "24" for midnight in some engines — normalize.
  const h = hour === 24 ? 0 : hour;
  return h * 60 + minute;
};

/** IST calendar YYYY-MM-DD. */
export const getIstYmd = (date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

/** IST weekday: 0=Sun … 6=Sat (en-US). */
export const getIstWeekday = (date = new Date()): number => {
  const label = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
  }).format(date);
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return map[label] ?? date.getDay();
};

export const isWeekdayIst = (date = new Date()): boolean => {
  const d = getIstWeekday(date);
  return d >= 1 && d <= 5;
};

export const isPastMeetingAutoOffIst = (date = new Date()): boolean =>
  getIstMinutesOfDay(date) >= MEETING_AUTO_OFF_IST_MINUTES;

/** Mon–Fri, from 6:30 PM until auto-off (exclusive of 8:30 PM). */
export const isMeetingWeekdayAutoOnWindowIst = (date = new Date()): boolean => {
  if (!isWeekdayIst(date)) {
    return false;
  }
  const mins = getIstMinutesOfDay(date);
  return mins >= MEETING_AUTO_ON_IST_MINUTES && mins < MEETING_AUTO_OFF_IST_MINUTES;
};

/** Today's join time as ISO with IST offset, e.g. 2026-11-18T19:30:00+05:30 */
export const buildIstJoinScheduledAt = (date = new Date()): string => {
  const ymd = getIstYmd(date);
  const hour = Math.floor(MEETING_JOIN_IST_MINUTES / 60);
  const minute = MEETING_JOIN_IST_MINUTES % 60;
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return `${ymd}T${hh}:${mm}:00+05:30`;
};

const ensureSettingsTable = async () => {
  if (tableReady) {
    return;
  }
  const engine = mysql.getEngineName() || 'sqlite';
  if (engine === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS app_settings (
        setting_key VARCHAR(100) PRIMARY KEY,
        setting_value TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS app_settings (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
  }
  tableReady = true;
};

class AppSettingsService {
  async getSetting(key: string, defaultValue = ''): Promise<string> {
    await ensureSettingsTable();
    const rows = await mysql.query<any[]>(
      `SELECT setting_value AS value FROM app_settings WHERE setting_key = ? LIMIT 1`,
      [key],
    );
    if (rows && rows.length > 0 && rows[0].value !== undefined && rows[0].value !== null) {
      return String(rows[0].value);
    }
    return defaultValue;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await ensureSettingsTable();
    const engine = mysql.getEngineName() || 'sqlite';
    if (engine === 'mysql') {
      await mysql.query(`
        INSERT INTO app_settings (setting_key, setting_value)
        VALUES (?, ?)
        ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = CURRENT_TIMESTAMP
      `, [key, value]);
    } else {
      await mysql.query(`
        INSERT INTO app_settings (setting_key, setting_value)
        VALUES (?, ?)
        ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = CURRENT_TIMESTAMP
      `, [key, value]);
    }
  }

  async getDailyGoal(): Promise<number> {
    const raw = await this.getSetting('daily_japa_goal', '2000');
    return Number(raw) || 2000;
  }

  async setDailyGoal(goal: number): Promise<number> {
    const val = Math.max(1, Number(goal) || 2000);
    await this.setSetting('daily_japa_goal', String(val));
    return val;
  }

  async isMeetingWeekdayAutoStopped(): Promise<boolean> {
    const raw = await this.getSetting(MEETING_WEEKDAY_AUTO_STOPPED_KEY, '0');
    return raw === '1' || raw === 'true' || raw === 'yes';
  }

  async setMeetingWeekdayAutoStopped(stopped: boolean): Promise<boolean> {
    await this.setSetting(
      MEETING_WEEKDAY_AUTO_STOPPED_KEY,
      stopped ? '1' : '0',
    );
    return stopped;
  }

  async getMeetingConfig(): Promise<{
    enabled: boolean;
    title: string;
    link: string;
    time: string;
    scheduledAt?: string | null;
    updatedAt?: string;
    autoScheduleStopped?: boolean;
  }> {
    const autoScheduleStopped = await this.isMeetingWeekdayAutoStopped();
    const raw = await this.getSetting('active_meeting_config', '');
    if (!raw) {
      return {
        enabled: false,
        title: 'Lalitha Sahasram Class',
        link: 'https://meet.google.com/ryz-hxyg-byc',
        time: '',
        scheduledAt: null,
        autoScheduleStopped,
      };
    }
    try {
      const parsed = JSON.parse(raw);
      return {
        enabled: Boolean(parsed.enabled),
        title: String(parsed.title || 'Lalitha Sahasram Class'),
        link: String(parsed.link || ''),
        time: String(parsed.time || ''),
        scheduledAt: parsed.scheduledAt ? String(parsed.scheduledAt) : null,
        updatedAt: parsed.updatedAt,
        autoScheduleStopped,
      };
    } catch {
      return {
        enabled: false,
        title: 'Lalitha Sahasram Class',
        link: '',
        time: '',
        scheduledAt: null,
        autoScheduleStopped,
      };
    }
  }

  async setMeetingConfig(config: {
    enabled?: boolean;
    title?: string;
    link?: string;
    time?: string;
    scheduledAt?: string | null;
    autoScheduleStopped?: boolean;
  }): Promise<{
    enabled: boolean;
    title: string;
    link: string;
    time: string;
    scheduledAt?: string | null;
    updatedAt: string;
    autoScheduleStopped: boolean;
  }> {
    const current = await this.getMeetingConfig();
    if (config.autoScheduleStopped !== undefined) {
      await this.setMeetingWeekdayAutoStopped(Boolean(config.autoScheduleStopped));
    }
    const updated = {
      enabled: config.enabled !== undefined ? Boolean(config.enabled) : current.enabled,
      title: config.title !== undefined ? String(config.title).trim() : current.title,
      link: config.link !== undefined ? String(config.link).trim() : current.link,
      time: config.time !== undefined ? String(config.time).trim() : current.time,
      scheduledAt:
        config.scheduledAt !== undefined
          ? config.scheduledAt
            ? String(config.scheduledAt)
            : null
          : current.scheduledAt ?? null,
      updatedAt: new Date().toISOString(),
    };
    await this.setSetting('active_meeting_config', JSON.stringify(updated));
    const autoScheduleStopped = await this.isMeetingWeekdayAutoStopped();
    return {...updated, autoScheduleStopped};
  }

  async removeMeetingConfig(): Promise<void> {
    await this.setSetting(
      'active_meeting_config',
      JSON.stringify({
        enabled: false,
        title: '',
        link: '',
        time: '',
        scheduledAt: null,
        updatedAt: new Date().toISOString(),
      }),
    );
  }

  /**
   * After 8:30 PM IST, flip the admin "Show on Home" toggle off and persist.
   * Title/link/schedule are kept so admin can re-enable next class day.
   */
  async enforceMeetingAutoOffIfNeeded(
    date = new Date(),
  ): Promise<{toggledOff: boolean}> {
    if (!isPastMeetingAutoOffIst(date)) {
      return {toggledOff: false};
    }
    const current = await this.getMeetingConfig();
    if (!current.enabled) {
      return {toggledOff: false};
    }
    await this.setMeetingConfig({enabled: false});
    return {toggledOff: true};
  }

  /**
   * Mon–Fri from 6:30 PM IST: turn meeting ON with scheduledAt = today 7:30 PM
   * so Home shows a 1-hour countdown, then Join at 7:30. Once per weekday.
   * Keeps existing title/link. Skips weekends and after 8:30 PM.
   */
  async enforceMeetingWeekdayAutoOnIfNeeded(
    date = new Date(),
  ): Promise<{toggledOn: boolean; meeting?: Awaited<ReturnType<AppSettingsService['getMeetingConfig']>>}> {
    if (!isMeetingWeekdayAutoOnWindowIst(date)) {
      return {toggledOn: false};
    }

    if (await this.isMeetingWeekdayAutoStopped()) {
      return {toggledOn: false};
    }

    const ymd = getIstYmd(date);
    // Only one caller per day may run this (Home opens, admin screen and the
    // 60s poller all call it at 6:30 PM and used to overlap).
    if (this.weekdayAutoOnBusy || this.weekdayAutoOnClaimedYmd === ymd) {
      return {toggledOn: false};
    }
    this.weekdayAutoOnBusy = true;
    try {
      const already = await this.getSetting(
        MEETING_WEEKDAY_AUTO_ON_YMD_KEY,
        '',
      );
      if (already === ymd) {
        this.weekdayAutoOnClaimedYmd = ymd;
        return {toggledOn: false};
      }

      const current = await this.getMeetingConfig();
      if (!String(current.link || '').trim()) {
        return {toggledOn: false};
      }

      // Claim the day before changing anything.
      await this.setSetting(MEETING_WEEKDAY_AUTO_ON_YMD_KEY, ymd);
      this.weekdayAutoOnClaimedYmd = ymd;

      const scheduledAt = buildIstJoinScheduledAt(date);
      const updated = await this.setMeetingConfig({
        enabled: true,
        time: '7:30 PM',
        scheduledAt,
      });
      return {toggledOn: true, meeting: updated};
    } finally {
      this.weekdayAutoOnBusy = false;
    }
  }

  private weekdayAutoOnBusy = false;
  private weekdayAutoOnClaimedYmd = '';

  /** Public Home/Classes payload — never exposes join link after 8:30 PM IST. */
  async getPublicMeetingConfig(date = new Date()) {
    await this.enforceMeetingAutoOffIfNeeded(date);
    const autoOn = await this.enforceMeetingWeekdayAutoOnIfNeeded(date);
    if (autoOn.toggledOn && autoOn.meeting) {
      void import('./meetingNotify.service')
        .then(({notifyMeetingSaved}) => notifyMeetingSaved(autoOn.meeting!))
        .catch(() => undefined);
    }
    const meeting = await this.getMeetingConfig();
    if (isPastMeetingAutoOffIst(date)) {
      return {...meeting, enabled: false};
    }
    return meeting;
  }

  /** Fixed seva offerings that can be marked In/Out of Stock from admin. */
  static readonly SEVA_OFFERING_KEYS = [
    'BanaLingam',
    'RamakotiBooks',
    'HomaBhasma',
    'BiravaPendant',
    'ShivakotiBooks',
    'GouMayaBhasma',
    'Yantras',
  ] as const;

  /** Offerings that start Out of Stock until admin enables them. */
  static readonly SEVA_OFFERING_DEFAULT_OOS = new Set<string>(['Yantras']);

  async getSevaOfferingsStock(): Promise<Record<string, {inStock: boolean}>> {
    const defaults: Record<string, {inStock: boolean}> = {};
    for (const key of AppSettingsService.SEVA_OFFERING_KEYS) {
      defaults[key] = {
        inStock: !AppSettingsService.SEVA_OFFERING_DEFAULT_OOS.has(key),
      };
    }
    const raw = await this.getSetting('seva_offerings_stock', '');
    if (!raw) {
      return defaults;
    }
    try {
      const parsed = JSON.parse(raw);
      const out = {...defaults};
      for (const key of AppSettingsService.SEVA_OFFERING_KEYS) {
        const row = parsed?.[key];
        if (row && typeof row === 'object') {
          out[key] = {
            inStock:
              row.inStock === false ||
              row.inStock === 0 ||
              row.inStock === '0'
                ? false
                : true,
          };
        }
      }
      return out;
    } catch {
      return defaults;
    }
  }

  async setSevaOfferingStock(
    key: string,
    inStock: boolean,
  ): Promise<Record<string, {inStock: boolean}>> {
    const allowed = AppSettingsService.SEVA_OFFERING_KEYS as readonly string[];
    // Custom Seva Hub categories use Hub_* keys stored on the category row.
    if (String(key || '').startsWith('Hub_')) {
      const {getSevaHubCategory, updateSevaHubCategory} = await import(
        './sevaHubCategories.service'
      );
      const category = await getSevaHubCategory(key);
      if (!category) {
        throw new Error('Invalid seva offering key.');
      }
      await updateSevaHubCategory(category.id, {inStock: Boolean(inStock)});
      return this.getSevaOfferingsStockMerged();
    }
    if (!allowed.includes(key)) {
      throw new Error('Invalid seva offering key.');
    }
    const current = await this.getSevaOfferingsStock();
    current[key] = {inStock: Boolean(inStock)};
    await this.setSetting('seva_offerings_stock', JSON.stringify(current));
    return this.getSevaOfferingsStockMerged();
  }

  /** Fixed offerings + admin-created Hub_* categories. */
  async getSevaOfferingsStockMerged(): Promise<
    Record<string, {inStock: boolean}>
  > {
    const stock = await this.getSevaOfferingsStock();
    try {
      const {listSevaHubCategories} = await import(
        './sevaHubCategories.service'
      );
      const categories = await listSevaHubCategories();
      for (const category of categories) {
        stock[category.key] = {inStock: category.inStock !== false};
      }
    } catch {
      // Table may not exist yet on first boot.
    }
    return stock;
  }
}

export default new AppSettingsService();
