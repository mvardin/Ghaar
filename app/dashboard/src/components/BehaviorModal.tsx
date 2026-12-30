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
  Switch,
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
  Tr,
  useColorMode,
  useColorModeValue,
  VStack,
  Wrap,
  WrapItem,
} from "@chakra-ui/react";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  SparklesIcon,
} from "@heroicons/react/24/outline";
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
  InsightsServiceItem,
  UserInsightsResponse,
} from "types/Insights";
import {
  formatDuration,
  formatLocalDateTime,
  formatTehranDate,
  formatTehranShortDateTime,
  formatTehranTime,
  TEHRAN_TZ_OFFSET_MINUTES,
} from "utils/dateFormatter";
import { formatBytes } from "utils/formatByte";
import { Icon } from "./Icon";

const ChartIcon = chakra(SparklesIcon, {
  baseStyle: { w: 5, h: 5 },
});

const SmallIcon = (Component: typeof SparklesIcon) =>
  chakra(Component, { baseStyle: { w: 4, h: 4 } });

const RefreshIcon = SmallIcon(ArrowPathIcon);
const SearchIcon = SmallIcon(MagnifyingGlassIcon);
const ExportIcon = SmallIcon(ArrowDownTrayIcon);
const ExpandRightIcon = SmallIcon(ChevronRightIcon);
const ExpandDownIcon = SmallIcon(ChevronDownIcon);

type RangePreset = "today" | "7d" | "30d" | "90d" | "1y" | "custom";
type ServiceSortKey = "traffic" | "duration_seconds" | "sessions";

const PRESETS: RangePreset[] = ["today", "7d", "30d", "90d", "1y", "custom"];
const WEEKDAY_ORDER = [5, 6, 0, 1, 2, 3, 4]; // Saturday .. Friday (backend: Monday=0)

const SERVICE_GROUP_COLORS: Record<string, string> = {
  social: "pink",
  messaging: "cyan",
  media: "red",
  ai_dev: "purple",
  finance: "yellow",
  gaming: "orange",
  web: "teal",
  platform: "blue",
  infra: "gray",
};

const SERVICE_NAME_COLORS: Record<string, string> = {
  Instagram: "pink",
  WhatsApp: "green",
  Telegram: "cyan",
  Bale: "teal",
  Meta: "blue",
  YouTube: "red",
  Spotify: "green",
  Netflix: "red",
  Twitch: "purple",
  OpenAI: "teal",
  Claude: "orange",
  Gemini: "blue",
  GitHub: "purple",
  Discord: "purple",
  TradingView: "blue",
  Apple: "gray",
  Google: "teal",
  Cloudflare: "orange",
  AWS: "orange",
  DNS: "yellow",
};

const DONUT_PALETTE = [
  "#EC4899", // pink (Instagram/social)
  "#10B981", // emerald (WhatsApp/Spotify)
  "#3B82F6", // blue (Meta/TradingView)
  "#EF4444", // red (YouTube/Netflix)
  "#8B5CF6", // violet (AI/Dev)
  "#F59E0B", // amber (Finance/Cloudflare)
  "#71717A", // zinc (Remaining)
];

const getServiceBadgeColor = (svc: InsightsServiceItem): string =>
  SERVICE_NAME_COLORS[svc.name] || SERVICE_GROUP_COLORS[svc.group] || "gray";

const presetRange = (
  preset: RangePreset,
  customStart: string,
  customEnd: string
): { start: string; end: string } => {
  const today = dayjs();
  switch (preset) {
    case "today":
      return {
        start: today.format("YYYY-MM-DD"),
        end: today.format("YYYY-MM-DD"),
      };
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

const formatHourSlot = (hour: number | null | undefined): string => {
  if (hour === null || hour === undefined) return "-";
  const h = ((hour % 24) + 24) % 24;
  return `${String(h).padStart(2, "0")}:00`;
};

const confidenceColor = (confidence: string) => {
  if (confidence === "high") return "green";
  if (confidence === "medium") return "blue";
  if (confidence === "low") return "yellow";
  return "gray";
};

const escapeCsv = (value: unknown): string => {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const KpiCard: FC<{
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  ltrValue?: boolean;
}> = ({ label, value, hint, ltrValue = false }) => {
  const bg = useColorModeValue("zinc.50", "zinc.900");
  const borderColor = useColorModeValue("zinc.200", "zinc.800");
  const subtle = useColorModeValue("zinc.500", "zinc.400");

  return (
    <Box
      borderWidth="1px"
      borderColor={borderColor}
      bg={bg}
      borderRadius="lg"
      px={3.5}
      py={2.5}
      minW={0}
    >
      <Text fontSize="xs" color={subtle} noOfLines={1} mb={0.5}>
        {label}
      </Text>
      <Text
        fontSize="lg"
        fontWeight="semibold"
        noOfLines={1}
        dir={ltrValue ? "ltr" : undefined}
        textAlign="start"
      >
        {value}
      </Text>
      {hint && (
        <Text
          fontSize="xs"
          color={subtle}
          noOfLines={1}
          dir={ltrValue ? "ltr" : undefined}
          textAlign="start"
        >
          {hint}
        </Text>
      )}
    </Box>
  );
};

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
  const { isShowingBehavior, behaviorUsername, onShowingBehavior } =
    useDashboard();
  const { t } = useTranslation();
  const { colorMode } = useColorMode();

  const axisColor = colorMode === "dark" ? "#A1A1AA" : "#52525B";
  const gridColor = colorMode === "dark" ? "#27272A" : "#E4E4E7";
  const cardBg = useColorModeValue("zinc.50", "zinc.900");
  const borderColor = useColorModeValue("zinc.200", "zinc.800");
  const subtleText = useColorModeValue("zinc.500", "zinc.400");
  const detailBg = useColorModeValue("zinc.50", "whiteAlpha.50");
  const rowHoverBg = useColorModeValue("zinc.50", "whiteAlpha.50");
  const chipBg = useColorModeValue("white", "zinc.800");

  const [preset, setPreset] = useState<RangePreset>("7d");
  const [customStart, setCustomStart] = useState(
    dayjs().subtract(6, "day").format("YYYY-MM-DD")
  );
  const [customEnd, setCustomEnd] = useState(dayjs().format("YYYY-MM-DD"));
  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [tabIndex, setTabIndex] = useState(0);

  // Apps & Services tab state
  const [serviceSearch, setServiceSearch] = useState("");
  const [serviceGroup, setServiceGroup] = useState("all");
  const [serviceSort, setServiceSort] = useState<ServiceSortKey>("traffic");
  const [showInfra, setShowInfra] = useState(false);
  const [expandedServices, setExpandedServices] = useState<
    Record<string, boolean>
  >({});

  useEffect(() => {
    setSelectedUser(behaviorUsername);
    if (isShowingBehavior) {
      setPreset("7d");
      setTabIndex(0);
      setServiceSearch("");
      setServiceGroup("all");
      setServiceSort("traffic");
      setShowInfra(false);
      setExpandedServices({});
    }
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
  const tzOffsetMinutes = TEHRAN_TZ_OFFSET_MINUTES;

  const { data, isLoading, isError, isFetching, refetch } =
    useQuery<UserInsightsResponse>(
      ["user-insights", effectiveUsername, range.start, range.end, tzOffsetMinutes],
      () =>
        fetch(
          `/user/${encodeURIComponent(effectiveUsername as string)}/insights`,
          {
            query: {
              start: range.start,
              end: range.end,
              tz_offset_minutes: tzOffsetMinutes,
              min_sleep_minutes: 180,
            },
          }
        ),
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
        daily.reduce((total, item) => total + item.active_seconds, 0) /
          daysWithData
      )
    : 0;
  const avgSleepSeconds = data?.sleep_summary.median_sleep_seconds ?? 0;

  const jalaliShortDates = useMemo(
    () => daily.map((item) => formatTehranDate(item.date).slice(5)),
    [daily]
  );

  // ---- Apps & Services derived datasets -----------------------------------
  const allServices = data?.top_services ?? [];
  const infraCount = useMemo(
    () => allServices.filter((s) => s.is_infrastructure).length,
    [allServices]
  );

  const availableGroups = useMemo(() => {
    const groups = new Set<string>();
    for (const svc of allServices) {
      if (!showInfra && svc.is_infrastructure) continue;
      groups.add(svc.group);
    }
    return Array.from(groups);
  }, [allServices, showInfra]);

  const filteredServices = useMemo(() => {
    const term = serviceSearch.trim().toLowerCase();
    const list = allServices.filter((svc) => {
      if (!showInfra && svc.is_infrastructure) return false;
      if (serviceGroup !== "all" && svc.group !== serviceGroup) return false;
      if (term) {
        const nameMatch = svc.name.toLowerCase().includes(term);
        const hostMatch = (svc.top_hosts ?? []).some((h) =>
          h.host.toLowerCase().includes(term)
        );
        if (!nameMatch && !hostMatch) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (serviceSort === "duration_seconds") {
        return (
          b.duration_seconds - a.duration_seconds || b.traffic - a.traffic
        );
      }
      if (serviceSort === "sessions") {
        return b.sessions - a.sessions || b.hits - a.hits || b.traffic - a.traffic;
      }
      return b.traffic - a.traffic || b.duration_seconds - a.duration_seconds;
    });
  }, [allServices, showInfra, serviceGroup, serviceSearch, serviceSort]);

  const overviewTopServices = useMemo(() => {
    const nonInfra = allServices.filter((s) => !s.is_infrastructure);
    return (nonInfra.length ? nonInfra : allServices).slice(0, 5);
  }, [allServices]);

  const maxOverviewServiceTraffic = Math.max(
    1,
    ...overviewTopServices.map((s) => s.traffic)
  );

  const filteredMetricTotal = useMemo(() => {
    return (
      filteredServices.reduce((acc, item) => acc + (item[serviceSort] || 0), 0) ||
      0
    );
  }, [filteredServices, serviceSort]);

  const donutData = useMemo(() => {
    if (!filteredServices.length) return { labels: [], series: [] };
    const top = filteredServices.slice(0, 6);
    const rest = filteredServices.slice(6);
    const labels = top.map((s) => s.name);
    const series = top.map((s) => Math.max(0, s[serviceSort] || 0));
    const restSum = rest.reduce((acc, s) => acc + (s[serviceSort] || 0), 0);
    if (restSum > 0) {
      labels.push(t("insights.remaining"));
      series.push(restSum);
    }
    if (series.every((v) => v === 0)) return { labels: [], series: [] };
    return { labels, series };
  }, [filteredServices, serviceSort, t]);

  const formatMetricValue = (value: number, sortKey: ServiceSortKey) => {
    if (sortKey === "traffic") return formatBytes(value, 1);
    if (sortKey === "duration_seconds") return formatDuration(value);
    return String(Math.round(value));
  };

  const servicesDonutOptions: any = {
    chart: {
      type: "donut",
      fontFamily: "inherit",
      background: "transparent",
      animations: { enabled: false },
    },
    labels: donutData.labels,
    colors: DONUT_PALETTE,
    stroke: {
      width: 2,
      colors: [colorMode === "dark" ? "#18181B" : "#FAFAFA"],
    },
    dataLabels: { enabled: false },
    legend: {
      position: "bottom",
      fontSize: "11px",
      labels: { colors: axisColor },
      itemMargin: { horizontal: 6, vertical: 2 },
    },
    plotOptions: {
      pie: {
        donut: {
          size: "68%",
          labels: {
            show: true,
            name: { show: true, fontSize: "11px", color: axisColor },
            value: {
              show: true,
              fontSize: "14px",
              fontWeight: 600,
              color: colorMode === "dark" ? "#FAFAFA" : "#09090B",
              formatter: (val: string) =>
                formatMetricValue(Number(val), serviceSort),
            },
            total: {
              show: true,
              label:
                serviceSort === "traffic"
                  ? t("insights.servicesSortTraffic")
                  : serviceSort === "duration_seconds"
                  ? t("insights.servicesSortTime")
                  : t("insights.servicesSortSessions"),
              fontSize: "11px",
              color: axisColor,
              formatter: () =>
                formatMetricValue(filteredMetricTotal, serviceSort),
            },
          },
        },
      },
    },
    tooltip: {
      y: {
        formatter: (val: number) => formatMetricValue(val, serviceSort),
      },
    },
  };

  const handleExportServicesCsv = () => {
    if (!filteredServices.length) return;
    const headers = [
      "Rank",
      "App / Website",
      "Category",
      "Kind",
      "Traffic (bytes)",
      "Share (%)",
      "Est. Duration (s)",
      "Sessions",
      "Requests",
      "Active Days",
      "Peak Hour",
      "Top Domains",
    ];
    const rows = filteredServices.map((svc, idx) => {
      const share =
        filteredMetricTotal > 0
          ? ((svc[serviceSort] / filteredMetricTotal) * 100).toFixed(1)
          : "0.0";
      const domains = (svc.top_hosts ?? [])
        .map((h) => `${h.host} (${h.hits})`)
        .join("; ");
      return [
        idx + 1,
        svc.name,
        svc.group,
        svc.kind,
        svc.traffic,
        share,
        svc.duration_seconds,
        svc.sessions,
        svc.hits,
        svc.days,
        formatHourSlot(svc.peak_hour),
        domains,
      ]
        .map(escapeCsv)
        .join(",");
    });
    const csv = "\uFEFF" + [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `services-${effectiveUsername || "user"}-${range.start}_${range.end}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // ---- Charts -------------------------------------------------------------
  const activeSleepOptions: any = {
    chart: {
      type: "bar",
      toolbar: { show: false },
      animations: { enabled: false },
      fontFamily: "inherit",
      background: "transparent",
    },
    plotOptions: { bar: { columnWidth: "55%", borderRadius: 4 } },
    dataLabels: { enabled: false },
    grid: { borderColor: gridColor, strokeDashArray: 3 },
    xaxis: {
      categories: jalaliShortDates,
      labels: { style: { colors: axisColor, fontSize: "10px" } },
    },
    yaxis: {
      labels: {
        style: { colors: axisColor, fontSize: "10px" },
        formatter: (v: number) => `${Math.round(v)}h`,
      },
    },
    colors: [colorMode === "dark" ? "#60A5FA" : "#2563EB", "#A78BFA"],
    legend: { labels: { colors: axisColor }, position: "top" },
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
    plotOptions: { bar: { columnWidth: "65%", borderRadius: 4 } },
    dataLabels: { enabled: false },
    grid: { borderColor: gridColor, strokeDashArray: 3 },
    xaxis: {
      categories: Array.from({ length: 24 }, (_, hour) =>
        String(hour).padStart(2, "0")
      ),
      labels: { style: { colors: axisColor, fontSize: "10px" } },
    },
    yaxis: {
      labels: {
        style: { colors: axisColor, fontSize: "10px" },
        formatter: (v: number) => `${Math.round(v)}m`,
      },
    },
    colors: [colorMode === "dark" ? "#60A5FA" : "#2563EB"],
    tooltip: {
      y: { formatter: (v: number) => `${Number(v).toFixed(1)} min` },
    },
  };
  const hourlySeries = [
    {
      name: t("insights.hourlyProfile"),
      data: (data?.hourly_profile.hourly ?? []).map((value) =>
        +value.toFixed(1)
      ),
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
    plotOptions: { bar: { columnWidth: "55%", borderRadius: 4 } },
    dataLabels: { enabled: false },
    grid: { borderColor: gridColor, strokeDashArray: 3 },
    xaxis: {
      categories: jalaliShortDates,
      labels: { style: { colors: axisColor, fontSize: "10px" } },
    },
    yaxis: {
      labels: {
        style: { colors: axisColor, fontSize: "10px" },
        formatter: (v: number) => formatBytes(v, 1),
      },
    },
    colors: ["#10B981"],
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
    grid: { borderColor: gridColor, strokeDashArray: 3 },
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
    colors: [
      colorMode === "dark" ? "#60A5FA" : "#2563EB",
      "#A1A1AA",
      "#A1A1AA",
    ],
    legend: { labels: { colors: axisColor } },
    tooltip: {
      y: { formatter: (v: number) => `${Math.round(Number(v))}%` },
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

  const renderAnomalies = (anomalies: InsightsAnomaly[]) => {
    if (!anomalies.length) {
      return (
        <Text fontSize="sm" color={subtleText}>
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
            borderColor={borderColor}
            bg={cardBg}
            borderRadius="lg"
            px={3}
            py={2}
          >
            <HStack spacing={2}>
              <Badge
                colorScheme={anomaly.severity === "warning" ? "orange" : "blue"}
                variant="subtle"
              >
                {t(anomalyLabelKey[anomaly.kind] || anomaly.kind)}
              </Badge>
              <Text fontSize="xs" fontFamily="mono" dir="ltr">
                {formatTehranDate(anomaly.date)}
              </Text>
            </HStack>
            <Text fontSize="xs" color={subtleText} dir="ltr">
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
        <Text textAlign="center" py={10} color={subtleText}>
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
      <Tabs
        variant="soft-rounded"
        colorScheme="gray"
        index={tabIndex}
        onChange={setTabIndex}
        isLazy
        size="sm"
      >
        <TabList
          overflowX="auto"
          overflowY="hidden"
          gap={1}
          pb={2}
          borderBottomWidth="1px"
          borderColor={borderColor}
        >
          <Tab whiteSpace="nowrap">{t("insights.tab.overview")}</Tab>
          <Tab whiteSpace="nowrap">{t("insights.tab.services")}</Tab>
          <Tab whiteSpace="nowrap">{t("insights.tab.activity")}</Tab>
          <Tab whiteSpace="nowrap">{t("insights.tab.usage")}</Tab>
          <Tab whiteSpace="nowrap">{t("insights.tab.network")}</Tab>
          <Tab whiteSpace="nowrap">{t("insights.tab.forecast")}</Tab>
        </TabList>

        <TabPanels>
          {/* ------------------------------------------------ 0: Overview */}
          <TabPanel px={0} pt={4}>
            <VStack align="stretch" spacing={4}>
              <SimpleGrid columns={{ base: 2, md: 4 }} spacing={2.5}>
                <KpiCard
                  label={t("insights.kpi.activeDays")}
                  value={`${data.meta.days_with_data} / ${data.meta.days}`}
                  hint={t("insights.kpi.days")}
                  ltrValue
                />
                <KpiCard
                  label={t("insights.kpi.sessions")}
                  value={String(data.meta.total_sessions)}
                  hint={formatBytes(data.meta.total_traffic)}
                  ltrValue
                />
                <KpiCard
                  label={t("insights.kpi.avgActive")}
                  value={formatDuration(avgActiveSeconds)}
                  hint={t("insights.kpi.perActiveDay")}
                  ltrValue
                />
                <KpiCard
                  label={t("insights.kpi.regularity")}
                  value={
                    data.sleep_summary.regularity_score !== null
                      ? `${data.sleep_summary.regularity_score}%`
                      : "-"
                  }
                  hint={t("insights.kpi.sleepRegularity")}
                  ltrValue
                />
                <KpiCard
                  label={t("insights.kpi.medianWake")}
                  value={formatMinute(data.sleep_summary.median_wake_minute)}
                  hint={
                    data.sleep_summary.median_wake_minute !== null
                      ? `${formatMinute(
                          data.sleep_summary.wake_p10_minute
                        )} - ${formatMinute(data.sleep_summary.wake_p90_minute)}`
                      : "-"
                  }
                  ltrValue
                />
                <KpiCard
                  label={t("insights.kpi.medianSleepStart")}
                  value={formatMinute(
                    data.sleep_summary.median_sleep_start_minute
                  )}
                  hint={t("insights.kpi.median")}
                  ltrValue
                />
                <KpiCard
                  label={t("insights.kpi.medianSleep")}
                  value={formatDuration(avgSleepSeconds)}
                  hint={t("insights.kpi.perNight")}
                  ltrValue
                />
                <KpiCard
                  label={t("insights.kpi.dataQuality")}
                  value={t(`insights.quality.${data.meta.data_quality}`)}
                  hint={t(`insights.confidence.${data.forecast.confidence}`)}
                />
              </SimpleGrid>

              <Box
                p={3.5}
                rounded="lg"
                borderWidth="1px"
                borderColor={borderColor}
                bg={cardBg}
              >
                <Text fontWeight="semibold" fontSize="sm" mb={2}>
                  {t("insights.dailyActivityChart")}
                </Text>
                <ReactApexChart
                  options={activeSleepOptions}
                  series={activeSleepSeries}
                  type="bar"
                  height={230}
                />
              </Box>

              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                <Box
                  p={3.5}
                  rounded="lg"
                  borderWidth="1px"
                  borderColor={borderColor}
                  bg={cardBg}
                >
                  <Flex
                    justifyContent="space-between"
                    alignItems="center"
                    mb={3}
                  >
                    <Text fontWeight="semibold" fontSize="sm">
                      {t("insights.topServices")}
                    </Text>
                    {allServices.length > 0 && (
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => setTabIndex(1)}
                      >
                        {t("insights.viewAllServices")} →
                      </Button>
                    )}
                  </Flex>
                  {overviewTopServices.length === 0 ? (
                    <Text fontSize="xs" color={subtleText}>
                      {t("insights.servicesNoData")}
                    </Text>
                  ) : (
                    <VStack align="stretch" spacing={2.5}>
                      {overviewTopServices.map((svc) => (
                        <Box key={svc.name}>
                          <Flex
                            justifyContent="space-between"
                            alignItems="center"
                            mb={1}
                            fontSize="xs"
                          >
                            <HStack spacing={1.5} minW={0}>
                              <Badge
                                colorScheme={getServiceBadgeColor(svc)}
                                variant="subtle"
                                fontSize="2xs"
                              >
                                {svc.name}
                              </Badge>
                              <Text color={subtleText} dir="ltr">
                                {formatDuration(svc.duration_seconds)}
                              </Text>
                            </HStack>
                            <Text fontWeight="medium" dir="ltr">
                              {formatBytes(svc.traffic, 1)}
                            </Text>
                          </Flex>
                          <Progress
                            size="xs"
                            borderRadius="full"
                            colorScheme={getServiceBadgeColor(svc)}
                            value={(svc.traffic / maxOverviewServiceTraffic) * 100}
                          />
                        </Box>
                      ))}
                    </VStack>
                  )}
                </Box>

                <Box
                  p={3.5}
                  rounded="lg"
                  borderWidth="1px"
                  borderColor={borderColor}
                  bg={cardBg}
                >
                  <Text fontWeight="semibold" fontSize="sm" mb={3}>
                    {t("insights.riskFlags")}
                  </Text>
                  <Flex wrap="wrap" gap={2}>
                    {(data.forecast.risk_flags ?? []).length ? (
                      data.forecast.risk_flags.map((flag) => (
                        <Badge
                          key={flag}
                          colorScheme="orange"
                          variant="subtle"
                          rounded="full"
                          px={2.5}
                          py={1}
                        >
                          {t(riskLabelKey[flag] || flag)}
                        </Badge>
                      ))
                    ) : (
                      <Text fontSize="sm" color={subtleText}>
                        {t("insights.noRisk")}
                      </Text>
                    )}
                  </Flex>
                </Box>
              </SimpleGrid>
            </VStack>
          </TabPanel>

          {/* --------------------------------------- 1: Apps & Services */}
          <TabPanel px={0} pt={4}>
            <VStack align="stretch" spacing={4}>
              {/* Controls bar */}
              <Flex gap={2} flexWrap="wrap" alignItems="center">
                <InputGroup size="sm" maxW={{ base: "full", md: "230px" }}>
                  <InputLeftElement pointerEvents="none" color={subtleText}>
                    <SearchIcon />
                  </InputLeftElement>
                  <Input
                    value={serviceSearch}
                    onChange={(e) => setServiceSearch(e.target.value)}
                    placeholder={t("insights.servicesSearchPlaceholder")}
                    rounded="md"
                  />
                </InputGroup>

                <Select
                  size="sm"
                  w="155px"
                  rounded="md"
                  value={serviceGroup}
                  onChange={(e) => setServiceGroup(e.target.value)}
                >
                  <option value="all">{t("insights.group.all")}</option>
                  {availableGroups.map((g) => (
                    <option key={g} value={g}>
                      {t(`insights.group.${g}`)}
                    </option>
                  ))}
                </Select>

                <ButtonGroup size="xs" isAttached variant="outline">
                  <Button
                    variant={serviceSort === "traffic" ? "solid" : "outline"}
                    colorScheme={serviceSort === "traffic" ? "primary" : "gray"}
                    onClick={() => setServiceSort("traffic")}
                  >
                    {t("insights.servicesSortTraffic")}
                  </Button>
                  <Button
                    variant={
                      serviceSort === "duration_seconds" ? "solid" : "outline"
                    }
                    colorScheme={
                      serviceSort === "duration_seconds" ? "primary" : "gray"
                    }
                    onClick={() => setServiceSort("duration_seconds")}
                  >
                    {t("insights.servicesSortTime")}
                  </Button>
                  <Button
                    variant={serviceSort === "sessions" ? "solid" : "outline"}
                    colorScheme={
                      serviceSort === "sessions" ? "primary" : "gray"
                    }
                    onClick={() => setServiceSort("sessions")}
                  >
                    {t("insights.servicesSortSessions")}
                  </Button>
                </ButtonGroup>

                <HStack spacing={2} ms={{ base: 0, md: "auto" }}>
                  {infraCount > 0 && (
                    <HStack spacing={1.5}>
                      <Switch
                        id="insights-show-infra"
                        size="sm"
                        isChecked={showInfra}
                        onChange={(e) => setShowInfra(e.target.checked)}
                      />
                      <Text
                        as="label"
                        htmlFor="insights-show-infra"
                        fontSize="xs"
                        color={subtleText}
                        cursor="pointer"
                        userSelect="none"
                        whiteSpace="nowrap"
                      >
                        {t("insights.servicesShowInfra", { count: infraCount })}
                      </Text>
                    </HStack>
                  )}

                  <Button
                    size="xs"
                    variant="outline"
                    leftIcon={<ExportIcon />}
                    isDisabled={filteredServices.length === 0}
                    onClick={handleExportServicesCsv}
                  >
                    {t("insights.servicesExportCsv")}
                  </Button>
                </HStack>
              </Flex>

              {filteredServices.length === 0 ? (
                <Center
                  py={12}
                  rounded="lg"
                  borderWidth="1px"
                  borderColor={borderColor}
                  bg={cardBg}
                >
                  <Text fontSize="sm" color={subtleText}>
                    {t("insights.servicesNoData")}
                  </Text>
                </Center>
              ) : (
                <>
                  {/* Donut + Top Highlights */}
                  <Grid
                    templateColumns={{ base: "1fr", lg: "2fr 3fr" }}
                    gap={4}
                  >
                    <Box
                      p={3.5}
                      rounded="lg"
                      borderWidth="1px"
                      borderColor={borderColor}
                      bg={cardBg}
                    >
                      <Text fontWeight="semibold" fontSize="sm" mb={2}>
                        {t("insights.servicesChartTitle")}
                      </Text>
                      {donutData.series.length > 0 ? (
                        <ReactApexChart
                          options={servicesDonutOptions}
                          series={donutData.series}
                          type="donut"
                          height={250}
                        />
                      ) : (
                        <Center h="220px">
                          <Text fontSize="xs" color={subtleText}>
                            {t("insights.servicesNoData")}
                          </Text>
                        </Center>
                      )}
                    </Box>

                    <Box
                      p={3.5}
                      rounded="lg"
                      borderWidth="1px"
                      borderColor={borderColor}
                      bg={cardBg}
                    >
                      <Text fontWeight="semibold" fontSize="sm" mb={3}>
                        {t("insights.servicesTopHighlights")}
                      </Text>
                      <VStack align="stretch" spacing={3}>
                        {filteredServices.slice(0, 5).map((svc, idx) => {
                          const metricVal = svc[serviceSort] || 0;
                          const sharePct =
                            filteredMetricTotal > 0
                              ? (metricVal / filteredMetricTotal) * 100
                              : 0;
                          const color = getServiceBadgeColor(svc);
                          return (
                            <Box key={svc.name}>
                              <Flex
                                justifyContent="space-between"
                                alignItems="center"
                                mb={1}
                                gap={2}
                                flexWrap="wrap"
                              >
                                <HStack spacing={2} minW={0}>
                                  <Text
                                    fontSize="xs"
                                    color={subtleText}
                                    fontWeight="semibold"
                                    w="16px"
                                  >
                                    {idx + 1}.
                                  </Text>
                                  <Badge
                                    colorScheme={color}
                                    variant="subtle"
                                    fontSize="xs"
                                    px={2}
                                    py={0.5}
                                  >
                                    {svc.name}
                                  </Badge>
                                  <Text fontSize="xs" color={subtleText}>
                                    {t(`insights.group.${svc.group}`)}
                                  </Text>
                                </HStack>
                                <HStack
                                  spacing={2.5}
                                  fontSize="xs"
                                  dir="ltr"
                                  flexShrink={0}
                                >
                                  <Text fontWeight="semibold">
                                    {formatBytes(svc.traffic, 1)}
                                  </Text>
                                  <Text color={subtleText}>
                                    {formatDuration(svc.duration_seconds)}
                                  </Text>
                                  <Badge variant="outline" fontSize="2xs">
                                    {sharePct.toFixed(1)}%
                                  </Badge>
                                </HStack>
                              </Flex>
                              <Progress
                                size="xs"
                                borderRadius="full"
                                colorScheme={color}
                                value={sharePct}
                              />
                            </Box>
                          );
                        })}
                      </VStack>
                    </Box>
                  </Grid>

                  {/* Full Ranked Expandable Table */}
                  <Box
                    overflowX="auto"
                    borderWidth="1px"
                    borderColor={borderColor}
                    rounded="lg"
                  >
                    <Table size="sm" variant="simple">
                      <Thead>
                        <Tr>
                          <Th w="28px" px={2} />
                          <Th w="36px">#</Th>
                          <Th>{t("insights.serviceName")}</Th>
                          <Th>{t("insights.share")}</Th>
                          <Th isNumeric>{t("insights.traffic")}</Th>
                          <Th isNumeric>{t("insights.estTime")}</Th>
                          <Th isNumeric>{t("insights.sessions")}</Th>
                          <Th isNumeric>{t("insights.days")}</Th>
                          <Th>{t("insights.peakHour")}</Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {filteredServices.map((svc, idx) => {
                          const isExpanded = !!expandedServices[svc.name];
                          const color = getServiceBadgeColor(svc);
                          const metricVal = svc[serviceSort] || 0;
                          const sharePct =
                            filteredMetricTotal > 0
                              ? (metricVal / filteredMetricTotal) * 100
                              : 0;
                          const hasHosts = (svc.top_hosts ?? []).length > 0;

                          return (
                            <Fragment key={svc.name}>
                              <Tr
                                cursor={hasHosts ? "pointer" : "default"}
                                _hover={hasHosts ? { bg: rowHoverBg } : undefined}
                                onClick={() =>
                                  hasHosts &&
                                  setExpandedServices((prev) => ({
                                    ...prev,
                                    [svc.name]: !prev[svc.name],
                                  }))
                                }
                              >
                                <Td px={2} color={subtleText}>
                                  {hasHosts ? (
                                    isExpanded ? (
                                      <ExpandDownIcon />
                                    ) : (
                                      <ExpandRightIcon />
                                    )
                                  ) : null}
                                </Td>
                                <Td color={subtleText} fontSize="xs">
                                  {idx + 1}
                                </Td>
                                <Td whiteSpace="nowrap">
                                  <HStack spacing={2}>
                                    <Badge
                                      colorScheme={color}
                                      variant="subtle"
                                      fontSize="xs"
                                      px={2}
                                      py={0.5}
                                    >
                                      {svc.name}
                                    </Badge>
                                    <Text fontSize="xs" color={subtleText}>
                                      {t(`insights.group.${svc.group}`)}
                                    </Text>
                                    <Badge
                                      variant="outline"
                                      colorScheme="gray"
                                      fontSize="2xs"
                                    >
                                      {t(`insights.kind.${svc.kind}`)}
                                    </Badge>
                                  </HStack>
                                </Td>
                                <Td minW="120px">
                                  <HStack spacing={2} dir="ltr">
                                    <Progress
                                      flex={1}
                                      size="xs"
                                      borderRadius="full"
                                      colorScheme={color}
                                      value={sharePct}
                                    />
                                    <Text
                                      fontSize="xs"
                                      color={subtleText}
                                      w="38px"
                                      textAlign="end"
                                    >
                                      {sharePct.toFixed(1)}%
                                    </Text>
                                  </HStack>
                                </Td>
                                <Td isNumeric whiteSpace="nowrap">
                                  <Text fontSize="xs" fontWeight="semibold" dir="ltr">
                                    {formatBytes(svc.traffic, 1)}
                                  </Text>
                                </Td>
                                <Td isNumeric whiteSpace="nowrap">
                                  <Text fontSize="xs" dir="ltr">
                                    {formatDuration(svc.duration_seconds)}
                                  </Text>
                                </Td>
                                <Td isNumeric whiteSpace="nowrap">
                                  <Text fontSize="xs" dir="ltr">
                                    {svc.sessions}
                                    {svc.hits > svc.sessions && (
                                      <Text
                                        as="span"
                                        color={subtleText}
                                        fontSize="2xs"
                                      >
                                        {" "}
                                        ({svc.hits})
                                      </Text>
                                    )}
                                  </Text>
                                </Td>
                                <Td isNumeric fontSize="xs">
                                  {svc.days}
                                </Td>
                                <Td whiteSpace="nowrap">
                                  <Text
                                    fontSize="xs"
                                    fontFamily="mono"
                                    color={subtleText}
                                    dir="ltr"
                                  >
                                    {formatHourSlot(svc.peak_hour)}
                                  </Text>
                                </Td>
                              </Tr>

                              {isExpanded && hasHosts && (
                                <Tr bg={detailBg}>
                                  <Td colSpan={9} py={3} px={6}>
                                    <Text
                                      fontSize="xs"
                                      color={subtleText}
                                      mb={2}
                                    >
                                      {t("insights.underlyingDomains")}
                                    </Text>
                                    <Wrap spacing={2}>
                                      {svc.top_hosts.map((h) => (
                                        <WrapItem key={h.host}>
                                          <HStack
                                            spacing={2}
                                            px={2.5}
                                            py={1}
                                            rounded="md"
                                            bg={chipBg}
                                            borderWidth="1px"
                                            borderColor={borderColor}
                                            fontSize="xs"
                                            dir="ltr"
                                          >
                                            <Text fontFamily="mono">
                                              {h.host}
                                            </Text>
                                            <Text color={subtleText}>
                                              {formatBytes(h.traffic, 1)}
                                            </Text>
                                            <Badge
                                              variant="subtle"
                                              colorScheme="gray"
                                              fontSize="2xs"
                                            >
                                              ×{h.hits}
                                            </Badge>
                                          </HStack>
                                        </WrapItem>
                                      ))}
                                    </Wrap>
                                  </Td>
                                </Tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </Tbody>
                    </Table>
                  </Box>
                </>
              )}
            </VStack>
          </TabPanel>

          {/* --------------------------------------- 2: Activity & Sleep */}
          <TabPanel px={0} pt={4}>
            <VStack align="stretch" spacing={5}>
              <Box
                p={3.5}
                rounded="lg"
                borderWidth="1px"
                borderColor={borderColor}
                bg={cardBg}
              >
                <Text fontWeight="semibold" fontSize="sm" mb={1}>
                  {t("insights.weekdayHeatmap")}
                </Text>
                <Text fontSize="xs" color={subtleText} mb={2.5}>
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
                      <Text
                        key={hour}
                        fontSize="9px"
                        textAlign="center"
                        color={subtleText}
                      >
                        {String(hour).padStart(2, "0")}
                      </Text>
                    ))}
                    {WEEKDAY_ORDER.map((weekday) => (
                      <Fragment key={weekday}>
                        <Text
                          fontSize="xs"
                          color={subtleText}
                          textAlign="right"
                          pr={1}
                        >
                          {t(`insights.weekdays.${weekday}`)}
                        </Text>
                        {(
                          data.hourly_profile.weekday_heatmap[weekday] ?? []
                        ).map((minutes, hour) => {
                          const intensity = Math.min(1, minutes / heatmapMax);
                          return (
                            <Box
                              key={`${weekday}-${hour}`}
                              w="22px"
                              h="18px"
                              borderRadius="3px"
                              title={`${t(
                                `insights.weekdays.${weekday}`
                              )} ${String(hour).padStart(
                                2,
                                "0"
                              )}:00 — ${minutes.toFixed(0)} min`}
                              bg={
                                minutes <= 0
                                  ? colorMode === "dark"
                                    ? "whiteAlpha.100"
                                    : "zinc.200"
                                  : `rgba(37, 99, 235, ${
                                      0.18 + intensity * 0.82
                                    })`
                              }
                            />
                          );
                        })}
                      </Fragment>
                    ))}
                  </Box>
                </Box>
              </Box>

              <Grid templateColumns={{ base: "1fr", lg: "1fr 1fr" }} gap={4}>
                <Box
                  p={3.5}
                  rounded="lg"
                  borderWidth="1px"
                  borderColor={borderColor}
                  bg={cardBg}
                >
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
                <Box
                  p={3.5}
                  rounded="lg"
                  borderWidth="1px"
                  borderColor={borderColor}
                  bg={cardBg}
                >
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
                <Box
                  overflowX="auto"
                  maxH="360px"
                  overflowY="auto"
                  borderWidth="1px"
                  borderColor={borderColor}
                  rounded="lg"
                >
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
                          <Td whiteSpace="nowrap" fontFamily="mono" fontSize="xs" dir="ltr">
                            {formatTehranDate(item.date)}
                          </Td>
                          <Td whiteSpace="nowrap" fontFamily="mono" fontSize="xs" dir="ltr">
                            {item.wake_up_at
                              ? formatTehranShortDateTime(item.wake_up_at)
                              : "-"}
                          </Td>
                          <Td>
                            {item.sleep_intervals.length ? (
                              <VStack align="flex-start" spacing={0.5}>
                                {item.sleep_intervals.map((interval, index) => (
                                  <Text
                                    key={index}
                                    fontSize="xs"
                                    fontFamily="mono"
                                    whiteSpace="nowrap"
                                    dir="ltr"
                                  >
                                    {formatTehranShortDateTime(
                                      interval.sleep_started_at
                                    )}{" "}
                                    →{" "}
                                    {formatTehranShortDateTime(
                                      interval.sleep_ended_at
                                    )}
                                  </Text>
                                ))}
                              </VStack>
                            ) : (
                              "-"
                            )}
                          </Td>
                          <Td isNumeric whiteSpace="nowrap" fontSize="xs" dir="ltr">
                            {formatDuration(item.sleep_seconds)}
                          </Td>
                          <Td isNumeric whiteSpace="nowrap" fontSize="xs" dir="ltr">
                            {formatDuration(item.active_seconds)}
                          </Td>
                          <Td isNumeric fontSize="xs">
                            {item.session_count}
                          </Td>
                          <Td isNumeric whiteSpace="nowrap" fontSize="xs" dir="ltr">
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

          {/* ----------------------------------- 3: Usage & Destinations */}
          <TabPanel px={0} pt={4}>
            <VStack align="stretch" spacing={5}>
              <Box
                p={3.5}
                rounded="lg"
                borderWidth="1px"
                borderColor={borderColor}
                bg={cardBg}
              >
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
                <Box
                  overflowX="auto"
                  borderWidth="1px"
                  borderColor={borderColor}
                  rounded="lg"
                >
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
                          <Td fontSize="xs" color={subtleText}>
                            {index + 1}
                          </Td>
                          <Td fontWeight="medium" fontFamily="mono" fontSize="xs" dir="ltr">
                            {dest.host}
                          </Td>
                          <Td>
                            <Badge
                              colorScheme={
                                SERVICE_NAME_COLORS[dest.category] || "purple"
                              }
                              variant="subtle"
                              fontSize="2xs"
                            >
                              {dest.category}
                            </Badge>
                          </Td>
                          <Td isNumeric fontSize="xs">
                            {dest.sessions}
                          </Td>
                          <Td isNumeric fontSize="xs" dir="ltr">
                            {formatBytes(dest.traffic, 1)}
                          </Td>
                          <Td isNumeric fontSize="xs" dir="ltr">
                            {formatDuration(dest.duration_seconds)}
                          </Td>
                          <Td isNumeric fontSize="xs">
                            {dest.days}
                          </Td>
                        </Tr>
                      ))}
                    </Tbody>
                  </Table>
                </Box>
              </Box>
            </VStack>
          </TabPanel>

          {/* --------------------------------------- 4: Network & Devices */}
          <TabPanel px={0} pt={4}>
            <VStack align="stretch" spacing={5}>
              <Box>
                <Text fontWeight="semibold" fontSize="sm" mb={2}>
                  {t("insights.ips")}
                </Text>
                {(data.top_ips ?? []).length === 0 ? (
                  <Box
                    p={4}
                    rounded="lg"
                    borderWidth="1px"
                    borderColor={borderColor}
                    bg={cardBg}
                  >
                    <Text fontSize="xs" color={subtleText}>
                      {t("insights.noExternalIps")}
                    </Text>
                  </Box>
                ) : (
                  <Box
                    overflowX="auto"
                    borderWidth="1px"
                    borderColor={borderColor}
                    rounded="lg"
                  >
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
                            <Td fontWeight="medium" fontFamily="mono" fontSize="xs" dir="ltr">
                              {item.ip_address}
                            </Td>
                            <Td isNumeric fontSize="xs">
                              {item.sessions}
                            </Td>
                            <Td isNumeric fontSize="xs" dir="ltr">
                              {formatBytes(item.traffic, 1)}
                            </Td>
                            <Td whiteSpace="nowrap" fontFamily="mono" fontSize="xs" dir="ltr">
                              {formatLocalDateTime(item.first_seen)}
                            </Td>
                            <Td whiteSpace="nowrap" fontFamily="mono" fontSize="xs" dir="ltr">
                              {formatLocalDateTime(item.last_seen)}
                            </Td>
                          </Tr>
                        ))}
                      </Tbody>
                    </Table>
                  </Box>
                )}
              </Box>

              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                <Box>
                  <Text fontWeight="semibold" fontSize="sm" mb={2}>
                    {t("insights.userAgents")}
                  </Text>
                  <VStack align="stretch" spacing={2}>
                    {(data.user_agents ?? []).map((item) => (
                      <HStack
                        key={item.user_agent}
                        borderWidth="1px"
                        borderColor={borderColor}
                        bg={cardBg}
                        borderRadius="lg"
                        px={3}
                        py={2}
                        justifyContent="space-between"
                      >
                        <Text
                          fontSize="xs"
                          fontFamily="mono"
                          noOfLines={2}
                          title={item.user_agent}
                          dir="ltr"
                        >
                          {item.user_agent}
                        </Text>
                        <Text
                          fontSize="xs"
                          color={subtleText}
                          whiteSpace="nowrap"
                          dir="ltr"
                        >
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
                        borderColor={borderColor}
                        bg={cardBg}
                        borderRadius="lg"
                        px={3}
                        py={2}
                        justifyContent="space-between"
                      >
                        <Text fontSize="sm">
                          {item.node_id
                            ? `Node #${item.node_id}`
                            : t("insights.directNode")}
                        </Text>
                        <Text fontSize="xs" color={subtleText} dir="ltr">
                          {item.sessions} · {formatBytes(item.traffic, 1)}
                        </Text>
                      </HStack>
                    ))}
                  </VStack>
                </Box>
              </SimpleGrid>
            </VStack>
          </TabPanel>

          {/* ----------------------------------------------- 5: Forecast */}
          <TabPanel px={0} pt={4}>
            <VStack align="stretch" spacing={5}>
              <HStack justifyContent="space-between" flexWrap="wrap" gap={2}>
                <HStack>
                  <Text fontWeight="semibold">
                    {t("insights.forecastTitle")}
                  </Text>
                  <Badge
                    colorScheme={confidenceColor(data.forecast.confidence)}
                    variant="subtle"
                  >
                    {t(`insights.confidence.${data.forecast.confidence}`)}
                  </Badge>
                </HStack>
                <Text fontSize="xs" color={subtleText}>
                  {t("insights.forecastMethod", {
                    method: data.forecast.method,
                  })}
                </Text>
              </HStack>

              {!data.forecast.data_sufficient && (
                <Box
                  borderWidth="1px"
                  borderColor="orange.300"
                  bg="orange.50"
                  _dark={{ bg: "orange.900", borderColor: "orange.600" }}
                  borderRadius="lg"
                  px={3}
                  py={2}
                >
                  <Text fontSize="sm">{t("insights.insufficientData")}</Text>
                </Box>
              )}

              {data.forecast.online_probability.length > 0 && (
                <Box
                  p={3.5}
                  rounded="lg"
                  borderWidth="1px"
                  borderColor={borderColor}
                  bg={cardBg}
                >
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
                          data.forecast.next_wake.p10 ||
                            data.forecast.next_wake.median
                        )} - ${formatTehranTime(
                          data.forecast.next_wake.p90 ||
                            data.forecast.next_wake.median
                        )}`
                      : t("insights.insufficientData")
                  }
                  ltrValue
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
                          data.forecast.next_sleep.p10 ||
                            data.forecast.next_sleep.median
                        )} - ${formatTehranTime(
                          data.forecast.next_sleep.p90 ||
                            data.forecast.next_sleep.median
                        )}`
                      : t("insights.insufficientData")
                  }
                  ltrValue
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
                  ltrValue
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
                        <Badge
                          key={flag}
                          colorScheme="orange"
                          variant="subtle"
                          rounded="full"
                          px={2.5}
                          py={1}
                        >
                          {t(riskLabelKey[flag] || flag)}
                        </Badge>
                      ))
                    ) : (
                      <Text fontSize="sm" color={subtleText}>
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
        <ModalHeader pt={6} pb={3}>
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
                  rounded="md"
                  placeholder={t("insights.selectUser")}
                  value={effectiveUsername ?? ""}
                  onChange={(event) =>
                    setSelectedUser(event.target.value || null)
                  }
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
                icon={<RefreshIcon />}
              />
            </HStack>
          </HStack>
        </ModalHeader>
        <ModalCloseButton mt={3} />
        <ModalBody pb={6}>
          <VStack align="stretch" spacing={3}>
            <Flex
              gap={2}
              flexWrap="wrap"
              align="center"
              justifyContent="space-between"
            >
              <ButtonGroup
                size="xs"
                isAttached
                variant="outline"
                flexWrap="wrap"
              >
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
              <Text fontSize="xs" color={subtleText}>
                {t("insights.rangeSummary", {
                  start: formatTehranDate(data.meta.start_date),
                  end: formatTehranDate(data.meta.end_date),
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
