export type SessionDestinationItem = {
  host: string;
  service: string | null;
  count: number;
};

export type UserSession = {
  id: number;
  user_id: number;
  username: string;
  node_id: number | null;
  node_name?: string | null;
  ip_address: string | null;
  is_local_ip?: boolean;
  inbound_tag: string | null;
  outbound_tag: string | null;
  protocol: string | null;
  network: string | null;
  destination: string | null;
  service?: string | null;
  destinations?: SessionDestinationItem[];
  connection_count?: number;
  client_user_agent: string | null;
  used_traffic: number;
  is_online: boolean;
  connected_at: string;
  last_seen_at: string;
  disconnected_at: string | null;
  duration_seconds: number | null;
};

export type UserSessionsSummary = {
  online_count: number;
  total_sessions: number;
  total_traffic: number;
  total_duration_seconds: number;
  has_real_ip: boolean;
};

export type UserSessionsResponse = {
  username?: string | null;
  sessions: UserSession[];
  total: number;
  summary?: UserSessionsSummary | null;
};

export type DeleteSessionsResponse = {
  deleted: number;
};

export type UserSleepInterval = {
  sleep_started_at: string;
  sleep_ended_at: string;
  duration_seconds: number;
  is_ongoing?: boolean;
};

export type UserActiveInterval = {
  started_at: string;
  ended_at: string;
  duration_seconds: number;
  is_ongoing?: boolean;
};

export type UserDailyIpStat = {
  ip_address: string;
  sessions: number;
  traffic: number;
};

export type UserDailyDestinationStat = {
  host: string;
  sessions: number;
  traffic: number;
};

export type UserCurrentActivityStatus = {
  status: "online" | "sleeping" | "offline" | string;
  since: string | null;
  duration_seconds: number;
};

export type UserDailyActivityItem = {
  user_id: number;
  username: string;
  date: string;
  first_online_at: string | null;
  last_offline_at: string | null;
  total_duration_seconds: number;
  session_count: number;
  active_interval_count?: number;
  total_traffic: number;
  unique_ips: string[];
  sleep_started_at: string | null;
  sleep_ended_at: string | null;
  wake_up_at: string | null;
  sleep_duration_seconds: number;
  sleep_intervals: UserSleepInterval[];
  active_intervals?: UserActiveInterval[];
  ip_breakdown?: UserDailyIpStat[];
  top_destinations?: UserDailyDestinationStat[];
  is_online_now?: boolean;
  is_sleeping_now?: boolean;
};

export type UserDailyActivityResponse = {
  username?: string | null;
  tz_offset_minutes: number;
  min_sleep_minutes: number;
  current_status?: UserCurrentActivityStatus | null;
  activities: UserDailyActivityItem[];
  total: number;
};
