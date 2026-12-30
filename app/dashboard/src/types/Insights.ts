import { UserSleepInterval } from "./Session";

export type InsightsMeta = {
  username: string;
  start_date: string;
  end_date: string;
  tz_offset_minutes: number;
  min_sleep_minutes: number;
  days: number;
  days_with_data: number;
  total_sessions: number;
  total_traffic: number;
  data_quality: "high" | "medium" | "low";
  generated_at: string;
};

export type InsightsDailyItem = {
  date: string;
  active_seconds: number;
  sleep_seconds: number;
  sleep_started_at: string | null;
  sleep_ended_at: string | null;
  wake_up_at: string | null;
  first_online_at: string | null;
  last_offline_at: string | null;
  session_count: number;
  traffic: number;
  unique_ips: string[];
  sleep_intervals: UserSleepInterval[];
  hourly_active_minutes: number[];
};

export type InsightsHourlyProfile = {
  hourly: number[];
  weekday_heatmap: number[][];
  session_counts_by_hour: number[];
  traffic_by_hour: number[];
};

export type InsightsSleepSummary = {
  nights: number;
  median_wake_minute: number | null;
  wake_p10_minute: number | null;
  wake_p90_minute: number | null;
  median_sleep_start_minute: number | null;
  median_sleep_seconds: number | null;
  regularity_score: number | null;
  weekend_wake_shift_minutes: number | null;
};

export type InsightsServiceHostItem = {
  host: string;
  traffic: number;
  hits: number;
  sessions: number;
};

export type InsightsServiceItem = {
  name: string;
  group: string;
  kind: "app" | "website" | "infra" | string;
  is_infrastructure: boolean;
  sessions: number;
  hits: number;
  traffic: number;
  duration_seconds: number;
  days: number;
  traffic_share: number;
  peak_hour: number | null;
  top_hosts: InsightsServiceHostItem[];
};

export type InsightsDestinationItem = {
  host: string;
  category: string;
  sessions: number;
  traffic: number;
  duration_seconds: number;
  days: number;
};

export type InsightsIpItem = {
  ip_address: string;
  sessions: number;
  traffic: number;
  first_seen: string;
  last_seen: string;
};

export type InsightsUserAgentItem = {
  user_agent: string;
  sessions: number;
  days: number;
  last_seen: string;
};

export type InsightsNodeItem = {
  node_id: number | null;
  sessions: number;
  traffic: number;
};

export type InsightsForecastSlot = {
  start: string;
  hour: number;
  weekday: number;
  probability: number;
  low: number;
  high: number;
};

export type InsightsTimePrediction = {
  median: string;
  p10: string | null;
  p90: string | null;
  confidence: string;
};

export type InsightsTrafficForecast = {
  daily_avg: number;
  next_7_days_total: number;
  p25_daily: number;
  p75_daily: number;
  confidence: string;
};

export type InsightsAnomaly = {
  date: string;
  kind: string;
  severity: string;
  value: number;
  baseline: number;
};

export type InsightsForecast = {
  method: string;
  confidence: string;
  data_sufficient: boolean;
  online_probability: InsightsForecastSlot[];
  next_wake: InsightsTimePrediction | null;
  next_sleep: InsightsTimePrediction | null;
  traffic: InsightsTrafficForecast | null;
  anomalies: InsightsAnomaly[];
  risk_flags: string[];
};

export type UserInsightsResponse = {
  meta: InsightsMeta;
  daily: InsightsDailyItem[];
  hourly_profile: InsightsHourlyProfile;
  sleep_summary: InsightsSleepSummary;
  top_services?: InsightsServiceItem[];
  top_destinations: InsightsDestinationItem[];
  top_ips: InsightsIpItem[];
  user_agents: InsightsUserAgentItem[];
  nodes: InsightsNodeItem[];
  forecast: InsightsForecast;
};
