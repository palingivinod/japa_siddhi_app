import mysql from '../../database/mysql';
import authRepository from '../auth/auth.repository';
import challengeRepository from '../challenge/challenge.repository';
import orderService from '../orders/order.service';
import {resolveRewardOrderPrefix} from '../orders/rewardOrderPrefix';
import emailOtpService from '../../services/emailOtp.service';
import masterService from '../master/master.service';
import japaRepository from './japa.repository';
import {
  rewardUnlockTitle,
  REWARD_MILESTONE_TARGETS,
} from './japa.milestones';
import {
  alternateMobileRemarkLine,
  normalizeAlternateMobile,
} from '../../utils/alternateMobile';

export type MilestoneDelivery = {
  fullName: string;
  mobile: string;
  mobileCountryCode?: string;
  alternateMobile?: string;
  alternateMobileCountryCode?: string;
  address: string;
  city: string;
  state: string;
  pinCode: string;
};

/** Distinct from Marakata Sree Chakra — absolute 8000 claim. */
export const isMarakataShivlingName = (rewardName: string): boolean => {
  const lower = String(rewardName || '').toLowerCase();
  if (!lower) {
    return false;
  }
  if (lower.includes('chakra') || lower.includes('chakram') || lower.includes('yantra')) {
    return false;
  }
  const isMarakata =
    lower.includes('marakata') ||
    lower.includes('marakatha') ||
    lower.includes('మరకత') ||
    lower.includes('मरकत');
  const isShivling =
    lower.includes('shivling') ||
    lower.includes('shivalinga') ||
    lower.includes('shiva ling') ||
    lower.includes('lingam') ||
    lower.includes('శివలింగ') ||
    lower.includes('शिवलिंग');
  const isGreenAventurineShivling = lower.includes('aventurine') && isShivling;
  return (isMarakata && isShivling) || isGreenAventurineShivling;
};

export const MARAKATA_SHIVLING_EXTRA_JAPAS = 8000;
/** Narmada Baanalingam — absolute 5k. */
export const BAANALINGAM_EXTRA_JAPAS = 5000;

export const isBaanalingamRewardName = (rewardName: string): boolean => {
  const lower = String(rewardName || '').toLowerCase();
  if (!lower) {
    return false;
  }
  if (isMarakataShivlingName(rewardName)) {
    return false;
  }
  if (lower.includes('chakra') || lower.includes('chakram') || lower.includes('yantra')) {
    return false;
  }
  return (
    lower.includes('baanalingam') ||
    lower.includes('banalingam') ||
    lower.includes('bana lingam') ||
    (lower.includes('narmada') && lower.includes('ling'))
  );
};

/** Seva Hub Baanalingam stock — drives Narmada Baanalingam reward availability. */
export const isSevaBaanalingamInStock = async (): Promise<boolean> => {
  try {
    const appSettingsService = (await import('../admin/appSettings.service'))
      .default;
    const stock = await appSettingsService.getSevaOfferingsStock();
    return stock.BanaLingam?.inStock !== false;
  } catch {
    return true;
  }
};

/**
 * If Seva Hub Baanalingam is Out of Stock, force matching rewards OOS too.
 */
export const resolveBaanalingamRewardStock = async (
  rewardName: string,
  adminMarkedOos: boolean,
): Promise<{adminMarkedOos: boolean; inStock: boolean}> => {
  let oos = Boolean(adminMarkedOos);
  if (isBaanalingamRewardName(rewardName) && !(await isSevaBaanalingamInStock())) {
    oos = true;
  }
  return {adminMarkedOos: oos, inStock: !oos};
};
/** Sentinel claim key — not a real japa milestone count. */
export const MARAKATA_SHIVLING_CLAIM_TARGET = 900003;
/** Generic relative (present+N) claim keys start here + rewardId. */
export const RELATIVE_CLAIM_TARGET_BASE = 910000;
export const MARAKATA_SHIVLING_REWARD_NAME =
  'Marakata Shivling (Green Aventurine)';

export const isRelativeUnlockMode = (raw: any): boolean => {
  const mode = String(raw || '')
    .trim()
    .toLowerCase();
  return mode === 'relative' || mode === 'present' || mode === 'present_plus';
};

export const relativeRewardKey = (rewardId: number, rewardName: string) =>
  isMarakataShivlingName(rewardName)
    ? 'marakata_shivling'
    : `reward_${Number(rewardId) || 0}`;

export const relativeClaimTarget = (rewardId: number, rewardName: string) =>
  isMarakataShivlingName(rewardName)
    ? MARAKATA_SHIVLING_CLAIM_TARGET
    : RELATIVE_CLAIM_TARGET_BASE + Number(rewardId);

const rewardJapaRequirement = (name: string) => {
  const lower = String(name || '').toLowerCase();
  if (
    lower.includes('spiritual reward') ||
    lower.includes('spiritual offering') ||
    lower.includes('spiritual product')
  ) {
    return 1000000;
  }
  // Absolute unlocks (not present+)
  if (isMarakataShivlingName(name)) {
    return MARAKATA_SHIVLING_EXTRA_JAPAS;
  }
  if (isBaanalingamRewardName(name)) {
    return BAANALINGAM_EXTRA_JAPAS;
  }
  if (
    lower.includes('marakatha') ||
    lower.includes('marakata') ||
    lower.includes('green jade') ||
    lower.includes('aventurine') ||
    lower.includes('sri chakram') ||
    lower.includes('sri chakra') ||
    lower.includes('sree chakra') ||
    lower.includes('sri yantra')
  ) {
    return 500000;
  }
  if (
    (lower.includes('yellow') || lower.includes('green')) &&
    (lower.includes('agate') || lower.includes('hakik'))
  ) {
    return 200000;
  }
  if (
    lower.includes('spatik') ||
    lower.includes('sphatik') ||
    lower.includes('crystal') ||
    lower.includes('quartz')
  ) {
    return 100000;
  }
  if (
    lower.includes('karungali') ||
    lower.includes('ebony') ||
    lower.includes('black wood') ||
    lower.includes('sacred japa mala')
  ) {
    return 50000;
  }
  if (lower.includes('sandal') || lower.includes('chandan')) {
    return 75000;
  }
  if (
    lower.includes('rudraksh') ||
    lower.includes('tulasi') ||
    lower.includes('tulsi') ||
    lower.includes('pasupu') ||
    lower.includes('turmeric') ||
    lower.includes('haldi')
  ) {
    return 5000;
  }
  return 0;
};

class MilestoneRewardService {
  private tableReady = false;

  private async ensureTable() {
    if (this.tableReady) {
      return;
    }
    await mysql.query('SELECT 1');
    const engine = mysql.getEngineName();
    if (engine === 'mysql') {
      await mysql.query(`
        CREATE TABLE IF NOT EXISTS milestone_reward_claims (
          id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id INT NOT NULL,
          milestone_target INT NOT NULL,
          reward_id INT NOT NULL,
          reward_name VARCHAR(255) NOT NULL,
          full_name TEXT NULL,
          mobile VARCHAR(32) NULL,
          address TEXT NULL,
          city VARCHAR(120) NULL,
          state VARCHAR(120) NULL,
          pin_code VARCHAR(16) NULL,
          order_id INT NULL,
          order_number VARCHAR(64) NULL,
          retry_count INT NOT NULL DEFAULT 0,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_milestone_reward (user_id, milestone_target)
        )
      `);
      try {
        const cols = await mysql.query<any[]>(
          "SHOW COLUMNS FROM milestone_reward_claims LIKE 'retry_count'",
        );
        if (!cols?.length) {
          await mysql.query(
            'ALTER TABLE milestone_reward_claims ADD COLUMN retry_count INT NOT NULL DEFAULT 0',
          );
        }
      } catch {
        // Ignored if column exists
      }
    } else {
      await mysql.query(`
        CREATE TABLE IF NOT EXISTS milestone_reward_claims (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          milestone_target INTEGER NOT NULL,
          reward_id INTEGER NOT NULL,
          reward_name TEXT NOT NULL,
          full_name TEXT,
          mobile TEXT,
          address TEXT,
          city TEXT,
          state TEXT,
          pin_code TEXT,
          order_id INTEGER,
          order_number TEXT,
          retry_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(user_id, milestone_target)
        )
      `);
      try {
        const tableInfo = await mysql.query<any[]>(
          'PRAGMA table_info(milestone_reward_claims)',
        ).catch(() => []);
        const hasCol = (tableInfo || []).some((col: any) => col.name === 'retry_count');
        if (!hasCol) {
          await mysql.query(
            'ALTER TABLE milestone_reward_claims ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0',
          ).catch(() => undefined);
        }
      } catch {
        // Ignored
      }
    }
    this.tableReady = true;
  }

  async claimedTargets(userId: number): Promise<number[]> {
    try {
      await this.ensureTable();
      const rows = await mysql.query<any[]>(
        `
        SELECT
          c.milestone_target AS milestoneTarget,
          COALESCE(c.retry_count, 0) AS retryCount,
          o.order_status AS orderStatus
        FROM milestone_reward_claims c
        LEFT JOIN orders o ON o.id = c.order_id
        WHERE c.user_id = ?
        AND c.order_id IS NOT NULL
        `,
        [userId],
      );
      return (rows || [])
        .filter(row => {
          const target = Number(row.milestoneTarget);
          if (!target || target <= 0) {
            return false;
          }
          const status = String(row.orderStatus || '').toUpperCase();
          const retryCount = Number(row.retryCount || 0);

          // If the order was cancelled AND user has not used their 1 retry yet (retryCount == 0),
          // allow them to grab the reward again! (do not mark as claimed)
          if (status === 'CANCELLED' && retryCount === 0) {
            return false;
          }

          // Otherwise (order active, delivered, or retry already used and cancelled), it is claimed.
          return true;
        })
        .map(row => Number(row.milestoneTarget));
    } catch {
      return [];
    }
  }

  /**
   * Distinct admin unlock japa counts from Configure Rewards (fixed mode only).
   * Spiritual milestone tags stay separate — this drives physical reward grab tiers.
   */
  async getAdminRewardUnlockTargets(): Promise<number[]> {
    const rows = await challengeRepository.listRewards();
    const set = new Set<number>();
    for (const row of rows || []) {
      const name = String(row.name || '');
      if (isMarakataShivlingName(name) || isRelativeUnlockMode(row.unlockMode)) {
        continue;
      }
      if (Number(row.isActive ?? 1) === 0) {
        continue;
      }
      const criteria = Math.max(
        0,
        Math.floor(Number(row.eligibilityCriteria ?? row.eligibility_criteria ?? 0)),
      );
      if (criteria > 0) {
        set.add(criteria);
      }
    }
    // Keep legacy tiers so older claims / deep links still resolve.
    for (const legacy of REWARD_MILESTONE_TARGETS) {
      set.add(Number(legacy));
    }
    return [...set].sort((a, b) => a - b);
  }

  private async assertRewardUnlockTarget(target: number): Promise<number> {
    const unlockTarget = Math.max(0, Math.floor(Number(target) || 0));
    if (unlockTarget <= 0) {
      throw new Error('Reward unlock not found');
    }
    const adminTargets = await this.getAdminRewardUnlockTargets();
    if (!adminTargets.includes(unlockTarget)) {
      throw new Error('Reward unlock not found');
    }
    return unlockTarget;
  }

  async listRewards(userId: number, target: number) {
    await this.ensureTable();
    const unlockTarget = await this.assertRewardUnlockTarget(target);
    const title = rewardUnlockTitle(unlockTarget);
    const [rewards, total, claimed, claimRows] = await Promise.all([
      challengeRepository.listRewards(),
      japaRepository.getUserMilestoneJapa(userId),
      this.claimedTargets(userId),
      mysql.query<any[]>(
        `
        SELECT
          COALESCE(c.retry_count, 0) AS retryCount,
          o.order_status AS orderStatus
        FROM milestone_reward_claims c
        LEFT JOIN orders o ON o.id = c.order_id
        WHERE c.user_id = ? AND c.milestone_target = ?
        LIMIT 1
        `,
        [userId, unlockTarget],
      ),
    ]);
    const isRetry = Boolean(
      claimRows?.length &&
      String(claimRows[0].orderStatus || '').toUpperCase() === 'CANCELLED' &&
      Number(claimRows[0].retryCount || 0) === 0
    );
    const {
      default: shivaLingaEligibilityService,
    } = await import('../orders/shivaLingaEligibility.service');
    const allowLingamReorder =
      await shivaLingaEligibilityService.isReorderAllowed(userId);
    const hasBaanalingamOrder = allowLingamReorder
      ? false
      : await shivaLingaEligibilityService.hasActiveBaanalingam(userId);
    const hasMarakataOrder = allowLingamReorder
      ? false
      : await shivaLingaEligibilityService.hasActiveMarakata(userId);
    const mappedRewards = (rewards || [])
      .filter((row: any) => {
        const name = String(row.name || '');
        if (isMarakataShivlingName(name) || isRelativeUnlockMode(row.unlockMode)) {
          return false;
        }
        const criteria = Math.max(
          0,
          Math.floor(Number(row.eligibilityCriteria ?? row.eligibility_criteria ?? 0)),
        );
        // Prefer exact admin unlock tier; fall back to any reward unlocked by this count.
        if (criteria > 0) {
          return criteria === unlockTarget;
        }
        const named = rewardJapaRequirement(name);
        return named > 0 ? named === unlockTarget : false;
      })
      .map((row: any) => {
        const adminMarkedOos =
          Number(row.adminMarkedOos ?? row.admin_marked_oos ?? 0) === 1;
        const eligibilityCriteria = Math.max(
          0,
          Math.floor(Number(row.eligibilityCriteria ?? row.eligibility_criteria ?? 0)),
        );
        return {
          id: Number(row.id),
          name: String(row.name || ''),
          stock: Math.max(0, Number(row.stock || 0)),
          inStock: !adminMarkedOos,
          adminMarkedOos,
          eligibilityCriteria:
            eligibilityCriteria > 0
              ? eligibilityCriteria
              : rewardJapaRequirement(String(row.name || '')),
        };
      });
    // Overlay Seva Hub Baanalingam OOS onto matching reward rows.
    const sevaBanaInStock = await isSevaBaanalingamInStock();
    const rewardsOut = !sevaBanaInStock
      ? mappedRewards.map((row: any) =>
          isBaanalingamRewardName(String(row.name || ''))
            ? {...row, inStock: false, adminMarkedOos: true}
            : row,
        )
      : mappedRewards;
    return {
      target: unlockTarget,
      title,
      total,
      reached: total >= unlockTarget,
      claimed: claimed.includes(unlockTarget),
      isRetry,
      hasBaanalingamOrder,
      hasMarakataOrder,
      rewards: rewardsOut,
    };
  }

  private async ensureRelativeBaselineTable() {
    await mysql.query('SELECT 1');
    const engine = mysql.getEngineName();
    if (engine === 'mysql') {
      await mysql.query(`
        CREATE TABLE IF NOT EXISTS relative_reward_baselines (
          id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id INT NOT NULL,
          reward_key VARCHAR(64) NOT NULL,
          baseline INT NOT NULL,
          unlock_target INT NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_relative_reward (user_id, reward_key)
        )
      `);
    } else {
      await mysql.query(`
        CREATE TABLE IF NOT EXISTS relative_reward_baselines (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          reward_key TEXT NOT NULL,
          baseline INTEGER NOT NULL,
          unlock_target INTEGER NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (user_id, reward_key)
        )
      `);
    }
  }

  private async ensureMarakataRewardRow(): Promise<{
    id: number;
    name: string;
    stock: number;
    adminMarkedOos: boolean;
  }> {
    // Prefer raw rows so we never re-insert over an admin OOS / existing Marakata.
    try {
      await mysql.query(
        'ALTER TABLE challenge_rewards ADD COLUMN admin_marked_oos INTEGER NOT NULL DEFAULT 0',
      );
    } catch {
      // Column already exists.
    }
    // Stock qty is a label only — never force it to 0 from admin_marked_oos.
    const rawRows = await mysql.query<any[]>(
      `
      SELECT
        id,
        name,
        IFNULL(stock, 0) AS stock,
        IFNULL(admin_marked_oos, 0) AS adminMarkedOos
      FROM challenge_rewards
      `,
    );
    const found = (rawRows || []).find((row: any) =>
      isMarakataShivlingName(String(row.name || '')),
    );
    if (found) {
      return {
        id: Number(found.id),
        name: String(found.name),
        stock: Number(found.stock || 0),
        adminMarkedOos: Number(found.adminMarkedOos || 0) === 1,
      };
    }
    // First-time only — never recreate after admin marks OOS.
    await mysql.query(
      `INSERT INTO challenge_rewards (name, stock, is_active, display_order, eligibility_criteria, unlock_mode, admin_marked_oos) VALUES (?, ?, 1, ?, ?, 'fixed', 0)`,
      [MARAKATA_SHIVLING_REWARD_NAME, 50, 9, MARAKATA_SHIVLING_EXTRA_JAPAS],
    );
    const again = await mysql.query<any[]>(
      `
      SELECT
        id,
        name,
        IFNULL(stock, 0) AS stock,
        IFNULL(admin_marked_oos, 0) AS adminMarkedOos
      FROM challenge_rewards
      `,
    );
    const created = (again || []).find((row: any) =>
      isMarakataShivlingName(String(row.name || '')),
    );
    if (!created) {
      throw new Error('Could not create Marakata Shivling reward');
    }
    return {
      id: Number(created.id),
      name: String(created.name),
      adminMarkedOos: Number(created.adminMarkedOos || 0) === 1,
      stock: Number(created.stock || 0),
    };
  }

  async getMarakataShivlingStatus(userId: number) {
    const reward = await this.ensureMarakataRewardRow();
    return this.getRelativeRewardStatus(userId, reward.id);
  }

  /**
   * Status for relative rewards OR absolute Baanalingam (5k) / Marakata (8k).
   * Baanalingam & Marakata no longer use present+ baselines.
   */
  async getRelativeRewardStatus(userId: number, rewardId: number) {
    await this.ensureTable();
    await this.ensureRelativeBaselineTable();
    const reward = await challengeRepository.getRewardById(rewardId);
    if (!reward) {
      throw new Error('Reward not found');
    }
    const rewardName = String(reward.name || '');
    const isLingamAbsolute =
      isMarakataShivlingName(rewardName) || isBaanalingamRewardName(rewardName);
    const isRelative =
      isRelativeUnlockMode(reward.unlockMode) || isLingamAbsolute;
    if (!isRelative) {
      throw new Error('This reward is not a present + count reward.');
    }

    const fallbackAbsolute = isMarakataShivlingName(rewardName)
      ? MARAKATA_SHIVLING_EXTRA_JAPAS
      : isBaanalingamRewardName(rewardName)
        ? BAANALINGAM_EXTRA_JAPAS
        : 0;
    const configured = Math.max(0, Number(reward.eligibilityCriteria || 0));
    const total = await japaRepository.getUserMilestoneJapa(userId);
    const claimTarget = relativeClaimTarget(rewardId, rewardName);

    const loadClaimFlags = async () => {
      const claimedRows = await mysql.query<any[]>(
        `
        SELECT
          c.id,
          c.order_id AS orderId,
          c.order_number AS orderNumber,
          COALESCE(c.retry_count, 0) AS retryCount,
          o.order_status AS orderStatus
        FROM milestone_reward_claims c
        LEFT JOIN orders o ON o.id = c.order_id
        WHERE c.user_id = ? AND c.milestone_target = ?
        LIMIT 1
        `,
        [userId, claimTarget],
      );
      const claim = claimedRows?.[0];
      let claimed = false;
      let isRetryAvailable = false;
      if (claim?.orderId) {
        const status = String(claim.orderStatus || '').toUpperCase();
        const retryCount = Number(claim.retryCount || 0);
        if (status === 'CANCELLED' && retryCount === 0) {
          claimed = false;
          isRetryAvailable = true;
        } else {
          claimed = true;
        }
      }
      return {claim, claimed, isRetryAvailable};
    };

    // Absolute 5k / 8k for Baanalingam & Marakata — ignore old relative baselines.
    if (isLingamAbsolute) {
      const unlockTarget = configured > 0 ? configured : fallbackAbsolute;
      let {claim, claimed, isRetryAvailable} = await loadClaimFlags();
      const {
        default: shivaLingaEligibilityService,
      } = await import('../orders/shivaLingaEligibility.service');
      if (await shivaLingaEligibilityService.hasActiveBaanalingam(userId)) {
        claimed = true;
      }
      if (await shivaLingaEligibilityService.hasActiveMarakata(userId)) {
        claimed = true;
      }
      const stockFlags = await resolveBaanalingamRewardStock(
        rewardName,
        Number(reward.adminMarkedOos || 0) === 1,
      );
      const stock = Math.max(0, Number(reward.stock || 0));
      return {
        rewardId: Number(reward.id),
        rewardName,
        unlockMode: 'fixed' as const,
        total,
        baseline: 0,
        unlockTarget,
        target: unlockTarget,
        claimTarget,
        extraJapas: unlockTarget,
        eligible: total >= unlockTarget && !claimed && stockFlags.inStock,
        remaining: Math.max(0, unlockTarget - total),
        claimed,
        isRetry: isRetryAvailable,
        stock,
        inStock: stockFlags.inStock,
        adminMarkedOos: stockFlags.adminMarkedOos,
        orderId: claim?.orderId ? Number(claim.orderId) : null,
        orderNumber: claim?.orderNumber ? String(claim.orderNumber) : null,
      };
    }

    const extraJapas = configured > 0 ? configured : fallbackAbsolute;
    if (extraJapas <= 0) {
      throw new Error('Present + count reward is missing an extra japa count.');
    }

    const rewardKey = relativeRewardKey(rewardId, rewardName);
    const existingBaseline = await mysql.query<any[]>(
      `
      SELECT baseline, unlock_target AS unlockTarget
      FROM relative_reward_baselines
      WHERE user_id = ? AND reward_key = ?
      LIMIT 1
      `,
      [userId, rewardKey],
    );
    let baseline = Number(existingBaseline?.[0]?.baseline);
    let unlockTarget = Number(existingBaseline?.[0]?.unlockTarget);
    if (!(baseline >= 0) || !(unlockTarget > 0)) {
      baseline = Math.max(0, Number(total) || 0);
      unlockTarget = baseline + extraJapas;
      try {
        await mysql.query(
          `
          INSERT INTO relative_reward_baselines (user_id, reward_key, baseline, unlock_target)
          VALUES (?, ?, ?, ?)
          `,
          [userId, rewardKey, baseline, unlockTarget],
        );
      } catch {
        const again = await mysql.query<any[]>(
          `
          SELECT baseline, unlock_target AS unlockTarget
          FROM relative_reward_baselines
          WHERE user_id = ? AND reward_key = ?
          LIMIT 1
          `,
          [userId, rewardKey],
        );
        baseline = Number(again?.[0]?.baseline ?? baseline);
        unlockTarget = Number(again?.[0]?.unlockTarget ?? unlockTarget);
      }
    }

    const {claim, claimed, isRetryAvailable} = await loadClaimFlags();
    const stockFlags = await resolveBaanalingamRewardStock(
      rewardName,
      Number(reward.adminMarkedOos || 0) === 1,
    );
    const stock = Math.max(0, Number(reward.stock || 0));

    return {
      rewardId: Number(reward.id),
      rewardName,
      unlockMode: 'relative' as const,
      total,
      baseline,
      unlockTarget,
      target: unlockTarget,
      claimTarget,
      extraJapas,
      eligible: total >= unlockTarget && stockFlags.inStock,
      remaining: Math.max(0, unlockTarget - total),
      claimed,
      isRetry: isRetryAvailable,
      stock,
      inStock: stockFlags.inStock,
      adminMarkedOos: stockFlags.adminMarkedOos,
      orderId: claim?.orderId ? Number(claim.orderId) : null,
      orderNumber: claim?.orderNumber ? String(claim.orderNumber) : null,
    };
  }

  async listRelativeRewardStatuses(userId: number) {
    await this.ensureRelativeBaselineTable();
    const rows = await challengeRepository.listRewards();
    const relativeRows = (rows || []).filter((row: any) => {
      const name = String(row.name || '');
      return (
        isRelativeUnlockMode(row.unlockMode) ||
        isMarakataShivlingName(name) ||
        isBaanalingamRewardName(name)
      );
    });
    const out: any[] = [];
    for (const row of relativeRows) {
      try {
        out.push(await this.getRelativeRewardStatus(userId, Number(row.id)));
      } catch {
        // Skip misconfigured rows.
      }
    }
    return {total: await japaRepository.getUserMilestoneJapa(userId), rewards: out};
  }

  async claimRelativeReward(
    userId: number,
    rewardId: number,
    delivery: MilestoneDelivery,
  ) {
    const reward = await challengeRepository.getRewardById(rewardId);
    if (!reward) {
      throw new Error('Reward not found');
    }
    if (isMarakataShivlingName(String(reward.name || ''))) {
      return this.claimMarakataShivling(userId, rewardId, delivery);
    }

    if (isBaanalingamRewardName(String(reward.name || ''))) {
      const {
        default: shivaLingaEligibilityService,
      } = await import('../orders/shivaLingaEligibility.service');
      await shivaLingaEligibilityService.assertCanOrderBaanalingam(userId);
    }

    const status = await this.getRelativeRewardStatus(userId, rewardId);
    if (status.claimed) {
      return {
        alreadySubmitted: true,
        target: status.claimTarget,
        title: status.rewardName,
        rewardName: status.rewardName,
        orderId: status.orderId,
        orderNumber: status.orderNumber,
      };
    }
    if (status.inStock === false || Number(reward.adminMarkedOos || 0) === 1) {
      throw new Error('This reward item is currently out of stock.');
    }
    if (Number(status.total) < Number(status.unlockTarget)) {
      const remaining = Number(status.unlockTarget) - Number(status.total);
      const absoluteLingam =
        isMarakataShivlingName(status.rewardName) ||
        isBaanalingamRewardName(status.rewardName);
      throw new Error(
        absoluteLingam
          ? `This reward unlocks at ${Number(status.unlockTarget).toLocaleString()} Japas. You need ${remaining.toLocaleString()} more Japas.`
          : `This reward unlocks at ${Number(status.unlockTarget).toLocaleString()} Japas (present + ${Number(status.extraJapas).toLocaleString()}). You need ${remaining.toLocaleString()} more Japas.`,
      );
    }

    const absoluteLingam =
      isMarakataShivlingName(status.rewardName) ||
      isBaanalingamRewardName(status.rewardName);
    return this.claimRelativeWithTarget(
      userId,
      status.claimTarget,
      absoluteLingam
        ? `${status.rewardName} (${Number(status.unlockTarget).toLocaleString()} Japas)`
        : `${status.rewardName} (present + ${status.extraJapas})`,
      rewardId,
      status.rewardName,
      delivery,
    );
  }

  async claimMarakataShivling(userId: number, rewardId: number, delivery: MilestoneDelivery) {
    await this.ensureTable();
    await this.ensureRelativeBaselineTable();
    const {
      default: shivaLingaEligibilityService,
    } = await import('../orders/shivaLingaEligibility.service');
    const {allowReorder} =
      await shivaLingaEligibilityService.assertCanOrderMarakata(userId);

    const status = await this.getMarakataShivlingStatus(userId);
    if (status.claimed && !allowReorder) {
      return {
        alreadySubmitted: true,
        target: MARAKATA_SHIVLING_CLAIM_TARGET,
        title: 'Marakata Shivling',
        rewardName: status.rewardName,
        orderId: status.orderId,
        orderNumber: status.orderNumber,
      };
    }

    const reward = await challengeRepository.getRewardById(rewardId);
    if (!reward || !isMarakataShivlingName(String(reward.name || ''))) {
      throw new Error('Select Marakata Shivling reward');
    }
    if (Number(rewardId) !== Number(status.rewardId)) {
      throw new Error('Invalid Marakata Shivling reward');
    }
    if (
      Number(reward.adminMarkedOos || 0) === 1 ||
      status.inStock === false
    ) {
      throw new Error('This reward item is currently out of stock.');
    }

    const total = Number(status.total) || 0;
    const unlockTarget = Number(status.unlockTarget) || 0;
    if (total < unlockTarget) {
      const remaining = unlockTarget - total;
      throw new Error(
        `This reward unlocks at ${unlockTarget.toLocaleString()} Japas. You need ${remaining.toLocaleString()} more Japas.`,
      );
    }

    // Same cancel-retry rules as other milestone rewards (user or admin cancel).
    // Admin "allow shiva linga reorder" grants another chance after the usual 2.
    return this.claimRelativeWithTarget(
      userId,
      MARAKATA_SHIVLING_CLAIM_TARGET,
      `Marakata Shivling (${unlockTarget.toLocaleString()} Japas)`,
      rewardId,
      String(reward.name || MARAKATA_SHIVLING_REWARD_NAME),
      delivery,
      {adminReorderAllowed: allowReorder},
    );
  }

  private async claimRelativeWithTarget(
    userId: number,
    claimTarget: number,
    title: string,
    rewardId: number,
    rewardName: string,
    delivery: MilestoneDelivery,
    options?: {adminReorderAllowed?: boolean},
  ) {
    const existing = await mysql.query<any[]>(
      `
      SELECT
        c.id,
        c.reward_name AS rewardName,
        c.order_id AS orderId,
        c.order_number AS orderNumber,
        COALESCE(c.retry_count, 0) AS retryCount,
        o.order_status AS orderStatus
      FROM milestone_reward_claims c
      LEFT JOIN orders o ON o.id = c.order_id
      WHERE c.user_id = ?
      AND c.milestone_target = ?
      LIMIT 1
      `,
      [userId, claimTarget],
    );

    const existingClaim = existing?.[0];
    let isRetry = false;
    const adminReorder = Boolean(options?.adminReorderAllowed);

    if (existingClaim?.orderId) {
      const orderStatus = String(existingClaim.orderStatus || '').toUpperCase();
      const retryCount = Number(existingClaim.retryCount || 0);
      // Active (not cancelled / not delivered) → always blocked.
      if (
        orderStatus !== 'CANCELLED' &&
        orderStatus !== 'DELIVERED' &&
        orderStatus !== ''
      ) {
        return {
          alreadySubmitted: true,
          target: claimTarget,
          title,
          rewardName: String(existingClaim.rewardName || ''),
          orderId: Number(existingClaim.orderId),
          orderNumber: String(existingClaim.orderNumber || ''),
        };
      }
      // Delivered → blocked unless admin toggle allows another order.
      if (orderStatus === 'DELIVERED' && !adminReorder) {
        return {
          alreadySubmitted: true,
          target: claimTarget,
          title,
          rewardName: String(existingClaim.rewardName || ''),
          orderId: Number(existingClaim.orderId),
          orderNumber: String(existingClaim.orderNumber || ''),
        };
      }
      // Cancelled: default 1 retry (2 chances). Admin toggle unlocks further retries.
      if (orderStatus === 'CANCELLED' && retryCount >= 1 && !adminReorder) {
        return {
          alreadySubmitted: true,
          target: claimTarget,
          title,
          rewardName: String(existingClaim.rewardName || ''),
          orderId: Number(existingClaim.orderId),
          orderNumber: String(existingClaim.orderNumber || ''),
        };
      }
      if (orderStatus === 'DELIVERED' && adminReorder) {
        isRetry = true;
      } else if (orderStatus === 'CANCELLED') {
        isRetry = true;
      } else if (adminReorder) {
        isRetry = true;
      }
    }

    const stockRows = await mysql.query<any[]>(
      `
      SELECT
        IFNULL(admin_marked_oos, 0) AS adminMarkedOos,
        IFNULL(order_prefix, '') AS orderPrefix
      FROM challenge_rewards
      WHERE id = ?
      LIMIT 1
      `,
      [rewardId],
    );
    if (Number(stockRows?.[0]?.adminMarkedOos || 0) === 1) {
      throw new Error('This reward item is currently out of stock.');
    }

    const fullName = String(delivery.fullName || '').trim();
    const mobileCountryCode =
      String(delivery.mobileCountryCode || '91').replace(/\D/g, '') || '91';
    const mobileDigits = String(delivery.mobile || '').replace(/\D/g, '');
    const mobile =
      mobileCountryCode === '91'
        ? mobileDigits.slice(-10)
        : mobileDigits.slice(0, 15);
    const address = String(delivery.address || '').trim();
    const pinCode = String(delivery.pinCode || '').replace(/\D/g, '').slice(0, 6);
    if (!fullName || !address) {
      throw new Error('Enter all delivery details');
    }
    if (
      (mobileCountryCode === '91' && !/^[0-9]{10}$/.test(mobile)) ||
      (mobileCountryCode !== '91' &&
        (mobile.length < 6 || mobile.length > 15))
    ) {
      throw new Error(
        mobileCountryCode === '91'
          ? 'Enter a valid 10-digit mobile number'
          : 'Enter a valid mobile number',
      );
    }
    if (!/^[0-9]{6}$/.test(pinCode)) {
      throw new Error('PIN code is mandatory (6 digits)');
    }
    let city = '';
    let state = '';
    try {
      const lookedUp = await masterService.lookupPincode(pinCode, delivery.city);
      city = String(lookedUp.cityName || '').trim();
      state = String(lookedUp.stateName || '').trim();
    } catch {
      throw new Error('Could not find that PIN code. Enter a valid 6-digit PIN.');
    }
    if (!city || !state) {
      throw new Error('Could not find that PIN code. Enter a valid 6-digit PIN.');
    }

    if (!String(delivery.alternateMobile ?? '').replace(/\D/g, '')) {
      throw new Error('Alternative phone number is required for delivery.');
    }
    const alternateLine = alternateMobileRemarkLine(
      normalizeAlternateMobile(delivery.alternateMobile, delivery.alternateMobileCountryCode),
    );
    const remarks = [
      'Relative reward',
      `Reward track: ${title}`,
      `Reward: ${rewardName}`,
      `Name: ${fullName}`,
      `Mobile: +${mobileCountryCode}${mobile}`,
      alternateLine,
      `Address: ${address}`,
      `City: ${city}`,
      `State: ${state}`,
      `PIN: ${pinCode}`,
    ]
      .filter(Boolean)
      .join('\n');

    const created = await orderService.create({
      userId,
      orderType: 'SPIRITUAL_PRODUCT',
      orderSource: 'MILESTONE',
      itemName: rewardName,
      quantity: 1,
      paymentId: null,
      orderStatus: 'UNDER_REVIEW',
      remarks,
      numberPrefix: resolveRewardOrderPrefix({
        name: rewardName,
        orderPrefix: stockRows?.[0]?.orderPrefix,
      }),
    });
    const orderNumber = String(created.orderNumber || '');

    if (existingClaim?.id) {
      await mysql.query(
        `
        UPDATE milestone_reward_claims
        SET
          reward_id = ?,
          reward_name = ?,
          full_name = ?,
          mobile = ?,
          address = ?,
          city = ?,
          state = ?,
          pin_code = ?,
          order_id = ?,
          order_number = ?,
          retry_count = ${isRetry ? 'COALESCE(retry_count, 0) + 1' : '0'},
          created_at = CURRENT_TIMESTAMP
        WHERE id = ?
        `,
        [
          rewardId,
          rewardName,
          fullName,
          mobile,
          address,
          city,
          state,
          pinCode,
          created.id,
          orderNumber,
          existingClaim.id,
        ],
      );
    } else {
      try {
        await mysql.query(
          `
          INSERT INTO milestone_reward_claims (
            user_id,
            milestone_target,
            reward_id,
            reward_name,
            full_name,
            mobile,
            address,
            city,
            state,
            pin_code,
            order_id,
            order_number,
            retry_count
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
          `,
          [
            userId,
            claimTarget,
            rewardId,
            rewardName,
            fullName,
            mobile,
            address,
            city,
            state,
            pinCode,
            created.id,
            orderNumber,
          ],
        );
      } catch (error) {
        await mysql.query('DELETE FROM orders WHERE id = ?', [created.id]);
        const again = await mysql.query<any[]>(
          `
          SELECT order_id AS orderId, order_number AS orderNumber, reward_name AS rewardName
          FROM milestone_reward_claims
          WHERE user_id = ? AND milestone_target = ?
          LIMIT 1
          `,
          [userId, claimTarget],
        );
        if (again[0]?.orderId) {
          return {
            alreadySubmitted: true,
            target: claimTarget,
            title,
            rewardName: String(again[0].rewardName || rewardName),
            orderId: Number(again[0].orderId),
            orderNumber: String(again[0].orderNumber || ''),
          };
        }
        throw error;
      }
    }

    await mysql.query(
      `
      UPDATE orders
      SET order_number = ?, payment_status = 'SUCCESS'
      WHERE id = ?
      `,
      [orderNumber, created.id],
    );
    await mysql.query(
      `
      UPDATE challenge_rewards
      SET stock = CASE
            WHEN IFNULL(admin_marked_oos, 0) = 1 THEN stock
            WHEN stock > 0 THEN stock - 1
            ELSE 0
          END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
        AND IFNULL(admin_marked_oos, 0) = 0
      `,
      [rewardId],
    );

    try {
      const profileRepository = (await import('../profile/profile.repository'))
        .default;
      await profileRepository.saveAddress(userId, address, {
        postalCode: pinCode,
        cityName: city,
      });
    } catch {
      // Non-fatal — order already created.
    }

    let devotee = {name: fullName, email: '-', mobile};
    try {
      const user = await authRepository.findUserById(userId);
      if (user) {
        devotee = {
          name: user.fullName || fullName,
          email: user.email || '-',
          mobile:
            `${user.mobileCountryCode || ''}${user.mobileNumber || mobile}`.trim() ||
            mobile,
        };
      }
    } catch {
      // Delivery details are already on the order.
    }

    await emailOtpService.notifyAdmin(
      `Marakata Shivling reward order - ${orderNumber}`,
      [
        'A devotee submitted a Marakata Shivling reward order.',
        `Reward: ${rewardName}`,
        `Order: ${orderNumber}`,
        `Name: ${devotee.name}`,
        `Email: ${devotee.email}`,
        `Mobile: +${mobileCountryCode}${mobile}`,
        `Address: ${address}`,
        `City: ${city}`,
        `State: ${state}`,
        `PIN: ${pinCode}`,
        `User ID: ${userId}`,
      ].join('\n'),
    );

    return {
      alreadySubmitted: false,
      target: claimTarget,
      title,
      rewardName,
      orderId: Number(created.id),
      orderNumber,
    };
  }

  async claim(userId: number, target: number, rewardId: number, delivery: MilestoneDelivery) {
    await this.ensureTable();
    const unlockTarget = await this.assertRewardUnlockTarget(target);
    const title = rewardUnlockTitle(unlockTarget);
    const total = await japaRepository.getUserMilestoneJapa(userId);
    if (total < unlockTarget) {
      throw new Error('Reach this japa count before grabbing a reward');
    }
    const existing = await mysql.query<any[]>(
      `
      SELECT
        c.id,
        c.reward_name AS rewardName,
        c.order_id AS orderId,
        c.order_number AS orderNumber,
        COALESCE(c.retry_count, 0) AS retryCount,
        o.order_status AS orderStatus
      FROM milestone_reward_claims c
      LEFT JOIN orders o ON o.id = c.order_id
      WHERE c.user_id = ?
      AND c.milestone_target = ?
      LIMIT 1
      `,
      [userId, unlockTarget],
    );

    const existingClaim = existing?.[0];
    let isRetry = false;

    if (existingClaim?.orderId) {
      const orderStatus = String(existingClaim.orderStatus || '').toUpperCase();
      const retryCount = Number(existingClaim.retryCount || 0);

      // If active / delivered / not cancelled, cannot grab again
      if (orderStatus !== 'CANCELLED') {
        return {
          alreadySubmitted: true,
          target: unlockTarget,
          title,
          rewardName: String(existingClaim.rewardName || ''),
          orderId: Number(existingClaim.orderId),
          orderNumber: String(existingClaim.orderNumber || ''),
        };
      }

      // Order was CANCELLED. If retryCount >= 1, user already used their 1 retry chance!
      if (retryCount >= 1) {
        return {
          alreadySubmitted: true,
          target: unlockTarget,
          title,
          rewardName: String(existingClaim.rewardName || ''),
          orderId: Number(existingClaim.orderId),
          orderNumber: String(existingClaim.orderNumber || ''),
        };
      }

      // retryCount == 0 and order is CANCELLED: user is granted their one-time retry!
      isRetry = true;
    }

    const reward = await challengeRepository.getRewardById(rewardId);
    if (!reward) {
      throw new Error('Reward not found');
    }
    if (isMarakataShivlingName(String(reward.name || ''))) {
      throw new Error(
        'Marakata Shivling is claimed from Available Rewards after present japas + 3000.',
      );
    }
    if (isRelativeUnlockMode(reward.unlockMode)) {
      throw new Error('This reward uses a relative unlock and cannot be claimed here.');
    }
    if (Number(reward.adminMarkedOos || 0) === 1) {
      throw new Error('This reward item is currently out of stock.');
    }
    const adminRequired = Math.max(
      0,
      Math.floor(Number(reward.eligibilityCriteria ?? reward.eligibility_criteria ?? 0)),
    );
    const required =
      adminRequired > 0
        ? adminRequired
        : rewardJapaRequirement(String(reward.name || ''));
    if (required > 0 && required !== unlockTarget) {
      throw new Error(
        `This reward unlocks at ${required.toLocaleString('en-IN')} Japas. Open grab for that count.`,
      );
    }
    if (required > 0 && total < required) {
      const remaining = required - total;
      throw new Error(
        `This reward is available after ${required.toLocaleString()} Japas. You need ${remaining.toLocaleString()} more Japas.`,
      );
    }
    if (isBaanalingamRewardName(String(reward.name || ''))) {
      const {
        default: shivaLingaEligibilityService,
      } = await import('../orders/shivaLingaEligibility.service');
      await shivaLingaEligibilityService.assertHomeHasNoShivaLinga(userId);
    }

    const fullName = String(delivery.fullName || '').trim();
    const mobileCountryCode =
      String(delivery.mobileCountryCode || '91').replace(/\D/g, '') || '91';
    const mobileDigits = String(delivery.mobile || '').replace(/\D/g, '');
    const mobile =
      mobileCountryCode === '91'
        ? mobileDigits.slice(-10)
        : mobileDigits.slice(0, 15);
    const address = String(delivery.address || '').trim();
    const pinCode = String(delivery.pinCode || '').replace(/\D/g, '').slice(0, 6);
    if (!fullName || !address) {
      throw new Error('Enter all delivery details');
    }
    if (
      (mobileCountryCode === '91' && !/^[0-9]{10}$/.test(mobile)) ||
      (mobileCountryCode !== '91' &&
        (mobile.length < 6 || mobile.length > 15))
    ) {
      throw new Error(
        mobileCountryCode === '91'
          ? 'Enter a valid 10-digit mobile number'
          : 'Enter a valid mobile number',
      );
    }
    if (!/^[0-9]{6}$/.test(pinCode)) {
      throw new Error('PIN code is mandatory (6 digits)');
    }
    let city = '';
    let state = '';
    try {
      const lookedUp = await masterService.lookupPincode(pinCode, delivery.city);
      city = String(lookedUp.cityName || '').trim();
      state = String(lookedUp.stateName || '').trim();
    } catch {
      throw new Error('Could not find that PIN code. Enter a valid 6-digit PIN.');
    }
    if (!city || !state) {
      throw new Error('Could not find that PIN code. Enter a valid 6-digit PIN.');
    }

    const rewardName = String(reward.name || 'Milestone reward');
    if (!String(delivery.alternateMobile ?? '').replace(/\D/g, '')) {
      throw new Error('Alternative phone number is required for delivery.');
    }
    const alternateLine = alternateMobileRemarkLine(
      normalizeAlternateMobile(delivery.alternateMobile, delivery.alternateMobileCountryCode),
    );
    const remarks = [
      'Milestone reward',
      `Unlock: ${title} (${unlockTarget})`,
      `Reward: ${rewardName}`,
      `Name: ${fullName}`,
      `Mobile: +${mobileCountryCode}${mobile}`,
      alternateLine,
      `Address: ${address}`,
      `City: ${city}`,
      `State: ${state}`,
      `PIN: ${pinCode}`,
    ]
      .filter(Boolean)
      .join('\n');

    const created = await orderService.create({
      userId,
      orderType: 'SPIRITUAL_PRODUCT',
      orderSource: 'MILESTONE',
      itemName: rewardName,
      quantity: 1,
      paymentId: null,
      orderStatus: 'UNDER_REVIEW',
      remarks,
      numberPrefix: resolveRewardOrderPrefix({
        name: rewardName,
        orderPrefix: (reward as any)?.orderPrefix,
      }),
    });
    const orderNumber = String(created.orderNumber || '');

    if (existingClaim?.id) {
      await mysql.query(
        `
        UPDATE milestone_reward_claims
        SET
          reward_id = ?,
          reward_name = ?,
          full_name = ?,
          mobile = ?,
          address = ?,
          city = ?,
          state = ?,
          pin_code = ?,
          order_id = ?,
          order_number = ?,
          retry_count = ${isRetry ? 'COALESCE(retry_count, 0) + 1' : '0'},
          created_at = CURRENT_TIMESTAMP
        WHERE id = ?
        `,
        [
          rewardId,
          rewardName,
          fullName,
          mobile,
          address,
          city,
          state,
          pinCode,
          created.id,
          orderNumber,
          existingClaim.id,
        ],
      );
    } else {
      try {
        await mysql.query(
          `
          INSERT INTO milestone_reward_claims (
            user_id,
            milestone_target,
            reward_id,
            reward_name,
            full_name,
            mobile,
            address,
            city,
            state,
            pin_code,
            order_id,
            order_number,
            retry_count
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
          `,
          [
            userId,
            unlockTarget,
            rewardId,
            rewardName,
            fullName,
            mobile,
            address,
            city,
            state,
            pinCode,
            created.id,
            orderNumber,
          ],
        );
      } catch (error) {
        await mysql.query('DELETE FROM orders WHERE id = ?', [created.id]);
        const again = await mysql.query<any[]>(
          `
          SELECT order_id AS orderId, order_number AS orderNumber, reward_name AS rewardName
          FROM milestone_reward_claims
          WHERE user_id = ? AND milestone_target = ?
          LIMIT 1
          `,
          [userId, unlockTarget],
        );
        if (again[0]?.orderId) {
          return {
            alreadySubmitted: true,
            target: unlockTarget,
            title,
            rewardName: String(again[0].rewardName || rewardName),
            orderId: Number(again[0].orderId),
            orderNumber: String(again[0].orderNumber || ''),
          };
        }
        throw error;
      }
    }

    await mysql.query(
      `
      UPDATE orders
      SET order_number = ?, payment_status = 'SUCCESS'
      WHERE id = ?
      `,
      [orderNumber, created.id],
    );
    await mysql.query(
      `
      UPDATE challenge_rewards
      SET stock = CASE
            WHEN IFNULL(admin_marked_oos, 0) = 1 THEN stock
            WHEN stock > 0 THEN stock - 1
            ELSE 0
          END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
        AND IFNULL(admin_marked_oos, 0) = 0
      `,
      [rewardId],
    );

    try {
      const profileRepository = (await import('../profile/profile.repository'))
        .default;
      await profileRepository.saveAddress(userId, address, {
        postalCode: pinCode,
        cityName: city,
      });
    } catch {
      // Non-fatal — order already created.
    }

    let devotee = {name: fullName, email: '-', mobile};
    try {
      const user = await authRepository.findUserById(userId);
      if (user) {
        devotee = {
          name: user.fullName || fullName,
          email: user.email || '-',
          mobile: `${user.mobileCountryCode || ''}${user.mobileNumber || mobile}`.trim() || mobile,
        };
      }
    } catch {
      // Delivery details are already on the order.
    }

    await emailOtpService.notifyAdmin(
      `Milestone reward order - ${orderNumber}`,
      [
        'A devotee submitted a milestone reward order.',
        `Unlock: ${title} (${unlockTarget})`,
        `Reward: ${rewardName}`,
        `Order: ${orderNumber}`,
        `Name: ${devotee.name}`,
        `Email: ${devotee.email}`,
        `Mobile: +${mobileCountryCode}${mobile}`,
        `Address: ${address}`,
        `City: ${city}`,
        `State: ${state}`,
        `PIN: ${pinCode}`,
        `User ID: ${userId}`,
      ].join('\n'),
    );

    return {
      alreadySubmitted: false,
      target: unlockTarget,
      title,
      rewardName,
      orderId: Number(created.id),
      orderNumber,
    };
  }
}

export default new MilestoneRewardService();
