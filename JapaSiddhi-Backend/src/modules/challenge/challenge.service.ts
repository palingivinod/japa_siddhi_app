import {
  CreateChallengeRequest,
} from './challenge.types';

import challengeRepository from './challenge.repository';
import orderService from '../orders/order.service';
import {resolveRewardOrderPrefix} from '../orders/rewardOrderPrefix';
import mysql from '../../database/mysql';
import emailOtpService from '../../services/emailOtp.service';
import authRepository from '../auth/auth.repository';
import japaRepository from '../japa/japa.repository';
import masterService from '../master/master.service';
import {
  alternateMobileRemarkLine,
  normalizeAlternateMobile,
} from '../../utils/alternateMobile';

class ChallengeService {
  private async userSummary(userId: number) {
    try {
      const user = await authRepository.findUserById(userId);
      if (!user) {
        return {name: 'Devotee', email: '-', mobile: '-'};
      }
      const mobile = `${user.mobileCountryCode || ''}${user.mobileNumber || ''}`.trim() || '-';
      return {
        name: user.fullName || 'Devotee',
        email: user.email || '-',
        mobile,
      };
    } catch {
      return {name: 'Devotee', email: '-', mobile: '-'};
    }
  }

  async create(
    data: CreateChallengeRequest,
  ) {

    const id =
      await challengeRepository.create(
        data,
      );

    return {

      id,

    };

  }

  async getById(
    id: number,
    userId?: number,
  ) {
    await this.ensureRewardClaimDeliveryColumns();

    const challenge =
      await challengeRepository.getById(
        id,
      );

    if (!challenge) {

      throw new Error(
        'Challenge not found',
      );

    }

    const participant = userId
      ? await challengeRepository.getParticipant(id, userId)
      : null;
    const claim = userId
      ? await challengeRepository.getRewardClaim(id, userId)
      : null;
    const currentValue = Number(participant?.current_value ?? participant?.currentValue ?? 0);
    const target = Number(challenge.targetValue || 1);
    const start = new Date(challenge.startDate);
    const end = new Date(challenge.endDate);
    const durationDays = Math.max(
      1,
      Math.round((end.getTime() - start.getTime()) / 86400000),
    );
    const rewardName = String(challenge.rewardName || '');
    const mantra =
      rewardName.replace(/\s*Certificate$/i, '').trim() ||
      'Community mantra';
    const completed =
      Number(participant?.is_completed ?? participant?.isCompleted ?? 0) === 1 ||
      (target > 0 && currentValue >= target);
    const rewardClaimed = Boolean(claim) ||
      Number(participant?.reward_given ?? participant?.rewardGiven ?? 0) === 1;
    const rewardDeliverySubmitted = Boolean(claim?.orderId);

    return {
      ...challenge,
      mantra: mantra.toLowerCase() === 'certificate' ? 'Community mantra' : mantra,
      durationDays: durationDays > 400 ? 30 : durationDays,
      typeLabel: challenge.challengeType === 'SPECIAL' ? 'Festival' : 'Community',
      dailyMinimum: Math.ceil(target / 30),
      joined: Boolean(participant),
      currentValue,
      progressPercent: Math.min(100, Math.round((currentValue / Math.max(target, 1)) * 100)),
      completed,
      rewardClaimed,
      rewardDeliverySubmitted,
      claimedRewardName: claim?.rewardName || null,
      rewardOrderId: claim?.orderId || null,
      rewardOrderNumber: claim?.orderNumber || null,
      rules: [
        `Daily minimum: ${Math.ceil(target / 30)} Japas`,
        'Keep your streak active',
        'Leaderboard updates daily',
      ],
    };

  }

  async getActiveChallenges(userId?: number) {
    const rows = await challengeRepository.getActiveChallenges();
    if (!userId) {
      return (rows || []).map(row => ({
        ...row,
        joined: false,
        completed: false,
        rewardClaimed: false,
        rewardDeliverySubmitted: false,
      }));
    }
    const [parts, claims] = await Promise.all([
      challengeRepository.getUserParticipations(userId),
      challengeRepository.getUserRewardClaims(userId),
    ]);
    const partById = new Map<number, any>();
    (parts || []).forEach((row: any) => {
      const id = Number(row.challengeId || 0);
      if (id) {
        partById.set(id, row);
      }
    });
    const claimById = new Map<number, any>();
    (claims || []).forEach((row: any) => {
      const id = Number(row.challengeId || 0);
      if (id) {
        claimById.set(id, row);
      }
    });
    return (rows || []).map(row => {
      const id = Number(row.id || 0);
      const part = partById.get(id);
      const claim = claimById.get(id);
      const current = Number(part?.currentValue ?? 0);
      const target = Number(row.targetValue || 0);
      const completed = Boolean(part) &&
        (Number(part.isCompleted || 0) === 1 ||
          (target > 0 && current >= target));
      return {
        ...row,
        joined: Boolean(part),
        currentValue: current,
        progressPercent: Math.min(
          100,
          Math.round((current / Math.max(target, 1)) * 100),
        ),
        completed,
        rewardClaimed: Boolean(claim) || Number(part?.rewardGiven || 0) === 1,
        rewardDeliverySubmitted: Boolean(claim?.orderId),
      };
    });
  }

  async join(
    challengeId: number,
    userId: number,
  ) {

    const challenge =
      await challengeRepository.getById(
        challengeId,
      );

    if (!challenge) {

      throw new Error(
        'Challenge not found',
      );

    }

    const participant =
      await challengeRepository.getParticipant(
        challengeId,
        userId,
      );

    if (participant) {

      throw new Error(
        'You have already joined this challenge',
      );

    }

    const id =
      await challengeRepository.join(
        challengeId,
        userId,
      );

    const devotee = await this.userSummary(userId);
    await emailOtpService.notifyAdmin(
      'New challenge registration',
      [
        'A devotee joined a challenge.',
        `Challenge: ${challenge.title || challengeId}`,
        `Challenge ID: ${challengeId}`,
        `Target: ${Number(challenge.targetValue || 0).toLocaleString('en-IN')}`,
        `Name: ${devotee.name}`,
        `Email: ${devotee.email}`,
        `Mobile: ${devotee.mobile}`,
        `User ID: ${userId}`,
      ].join('\n'),
    );

    return {

      id,

    };

  }

  async leave(
    challengeId: number,
    userId: number,
  ) {
    await challengeRepository.leave(challengeId, userId);
    return {success: true};
  }

  async updateProgress(
    challengeId: number,
    userId: number,
    currentValue: number,
  ) {

    const challenge =
      await challengeRepository.getById(
        challengeId,
      );

    if (!challenge) {

      throw new Error(
        'Challenge not found',
      );

    }

    const participant =
      await challengeRepository.getParticipant(
        challengeId,
        userId,
      );

    if (!participant) {

      throw new Error(
        'Challenge participant not found',
      );

    }

    const completed =
      currentValue >= challenge.targetValue;

    await challengeRepository.updateProgress(
      challengeId,
      userId,
      currentValue,
      completed,
    );

    return {

      success: true,

      completed,

    };

  }

  async leaderboard(
    challengeId: number,
    userId?: number,
  ) {
    const rows = await challengeRepository.leaderboard(challengeId);
    return (rows || []).map((row: any, index: number) => ({
      ...row,
      rank: index + 1,
      isYou: userId ? Number(row.userId) === Number(userId) : false,
      displayName:
        userId && Number(row.userId) === Number(userId)
          ? 'You'
          : row.fullName || 'Devotee',
    }));
  }

  async getProgress(challengeId: number, userId: number) {
    const [challenge, board, sessionStats] = await Promise.all([
      this.getById(challengeId, userId),
      this.leaderboard(challengeId, userId),
      challengeRepository.getUserChallengeSessionStats(challengeId, userId),
    ]);
    const you = board.find((item: any) => item.isYou);
    const current = Number(challenge.currentValue || 0);
    const target = Number(challenge.targetValue || 0);
    return {
      ...challenge,
      rank: you?.rank || board.length + 1,
      streakDays: challenge.joined ? 1 : 0,
      todayCount: sessionStats.todayCount,
      weekCount: sessionStats.weekCount,
      remaining: Math.max(0, target - current),
      dailyActivity: sessionStats.dailyActivity,
    };
  }

  async rate(
    challengeId: number,
    userId: number,
    rating: number,
    feedback?: string,
  ) {
    const challenge = await challengeRepository.getById(challengeId);
    if (!challenge) {
      throw new Error('Challenge not found');
    }
    const id = await challengeRepository.saveRating(
      challengeId,
      userId,
      Math.min(5, Math.max(1, Number(rating) || 5)),
      feedback,
    );
    return {id, rating, feedback: feedback || ''};
  }


  async listRewards(challengeId: number, userId: number) {
    await this.ensureRewardClaimDeliveryColumns();
    const challenge = await challengeRepository.getById(challengeId);
    if (!challenge) {
      throw new Error('Challenge not found');
    }
    const [rewards, claim] = await Promise.all([
      challengeRepository.listRewards(challengeId),
      challengeRepository.getRewardClaim(challengeId, userId),
    ]);
    return {
      challengeId,
      claimed: Boolean(claim),
      deliverySubmitted: Boolean(claim?.orderId),
      claimedReward: claim
        ? {
            id: claim.rewardId,
            name: claim.rewardName,
            orderId: claim.orderId || null,
            orderNumber: claim.orderNumber || null,
          }
        : null,
      rewards: await (async () => {
        const {
          isBaanalingamRewardName,
          isSevaBaanalingamInStock,
        } = await import('../japa/milestoneReward.service');
        const sevaBanaInStock = await isSevaBaanalingamInStock();
        return (rewards || []).map((row: any) => {
          let adminMarkedOos =
            Number(row.adminMarkedOos ?? row.admin_marked_oos ?? 0) === 1;
          const name = String(row.name || '');
          if (!sevaBanaInStock && isBaanalingamRewardName(name)) {
            adminMarkedOos = true;
          }
          const stock = Math.max(0, Number(row.stock || 0));
          const unlockMode = String(row.unlockMode || row.unlock_mode || 'fixed')
            .trim()
            .toLowerCase();
          return {
            id: Number(row.id),
            name,
            stock,
            inStock: !adminMarkedOos,
            adminMarkedOos,
            description: String(row.description || ''),
            eligibilityCriteria: Number(
              row.eligibilityCriteria ?? row.eligibility_criteria ?? 0,
            ),
            unlockMode:
              unlockMode === 'relative' || unlockMode === 'present'
                ? 'relative'
                : 'fixed',
            imageUrl: row.imageUrl || null,
          };
        });
      })(),
    };
  }

  async claimReward(challengeId: number, userId: number, rewardId: number) {
    await this.ensureRewardClaimDeliveryColumns();
    const challenge = await challengeRepository.getById(challengeId);
    if (!challenge) {
      throw new Error('Challenge not found');
    }
    const participant = await challengeRepository.getParticipant(
      challengeId,
      userId,
    );
    if (!participant) {
      throw new Error(
        'Join and complete the challenge before choosing a reward',
      );
    }
    const current = Number(
      participant.current_value ?? participant.currentValue ?? 0,
    );
    const target = Number(challenge.targetValue || 0);
    const completed =
      Number(participant.is_completed ?? participant.isCompleted ?? 0) === 1 ||
      (target > 0 && current >= target);
    if (!completed) {
      throw new Error('Complete the challenge before choosing a reward');
    }
    const existing = await challengeRepository.getRewardClaim(
      challengeId,
      userId,
    );
    // One grab only: after a reward is chosen, no other reward can be claimed.
    if (existing) {
      if (Number(existing.rewardId) === Number(rewardId)) {
        return {
          challengeId,
          rewardId,
          rewardName: String(existing.rewardName || ''),
          claimId: existing.id || null,
          deliverySubmitted: Boolean(existing.orderId),
          changed: false,
        };
      }
      throw new Error(
        existing.orderId
          ? 'Reward order already placed. Selection cannot be changed.'
          : 'You already chose a reward for this challenge. Another reward cannot be grabbed.',
      );
    }

    const reward = await challengeRepository.getRewardById(rewardId);
    if (!reward) {
      throw new Error('Reward not found');
    }
    if (Number(reward.adminMarkedOos || 0) === 1) {
      throw new Error('This reward item is currently out of stock.');
    }

    const rewardNameLower = String(reward.name || '').toLowerCase();
    const userTotalJapa = await japaRepository.getUserTotalJapa(userId);

    // Spiritual Reward requires 10,00,000 Japas
    if (
      rewardNameLower.includes('spiritual reward') ||
      rewardNameLower.includes('spiritual offering') ||
      rewardNameLower.includes('spiritual product')
    ) {
      if (userTotalJapa < 1000000) {
        const remaining = 1000000 - userTotalJapa;
        throw new Error(
          `This reward is available after 10,00,000 (10 Lakhs) Japas. You need ${remaining.toLocaleString()} more Japas to grab this reward.`,
        );
      }
    }

    // Marakata Shivling is only via Available Rewards (present + 3000) — not challenge pick
    const isMarakataShivling =
      !(
        rewardNameLower.includes('chakra') ||
        rewardNameLower.includes('chakram') ||
        rewardNameLower.includes('yantra')
      ) &&
      ((rewardNameLower.includes('marakata') ||
        rewardNameLower.includes('marakatha') ||
        rewardNameLower.includes('aventurine')) &&
        (rewardNameLower.includes('shivling') ||
          rewardNameLower.includes('shivalinga') ||
          rewardNameLower.includes('lingam')));
    if (isMarakataShivling) {
      throw new Error(
        'Marakata Shivling is claimed from Available Rewards after present japas + 3000.',
      );
    }

    // Green Jade / Aventurine Sree Chakra (Marakata Sree Chakra) requires 5,00,000 Japas
    if (
      rewardNameLower.includes('marakatha') ||
      rewardNameLower.includes('marakata') ||
      rewardNameLower.includes('green jade') ||
      rewardNameLower.includes('aventurine') ||
      rewardNameLower.includes('sri chakram') ||
      rewardNameLower.includes('sri chakra') ||
      rewardNameLower.includes('sree chakra') ||
      rewardNameLower.includes('sri yantra')
    ) {
      if (userTotalJapa < 500000) {
        const remaining = 500000 - userTotalJapa;
        throw new Error(
          `This reward is available after 5,00,000 (5 Lakhs) Japas. You need ${remaining.toLocaleString()} more Japas to grab this reward.`,
        );
      }
    }

    // Yellow Agate / Green Agate requires 2,00,000 Japas
    if (
      (rewardNameLower.includes('yellow') || rewardNameLower.includes('green')) &&
      (rewardNameLower.includes('agate') || rewardNameLower.includes('hakik'))
    ) {
      if (userTotalJapa < 200000) {
        const remaining = 200000 - userTotalJapa;
        throw new Error(
          `This reward is available after 2,00,000 (2 Lakhs) Japas. You need ${remaining.toLocaleString()} more Japas to grab this reward.`,
        );
      }
    }

    // Spatika Mala requires 1,00,000 Japas
    if (
      rewardNameLower.includes('spatik') ||
      rewardNameLower.includes('sphatik') ||
      rewardNameLower.includes('crystal') ||
      rewardNameLower.includes('quartz')
    ) {
      if (userTotalJapa < 100000) {
        const remaining = 100000 - userTotalJapa;
        throw new Error(
          `This reward is available after 1,00,000 (1 Lakh) Japas. You need ${remaining.toLocaleString()} more Japas to grab this reward.`,
        );
      }
    }

    // Karungali Mala requires 50,000 Japas (50k)
    if (
      rewardNameLower.includes('karungali') ||
      rewardNameLower.includes('ebony') ||
      rewardNameLower.includes('black wood') ||
      rewardNameLower.includes('sacred japa mala')
    ) {
      if (userTotalJapa < 50000) {
        const remaining = 50000 - userTotalJapa;
        throw new Error(
          `This reward is available after 50,000 Japas. You need ${remaining.toLocaleString()} more Japas to grab this reward.`,
        );
      }
    }

    // Sandal Wood / Chandan Mala — default 75k; admin eligibilityCriteria overrides
    if (
      rewardNameLower.includes('sandal') ||
      rewardNameLower.includes('chandan')
    ) {
      const sandalNeed = Math.max(
        0,
        Number(reward.eligibilityCriteria || 0) || 75000,
      );
      if (userTotalJapa < sandalNeed) {
        const remaining = sandalNeed - userTotalJapa;
        throw new Error(
          `This reward is available after ${sandalNeed.toLocaleString()} Japas. You need ${remaining.toLocaleString()} more Japas to grab this reward.`,
        );
      }
    }

    // 5,000 Japa rewards: Rudraksha, Tulasi, Pasupu
    if (
      rewardNameLower.includes('rudraksh') ||
      rewardNameLower.includes('tulasi') ||
      rewardNameLower.includes('tulsi') ||
      rewardNameLower.includes('pasupu') ||
      rewardNameLower.includes('turmeric') ||
      rewardNameLower.includes('haldi')
    ) {
      if (userTotalJapa < 5000) {
        const remaining = 5000 - userTotalJapa;
        throw new Error(
          `This reward is available after 5,000 Japas. You need ${remaining.toLocaleString()} more Japas to grab this reward.`,
        );
      }
    }

    const rewardName = String(reward.name || '');
    // Also ensure reward is offered on this challenge when options are configured.
    const offeredIds = await challengeRepository.getRewardIdsForChallenge(
      challengeId,
    );
    if (offeredIds.length > 0 && !offeredIds.includes(Number(rewardId))) {
      throw new Error('This reward is not available for this challenge.');
    }

    await challengeRepository.claimReward(
      challengeId,
      userId,
      rewardId,
      rewardName,
    );
    const claim = await challengeRepository.getRewardClaim(challengeId, userId);
    const devotee = await this.userSummary(userId);
    await emailOtpService.notifyAdmin(
      'Challenge reward selected',
      [
        'A devotee selected a challenge reward.',
        `Challenge: ${challenge.title || challengeId}`,
        `Reward: ${rewardName}`,
        `Name: ${devotee.name}`,
        `Email: ${devotee.email}`,
        `Mobile: ${devotee.mobile}`,
        `User ID: ${userId}`,
      ]
        .filter(Boolean)
        .join('\n'),
    );
    return {
      challengeId,
      rewardId,
      rewardName,
      claimId: claim?.id || null,
      deliverySubmitted: false,
      changed: false,
    };
  }

  private async ensureRewardClaimDeliveryColumns() {
    const alters = [
      'ALTER TABLE challenge_reward_claims ADD COLUMN full_name TEXT NULL',
      'ALTER TABLE challenge_reward_claims ADD COLUMN mobile TEXT NULL',
      'ALTER TABLE challenge_reward_claims ADD COLUMN address TEXT NULL',
      'ALTER TABLE challenge_reward_claims ADD COLUMN city TEXT NULL',
      'ALTER TABLE challenge_reward_claims ADD COLUMN state TEXT NULL',
      'ALTER TABLE challenge_reward_claims ADD COLUMN pin_code TEXT NULL',
      'ALTER TABLE challenge_reward_claims ADD COLUMN order_id INT NULL',
      'ALTER TABLE challenge_reward_claims ADD COLUMN order_number VARCHAR(64) NULL',
    ];
    for (const sql of alters) {
      try {
        await mysql.query(sql);
      } catch {
        // Column already exists (MySQL/SQLite).
      }
    }
  }

  async submitRewardDelivery(
    challengeId: number,
    userId: number,
    delivery: {
      fullName: string;
      mobile: string;
      mobileCountryCode?: string;
      alternateMobile?: string;
      alternateMobileCountryCode?: string;
      address: string;
      city: string;
      state: string;
      pinCode: string;
    },
  ) {
    await this.ensureRewardClaimDeliveryColumns();
    const claim = await challengeRepository.getRewardClaim(challengeId, userId);
    if (!claim) {
      throw new Error('Confirm a reward before submitting delivery details');
    }
    if (claim.orderId) {
      return {
        challengeId,
        rewardName: String(claim.rewardName || ''),
        orderId: Number(claim.orderId),
        orderNumber: String(claim.orderNumber || ''),
        alreadySubmitted: true,
      };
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
    if (!fullName || !mobile || !address || !pinCode) {
      throw new Error('Enter all delivery details');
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
      'Challenge reward delivery',
      `Name: ${fullName}`,
      `Mobile: +${mobileCountryCode}${mobile}`,
      alternateLine,
      `Address: ${address}`,
      `City: ${city}`,
      `State: ${state}`,
      `PIN: ${pinCode}`,
      `ChallengeId: ${challengeId}`,
      `Reward: ${claim.rewardName}`,
    ]
      .filter(Boolean)
      .join('\n');

    const rewardName = String(claim.rewardName || 'Challenge reward');
    const claimRewardId = Number(claim.rewardId || 0);
    const rewardRow = claimRewardId
      ? await challengeRepository.getRewardById(claimRewardId)
      : null;
    const created = await orderService.create({
      userId,
      orderType: 'SPIRITUAL_PRODUCT',
      orderSource: 'CHALLENGE',
      itemName: rewardName,
      quantity: 1,
      paymentId: null,
      remarks,
      numberPrefix: resolveRewardOrderPrefix({
        name: rewardName,
        orderPrefix: rewardRow?.orderPrefix,
      }),
    });

    const orderNumber = String(created.orderNumber || '');
    await mysql.query(
      `
      UPDATE orders
      SET
        order_number = ?,
        payment_status = 'SUCCESS',
        order_status = 'PROCESSING'
      WHERE id = ?
      `,
      [orderNumber, created.id],
    );

    await challengeRepository.saveRewardDelivery(Number(claim.id), {
      fullName,
      mobile: `+${mobileCountryCode}${mobile}`,
      address,
      city,
      state,
      pinCode,
      orderId: Number(created.id),
      orderNumber,
    });

    const challenge = await challengeRepository.getById(challengeId);
    await emailOtpService.notifyAdmin(
      'Challenge reward delivery details',
      [
        'A devotee submitted reward delivery details.',
        `Challenge: ${challenge?.title || challengeId}`,
        `Reward: ${String(claim.rewardName || '')}`,
        `Order: ${orderNumber}`,
        `Name: ${fullName}`,
        `Mobile: ${mobile}`,
        `Address: ${address}`,
        `City: ${city}`,
        `State: ${state}`,
        `PIN: ${pinCode}`,
        `User ID: ${userId}`,
      ].join('\n'),
    );

    return {
      challengeId,
      rewardName: String(claim.rewardName || ''),
      orderId: Number(created.id),
      orderNumber,
      alreadySubmitted: false,
    };
  }

}

export default new ChallengeService();
