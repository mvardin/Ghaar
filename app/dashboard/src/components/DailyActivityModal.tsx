import {
  Badge,
  Box,
  Button,
  ButtonGroup,
  Center,
  chakra,
  Divider,
  Flex,
  HStack,
  IconButton,
  Input,
  InputGroup,
  InputLeftElement,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
  ModalOverlay,
  Progress,
  Select,
  SimpleGrid,
  Spinner,
  Table,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tooltip,
  Tr,
  useColorMode,
  VStack,
} from "@chakra-ui/react";
import {
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  ChartBarIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  MagnifyingGlassIcon,
  SparklesIcon,
} from "@heroicons/react/24/outline";
import { useDashboard } from "contexts/DashboardContext";
import { FC, Fragment, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "react-query";
import { fetch } from "service/http";
import {
  UserDailyActivityItem,
  UserDailyActivityResponse,
} from "types/Session";
import {
  formatDuration,
  formatLocalDateTime,
  formatTehranDate,
  formatTehranShortDateTime,
  formatTehranTime,
  getTehranIsoDate,
  TEHRAN_TZ_OFFSET_MINUTES,
} from "utils/dateFormatter";
import { formatBytes } from "utils/formatByte";
import { Icon } from "./Icon";

const ActivityIcon = chakra(ChartBarIcon, { baseStyle: { w: 5, h: 5 } });
const DownloadIcon = chakra(ArrowDownTrayIcon, { baseStyle: { w: 4, h: 4 } });
const SessionsIcon = chakra(ClockIcon, { baseStyle: { w: 4, h: 4 } });
const BehaviorIcon = chakra(SparklesIcon, { baseStyle: { w: 4, h: 4 } });
const SearchIcon = chakra(MagnifyingGlassIcon, { baseStyle: { w: 4, h: 4 } });
const BackIcon = chakra(ArrowLeftIcon, { baseStyle: { w: 3.5, h: 3.5 } });
const ChevronDown = chakra(ChevronDownIcon, { baseStyle: { w: 4, h: 4 } });
const ChevronRight = chakra(ChevronRightIcon, { baseStyle: { w: 4, h: 4 } });

type DatePreset = "today" | "7d" | "30d" | "90d" | "all" | "custom";
type SortField = "date" | "sleep" | "active" | "sessions" | "traffic";
type SortDir = "asc" | "desc";

const DATE_PRESETS: DatePreset[] = ["today", "7d", "30d", "90d", "all", "custom"];
const SLEEP_THRESHOLD_OPTIONS = [120, 180, 240, 300, 360];
const DAY_MS = 86400000;

const parseTehranMs = (value: string): number | null => {
  const raw = value.trim();
  if (!raw) return null;
  const iso = raw.includes("T") ? raw : raw.replace(" ", "T");
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso);
  const d = new Date(hasTz ? iso : `${iso}+03:30`);
  return isNaN(d.getTime()) ? null : d.getTime();
};

const resolveDateRange = (
  preset: DatePreset,
  customStart: string,
  customEnd: string
): { start?: string; end?: string } => {
  const today = getTehranIsoDate(0);
  switch (preset) {
    case "today":
      return { start: today, end: today };
    case "7d":
      return { start: getTehranIsoDate(-6), end: today };
    case "30d":
      return { start: getTehranIsoDate(-29), end: today };
    case "90d":
      return { start: getTehranIsoDate(-89), end: today };
    case "all":
      return {};
    case "custom":
      return {
        start: customStart || undefined,
        end: customEnd || undefined,
      };
  }
};

type KpiCardProps = {
  label: string;
  value: string;
  hint?: string;
};

const KpiCard: FC<KpiCardProps> = ({ label, value, hint }) => {
  const { colorMode } = useColorMode();
  return (
    <Box
      p={3}
      borderWidth="1px"
      borderRadius="lg"
      borderColor={colorMode === "dark" ? "zinc.800" : "zinc.200"}
      bg={colorMode === "dark" ? "zinc.900" : "zinc.50"}
    >
      <Text fontSize="xs" color="gray.500" noOfLines={1}>
        {label}
      </Text>
      <Text fontSize="lg" fontWeight="semibold" mt={0.5} noOfLines={1}>
        {value}
      </Text>
      {hint && (
        <Text fontSize="xs" color="gray.500" noOfLines={1}>
          {hint}
        </Text>
      )}
    </Box>
  );
};

type TimelineBarProps = {
  activity: UserDailyActivityItem;
  t: (key: string, opts?: Record<string, unknown>) => string;
};

const DayTimelineBar: FC<TimelineBarProps> = ({ activity, t }) => {
  const { colorMode } = useColorMode();
  const dayStartMs = parseTehranMs(`${activity.date}T00:00:00`);
  if (dayStartMs === null) return <Text>-</Text>;
  const dayEndMs = dayStartMs + DAY_MS;

  const projectSegment = (startStr: string, endStr: string) => {
    const startMs = parseTehranMs(startStr);
    const endMs = parseTehranMs(endStr);
    if (startMs === null || endMs === null) return null;
    const clampedStart = Math.max(dayStartMs, startMs);
    const clampedEnd = Math.min(dayEndMs, endMs);
    if (clampedEnd <= clampedStart) return null;
    const leftPct = ((clampedStart - dayStartMs) / DAY_MS) * 100;
    const rawWidthPct = ((clampedEnd - clampedStart) / DAY_MS) * 100;
    const widthPct = Math.min(100 - leftPct, Math.max(1.2, rawWidthPct));
    return { leftPct, widthPct };
  };

  const trackBg = colorMode === "dark" ? "zinc.800" : "zinc.100";
  const tickColor = colorMode === "dark" ? "whiteAlpha.200" : "blackAlpha.200";
  const sleepBg = colorMode === "dark" ? "purple.500" : "purple.400";
  const activeBg = colorMode === "dark" ? "green.400" : "green.500";

  const activeIntervals = activity.active_intervals ?? [];
  const sleepIntervals = activity.sleep_intervals ?? [];

  return (
    <Box dir="ltr" minW="168px" maxW="230px">
      <Box
        position="relative"
        h="16px"
        bg={trackBg}
        borderRadius="sm"
        overflow="hidden"
        borderWidth="1px"
        borderColor={colorMode === "dark" ? "zinc.700" : "zinc.200"}
      >
        {/* 06 / 12 / 18 hour markers */}
        {[25, 50, 75].map((pct) => (
          <Box
            key={pct}
            position="absolute"
            left={`${pct}%`}
            top={0}
            bottom={0}
            w="1px"
            bg={tickColor}
            pointerEvents="none"
          />
        ))}

        {/* Sleep segments */}
        {sleepIntervals.map((interval, idx) => {
          const seg = projectSegment(
            interval.sleep_started_at,
            interval.sleep_ended_at
          );
          if (!seg) return null;
          const label = `${t("dailyActivity.legend.sleep")}: ${formatTehranShortDateTime(
            interval.sleep_started_at
          )} → ${
            interval.is_ongoing
              ? t("dailyActivity.ongoing")
              : formatTehranShortDateTime(interval.sleep_ended_at)
          } (${formatDuration(interval.duration_seconds)})`;
          return (
            <Tooltip key={`s-${idx}`} label={label} hasArrow placement="top">
              <Box
                position="absolute"
                left={`${seg.leftPct}%`}
                width={`${seg.widthPct}%`}
                top="2px"
                bottom="2px"
                bg={sleepBg}
                opacity={interval.is_ongoing ? 0.55 : 0.72}
                borderRadius="2px"
                border={interval.is_ongoing ? "1px dashed" : undefined}
                borderColor={interval.is_ongoing ? "purple.200" : undefined}
                onClick={(e) => e.stopPropagation()}
              />
            </Tooltip>
          );
        })}

        {/* Active segments */}
        {activeIntervals.map((interval, idx) => {
          const seg = projectSegment(interval.started_at, interval.ended_at);
          if (!seg) return null;
          const label = `${t("dailyActivity.legend.active")}: ${formatTehranTime(
            interval.started_at
          )} → ${
            interval.is_ongoing
              ? t("dailyActivity.live")
              : formatTehranTime(interval.ended_at)
          } (${formatDuration(interval.duration_seconds)})`;
          return (
            <Tooltip key={`a-${idx}`} label={label} hasArrow placement="top">
              <Box
                position="absolute"
                left={`${seg.leftPct}%`}
                width={`${seg.widthPct}%`}
                top="2px"
                bottom="2px"
                bg={activeBg}
                borderRadius="2px"
                boxShadow={
                  interval.is_ongoing
                    ? "0 0 0 1px rgba(16, 185, 129, 0.9)"
                    : undefined
                }
                onClick={(e) => e.stopPropagation()}
              />
            </Tooltip>
          );
        })}
      </Box>
      <Flex
        justify="space-between"
        fontSize="9px"
        color="gray.500"
        mt="2px"
        lineHeight="1"
        userSelect="none"
      >
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>24</span>
      </Flex>
    </Box>
  );
};

const csvEscape = (value: string | number | null | undefined): string => {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const DailyActivityModal: FC = () => {
  const {
    isShowingDailyActivity,
    dailyActivityUsername,
    onShowingDailyActivity,
    onShowingSessions,
    onShowingBehavior,
  } = useDashboard();
  const { t } = useTranslation();
  const { colorMode } = useColorMode();

  const [preset, setPreset] = useState<DatePreset>("30d");
  const [customStart, setCustomStart] = useState<string>(() =>
    getTehranIsoDate(-29)
  );
  const [customEnd, setCustomEnd] = useState<string>(() => getTehranIsoDate(0));
  const [minSleepMinutes, setMinSleepMinutes] = useState<number>(180);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [focusedUser, setFocusedUser] = useState<string | null>(null);
  const [sortField, setSortField] = useState<SortField>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (isShowingDailyActivity) {
      setFocusedUser(null);
      setSearchQuery("");
      setExpandedKeys({});
    }
  }, [isShowingDailyActivity, dailyActivityUsername]);

  const effectiveUsername = dailyActivityUsername || focusedUser;
  const range = useMemo(
    () => resolveDateRange(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  const rangeInvalid =
    preset === "custom" &&
    !!range.start &&
    !!range.end &&
    range.start > range.end;

  const endpoint = effectiveUsername
    ? `/user/${encodeURIComponent(effectiveUsername)}/daily-activity`
    : "/users/daily-activity";

  const requestQuery = useMemo(() => {
    const q: Record<string, string | number> = {
      tz_offset_minutes: TEHRAN_TZ_OFFSET_MINUTES,
      min_sleep_minutes: minSleepMinutes,
    };
    if (range.start) q.start = range.start;
    if (range.end) q.end = range.end;
    return q;
  }, [range.start, range.end, minSleepMinutes]);

  const { data, isLoading, isError, isFetching, refetch } =
    useQuery<UserDailyActivityResponse>(
      [
        "user-daily-activity",
        effectiveUsername ?? "all",
        range.start ?? "all",
        range.end ?? "all",
        minSleepMinutes,
        TEHRAN_TZ_OFFSET_MINUTES,
      ],
      () => fetch(endpoint, { query: requestQuery }),
      {
        enabled: isShowingDailyActivity && !rangeInvalid,
        refetchInterval: isShowingDailyActivity ? 15000 : false,
      }
    );

  const onClose = () => {
    setFocusedUser(null);
    setExpandedKeys({});
    onShowingDailyActivity(false, null);
  };

  const rawActivities = data?.activities ?? [];

  const filteredActivities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? rawActivities.filter(
          (item) =>
            item.username.toLowerCase().includes(q) ||
            item.unique_ips.some((ip) => ip.toLowerCase().includes(q)) ||
            formatTehranDate(item.date).includes(q)
        )
      : rawActivities;

    const dir = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortField) {
        case "active":
          return (a.total_duration_seconds - b.total_duration_seconds) * dir;
        case "sleep":
          return (a.sleep_duration_seconds - b.sleep_duration_seconds) * dir;
        case "sessions":
          return (a.session_count - b.session_count) * dir;
        case "traffic":
          return ((a.total_traffic || 0) - (b.total_traffic || 0)) * dir;
        case "date":
        default: {
          const cmp = a.date.localeCompare(b.date);
          return cmp !== 0 ? cmp * dir : a.username.localeCompare(b.username);
        }
      }
    });
  }, [rawActivities, searchQuery, sortField, sortDir]);

  const kpis = useMemo(() => {
    let totalActive = 0;
    let activeDays = 0;
    let totalCompletedSleep = 0;
    let completedNights = 0;
    let totalTraffic = 0;
    let totalSessions = 0;
    let totalBlocks = 0;
    const ipSet = new Set<string>();

    for (const item of filteredActivities) {
      totalActive += item.total_duration_seconds || 0;
      if ((item.total_duration_seconds || 0) > 0 || item.session_count > 0) {
        activeDays += 1;
      }
      const completedSleeps = (item.sleep_intervals ?? []).filter(
        (s) => !s.is_ongoing
      );
      if (completedSleeps.length > 0) {
        completedNights += 1;
        totalCompletedSleep += completedSleeps.reduce(
          (acc, s) => acc + (s.duration_seconds || 0),
          0
        );
      }
      totalTraffic += item.total_traffic || 0;
      totalSessions += item.session_count || 0;
      totalBlocks +=
        item.active_interval_count ?? item.active_intervals?.length ?? 0;
      for (const ip of item.unique_ips) {
        ipSet.add(ip);
      }
    }

    return {
      activeDays,
      totalActive,
      avgActive: activeDays > 0 ? Math.round(totalActive / activeDays) : 0,
      avgSleep:
        completedNights > 0
          ? Math.round(totalCompletedSleep / completedNights)
          : 0,
      completedNights,
      totalTraffic,
      totalSessions,
      totalBlocks,
      uniqueIps: ipSet.size,
    };
  }, [filteredActivities]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortField(field);
      setSortDir("desc");
    }
  };

  const sortIndicator = (field: SortField) => {
    if (sortField !== field) return "";
    return sortDir === "desc" ? " ↓" : " ↑";
  };

  const toggleRow = (rowKey: string) => {
    setExpandedKeys((prev) => ({ ...prev, [rowKey]: !prev[rowKey] }));
  };

  const handleOpenSessions = (username: string) => {
    onClose();
    onShowingSessions(true, username);
  };

  const handleOpenBehavior = (username: string) => {
    onClose();
    onShowingBehavior(true, username);
  };

  const handleExportCsv = () => {
    const headers = [
      "Date (Jalali)",
      "Date (Gregorian)",
      "Username",
      "Status",
      "Wake Up",
      "First Online",
      "Last Activity",
      "Sleep Duration (s)",
      "Sleep Duration",
      "Active Duration (s)",
      "Active Duration",
      "Active Blocks",
      "Sessions",
      "Traffic (bytes)",
      "Traffic",
      "IPs",
    ];
    const rows = filteredActivities.map((item) => {
      const status = item.is_online_now
        ? "online"
        : item.is_sleeping_now
        ? "sleeping"
        : "offline";
      return [
        formatTehranDate(item.date),
        item.date,
        item.username,
        status,
        item.wake_up_at ? formatLocalDateTime(item.wake_up_at) : "",
        item.first_online_at ? formatLocalDateTime(item.first_online_at) : "",
        item.is_online_now
          ? "online"
          : item.last_offline_at
          ? formatLocalDateTime(item.last_offline_at)
          : "",
        item.sleep_duration_seconds,
        formatDuration(item.sleep_duration_seconds),
        item.total_duration_seconds,
        formatDuration(item.total_duration_seconds),
        item.active_interval_count ?? item.active_intervals?.length ?? 0,
        item.session_count,
        item.total_traffic || 0,
        String(formatBytes(item.total_traffic || 0)),
        item.unique_ips.join(" "),
      ]
        .map(csvEscape)
        .join(",");
    });

    const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `daily-activity-${effectiveUsername || "all"}-${getTehranIsoDate(
      0
    )}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const currentStatus = effectiveUsername ? data?.current_status : null;
  const subtleBg = colorMode === "dark" ? "zinc.900" : "zinc.50";
  const borderCol = colorMode === "dark" ? "zinc.800" : "zinc.200";
  const rowHoverBg = colorMode === "dark" ? "whiteAlpha.50" : "blackAlpha.50";
  const colSpan = effectiveUsername ? 10 : 11;

  const renderLiveStatusBadge = () => {
    if (!currentStatus) return null;
    const sinceText = currentStatus.since
      ? formatLocalDateTime(currentStatus.since)
      : "";
    const durationText = formatDuration(currentStatus.duration_seconds);
    if (currentStatus.status === "online") {
      return (
        <Tooltip label={sinceText ? `${t("dailyActivity.onlineNow")}: ${sinceText}` : ""}>
          <Badge colorScheme="green" variant="subtle" rounded="full" px={2.5} py={0.5}>
            ● {t("dailyActivity.onlineSince", { duration: durationText })}
          </Badge>
        </Tooltip>
      );
    }
    if (currentStatus.status === "sleeping") {
      return (
        <Tooltip label={sinceText ? `${t("dailyActivity.sleepingNow")}: ${sinceText}` : ""}>
          <Badge colorScheme="purple" variant="subtle" rounded="full" px={2.5} py={0.5}>
            ☾ {t("dailyActivity.sleepingSince", { duration: durationText })}
          </Badge>
        </Tooltip>
      );
    }
    return (
      <Tooltip label={sinceText ? `${t("dailyActivity.lastActivity")}: ${sinceText}` : ""}>
        <Badge colorScheme="gray" variant="subtle" rounded="full" px={2.5} py={0.5}>
          {t("dailyActivity.offlineSince", { duration: durationText })}
        </Badge>
      </Tooltip>
    );
  };

  return (
    <Modal
      isOpen={isShowingDailyActivity}
      onClose={onClose}
      size="6xl"
      scrollBehavior="inside"
    >
      <ModalOverlay bg="blackAlpha.300" backdropFilter="blur(10px)" />
      <ModalContent mx="3" w="full" maxW="1220px">
        <ModalHeader pt={5} pb={3}>
          <Flex
            gap={3}
            justify="space-between"
            align="center"
            wrap="wrap"
            pr={8}
          >
            <HStack spacing={2.5} flexWrap="wrap">
              <Icon color="primary">
                <ActivityIcon color="white" />
              </Icon>
              <Text fontWeight="semibold" fontSize="lg">
                {effectiveUsername
                  ? `${t("dailyActivity.title")}: ${effectiveUsername}`
                  : t("dailyActivity.allTitle")}
              </Text>
              {!dailyActivityUsername && focusedUser && (
                <Button
                  size="xs"
                  variant="ghost"
                  leftIcon={<BackIcon />}
                  onClick={() => {
                    setFocusedUser(null);
                    setExpandedKeys({});
                  }}
                >
                  {t("dailyActivity.backToAll")}
                </Button>
              )}
              {renderLiveStatusBadge()}
            </HStack>

            <HStack spacing={2} flexWrap="wrap">
              {effectiveUsername && (
                <>
                  <Button
                    size="xs"
                    variant="outline"
                    leftIcon={<SessionsIcon />}
                    onClick={() => handleOpenSessions(effectiveUsername)}
                  >
                    {t("dailyActivity.viewSessions")}
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    leftIcon={<BehaviorIcon />}
                    onClick={() => handleOpenBehavior(effectiveUsername)}
                  >
                    {t("dailyActivity.viewBehavior")}
                  </Button>
                </>
              )}
              <Button
                size="xs"
                variant="outline"
                leftIcon={<DownloadIcon />}
                isDisabled={filteredActivities.length === 0}
                onClick={handleExportCsv}
              >
                {t("dailyActivity.exportCsv")}
              </Button>
              <Button
                size="xs"
                variant="outline"
                isLoading={isFetching}
                onClick={() => refetch()}
              >
                {t("dailyActivity.refresh")}
              </Button>
            </HStack>
          </Flex>

          {/* Controls Toolbar */}
          <Flex
            mt={3}
            gap={2}
            justify="space-between"
            align="center"
            wrap="wrap"
          >
            <HStack spacing={2} flexWrap="wrap">
              <ButtonGroup size="xs" isAttached variant="outline">
                {DATE_PRESETS.map((p) => (
                  <Button
                    key={p}
                    variant={preset === p ? "solid" : "outline"}
                    colorScheme={preset === p ? "primary" : "gray"}
                    onClick={() => setPreset(p)}
                  >
                    {t(`dailyActivity.preset.${p}`)}
                  </Button>
                ))}
              </ButtonGroup>

              {preset === "custom" && (
                <HStack spacing={1.5}>
                  <Input
                    size="xs"
                    type="date"
                    w="130px"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                  />
                  <Text fontSize="xs" color="gray.500">
                    →
                  </Text>
                  <Input
                    size="xs"
                    type="date"
                    w="130px"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                  />
                </HStack>
              )}
            </HStack>

            <HStack spacing={2} flexWrap="wrap">
              {!effectiveUsername && (
                <InputGroup size="xs" w="200px">
                  <InputLeftElement pointerEvents="none" color="gray.400">
                    <SearchIcon />
                  </InputLeftElement>
                  <Input
                    placeholder={t("dailyActivity.searchPlaceholder")}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </InputGroup>
              )}

              <HStack spacing={1.5}>
                <Text fontSize="xs" color="gray.500" whiteSpace="nowrap">
                  {t("dailyActivity.sleepThreshold")}
                </Text>
                <Select
                  size="xs"
                  w="84px"
                  value={minSleepMinutes}
                  onChange={(e) => setMinSleepMinutes(Number(e.target.value))}
                >
                  {SLEEP_THRESHOLD_OPTIONS.map((mins) => (
                    <option key={mins} value={mins}>
                      {t("dailyActivity.hoursShort", { hours: mins / 60 })}
                    </option>
                  ))}
                </Select>
              </HStack>

              <Badge
                variant="subtle"
                colorScheme="gray"
                fontSize="10px"
                px={2}
                py={0.5}
                rounded="md"
              >
                {t("dailyActivity.tehranTz")}
              </Badge>
            </HStack>
          </Flex>
        </ModalHeader>
        <ModalCloseButton mt={3} />

        <ModalBody pb={6} pt={2}>
          {isLoading ? (
            <Center py={12}>
              <Spinner />
            </Center>
          ) : isError ? (
            <Text color="red.400" textAlign="center" py={8}>
              {t("dailyActivity.loadError")}
            </Text>
          ) : filteredActivities.length === 0 ? (
            <Text color="gray.500" textAlign="center" py={8}>
              {t("dailyActivity.noActivity")}
            </Text>
          ) : (
            <VStack align="stretch" spacing={4}>
              {/* Summary KPI Cards */}
              <SimpleGrid columns={{ base: 2, md: 5 }} spacing={2.5}>
                <KpiCard
                  label={t("dailyActivity.kpi.activeDays")}
                  value={String(kpis.activeDays)}
                  hint={t("dailyActivity.total", {
                    count: filteredActivities.length,
                  })}
                />
                <KpiCard
                  label={t("dailyActivity.kpi.totalActive")}
                  value={formatDuration(kpis.totalActive)}
                  hint={t("dailyActivity.kpi.avgActive", {
                    value: formatDuration(kpis.avgActive),
                  })}
                />
                <KpiCard
                  label={t("dailyActivity.kpi.avgSleep")}
                  value={
                    kpis.completedNights > 0
                      ? formatDuration(kpis.avgSleep)
                      : "-"
                  }
                  hint={t("dailyActivity.kpi.nightsCount", {
                    count: kpis.completedNights,
                  })}
                />
                <KpiCard
                  label={t("dailyActivity.kpi.totalTraffic")}
                  value={String(formatBytes(kpis.totalTraffic))}
                  hint={t("dailyActivity.kpi.sessionsCount", {
                    count: kpis.totalSessions,
                  })}
                />
                <KpiCard
                  label={t("dailyActivity.kpi.uniqueIps")}
                  value={String(kpis.uniqueIps)}
                  hint={t("dailyActivity.kpi.blocksCount", {
                    count: kpis.totalBlocks,
                  })}
                />
              </SimpleGrid>

              {/* Legend & Sleep Detection Note */}
              <Flex
                justify="space-between"
                align="center"
                wrap="wrap"
                gap={2}
                fontSize="xs"
                color="gray.500"
              >
                <HStack spacing={4}>
                  <HStack spacing={1.5}>
                    <Box
                      w="10px"
                      h="10px"
                      borderRadius="2px"
                      bg={colorMode === "dark" ? "green.400" : "green.500"}
                    />
                    <Text>{t("dailyActivity.legend.active")}</Text>
                  </HStack>
                  <HStack spacing={1.5}>
                    <Box
                      w="10px"
                      h="10px"
                      borderRadius="2px"
                      bg={colorMode === "dark" ? "purple.500" : "purple.400"}
                      opacity={0.75}
                    />
                    <Text>{t("dailyActivity.legend.sleep")}</Text>
                  </HStack>
                </HStack>
                <Text>
                  {t("dailyActivity.note", {
                    hours: (data?.min_sleep_minutes ?? minSleepMinutes) / 60,
                  })}
                </Text>
              </Flex>

              {/* Daily Table */}
              <Box
                overflowX="auto"
                borderWidth="1px"
                borderColor={borderCol}
                borderRadius="lg"
              >
                <Table size="sm" variant="simple">
                  <Thead bg={subtleBg}>
                    <Tr>
                      <Th w="28px" px={2} />
                      <Th
                        cursor="pointer"
                        userSelect="none"
                        onClick={() => toggleSort("date")}
                      >
                        {t("dailyActivity.date")}
                        {sortIndicator("date")}
                      </Th>
                      {!effectiveUsername && <Th>{t("dailyActivity.user")}</Th>}
                      <Th>{t("dailyActivity.timeline")}</Th>
                      <Th>{t("dailyActivity.wakeUp")}</Th>
                      <Th>{t("dailyActivity.lastActivity")}</Th>
                      <Th
                        isNumeric
                        cursor="pointer"
                        userSelect="none"
                        onClick={() => toggleSort("sleep")}
                      >
                        {t("dailyActivity.sleepDuration")}
                        {sortIndicator("sleep")}
                      </Th>
                      <Th
                        isNumeric
                        cursor="pointer"
                        userSelect="none"
                        onClick={() => toggleSort("active")}
                      >
                        {t("dailyActivity.activeDuration")}
                        {sortIndicator("active")}
                      </Th>
                      <Th
                        isNumeric
                        cursor="pointer"
                        userSelect="none"
                        onClick={() => toggleSort("sessions")}
                      >
                        {t("dailyActivity.sessions")}
                        {sortIndicator("sessions")}
                      </Th>
                      <Th
                        isNumeric
                        cursor="pointer"
                        userSelect="none"
                        onClick={() => toggleSort("traffic")}
                      >
                        {t("dailyActivity.traffic")}
                        {sortIndicator("traffic")}
                      </Th>
                      <Th>{t("dailyActivity.ips")}</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {filteredActivities.map((activity) => {
                      const rowKey = `${activity.user_id}-${activity.date}`;
                      const isExpanded = !!expandedKeys[rowKey];
                      const activeIntervals = activity.active_intervals ?? [];
                      const ipBreakdown = activity.ip_breakdown ?? [];
                      const topDestinations = activity.top_destinations ?? [];
                      const maxDestTraffic = Math.max(
                        1,
                        ...topDestinations.map((d) => d.traffic || 0)
                      );
                      const blockCount =
                        activity.active_interval_count ?? activeIntervals.length;

                      return (
                        <Fragment key={rowKey}>
                          <Tr
                            cursor="pointer"
                            _hover={{ bg: rowHoverBg }}
                            onClick={() => toggleRow(rowKey)}
                          >
                            <Td px={2}>
                              <IconButton
                                aria-label="expand row"
                                size="xs"
                                variant="ghost"
                                icon={
                                  isExpanded ? <ChevronDown /> : <ChevronRight />
                                }
                              />
                            </Td>

                            <Td fontWeight="medium" whiteSpace="nowrap">
                              {formatTehranDate(activity.date)}
                            </Td>

                            {!effectiveUsername && (
                              <Td fontWeight="medium" whiteSpace="nowrap">
                                <Button
                                  size="xs"
                                  variant="link"
                                  colorScheme="primary"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setFocusedUser(activity.username);
                                    setExpandedKeys({});
                                  }}
                                >
                                  {activity.username}
                                </Button>
                              </Td>
                            )}

                            <Td py={2}>
                              <DayTimelineBar activity={activity} t={t} />
                            </Td>

                            {/* Wake up vs First online (clearly distinct) */}
                            <Td whiteSpace="nowrap">
                              {activity.wake_up_at ? (
                                <Tooltip
                                  label={formatLocalDateTime(activity.wake_up_at)}
                                >
                                  <Text fontWeight="medium">
                                    {formatTehranTime(activity.wake_up_at)}
                                  </Text>
                                </Tooltip>
                              ) : activity.first_online_at ? (
                                <Tooltip
                                  label={`${t(
                                    "dailyActivity.firstOnline"
                                  )}: ${formatLocalDateTime(
                                    activity.first_online_at
                                  )}`}
                                >
                                  <HStack spacing={1}>
                                    <Badge
                                      size="sm"
                                      variant="subtle"
                                      colorScheme="gray"
                                      fontSize="10px"
                                    >
                                      {t("dailyActivity.firstOnline")}
                                    </Badge>
                                    <Text fontSize="xs" color="gray.500">
                                      {formatTehranTime(activity.first_online_at)}
                                    </Text>
                                  </HStack>
                                </Tooltip>
                              ) : (
                                <Text color="gray.400">-</Text>
                              )}
                            </Td>

                            {/* Last activity / Live status */}
                            <Td whiteSpace="nowrap">
                              {activity.is_online_now ? (
                                <Badge
                                  colorScheme="green"
                                  variant="subtle"
                                  rounded="full"
                                  px={2}
                                >
                                  ● {t("dailyActivity.onlineNow")}
                                </Badge>
                              ) : activity.is_sleeping_now &&
                                !activity.last_offline_at ? (
                                <Badge
                                  colorScheme="purple"
                                  variant="subtle"
                                  rounded="full"
                                  px={2}
                                >
                                  ☾ {t("dailyActivity.sleepingNow")}
                                </Badge>
                              ) : activity.last_offline_at ? (
                                <Tooltip
                                  label={formatLocalDateTime(
                                    activity.last_offline_at
                                  )}
                                >
                                  <Text fontSize="sm">
                                    {formatTehranTime(activity.last_offline_at)}
                                  </Text>
                                </Tooltip>
                              ) : (
                                <Text color="gray.400">-</Text>
                              )}
                            </Td>

                            {/* Sleep duration */}
                            <Td isNumeric whiteSpace="nowrap">
                              {activity.sleep_duration_seconds > 0 ? (
                                <HStack spacing={1} justify="flex-end">
                                  <Text>
                                    {formatDuration(
                                      activity.sleep_duration_seconds
                                    )}
                                  </Text>
                                  {activity.is_sleeping_now && (
                                    <Badge
                                      colorScheme="purple"
                                      variant="subtle"
                                      fontSize="10px"
                                    >
                                      {t("dailyActivity.ongoing")}
                                    </Badge>
                                  )}
                                </HStack>
                              ) : (
                                <Text color="gray.400">-</Text>
                              )}
                            </Td>

                            {/* Active duration */}
                            <Td isNumeric whiteSpace="nowrap" fontWeight="medium">
                              {activity.total_duration_seconds > 0
                                ? formatDuration(activity.total_duration_seconds)
                                : "-"}
                            </Td>

                            {/* Sessions & active blocks */}
                            <Td isNumeric whiteSpace="nowrap">
                              <VStack align="flex-end" spacing={0}>
                                <Text>{activity.session_count}</Text>
                                {blockCount > 0 &&
                                  blockCount !== activity.session_count && (
                                    <Text fontSize="10px" color="gray.500">
                                      {t("dailyActivity.details.blocks", {
                                        count: blockCount,
                                      })}
                                    </Text>
                                  )}
                              </VStack>
                            </Td>

                            {/* Traffic */}
                            <Td isNumeric whiteSpace="nowrap">
                              {formatBytes(activity.total_traffic || 0)}
                            </Td>

                            {/* Unique IPs */}
                            <Td maxW="170px">
                              {activity.unique_ips.length > 0 ? (
                                <Flex wrap="wrap" gap={1}>
                                  {activity.unique_ips.slice(0, 2).map((ip) => (
                                    <Badge
                                      key={ip}
                                      variant="subtle"
                                      colorScheme="gray"
                                      fontSize="10px"
                                      fontFamily="mono"
                                    >
                                      {ip}
                                    </Badge>
                                  ))}
                                  {activity.unique_ips.length > 2 && (
                                    <Tooltip
                                      label={activity.unique_ips.join(", ")}
                                    >
                                      <Badge
                                        variant="outline"
                                        colorScheme="gray"
                                        fontSize="10px"
                                      >
                                        +{activity.unique_ips.length - 2}
                                      </Badge>
                                    </Tooltip>
                                  )}
                                </Flex>
                              ) : (
                                <Text color="gray.400">-</Text>
                              )}
                            </Td>
                          </Tr>

                          {/* Expandable Day Details */}
                          {isExpanded && (
                            <Tr bg={subtleBg}>
                              <Td colSpan={colSpan} p={4}>
                                <VStack align="stretch" spacing={4}>
                                  <SimpleGrid
                                    columns={{ base: 1, md: 2 }}
                                    spacing={4}
                                  >
                                    {/* Left: Active & Sleep Intervals */}
                                    <VStack align="stretch" spacing={3}>
                                      <Box>
                                        <Text
                                          fontSize="xs"
                                          fontWeight="semibold"
                                          color="gray.500"
                                          mb={1.5}
                                        >
                                          {t(
                                            "dailyActivity.details.activeIntervals"
                                          )}{" "}
                                          ({activeIntervals.length})
                                        </Text>
                                        {activeIntervals.length > 0 ? (
                                          <VStack align="stretch" spacing={1}>
                                            {activeIntervals.map(
                                              (interval, idx) => (
                                                <Flex
                                                  key={idx}
                                                  justify="space-between"
                                                  align="center"
                                                  fontSize="xs"
                                                  px={2.5}
                                                  py={1}
                                                  borderRadius="md"
                                                  borderWidth="1px"
                                                  borderColor={borderCol}
                                                >
                                                  <HStack spacing={2}>
                                                    <Box
                                                      w="6px"
                                                      h="6px"
                                                      borderRadius="full"
                                                      bg="green.500"
                                                    />
                                                    <Text fontFamily="mono">
                                                      {formatTehranTime(
                                                        interval.started_at
                                                      )}{" "}
                                                      →{" "}
                                                      {interval.is_ongoing
                                                        ? t("dailyActivity.live")
                                                        : formatTehranTime(
                                                            interval.ended_at
                                                          )}
                                                    </Text>
                                                    {interval.is_ongoing && (
                                                      <Badge
                                                        colorScheme="green"
                                                        fontSize="9px"
                                                      >
                                                        {t("dailyActivity.live")}
                                                      </Badge>
                                                    )}
                                                  </HStack>
                                                  <Text
                                                    fontWeight="medium"
                                                    color="gray.500"
                                                  >
                                                    {formatDuration(
                                                      interval.duration_seconds
                                                    )}
                                                  </Text>
                                                </Flex>
                                              )
                                            )}
                                          </VStack>
                                        ) : (
                                          <Text fontSize="xs" color="gray.500">
                                            {t(
                                              "dailyActivity.details.noIntervals"
                                            )}
                                          </Text>
                                        )}
                                      </Box>

                                      <Box>
                                        <Text
                                          fontSize="xs"
                                          fontWeight="semibold"
                                          color="gray.500"
                                          mb={1.5}
                                        >
                                          {t(
                                            "dailyActivity.details.sleepIntervals"
                                          )}{" "}
                                          ({activity.sleep_intervals.length})
                                        </Text>
                                        {activity.sleep_intervals.length > 0 ? (
                                          <VStack align="stretch" spacing={1}>
                                            {activity.sleep_intervals.map(
                                              (interval, idx) => (
                                                <Flex
                                                  key={idx}
                                                  justify="space-between"
                                                  align="center"
                                                  fontSize="xs"
                                                  px={2.5}
                                                  py={1}
                                                  borderRadius="md"
                                                  borderWidth="1px"
                                                  borderColor={borderCol}
                                                >
                                                  <HStack spacing={2}>
                                                    <Box
                                                      w="6px"
                                                      h="6px"
                                                      borderRadius="full"
                                                      bg="purple.400"
                                                    />
                                                    <Text fontFamily="mono">
                                                      {formatTehranShortDateTime(
                                                        interval.sleep_started_at
                                                      )}{" "}
                                                      →{" "}
                                                      {interval.is_ongoing
                                                        ? t(
                                                            "dailyActivity.ongoing"
                                                          )
                                                        : formatTehranShortDateTime(
                                                            interval.sleep_ended_at
                                                          )}
                                                    </Text>
                                                    {interval.is_ongoing && (
                                                      <Badge
                                                        colorScheme="purple"
                                                        fontSize="9px"
                                                      >
                                                        {t(
                                                          "dailyActivity.ongoing"
                                                        )}
                                                      </Badge>
                                                    )}
                                                  </HStack>
                                                  <Text
                                                    fontWeight="medium"
                                                    color="gray.500"
                                                  >
                                                    {formatDuration(
                                                      interval.duration_seconds
                                                    )}
                                                  </Text>
                                                </Flex>
                                              )
                                            )}
                                          </VStack>
                                        ) : (
                                          <Text fontSize="xs" color="gray.500">
                                            {t("dailyActivity.details.noSleep", {
                                              hours:
                                                (data?.min_sleep_minutes ??
                                                  minSleepMinutes) / 60,
                                            })}
                                          </Text>
                                        )}
                                      </Box>
                                    </VStack>

                                    {/* Right: IP Breakdown & Top Destinations */}
                                    <VStack align="stretch" spacing={3}>
                                      <Box>
                                        <Text
                                          fontSize="xs"
                                          fontWeight="semibold"
                                          color="gray.500"
                                          mb={1.5}
                                        >
                                          {t(
                                            "dailyActivity.details.ipBreakdown"
                                          )}{" "}
                                          ({ipBreakdown.length})
                                        </Text>
                                        {ipBreakdown.length > 0 ? (
                                          <VStack align="stretch" spacing={1}>
                                            {ipBreakdown.map((ip) => (
                                              <Flex
                                                key={ip.ip_address}
                                                justify="space-between"
                                                align="center"
                                                fontSize="xs"
                                                px={2.5}
                                                py={1}
                                                borderRadius="md"
                                                borderWidth="1px"
                                                borderColor={borderCol}
                                              >
                                                <Text fontFamily="mono">
                                                  {ip.ip_address}
                                                </Text>
                                                <HStack
                                                  spacing={3}
                                                  color="gray.500"
                                                >
                                                  <Text>
                                                    {t(
                                                      "dailyActivity.kpi.sessionsCount",
                                                      { count: ip.sessions }
                                                    )}
                                                  </Text>
                                                  <Text fontWeight="medium">
                                                    {formatBytes(ip.traffic || 0)}
                                                  </Text>
                                                </HStack>
                                              </Flex>
                                            ))}
                                          </VStack>
                                        ) : (
                                          <Text fontSize="xs" color="gray.500">
                                            {t("dailyActivity.details.noIps")}
                                          </Text>
                                        )}
                                      </Box>

                                      <Box>
                                        <Text
                                          fontSize="xs"
                                          fontWeight="semibold"
                                          color="gray.500"
                                          mb={1.5}
                                        >
                                          {t(
                                            "dailyActivity.details.topDestinations"
                                          )}{" "}
                                          ({topDestinations.length})
                                        </Text>
                                        {topDestinations.length > 0 ? (
                                          <VStack align="stretch" spacing={1.5}>
                                            {topDestinations
                                              .slice(0, 6)
                                              .map((dest) => (
                                                <HStack
                                                  key={dest.host}
                                                  spacing={2}
                                                  fontSize="xs"
                                                >
                                                  <Text
                                                    w="150px"
                                                    noOfLines={1}
                                                    title={dest.host}
                                                    fontFamily="mono"
                                                  >
                                                    {dest.host}
                                                  </Text>
                                                  <Progress
                                                    flex={1}
                                                    size="xs"
                                                    borderRadius="full"
                                                    colorScheme="primary"
                                                    value={
                                                      dest.traffic > 0
                                                        ? Math.max(
                                                            4,
                                                            (dest.traffic /
                                                              maxDestTraffic) *
                                                              100
                                                          )
                                                        : 4
                                                    }
                                                  />
                                                  <Text
                                                    w="70px"
                                                    textAlign="end"
                                                    color="gray.500"
                                                  >
                                                    {dest.traffic > 0
                                                      ? formatBytes(
                                                          dest.traffic,
                                                          1
                                                        )
                                                      : `${dest.sessions}×`}
                                                  </Text>
                                                </HStack>
                                              ))}
                                          </VStack>
                                        ) : (
                                          <Text fontSize="xs" color="gray.500">
                                            {t(
                                              "dailyActivity.details.noDestinations"
                                            )}
                                          </Text>
                                        )}
                                      </Box>
                                    </VStack>
                                  </SimpleGrid>

                                  <Divider />
                                  <HStack justify="flex-end" spacing={2}>
                                    <Button
                                      size="xs"
                                      variant="outline"
                                      leftIcon={<SessionsIcon />}
                                      onClick={() =>
                                        handleOpenSessions(activity.username)
                                      }
                                    >
                                      {t("dailyActivity.viewSessions")}
                                    </Button>
                                    <Button
                                      size="xs"
                                      variant="outline"
                                      leftIcon={<BehaviorIcon />}
                                      onClick={() =>
                                        handleOpenBehavior(activity.username)
                                      }
                                    >
                                      {t("dailyActivity.viewBehavior")}
                                    </Button>
                                  </HStack>
                                </VStack>
                              </Td>
                            </Tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </Tbody>
                </Table>
              </Box>
            </VStack>
          )}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
};
