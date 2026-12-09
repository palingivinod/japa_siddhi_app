/** Parse admin japa unlock target. 0 / empty = unlocked for everyone. */
export const parseJapaUnlockCount = (raw: unknown): number => {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) {
    return 0;
  }
  return n;
};

export type JapaUnlockCheck = {
  required: number;
  current: number;
  locked: boolean;
  remaining: number;
};

export const checkJapaUnlock = (
  requiredRaw: unknown,
  currentRaw: unknown,
): JapaUnlockCheck => {
  const required = parseJapaUnlockCount(requiredRaw);
  const current = Math.max(0, Math.floor(Number(currentRaw) || 0));
  if (required <= 0) {
    return {required: 0, current, locked: false, remaining: 0};
  }
  const locked = current < required;
  return {
    required,
    current,
    locked,
    remaining: locked ? Math.max(0, required - current) : 0,
  };
};

/** Fetch devotee's completed japa total (best-effort across endpoints). */
export const fetchUserTotalJapas = async (
  apiGet: (path: string) => Promise<any>,
): Promise<number> => {
  const [milestones, relative, marakata] = await Promise.all([
    apiGet('/japa/milestones').catch(() => null),
    apiGet('/japa/relative-rewards').catch(() => null),
    apiGet('/japa/relative-rewards/marakata-shivling').catch(() => null),
  ]);
  const milestoneData = milestones?.data?.data || {};
  const relativeData = relative?.data?.data || {};
  const marakataData = marakata?.data?.data || {};
  return Number(
    relativeData.total ||
      marakataData.total ||
      milestoneData.total ||
      milestoneData.milestoneTotal ||
      0,
  );
};
