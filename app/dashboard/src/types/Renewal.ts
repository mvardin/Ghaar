import { User } from "./User";

export type RenewalPlan = {
  id: number;
  name: string;
  data_limit_gb: number;
  monthly_price: number;
  created_at: string;
  updated_at: string;
};

export type RenewalPlanCreate = {
  name: string;
  data_limit_gb: number;
  monthly_price: number;
};

export type RenewalPlanUpdate = Partial<RenewalPlanCreate>;

export type RenewalLog = {
  id: number;
  user_id: number | null;
  username: string;
  admin_id: number | null;
  admin_username: string | null;
  plan_id: number | null;
  plan_name: string | null;
  data_limit: number | null;
  months: number;
  amount: number;
  old_expire: number | null;
  new_expire: number | null;
  used_traffic_reset: number;
  note: string | null;
  created_at: string;
};

export type RenewalLogsResponse = {
  logs: RenewalLog[];
  total: number;
  total_amount: number;
};

export type RenewUserPayload = {
  months: number;
  plan_id?: number | null;
  amount?: number | null;
  note?: string | null;
};

export type RenewUserResponse = {
  user: User;
  log: RenewalLog;
};

export const BYTES_PER_GB = 1073741824;
export const DAYS_PER_RENEWAL_MONTH = 30;

export const formatToman = (amount: number | null | undefined): string => {
  const safe = Number.isFinite(amount) ? Math.round(Number(amount)) : 0;
  return safe.toLocaleString("en-US");
};

export const findMatchingPlan = (
  plans: RenewalPlan[],
  dataLimitBytes: number | null | undefined
): RenewalPlan | undefined => {
  if (!dataLimitBytes || dataLimitBytes <= 0) {
    return plans.find((p) => Math.abs(p.data_limit_gb) < 0.001);
  }
  const gb = dataLimitBytes / BYTES_PER_GB;
  let best: RenewalPlan | undefined;
  let bestDiff = 0.05;
  for (const plan of plans) {
    if (plan.data_limit_gb <= 0) continue;
    const diff = Math.abs(plan.data_limit_gb - gb);
    if (diff <= bestDiff) {
      bestDiff = diff;
      best = plan;
    }
  }
  return best;
};
