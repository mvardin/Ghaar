export type UserSession = {
  id: number;
  user_id: number;
  username: string;
  node_id: number | null;
  ip_address: string | null;
  inbound_tag: string | null;
  outbound_tag: string | null;
  protocol: string | null;
  network: string | null;
  destination: string | null;
  client_user_agent: string | null;
  used_traffic: number;
  is_online: boolean;
  connected_at: string;
  last_seen_at: string;
  disconnected_at: string | null;
  duration_seconds: number | null;
};

export type UserSessionsResponse = {
  username?: string | null;
  sessions: UserSession[];
  total: number;
};

export type UserSleepInterval = {
  sleep_started_at: string;
  sleep_ended_at: string;
  duration_seconds: number;
};

export type UserDailyActivityItem = {
  user_id: number;
  username: string;
  date: string;
  first_online_at: string;
  last_offline_at: string;
  total_duration_seconds: number;
  session_count: number;
  total_traffic: number;
  unique_ips: string[];
  sleep_started_at: string | null;
  sleep_ended_at: string | null;
  wake_up_at: string | null;
  sleep_duration_seconds: number;
  sleep_intervals: UserSleepInterval[];
};

export type UserDailyActivityResponse = {
  username?: string | null;
  tz_offset_minutes: number;
  min_sleep_minutes: number;
  activities: UserDailyActivityItem[];
  total: number;
};
