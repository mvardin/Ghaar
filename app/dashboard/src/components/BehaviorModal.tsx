import {
  Badge,
  Box,
  Button,
  ButtonGroup,
  Center,
  chakra,
  Divider,
  Flex,
  Grid,
  HStack,
  IconButton,
  Input,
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
  Tab,
  TabList,
  TabPanel,
  TabPanels,
  Table,
  Tabs,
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
import { SparklesIcon } from "@heroicons/react/24/outline";
import dayjs from "dayjs";
import { FC, Fragment, ReactNode, useEffect, useMemo, useState } from "react";
import ReactApexChart from "react-apexcharts";
import { useTranslation } from "react-i18next";
import { useQuery } from "react-query";
import { useDashboard } from "contexts/DashboardContext";
import { fetch } from "service/http";
import {
  InsightsAnomaly,
  InsightsDailyItem,
  UserInsightsResponse,
} from "types/Insights";
import {
  formatDuration,
  formatLocalDateTime,
  formatTehranDate,
  formatTehranShortDateTime,
  formatTehranTime,
} from "utils/dateFormatter";
import { formatBytes } from "utils/formatByte";
import { Icon } from "./Icon";

const ChartIcon = chakra(SparklesIcon, {
  baseStyle: {
    w: 5,
    h: 5,
  },
});

type RangePreset = "today" | "7d" | "30d" | "90d" | "1y" | "custom";

const PRESETS: RangePreset[] = ["today", "7d", "30d", "90d", "1y", "custom"];
const WEEKDAY_ORDER = [5, 6, 0, 1, 2, 3, 4]; // Saturday .. Friday (backend: Monday=0)

const presetRange = (
  preset: RangePreset,
  customStart: string,
  customEnd: string
): { start: string; end: string } => {
  const today = dayjs();
  switch (preset) {
    case "today":
      return { start: today.format("YYYY-MM-DD"), end: today.format("YYYY-MM-DD") };
    case "7d":
      return {
        start: today.subtract(6, "day").format("YYYY-MM-DD"),
        end: today.format("YYYY-MM-DD"),
      };
    case "30d":
      return {
        start: today.subtract(29, "day").format("YYYY-MM-DD"),
        end: today.format("YYYY-MM-DD"),
      };
    case "90d":
      return {
        start: today.subtract(89, "day").format("YYYY-MM-DD"),
        end: today.format("YYYY-MM-DD"),
      };
    case "1y":
      return {
        start: today.subtract(1, "year").add(1, "day").format("YYYY-MM-DD"),
        end: today.format("YYYY-MM-DD"),
      };
    default:
      return { start: customStart, end: customEnd };
  }
};

const formatMinute = (minute: number | null | undefined): string => {
  if (minute === null || minute === undefined) return "-";
  const normalized = ((Math.round(minute) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

const confidenceColor = (confidence: string) => {
  if (confidence === "high") return "green";
  if (confidence === "medium") return "blue";
  if (confidence === "low") return "yellow";
  return "gray";
};

const KpiCard: FC<{ label: string; value: ReactNode; hint?: ReactNode }> = ({
  label,
  value,
  hint,
}) => (
  <Box
    borderWidth="1px"
    borderColor="light-border"
    bg="#F9FAFB"
    _dark={{ borderColor: "gray.600", bg: "gray.750" }}
    borderRadius="10px"
    px={3}
    py={2.5}
    minW={0}
  >
    <Text fontSize="xs" color="gray.500" noOfLines={1}>
      {label}
    </Text>
    <Text fontSize="lg" fontWeight="bold" noOfLines={1}>
      {value}
    </Text>
    {hint && (
      <Text fontSize="xs" color="gray.500" noOfLines={1}>
        {hint}
      </Text>
    )}
  </Box>
);

const anomalyLabelKey: Record<string, string> = {
  traffic_spike: "insights.anomaly.trafficSpike",
  short_sleep: "insights.anomaly.shortSleep",
  late_night: "insights.anomaly.lateNight",
  multiple_ips: "insights.anomaly.multipleIps",
};

const riskLabelKey: Record<string, string> = {
  sleep_disruption: "insights.risk.sleepDisruption",
  traffic_spike: "insights.risk.trafficSpike",
  late_night_activity: "insights.risk.lateNight",
  multiple_ips: "insights.risk.multipleIps",
};

export const BehaviorModal: FC = () => {
  const {
    isShowingBehavior,
    behaviorUsername,
    onShowingBehavior,
  } = useDashboard();
  const { t } = useTranslation();
  const { colorMode } = useColorMode();
  const axisColor = colorMode === "dark" ? "#A0AEC0" : "#4A5568";
  const gridColor = colorMode === "dark" ? "#2D3748" : "#E2E8F0";

  const [preset, setPreset] = useState<RangePreset>("7d");
  const [customStart, setCustomStart] = useState(
    dayjs().subtract(6, "day").format("YYYY-MM-DD")
  );
  const [customEnd, setCustomEnd] = useState(dayjs().format("YYYY-MM-DD"));
  const [selectedUser, setSelectedUser] = useState<string | null>(null);

  useEffect(() => {
    setSelectedUser(behaviorUsername);
    if (isShowingBehavior) setPreset("7d");
  }, [behaviorUsername, isShowingBehavior]);

  const needsUserPicker = !behaviorUsername;
  const { data: usersData } = useQuery<{ users: { username: string }[] }>(
    ["insights-users"],
    () => fetch("/users", { query: { limit: 500, sort: "-created_at" } }),
    { enabled: isShowingBehavior && needsUserPicker }
  );

  const effectiveUsername =
    behaviorUsername || selectedUser || usersData?.users?.[0]?.username || null;

  const range = useMemo(
    () => presetRange(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );
  const tzOffsetMinutes = -new Date().getTimezoneOffset();

  const { data, isLoading, isError, isFetching, refetch } =
    useQuery<UserInsightsResponse>(
      ["user-insights", effectiveUsername, range.start, range.end, tzOffsetMinutes],
      () =>
        fetch(`/user/${encodeURIComponent(effectiveUsername as string)}/insights`, {
          query: {
            start: range.start,
            end: range.end,
            tz_offset_minutes: tzOffsetMinutes,
            min_sleep_minutes: 180,
          },
        }),
      {
        enabled:
          isShowingBehavior &&
          !!effectiveUsername &&
          !!range.start &&
          !!range.end &&
          range.start <= range.end,
        refetchInterval: isShowingBehavior ? 60000 : false,
      }
    );

  const onClose = () => onShowingBehavior(false, null);

  const daily = data?.daily ?? [];
  const recentDaily = useMemo(() => [...daily].reverse().slice(0, 31), [daily]);
  const daysWithData = data?.meta.days_with_data ?? 0;
  const avgActiveSeconds = daysWithData
    ? Math.round(
        daily.reduce((total, item) => total + item.active_seconds, 0) / daysWithData
      )
    : 0;
  const avgSleepSeconds = data?.sleep_summary.median_sleep_seconds ?? 0;

  const activeSleepOptions: any = {
    chart: {
      type: "bar",
      toolbar: { show: false },
      animations: { enabled: false },
      fontFamily: "inherit",
      background: "transparent",
    },
    plotOptions: { bar: { columnWidth: "55%", borderRadius: 3 } },
    dataLabels: { enabled: false },
    grid: { borderColor: gridColor },
    xaxis: {
      categories: daily.map((item) => item.date.slice(5)),
      labels: { style: { colors: axisColor, fontSize: "10px" } },
    },
    yaxis: {
      labels: {
        style: { colors: axisColor, fontSize: "10px" },
        formatter: (v: number) => `${Math.round(v)}h`,
      },
    },
    colors: [colorMode === "dark" ? "#63B3ED" : "#3182CE", "#9F7AEA"],
    legend: {
      labels: { colors: axisColor },
      position: "top",
    },
    tooltip: {
      y: { formatter: (v: number) => `${Number(v).toFixed(1)} h` },
    },
  };
  const activeSleepSeries = [
    {
      name: t("insights.active"),
      data: daily.map((item) => +(item.active_seconds / 3600).toFixed(2)),
    },
    {
      name: t("insights.sleep"),
      data: daily.map((item) => +(item.sleep_seconds / 3600).toFixed(2)),
    },
  ];

  const hourlyOptions: any = {
    chart: {
      type: "bar",
      toolbar: { show: false },
      animations: { enabled: false },
      fontFamily: "inherit",
      background: "transparent",
    },
    plotOptions: { bar: { columnWidth: "65%", borderRadius: 3 } },
    dataLabels: { enabled: false },
    grid: { borderColor: gridColor },
    xaxis: {
      categories: Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0")),
      labels: { style: { colors: axisColor, fontSize: "10px" } },
    },
    yaxis: {
      labels: {
        style: { colors: axisColor, fontSize: "10px" },
        formatter: (v: number) => `${Math.round(v)}m`,
      },
    },
    colors: [colorMode === "dark" ? "#63B3ED" : "#3182CE"],
    tooltip: {
      y: { formatter: (v: number) => `${Number(v).toFixed(1)} min` },
    },
  };
  const hourlySeries = [
    {
      name: t("insights.hourlyProfile"),
      data: (data?.hourly_profile.hourly ?? []).map((value) => +value.toFixed(1)),
    },
  ];

  const trafficOptions: any = {
    chart: {
      type: "bar",
      toolbar: { show: false },
      animations: { enabled: false },
      fontFamily: "inherit",
      background: "transparent",
    },
    plotOptions: { bar: { columnWidth: "55%", borderRadius: 3 } },
    dataLabels: { enabled: false },
    grid: { borderColor: gridColor },
    xaxis: {
      categories: daily.map((item) => item.date.slice(5)),
      labels: { style: { colors: axisColor, fontSize: "10px" } },
    },
    yaxis: {
      labels: {
        style: { colors: axisColor, fontSize: "10px" },
        formatter: (v: number) => formatBytes(v, 1),
      },
    },
    colors: ["#38A169"],
    tooltip: {
      y: { formatter: (v: number) => formatBytes(v, 2) },
    },
  };
  const trafficSeries = [
    {
      name: t("insights.traffic"),
      data: daily.map((item) => item.traffic),
    },
  ];

  const forecastSlots = data?.forecast.online_probability ?? [];
  const forecastOptions: any = {
    chart: {
      type: "line",
      toolbar: { show: false },
      animations: { enabled: false },
      fontFamily: "inherit",
      background: "transparent",
    },
    stroke: { curve: "smooth", width: [3, 1, 1], dashArray: [0, 4, 4] },
    dataLabels: { enabled: false },
    grid: { borderColor: gridColor },
    xaxis: {
      categories: forecastSlots.map((slot) => dayjs(slot.start).format("HH:mm")),
      labels: { style: { colors: axisColor, fontSize: "10px" } },
    },
    yaxis: {
      min: 0,
      max: 100,
      labels: {
        style: { colors: axisColor, fontSize: "10px" },
        formatter: (v: number) => `${Math.round(v)}%`,
      },
    },
    colors: [colorMode === "dark" ? "#63B3ED" : "#3182CE", "#A0AEC0", "#A0AEC0"],
    legend: { labels: { colors: axisColor } },
    tooltip: {
      y: { formatter: (v: number) => `${Math.round(Number(v) * 100)}%` },
    },
  };
  const forecastSeries = forecastSlots.length
    ? [
        {
          name: t("insights.onlineProbability"),
          data: forecastSlots.map((slot) => Math.round(slot.probability * 100)),
        },
        {
          name: t("insights.low"),
          data: forecastSlots.map((slot) => Math.round(slot.low * 100)),
        },
        {
          name: t("insights.high"),
          data: forecastSlots.map((slot) => Math.round(slot.high * 100)),
        },
      ]
    : [];

  const heatmapMax = Math.max(
    1,
    ...((data?.hourly_profile.weekday_heatmap ?? []).flat() as number[])
  );
  const maxDestTraffic = Math.max(
    1,
    ...((data?.top_destinations ?? []).map((item) => item.traffic) as number[])
  );

  const renderAnomalies = (anomalies: InsightsAnomaly[]) => {
    if (!anomalies.length) {
      return (
        <Text fontSize="sm" color="gray.500">
          {t("insights.noAnomalies")}
        </Text>
      );
    }
    return (
      <VStack align="stretch" spacing={2}>
        {anomalies.slice(0, 12).map((anomaly, index) => (
          <HStack
            key={`${anomaly.date}-${anomaly.kind}-${index}`}
            justifyContent="space-between"
            borderWidth="1px"
            borderColor="light-border"
            _dark={{ borderColor: "gray.600" }}
            borderRadius="8px"
            px={3}
            py={2}
          >
            <HStack spacing={2}>
              <Badge colorScheme={anomaly.severity === "warning" ? "orange" : "blue"}>
                {t(anomalyLabelKey[anomaly.kind] || anomaly.kind)}
              </Badge>
              <Text fontSize="sm">{anomaly.date}</Text>
            </HStack>
            <Text fontSize="xs" color="gray.500">
              {anomaly.kind === "traffic_spike"
                ? formatBytes(anomaly.value, 1)
                : anomaly.kind === "short_sleep"
                ? `${Number(anomaly.value).toFixed(1)}h`
                : anomaly.kind === "late_night"
                ? `${Math.round(anomaly.value)}m`
                : `${Math.round(anomaly.value)}`}
            </Text>
          </HStack>
        ))}
      </VStack>
    );
  };

  const renderTabContent = () => {
    if (!effectiveUsername) {
      return (
        <Text textAlign="center" py={10} color="gray.500">
          {t("insights.noUser")}
        </Text>
      );
    }
    if (isLoading) {
      return (
        <Center py={16}>
          <Spinner />
        </Center>
      );
    }
    if (isError || !data) {
      return (
        <Text textAlign="center" py={10} color="red.400">
          {t("insights.loadError")}
        </Text>
      );
    }

    return (
      <Tabs variant="enclosed" isLazy size="sm">
        <TabList overflowX="auto" overflowY="hidden">
          <Tab>{t("insights.tab.overview")}</Tab>
          <Tab>{t("insights.tab.activity")}</Tab>
          <Tab>{t("insights.tab.usage")}</Tab>
          <Tab>{t("insights.tab.network")}</Tab>
          <Tab>{t("insights.tab.forecast")}</Tab>
        </TabList>
        <TabPanels>
          {/* ------------------------------------------------ Overview */}
          <TabPanel px={0} pt={4}>
            <VStack align="stretch" spacing={4}>
              <SimpleGrid columns={{ base: 2, md: 4 }} spacing={2}>
                <KpiCard
                  label={t("insights.kpi.activeDays")}
                  value={`${data.meta.days_with_data} / ${data.meta.days}`}
                  hint={t("insights.kpi.days")}
                />
                <KpiCard
                  label={t("insights.kpi.sessions")}
                  value={String(data.meta.total_sessions)}
                  hint={formatBytes(data.meta.total_traffic)}
                />
                <KpiCard
                  label={t("insights.kpi.avgActive")}
                  value={formatDuration(avgActiveSeconds)}
                  hint={t("insights.kpi.perActiveDay")}
                />
                <KpiCard
                  label={t("insights.kpi.regularity")}
                  value={
                    data.sleep_summary.regularity_score !== null
                      ? `${data.sleep_summary.regularity_score}%`
                      : "-"
                  }
                  hint={t("insights.kpi.sleepRegularity")}
                />
                <KpiCard
                  label={t("insights.kpi.medianWake")}
                  value={formatMinute(data.sleep_summary.median_wake_minute)}
                  hint={
                    data.sleep_summary.median_wake_minute !== null
                      ? `${formatMinute(data.sleep_summary.wake_p10_minute)} - ${formatMinute(
                          data.sleep_summary.wake_p90_minute
                        )}`
                      : "-"
                  }
                />
                <KpiCard
                  label={t("insights.kpi.medianSleepStart")}
                  value={formatMinute(data.sleep_summary.median_sleep_start_minute)}
                  hint={t("insights.kpi.median")}
                />
                <KpiCard
                  label={t("insights.kpi.medianSleep")}
                  value={formatDuration(avgSleepSeconds)}
                  hint={t("insights.kpi.perNight")}
                />
                <KpiCard
                  label={t("insights.kpi.dataQuality")}
                  value={t(`insights.quality.${data.meta.data_quality}`)}
                  hint={t(`insights.confidence.${data.forecast.confidence}`)}
                />
              </SimpleGrid>

              <Box>
                <Text fontWeight="semibold" fontSize="sm" mb={2}>
                  {t("insights.dailyActivityChart")}
                </Text>
                <ReactApexChart
                  options={activeSleepOptions}
                  series={activeSleepSeries}
                  type="bar"
                  height={240}
                />
              </Box>

              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                <Box>
                  <Text fontWeight="semibold" fontSize="sm" mb={2}>
                    {t("insights.topDestinations")}
                  </Text>
                  <VStack align="stretch" spacing={2}>
                    {(data.top_destinations ?? []).slice(0, 5).map((dest) => (
                      <HStack key={dest.host} spacing={2}>
                        <Text fontSize="xs" w="140px" noOfLines={1} title={dest.host}>
                          {dest.host}
                        </Text>
                        <Progress
                          flex={1}
                          size="sm"
                          borderRadius="full"
                          colorScheme="primary"
                          value={(dest.traffic / maxDestTraffic) * 100}
                        />
                        <Text fontSize="xs" w="75px" textAlign="end">
                          {formatBytes(dest.traffic, 1)}
                        </Text>
                      </HStack>
                    ))}
                  </VStack>
                </Box>
                <Box>
                  <Text fontWeight="semibold" fontSize="sm" mb={2}>
                    {t("insights.riskFlags")}
                  </Text>
                  <Flex wrap="wrap" gap={2}>
                    {(data.forecast.risk_flags ?? []).length ? (
                      data.forecast.risk_flags.map((flag) => (
                        <Badge key={flag} colorScheme="orange" rounded="full" px={2} py={1}>
                          {t(riskLabelKey[flag] || flag)}
                        </Badge>
                      ))
                    ) : (
                      <Text fontSize="sm" color="gray.500">
                        {t("insights.noRisk")}
                      </Text>
                    )}
                  </Flex>
                </Box>
              </SimpleGrid>
            </VStack>
          </TabPanel>

          {/* ------------------------------------------- Activity & Sleep */}
          <TabPanel px={0} pt={4}>
            <VStack align="stretch" spacing={5}>
              <Box>
                <Text fontWeight="semibold" fontSize="sm" mb={1}>
                  {t("insights.weekdayHeatmap")}
                </Text>
                <Text fontSize="xs" color="gray.500" mb={2}>
                  {t("insights.weekdayHeatmapHint")}
                </Text>
                <Box overflowX="auto" dir="ltr" pb={1}>
                  <Box
                    display="grid"
                    gridTemplateColumns="58px repeat(24, 22px)"
                    gap="3px"
                    alignItems="center"
                    minW="max-content"
                  >
                    <Box />
                    {Array.from({ length: 24 }, (_, hour) => (
                      <Text key={hour} fontSize="9px" textAlign="center" color="gray.500">
                        {String(hour).padStart(2, "0")}
                      </Text>
                    ))}
                    {WEEKDAY_ORDER.map((weekday) => (
                      <Fragment key={weekday}>
                        <Text fontSize="xs" color="gray.500" textAlign="right" pr={1}>
                          {t(`insights.weekdays.${weekday}`)}
                        </Text>
                        {(data.hourly_profile.weekday_heatmap[weekday] ?? []).map(
                          (minutes, hour) => {
                            const intensity = Math.min(1, minutes / heatmapMax);
                            return (
                              <Box
                                key={`${weekday}-${hour}`}
                                w="22px"
                                h="18px"
                                borderRadius="3px"
                                title={`${t(`insights.weekdays.${weekday}`)} ${String(hour).padStart(
                                  2,
                                  "0"
                                )}:00 — ${minutes.toFixed(0)} min`}
                                bg={
                                  minutes <= 0
                                    ? colorMode === "dark"
                                      ? "whiteAlpha.100"
                                      : "gray.100"
                                    : `rgba(49, 130, 206, ${0.15 + intensity * 0.85})`
                                }
                              />
                            );
                          }
                        )}
                      </Fragment>
                    ))}
                  </Box>
                </Box>
              </Box>

              <Grid templateColumns={{ base: "1fr", lg: "1fr 1fr" }} gap={5}>
                <Box>
                  <Text fontWeight="semibold" fontSize="sm" mb={2}>
                    {t("insights.hourlyProfile")}
                  </Text>
                  <ReactApexChart
                    options={hourlyOptions}
                    series={hourlySeries}
                    type="bar"
                    height={220}
                  />
                </Box>
                <Box>
                  <Text fontWeight="semibold" fontSize="sm" mb={2}>
                    {t("insights.dailyActivityChart")}
                  </Text>
                  <ReactApexChart
                    options={activeSleepOptions}
                    series={activeSleepSeries}
                    type="bar"
                    height={220}
                  />
                </Box>
              </Grid>

              <Box>
                <Text fontWeight="semibold" fontSize="sm" mb={2}>
                  {t("insights.sleepWakeTable")}
                </Text>
                <Box overflowX="auto" maxH="360px" overflowY="auto">
                  <Table size="sm">
                    <Thead>
                      <Tr>
                        <Th>{t("insights.date")}</Th>
                        <Th>{t("insights.wakeUp")}</Th>
                        <Th>{t("insights.sleepIntervals")}</Th>
                        <Th isNumeric>{t("insights.sleepDuration")}</Th>
                        <Th isNumeric>{t("insights.activeDuration")}</Th>
                        <Th isNumeric>{t("insights.sessions")}</Th>
                        <Th isNumeric>{t("insights.traffic")}</Th>
                      </Tr>
                    </Thead>
                    <Tbody>
                      {recentDaily.map((item: InsightsDailyItem) => (
                        <Tr key={item.date}>
                          <Td whiteSpace="nowrap">{formatTehranDate(item.date)}</Td>
                          <Td whiteSpace="nowrap">
                            {item.wake_up_at ? formatTehranShortDateTime(item.wake_up_at) : "-"}
                          </Td>
                          <Td>
                            {item.sleep_intervals.length ? (
                              <VStack align="flex-start" spacing={0.5}>
                                {item.sleep_intervals.map((interval, index) => (
                                  <Text key={index} fontSize="xs" whiteSpace="nowrap">
                                    {formatTehranShortDateTime(interval.sleep_started_at)} →{" "}
                                    {formatTehranShortDateTime(interval.sleep_ended_at)}
                                  </Text>
                                ))}
                              </VStack>
                            ) : (
                              "-"
                            )}
                          </Td>
                          <Td isNumeric whiteSpace="nowrap">
                            {formatDuration(item.sleep_seconds)}
                          </Td>
                          <Td isNumeric whiteSpace="nowrap">
                            {formatDuration(item.active_seconds)}
                          </Td>
                          <Td isNumeric>{item.session_count}</Td>
                          <Td isNumeric whiteSpace="nowrap">
                            {formatBytes(item.traffic, 1)}
                          </Td>
                        </Tr>
                      ))}
                    </Tbody>
                  </Table>
                </Box>
              </Box>
            </VStack>
          </TabPanel>

          {/* --------------------------------------- Usage & Destinations */}
          <TabPanel px={0} pt={4}>
            <VStack align="stretch" spacing={5}>
              <Box>
                <Text fontWeight="semibold" fontSize="sm" mb={2}>
                  {t("insights.trafficChart")}
                </Text>
                <ReactApexChart
                  options={trafficOptions}
                  series={trafficSeries}
                  type="bar"
                  height={220}
                />
              </Box>
              <Box>
                <Text fontWeight="semibold" fontSize="sm" mb={2}>
                  {t("insights.topDestinations")}
                </Text>
                <Box overflowX="auto">
                  <Table size="sm">
                    <Thead>
                      <Tr>
                        <Th>#</Th>
                        <Th>{t("insights.host")}</Th>
                        <Th>{t("insights.category")}</Th>
                        <Th isNumeric>{t("insights.sessions")}</Th>
                        <Th isNumeric>{t("insights.traffic")}</Th>
                        <Th isNumeric>{t("insights.activeDuration")}</Th>
                        <Th isNumeric>{t("insights.days")}</Th>
                      </Tr>
                    </Thead>
                    <Tbody>
                      {(data.top_destinations ?? []).map((dest, index) => (
                        <Tr key={dest.host}>
                          <Td>{index + 1}</Td>
                          <Td fontWeight="medium">{dest.host}</Td>
                          <Td>
                            <Badge colorScheme="purple">{dest.category}</Badge>
                          </Td>
                          <Td isNumeric>{dest.sessions}</Td>
                          <Td isNumeric>{formatBytes(dest.traffic, 1)}</Td>
                          <Td isNumeric>{formatDuration(dest.duration_seconds)}</Td>
                          <Td isNumeric>{dest.days}</Td>
                        </Tr>
                      ))}
                    </Tbody>
                  </Table>
                </Box>
              </Box>
            </VStack>
          </TabPanel>

          {/* ------------------------------------------- Network & Devices */}
          <TabPanel px={0} pt={4}>
            <VStack align="stretch" spacing={5}>
              <Box>
                <Text fontWeight="semibold" fontSize="sm" mb={2}>
                  {t("insights.ips")}
                </Text>
                <Box overflowX="auto">
                  <Table size="sm">
                    <Thead>
                      <Tr>
                        <Th>{t("insights.ip")}</Th>
                        <Th isNumeric>{t("insights.sessions")}</Th>
                        <Th isNumeric>{t("insights.traffic")}</Th>
                        <Th>{t("insights.firstSeen")}</Th>
                        <Th>{t("insights.lastSeen")}</Th>
                      </Tr>
                    </Thead>
                    <Tbody>
                      {(data.top_ips ?? []).map((item) => (
                        <Tr key={item.ip_address}>
                          <Td fontWeight="medium">{item.ip_address}</Td>
                          <Td isNumeric>{item.sessions}</Td>
                          <Td isNumeric>{formatBytes(item.traffic, 1)}</Td>
                          <Td whiteSpace="nowrap">{formatLocalDateTime(item.first_seen)}</Td>
                          <Td whiteSpace="nowrap">{formatLocalDateTime(item.last_seen)}</Td>
                        </Tr>
                      ))}
                    </Tbody>
                  </Table>
                </Box>
              </Box>
              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={5}>
                <Box>
                  <Text fontWeight="semibold" fontSize="sm" mb={2}>
                    {t("insights.userAgents")}
                  </Text>
                  <VStack align="stretch" spacing={2}>
                    {(data.user_agents ?? []).map((item) => (
                      <HStack
                        key={item.user_agent}
                        borderWidth="1px"
                        borderColor="light-border"
                        _dark={{ borderColor: "gray.600" }}
                        borderRadius="8px"
                        px={3}
                        py={2}
                        justifyContent="space-between"
                      >
                        <Text fontSize="xs" noOfLines={2} title={item.user_agent}>
                          {item.user_agent}
                        </Text>
                        <Text fontSize="xs" color="gray.500" whiteSpace="nowrap">
                          {item.sessions} · {item.days}d
                        </Text>
                      </HStack>
                    ))}
                  </VStack>
                </Box>
                <Box>
                  <Text fontWeight="semibold" fontSize="sm" mb={2}>
                    {t("insights.nodes")}
                  </Text>
                  <VStack align="stretch" spacing={2}>
                    {(data.nodes ?? []).map((item) => (
                      <HStack
                        key={item.node_id ?? "none"}
                        borderWidth="1px"
                        borderColor="light-border"
                        _dark={{ borderColor: "gray.600" }}
                        borderRadius="8px"
                        px={3}
                        py={2}
                        justifyContent="space-between"
                      >
                        <Text fontSize="sm">
                          {item.node_id ? `Node #${item.node_id}` : t("insights.directNode")}
                        </Text>
                        <Text fontSize="xs" color="gray.500">
                          {item.sessions} · {formatBytes(item.traffic, 1)}
                        </Text>
                      </HStack>
                    ))}
                  </VStack>
                </Box>
              </SimpleGrid>
            </VStack>
          </TabPanel>

          {/* --------------------------------------------------- Forecast */}
          <TabPanel px={0} pt={4}>
            <VStack align="stretch" spacing={5}>
              <HStack justifyContent="space-between" flexWrap="wrap" gap={2}>
                <HStack>
                  <Text fontWeight="semibold">{t("insights.forecastTitle")}</Text>
                  <Badge colorScheme={confidenceColor(data.forecast.confidence)}>
                    {t(`insights.confidence.${data.forecast.confidence}`)}
                  </Badge>
                </HStack>
                <Text fontSize="xs" color="gray.500">
                  {t("insights.forecastMethod", { method: data.forecast.method })}
                </Text>
              </HStack>

              {!data.forecast.data_sufficient && (
                <Box
                  borderWidth="1px"
                  borderColor="orange.300"
                  bg="orange.50"
                  _dark={{ bg: "orange.900", borderColor: "orange.600" }}
                  borderRadius="8px"
                  px={3}
                  py={2}
                >
                  <Text fontSize="sm">{t("insights.insufficientData")}</Text>
                </Box>
              )}

              {data.forecast.online_probability.length > 0 && (
                <Box>
                  <Text fontWeight="semibold" fontSize="sm" mb={2}>
                    {t("insights.onlineProbabilityNext24h")}
                  </Text>
                  <ReactApexChart
                    options={forecastOptions}
                    series={forecastSeries}
                    type="line"
                    height={240}
                  />
                </Box>
              )}

              <SimpleGrid columns={{ base: 1, md: 3 }} spacing={3}>
                <KpiCard
                  label={t("insights.nextWake")}
                  value={
                    data.forecast.next_wake
                      ? formatLocalDateTime(data.forecast.next_wake.median)
                      : "-"
                  }
                  hint={
                    data.forecast.next_wake
                      ? `${formatTehranTime(
                          data.forecast.next_wake.p10 || data.forecast.next_wake.median
                        )} - ${formatTehranTime(
                          data.forecast.next_wake.p90 || data.forecast.next_wake.median
                        )}`
                      : t("insights.insufficientData")
                  }
                />
                <KpiCard
                  label={t("insights.nextSleep")}
                  value={
                    data.forecast.next_sleep
                      ? formatLocalDateTime(data.forecast.next_sleep.median)
                      : "-"
                  }
                  hint={
                    data.forecast.next_sleep
                      ? `${formatTehranTime(
                          data.forecast.next_sleep.p10 || data.forecast.next_sleep.median
                        )} - ${formatTehranTime(
                          data.forecast.next_sleep.p90 || data.forecast.next_sleep.median
                        )}`
                      : t("insights.insufficientData")
                  }
                />
                <KpiCard
                  label={t("insights.trafficNext7d")}
                  value={
                    data.forecast.traffic
                      ? formatBytes(data.forecast.traffic.next_7_days_total, 1)
                      : "-"
                  }
                  hint={
                    data.forecast.traffic
                      ? `${t("insights.dailyAvg")}: ${formatBytes(
                          data.forecast.traffic.daily_avg,
                          1
                        )}`
                      : t("insights.insufficientData")
                  }
                />
              </SimpleGrid>

              <Grid templateColumns={{ base: "1fr", md: "1fr 1fr" }} gap={5}>
                <Box>
                  <Text fontWeight="semibold" fontSize="sm" mb={2}>
                    {t("insights.riskFlags")}
                  </Text>
                  <Flex wrap="wrap" gap={2}>
                    {(data.forecast.risk_flags ?? []).length ? (
                      data.forecast.risk_flags.map((flag) => (
                        <Badge key={flag} colorScheme="orange" rounded="full" px={2} py={1}>
                          {t(riskLabelKey[flag] || flag)}
                        </Badge>
                      ))
                    ) : (
                      <Text fontSize="sm" color="gray.500">
                        {t("insights.noRisk")}
                      </Text>
                    )}
                  </Flex>
                </Box>
                <Box>
                  <Text fontWeight="semibold" fontSize="sm" mb={2}>
                    {t("insights.anomalies")}
                  </Text>
                  {renderAnomalies(data.forecast.anomalies ?? [])}
                </Box>
              </Grid>
            </VStack>
          </TabPanel>
        </TabPanels>
      </Tabs>
    );
  };

  return (
    <Modal
      isOpen={isShowingBehavior}
      onClose={onClose}
      size="6xl"
      scrollBehavior="inside"
    >
      <ModalOverlay bg="blackAlpha.300" backdropFilter="blur(10px)" />
      <ModalContent mx="3" w="full">
        <ModalHeader pt={6}>
          <HStack gap={2} justifyContent="space-between" pr={8} flexWrap="wrap">
            <HStack>
              <Icon color="primary">
                <ChartIcon color="white" />
              </Icon>
              <Text fontWeight="semibold" fontSize="lg">
                {effectiveUsername
                  ? `${t("insights.title")}: ${effectiveUsername}`
                  : t("insights.title")}
              </Text>
            </HStack>
            <HStack spacing={2} flexWrap="wrap">
              {needsUserPicker && (
                <Select
                  size="sm"
                  w="170px"
                  placeholder={t("insights.selectUser")}
                  value={effectiveUsername ?? ""}
                  onChange={(event) => setSelectedUser(event.target.value || null)}
                >
                  {(usersData?.users ?? []).map((user) => (
                    <option key={user.username} value={user.username}>
                      {user.username}
                    </option>
                  ))}
                </Select>
              )}
              <IconButton
                size="sm"
                variant="outline"
                aria-label="refresh insights"
                isLoading={isFetching}
                onClick={() => refetch()}
                icon={<ChartIcon />}
              />
            </HStack>
          </HStack>
        </ModalHeader>
        <ModalCloseButton mt={3} />
        <ModalBody pb={6}>
          <VStack align="stretch" spacing={3}>
            <Flex gap={2} flexWrap="wrap" align="center" justifyContent="space-between">
              <ButtonGroup size="xs" isAttached variant="outline" flexWrap="wrap">
                {PRESETS.map((item) => (
                  <Button
                    key={item}
                    variant={preset === item ? "solid" : "outline"}
                    colorScheme={preset === item ? "primary" : "gray"}
                    onClick={() => setPreset(item)}
                  >
                    {t(`insights.preset.${item}`)}
                  </Button>
                ))}
              </ButtonGroup>
              {preset === "custom" && (
                <HStack spacing={2}>
                  <Input
                    type="date"
                    size="sm"
                    w="140px"
                    value={customStart}
                    onChange={(event) => setCustomStart(event.target.value)}
                  />
                  <Text fontSize="sm">→</Text>
                  <Input
                    type="date"
                    size="sm"
                    w="140px"
                    value={customEnd}
                    onChange={(event) => setCustomEnd(event.target.value)}
                  />
                </HStack>
              )}
            </Flex>
            {data && (
              <Text fontSize="xs" color="gray.500">
                {t("insights.rangeSummary", {
                  start: data.meta.start_date,
                  end: data.meta.end_date,
                  days: data.meta.days,
                })}
                {" · "}
                {t("insights.sleepRule", {
                  hours: data.meta.min_sleep_minutes / 60,
                })}
              </Text>
            )}
            <Divider />
            {renderTabContent()}
          </VStack>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
};
