import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  Badge,
  Box,
  Button,
  Center,
  chakra,
  Flex,
  HStack,
  Input,
  InputGroup,
  InputLeftElement,
  Menu,
  MenuButton,
  MenuItem,
  MenuList,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
  ModalOverlay,
  Select,
  SimpleGrid,
  Spinner,
  Switch,
  Table,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tooltip,
  Tr,
  useColorModeValue,
  useToast,
  VStack,
  Wrap,
  WrapItem,
} from "@chakra-ui/react";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  MagnifyingGlassIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { useDashboard } from "contexts/DashboardContext";
import dayjs from "dayjs";
import { FC, Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "react-query";
import { fetch } from "service/http";
import {
  DeleteSessionsResponse,
  UserSession,
  UserSessionsResponse,
} from "types/Session";
import {
  formatDuration,
  formatUtcDate,
  formatUtcDateTime,
  formatUtcShortDateTime,
  formatUtcTime,
} from "utils/dateFormatter";
import { formatBytes } from "utils/formatByte";
import { Icon } from "./Icon";

const SessionsIcon = chakra(ClockIcon, {
  baseStyle: { w: 5, h: 5 },
});

const SmallIcon = (Component: typeof ClockIcon) =>
  chakra(Component, { baseStyle: { w: 4, h: 4 } });

const SearchIcon = SmallIcon(MagnifyingGlassIcon);
const RefreshIcon = SmallIcon(ArrowPathIcon);
const ExportIcon = SmallIcon(ArrowDownTrayIcon);
const CleanIcon = SmallIcon(TrashIcon);
const ExpandRightIcon = SmallIcon(ChevronRightIcon);
const ExpandDownIcon = SmallIcon(ChevronDownIcon);

type OnlineFilter = "all" | "online" | "offline";
type TimeRangeFilter = "24h" | "7d" | "30d" | "all";
type CleanupMode = "noise" | "offline" | "older30d";

const PAGE_STEP = 50;
const MAX_LIMIT = 500;

const SERVICE_COLORS: Record<string, string> = {
  Instagram: "pink",
  Meta: "blue",
  WhatsApp: "green",
  Telegram: "cyan",
  YouTube: "red",
  Apple: "gray",
  Google: "teal",
  OpenAI: "teal",
  GitHub: "purple",
  Discord: "purple",
  "X / Twitter": "gray",
  Spotify: "green",
  Microsoft: "blue",
  Cloudflare: "orange",
  AWS: "orange",
  DNS: "yellow",
};

const getServiceColor = (service?: string | null): string => {
  if (!service) return "gray";
  return SERVICE_COLORS[service] || "gray";
};

const computeSessionDuration = (session: UserSession): number => {
  if (session.is_online) {
    return Math.max(
      session.duration_seconds ?? 0,
      dayjs.utc().diff(dayjs.utc(session.connected_at), "second")
    );
  }
  return (
    session.duration_seconds ??
    Math.max(
      0,
      dayjs
        .utc(session.disconnected_at || session.last_seen_at)
        .diff(dayjs.utc(session.connected_at), "second")
    )
  );
};

const escapeCsv = (value: unknown): string => {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const SessionsModal: FC = () => {
  const { isShowingSessions, sessionsUsername, onShowingSessions } =
    useDashboard();
  const { t } = useTranslation();
  const toast = useToast();

  const [onlineFilter, setOnlineFilter] = useState<OnlineFilter>("all");
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>("7d");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [includeNoise, setIncludeNoise] = useState(false);
  const [limit, setLimit] = useState(PAGE_STEP);
  const [offset, setOffset] = useState(0);
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});
  const [cleanupMode, setCleanupMode] = useState<CleanupMode | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const cardBg = useColorModeValue("zinc.50", "zinc.900");
  const borderColor = useColorModeValue("zinc.200", "zinc.800");
  const subtleText = useColorModeValue("zinc.500", "zinc.400");
  const dayBg = useColorModeValue("zinc.100", "whiteAlpha.50");
  const detailBg = useColorModeValue("zinc.50", "whiteAlpha.50");
  const rowHoverBg = useColorModeValue("zinc.50", "whiteAlpha.50");
  const chipBg = useColorModeValue("white", "zinc.800");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setLimit(PAGE_STEP);
    setOffset(0);
    setExpandedIds({});
  }, [sessionsUsername, onlineFilter, timeRange, debouncedSearch, includeNoise]);

  const startIso = useMemo(() => {
    if (timeRange === "all") return "";
    const hours =
      timeRange === "24h" ? 24 : timeRange === "7d" ? 24 * 7 : 24 * 30;
    return dayjs.utc().subtract(hours, "hour").toISOString();
  }, [timeRange]);

  const requestQuery = useMemo(() => {
    const q: Record<string, string | number | boolean> = {
      limit,
      offset,
      include_noise: includeNoise,
    };
    if (onlineFilter === "online") q.is_online = true;
    if (onlineFilter === "offline") q.is_online = false;
    if (startIso) q.start = startIso;
    if (debouncedSearch) q.search = debouncedSearch;
    return q;
  }, [limit, offset, includeNoise, onlineFilter, startIso, debouncedSearch]);

  const endpoint = sessionsUsername
    ? `/user/${encodeURIComponent(sessionsUsername)}/sessions`
    : "/users/sessions";

  const { data, isLoading, isError, isFetching, refetch } =
    useQuery<UserSessionsResponse>(
      [
        "user-sessions",
        sessionsUsername ?? "all",
        onlineFilter,
        timeRange,
        debouncedSearch,
        includeNoise,
        limit,
        offset,
      ],
      () => fetch(endpoint, { query: requestQuery }),
      {
        enabled: isShowingSessions,
        refetchInterval: isShowingSessions ? 15000 : false,
        keepPreviousData: true,
      }
    );

  const onClose = () => {
    onShowingSessions(false, null);
    setOnlineFilter("all");
    setTimeRange("7d");
    setSearchInput("");
    setDebouncedSearch("");
    setIncludeNoise(false);
    setLimit(PAGE_STEP);
    setOffset(0);
    setExpandedIds({});
    setCleanupMode(null);
  };

  const sessions = data?.sessions ?? [];
  const total = data?.total ?? sessions.length;
  const summary = data?.summary;
  const showIpColumn = summary ? summary.has_real_ip : true;

  const fallbackSummary = useMemo(() => {
    let onlineCount = 0;
    let totalTraffic = 0;
    let totalDuration = 0;
    for (const s of sessions) {
      if (s.is_online) onlineCount += 1;
      totalTraffic += s.used_traffic || 0;
      totalDuration += computeSessionDuration(s);
    }
    return {
      online_count: onlineCount,
      total_sessions: total,
      total_traffic: totalTraffic,
      total_duration_seconds: totalDuration,
    };
  }, [sessions, total]);

  const kpi = summary ?? fallbackSummary;

  const groupedByDay = useMemo(() => {
    const groups: {
      day: string;
      traffic: number;
      items: UserSession[];
    }[] = [];
    const map = new Map<string, number>();

    for (const session of sessions) {
      const day = formatUtcDate(session.connected_at);
      const existingIdx = map.get(day);
      if (existingIdx === undefined) {
        map.set(day, groups.length);
        groups.push({
          day,
          traffic: session.used_traffic || 0,
          items: [session],
        });
      } else {
        groups[existingIdx].items.push(session);
        groups[existingIdx].traffic += session.used_traffic || 0;
      }
    }
    return groups;
  }, [sessions]);

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleExportCsv = () => {
    if (!sessions.length) return;
    const headers = [
      "ID",
      "Username",
      "Status",
      "IP Address",
      "Local Tunnel",
      "Service",
      "Primary Destination",
      "Top Destinations",
      "Inbound",
      "Outbound",
      "Protocol",
      "Network",
      "Node",
      "Connected At (Tehran)",
      "Disconnected At (Tehran)",
      "Duration (s)",
      "Connections",
      "Traffic (bytes)",
      "Client User-Agent",
    ];
    const rows = sessions.map((s) => {
      const destList = (s.destinations ?? [])
        .map((d) => `${d.host} (${d.count})`)
        .join("; ");
      return [
        s.id,
        s.username,
        s.is_online ? "Online" : "Offline",
        s.ip_address || "",
        s.is_local_ip ? "Yes" : "No",
        s.service || "",
        s.destination || "",
        destList,
        s.inbound_tag || "",
        s.outbound_tag || "",
        s.protocol || "",
        s.network || "",
        s.node_name || (s.node_id ? `#${s.node_id}` : "Master"),
        formatUtcDateTime(s.connected_at),
        s.disconnected_at
          ? formatUtcDateTime(s.disconnected_at)
          : s.is_online
          ? "Still online"
          : "",
        computeSessionDuration(s),
        s.connection_count ?? 0,
        s.used_traffic || 0,
        s.client_user_agent || "",
      ]
        .map(escapeCsv)
        .join(",");
    });

    const csv = "\uFEFF" + [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = sessionsUsername ? sessionsUsername : "all-users";
    a.href = url;
    a.download = `sessions-${slug}-${dayjs().format("YYYYMMDD-HHmm")}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleConfirmCleanup = async () => {
    if (!cleanupMode) return;
    setIsDeleting(true);
    try {
      const query: Record<string, string | number | boolean> = {
        offline_only: true,
      };
      if (cleanupMode === "noise") query.noise_only = true;
      if (cleanupMode === "older30d") query.older_than_days = 30;

      const res = await fetch<DeleteSessionsResponse>(endpoint, {
        method: "DELETE",
        query,
      });
      toast({
        title: t("sessions.deletedSuccess", { count: res?.deleted ?? 0 }),
        status: "success",
        duration: 3000,
        isClosable: true,
      });
      setCleanupMode(null);
      setOffset(0);
      refetch();
    } catch {
      toast({
        title: t("sessions.deleteError"),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const columnCount =
    7 + (!sessionsUsername ? 1 : 0) + (showIpColumn ? 1 : 0);

  const canLoadMore = offset + sessions.length < total && limit < MAX_LIMIT;
  const hasNextPage = offset + sessions.length < total && limit >= MAX_LIMIT;
  const hasPrevPage = offset > 0;

  return (
    <>
      <Modal
        isOpen={isShowingSessions}
        onClose={onClose}
        size="6xl"
        scrollBehavior="inside"
      >
        <ModalOverlay bg="blackAlpha.300" backdropFilter="blur(10px)" />
        <ModalContent mx="3" w="full">
          <ModalHeader pt={6} pb={3}>
            <Flex
              gap={3}
              justifyContent="space-between"
              alignItems="center"
              flexWrap="wrap"
              pr={8}
            >
              <HStack>
                <Icon color="primary">
                  <SessionsIcon color="white" />
                </Icon>
                <Text fontWeight="semibold" fontSize="lg">
                  {sessionsUsername
                    ? `${t("sessions.title")}: ${sessionsUsername}`
                    : t("sessions.allTitle")}
                </Text>
              </HStack>

              <HStack spacing={2} flexWrap="wrap">
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<ExportIcon />}
                  isDisabled={sessions.length === 0}
                  onClick={handleExportCsv}
                >
                  {t("sessions.exportCsv")}
                </Button>

                <Menu>
                  <MenuButton
                    as={Button}
                    size="sm"
                    variant="outline"
                    leftIcon={<CleanIcon />}
                  >
                    {t("sessions.cleanup")}
                  </MenuButton>
                  <MenuList fontSize="sm">
                    <MenuItem onClick={() => setCleanupMode("noise")}>
                      {t("sessions.cleanNoise")}
                    </MenuItem>
                    <MenuItem onClick={() => setCleanupMode("older30d")}>
                      {t("sessions.cleanOlder30d")}
                    </MenuItem>
                    <MenuItem
                      color="red.400"
                      onClick={() => setCleanupMode("offline")}
                    >
                      {t("sessions.cleanOffline")}
                    </MenuItem>
                  </MenuList>
                </Menu>

                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<RefreshIcon />}
                  isLoading={isFetching}
                  onClick={() => refetch()}
                >
                  {t("sessions.refresh")}
                </Button>
              </HStack>
            </Flex>
          </ModalHeader>
          <ModalCloseButton mt={3} />

          <ModalBody pb={6}>
            <VStack align="stretch" spacing={4}>
              {/* KPI Summary Strip */}
              <SimpleGrid columns={{ base: 2, md: 4 }} spacing={3}>
                <Box
                  p={3}
                  rounded="lg"
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                >
                  <Text fontSize="xs" color={subtleText} mb={1}>
                    {t("sessions.kpiOnline")}
                  </Text>
                  <HStack spacing={2}>
                    <Box
                      w={2}
                      h={2}
                      rounded="full"
                      bg={kpi.online_count > 0 ? "green.400" : "gray.400"}
                    />
                    <Text fontSize="xl" fontWeight="semibold">
                      {kpi.online_count}
                    </Text>
                  </HStack>
                </Box>

                <Box
                  p={3}
                  rounded="lg"
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                >
                  <Text fontSize="xs" color={subtleText} mb={1}>
                    {t("sessions.kpiSessions")}
                  </Text>
                  <Text fontSize="xl" fontWeight="semibold">
                    {kpi.total_sessions}
                  </Text>
                </Box>

                <Box
                  p={3}
                  rounded="lg"
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                >
                  <Text fontSize="xs" color={subtleText} mb={1}>
                    {t("sessions.kpiTraffic")}
                  </Text>
                  <Text fontSize="xl" fontWeight="semibold" dir="ltr" textAlign="start">
                    {formatBytes(kpi.total_traffic || 0)}
                  </Text>
                </Box>

                <Box
                  p={3}
                  rounded="lg"
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                >
                  <Text fontSize="xs" color={subtleText} mb={1}>
                    {t("sessions.kpiDuration")}
                  </Text>
                  <Text fontSize="xl" fontWeight="semibold" dir="ltr" textAlign="start">
                    {formatDuration(kpi.total_duration_seconds || 0)}
                  </Text>
                </Box>
              </SimpleGrid>

              {/* Filter Bar */}
              <Flex gap={2} flexWrap="wrap" alignItems="center">
                <InputGroup size="sm" maxW={{ base: "full", md: "260px" }}>
                  <InputLeftElement pointerEvents="none" color={subtleText}>
                    <SearchIcon />
                  </InputLeftElement>
                  <Input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder={t("sessions.searchPlaceholder")}
                    rounded="md"
                  />
                </InputGroup>

                <Select
                  size="sm"
                  w="135px"
                  rounded="md"
                  value={timeRange}
                  onChange={(e) =>
                    setTimeRange(e.target.value as TimeRangeFilter)
                  }
                >
                  <option value="24h">{t("sessions.range24h")}</option>
                  <option value="7d">{t("sessions.range7d")}</option>
                  <option value="30d">{t("sessions.range30d")}</option>
                  <option value="all">{t("sessions.rangeAll")}</option>
                </Select>

                <Select
                  size="sm"
                  w="120px"
                  rounded="md"
                  value={onlineFilter}
                  onChange={(e) =>
                    setOnlineFilter(e.target.value as OnlineFilter)
                  }
                >
                  <option value="all">{t("sessions.allFilter")}</option>
                  <option value="online">{t("sessions.online")}</option>
                  <option value="offline">{t("sessions.offline")}</option>
                </Select>

                <HStack spacing={2} ms="auto">
                  <Switch
                    id="sessions-show-noise"
                    size="sm"
                    isChecked={includeNoise}
                    onChange={(e) => setIncludeNoise(e.target.checked)}
                  />
                  <Text
                    as="label"
                    htmlFor="sessions-show-noise"
                    fontSize="xs"
                    color={subtleText}
                    cursor="pointer"
                    userSelect="none"
                  >
                    {t("sessions.showNoise")}
                  </Text>
                </HStack>
              </Flex>

              {/* Table Body */}
              {isLoading && sessions.length === 0 ? (
                <Center py={12}>
                  <Spinner />
                </Center>
              ) : isError ? (
                <Text color="red.400" textAlign="center" py={8}>
                  {t("sessions.loadError")}
                </Text>
              ) : sessions.length === 0 ? (
                <Center
                  py={10}
                  borderWidth="1px"
                  borderColor={borderColor}
                  rounded="lg"
                >
                  <Text color={subtleText}>{t("sessions.noSessions")}</Text>
                </Center>
              ) : (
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
                        {!sessionsUsername && <Th>{t("sessions.user")}</Th>}
                        <Th>{t("sessions.status")}</Th>
                        {showIpColumn && <Th>{t("sessions.ip")}</Th>}
                        <Th>{t("sessions.activity")}</Th>
                        <Th>{t("sessions.inbound")}</Th>
                        <Th>{t("sessions.timeRange")}</Th>
                        <Th>{t("sessions.duration")}</Th>
                        <Th isNumeric>{t("sessions.traffic")}</Th>
                      </Tr>
                    </Thead>
                    <Tbody>
                      {groupedByDay.map((group) => (
                        <Fragment key={group.day}>
                          <Tr bg={dayBg}>
                            <Td colSpan={columnCount} py={1.5} px={3}>
                              <Flex
                                justifyContent="space-between"
                                alignItems="center"
                                fontSize="xs"
                                fontWeight="semibold"
                                color={subtleText}
                              >
                                <HStack spacing={2}>
                                  <Text dir="ltr">{group.day}</Text>
                                  <Text fontWeight="normal">·</Text>
                                  <Text fontWeight="normal">
                                    {t("sessions.daySummary", {
                                      count: group.items.length,
                                    })}
                                  </Text>
                                </HStack>
                                <Text dir="ltr" fontWeight="medium">
                                  {formatBytes(group.traffic)}
                                </Text>
                              </Flex>
                            </Td>
                          </Tr>

                          {group.items.map((session) => {
                            const isExpanded = !!expandedIds[session.id];
                            const durationSecs = computeSessionDuration(session);
                            const startDay = formatUtcDate(session.connected_at);
                            const startTime = formatUtcTime(session.connected_at);
                            const endIso =
                              session.disconnected_at ||
                              (session.is_online ? null : session.last_seen_at);
                            const endDay = endIso ? formatUtcDate(endIso) : null;
                            const endLabel = session.is_online
                              ? t("sessions.online")
                              : endIso
                              ? endDay === startDay
                                ? formatUtcTime(endIso)
                                : formatUtcShortDateTime(endIso)
                              : "-";

                            const destinations = session.destinations ?? [];
                            const extraDestCount = Math.max(
                              0,
                              destinations.length - 1
                            );
                            const destTooltip = destinations
                              .map((d) =>
                                d.service
                                  ? `${d.service}: ${d.host} (×${d.count})`
                                  : `${d.host} (×${d.count})`
                              )
                              .join("\n");

                            const protoNet = [session.protocol, session.network]
                              .filter(Boolean)
                              .map((v) => String(v).toUpperCase())
                              .join("/");

                            return (
                              <Fragment key={session.id}>
                                <Tr
                                  cursor="pointer"
                                  _hover={{ bg: rowHoverBg }}
                                  onClick={() => toggleExpand(session.id)}
                                >
                                  <Td px={2} color={subtleText}>
                                    {isExpanded ? (
                                      <ExpandDownIcon />
                                    ) : (
                                      <ExpandRightIcon />
                                    )}
                                  </Td>

                                  {!sessionsUsername && (
                                    <Td fontWeight="medium" whiteSpace="nowrap">
                                      {session.username}
                                    </Td>
                                  )}

                                  <Td whiteSpace="nowrap">
                                    <Badge
                                      colorScheme={
                                        session.is_online ? "green" : "gray"
                                      }
                                      variant={
                                        session.is_online ? "subtle" : "outline"
                                      }
                                      rounded="full"
                                      px={2}
                                      py={0.5}
                                      display="inline-flex"
                                      alignItems="center"
                                      gap={1.5}
                                    >
                                      {session.is_online && (
                                        <Box
                                          w={1.5}
                                          h={1.5}
                                          rounded="full"
                                          bg="green.400"
                                        />
                                      )}
                                      {session.is_online
                                        ? t("sessions.online")
                                        : t("sessions.offline")}
                                    </Badge>
                                  </Td>

                                  {showIpColumn && (
                                    <Td whiteSpace="nowrap">
                                      {session.is_local_ip ? (
                                        <Tooltip
                                          label={`${session.ip_address} (${t(
                                            "sessions.localTunnel"
                                          )})`}
                                        >
                                          <Badge
                                            colorScheme="gray"
                                            variant="subtle"
                                            fontSize="2xs"
                                          >
                                            {t("sessions.tunnel")}
                                          </Badge>
                                        </Tooltip>
                                      ) : (
                                        <Text
                                          fontFamily="mono"
                                          fontSize="xs"
                                          dir="ltr"
                                        >
                                          {session.ip_address || "-"}
                                        </Text>
                                      )}
                                    </Td>
                                  )}

                                  <Td maxW="260px">
                                    {session.service || session.destination ? (
                                      <Tooltip
                                        label={destTooltip || session.destination || ""}
                                        whiteSpace="pre-line"
                                        hasArrow
                                      >
                                        <HStack spacing={1.5} minW={0}>
                                          {session.service && (
                                            <Badge
                                              colorScheme={getServiceColor(
                                                session.service
                                              )}
                                              variant="subtle"
                                              fontSize="2xs"
                                              flexShrink={0}
                                            >
                                              {session.service}
                                            </Badge>
                                          )}
                                          {session.destination && (
                                            <Text
                                              fontSize="xs"
                                              color={
                                                session.service
                                                  ? subtleText
                                                  : undefined
                                              }
                                              isTruncated
                                              dir="ltr"
                                            >
                                              {session.destination}
                                            </Text>
                                          )}
                                          {extraDestCount > 0 && (
                                            <Badge
                                              variant="outline"
                                              fontSize="2xs"
                                              flexShrink={0}
                                            >
                                              +{extraDestCount}
                                            </Badge>
                                          )}
                                        </HStack>
                                      </Tooltip>
                                    ) : (
                                      <Text fontSize="xs" color={subtleText}>
                                        -
                                      </Text>
                                    )}
                                  </Td>

                                  <Td whiteSpace="nowrap">
                                    <HStack spacing={1.5}>
                                      <Text fontSize="xs" fontWeight="medium">
                                        {session.inbound_tag || "-"}
                                      </Text>
                                      {protoNet && (
                                        <Badge
                                          variant="subtle"
                                          colorScheme="gray"
                                          fontSize="2xs"
                                        >
                                          {protoNet}
                                        </Badge>
                                      )}
                                      {!showIpColumn && session.is_local_ip && (
                                        <Tooltip
                                          label={`${session.ip_address} (${t(
                                            "sessions.localTunnel"
                                          )})`}
                                        >
                                          <Badge
                                            variant="outline"
                                            colorScheme="gray"
                                            fontSize="2xs"
                                          >
                                            {t("sessions.tunnel")}
                                          </Badge>
                                        </Tooltip>
                                      )}
                                    </HStack>
                                  </Td>

                                  <Td whiteSpace="nowrap">
                                    <Tooltip
                                      label={`${formatUtcDateTime(
                                        session.connected_at
                                      )} → ${
                                        session.disconnected_at
                                          ? formatUtcDateTime(
                                              session.disconnected_at
                                            )
                                          : session.is_online
                                          ? t("sessions.stillOnline")
                                          : formatUtcDateTime(
                                              session.last_seen_at
                                            )
                                      }`}
                                      hasArrow
                                    >
                                      <HStack
                                        spacing={1}
                                        fontSize="xs"
                                        fontFamily="mono"
                                        dir="ltr"
                                        display="inline-flex"
                                      >
                                        <Text>{startTime}</Text>
                                        <Text color={subtleText}>→</Text>
                                        <Text
                                          color={
                                            session.is_online
                                              ? "green.400"
                                              : undefined
                                          }
                                          fontWeight={
                                            session.is_online
                                              ? "semibold"
                                              : "normal"
                                          }
                                        >
                                          {endLabel}
                                        </Text>
                                      </HStack>
                                    </Tooltip>
                                  </Td>

                                  <Td whiteSpace="nowrap">
                                    <HStack spacing={1.5} dir="ltr" display="inline-flex">
                                      <Text fontSize="xs" fontWeight="medium">
                                        {formatDuration(durationSecs)}
                                      </Text>
                                      {(session.connection_count ?? 0) > 1 && (
                                        <Text fontSize="2xs" color={subtleText}>
                                          ·{" "}
                                          {t("sessions.connectionsShort", {
                                            count: session.connection_count,
                                          })}
                                        </Text>
                                      )}
                                    </HStack>
                                  </Td>

                                  <Td isNumeric whiteSpace="nowrap">
                                    <Text
                                      fontSize="xs"
                                      fontWeight={
                                        (session.used_traffic || 0) >=
                                        10 * 1024 * 1024
                                          ? "semibold"
                                          : "normal"
                                      }
                                      dir="ltr"
                                    >
                                      {formatBytes(session.used_traffic || 0)}
                                    </Text>
                                  </Td>
                                </Tr>

                                {isExpanded && (
                                  <Tr bg={detailBg}>
                                    <Td colSpan={columnCount} py={3} px={6}>
                                      <VStack align="stretch" spacing={3}>
                                        <SimpleGrid
                                          columns={{ base: 2, md: 4 }}
                                          spacing={3}
                                          fontSize="xs"
                                        >
                                          <Box>
                                            <Text color={subtleText} mb={0.5}>
                                              {t("sessions.startedAt")}
                                            </Text>
                                            <Text fontFamily="mono" dir="ltr">
                                              {formatUtcDateTime(
                                                session.connected_at
                                              )}
                                            </Text>
                                          </Box>

                                          <Box>
                                            <Text color={subtleText} mb={0.5}>
                                              {session.is_online
                                                ? t("sessions.lastSeen")
                                                : t("sessions.endedAt")}
                                            </Text>
                                            <Text fontFamily="mono" dir="ltr">
                                              {formatUtcDateTime(
                                                session.disconnected_at ||
                                                  session.last_seen_at
                                              )}
                                            </Text>
                                          </Box>

                                          <Box>
                                            <Text color={subtleText} mb={0.5}>
                                              {t("sessions.ip")}
                                            </Text>
                                            <Text fontFamily="mono" dir="ltr">
                                              {session.ip_address
                                                ? session.is_local_ip
                                                  ? `${session.ip_address} (${t(
                                                      "sessions.localTunnel"
                                                    )})`
                                                  : session.ip_address
                                                : "-"}
                                            </Text>
                                          </Box>

                                          <Box>
                                            <Text color={subtleText} mb={0.5}>
                                              {t("sessions.node")} /{" "}
                                              {t("sessions.outbound")}
                                            </Text>
                                            <Text>
                                              {session.node_name ||
                                                (session.node_id
                                                  ? `#${session.node_id}`
                                                  : t("sessions.masterNode"))}{" "}
                                              · {session.outbound_tag || "-"}
                                            </Text>
                                          </Box>

                                          <Box>
                                            <Text color={subtleText} mb={0.5}>
                                              {t("sessions.connections")}
                                            </Text>
                                            <Text>
                                              {session.connection_count ?? 0}
                                            </Text>
                                          </Box>

                                          <Box gridColumn={{ md: "span 3" }}>
                                            <Text color={subtleText} mb={0.5}>
                                              {t("sessions.client")}
                                            </Text>
                                            <Text
                                              fontFamily="mono"
                                              isTruncated
                                              title={
                                                session.client_user_agent || ""
                                              }
                                              dir="ltr"
                                            >
                                              {session.client_user_agent || "-"}
                                            </Text>
                                          </Box>
                                        </SimpleGrid>

                                        {destinations.length > 0 && (
                                          <Box>
                                            <Text
                                              fontSize="xs"
                                              color={subtleText}
                                              mb={1.5}
                                            >
                                              {t("sessions.topDestinations")}
                                            </Text>
                                            <Wrap spacing={1.5}>
                                              {destinations.map((dest) => (
                                                <WrapItem key={dest.host}>
                                                  <HStack
                                                    spacing={1.5}
                                                    px={2}
                                                    py={0.5}
                                                    rounded="md"
                                                    bg={chipBg}
                                                    borderWidth="1px"
                                                    borderColor={borderColor}
                                                    fontSize="xs"
                                                  >
                                                    {dest.service && (
                                                      <Badge
                                                        colorScheme={getServiceColor(
                                                          dest.service
                                                        )}
                                                        variant="subtle"
                                                        fontSize="2xs"
                                                      >
                                                        {dest.service}
                                                      </Badge>
                                                    )}
                                                    <Text
                                                      fontFamily="mono"
                                                      dir="ltr"
                                                    >
                                                      {dest.host}
                                                    </Text>
                                                    <Text
                                                      color={subtleText}
                                                      fontSize="2xs"
                                                      dir="ltr"
                                                    >
                                                      ×{dest.count}
                                                    </Text>
                                                  </HStack>
                                                </WrapItem>
                                              ))}
                                            </Wrap>
                                          </Box>
                                        )}
                                      </VStack>
                                    </Td>
                                  </Tr>
                                )}
                              </Fragment>
                            );
                          })}
                        </Fragment>
                      ))}
                    </Tbody>
                  </Table>
                </Box>
              )}

              {/* Pagination Footer */}
              {sessions.length > 0 && (
                <Flex
                  justifyContent="space-between"
                  alignItems="center"
                  flexWrap="wrap"
                  gap={2}
                  pt={1}
                >
                  <Text fontSize="xs" color={subtleText}>
                    {t("sessions.showingOf", {
                      shown: `${offset + 1}–${offset + sessions.length}`,
                      total,
                    })}
                  </Text>
                  <HStack spacing={2}>
                    {hasPrevPage && (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          setOffset((prev) => Math.max(0, prev - limit))
                        }
                      >
                        ←
                      </Button>
                    )}
                    {canLoadMore && (
                      <Button
                        size="xs"
                        variant="outline"
                        isLoading={isFetching}
                        onClick={() =>
                          setLimit((prev) =>
                            Math.min(MAX_LIMIT, prev + PAGE_STEP)
                          )
                        }
                      >
                        {t("sessions.loadMore")}
                      </Button>
                    )}
                    {hasNextPage && (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => setOffset((prev) => prev + limit)}
                      >
                        →
                      </Button>
                    )}
                  </HStack>
                </Flex>
              )}
            </VStack>
          </ModalBody>
        </ModalContent>
      </Modal>

      <AlertDialog
        isOpen={cleanupMode !== null}
        leastDestructiveRef={cancelRef}
        onClose={() => !isDeleting && setCleanupMode(null)}
        isCentered
      >
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader fontSize="md" fontWeight="semibold">
              {t("sessions.confirmCleanTitle")}
            </AlertDialogHeader>
            <AlertDialogBody fontSize="sm">
              {cleanupMode === "noise"
                ? t("sessions.confirmCleanNoise")
                : cleanupMode === "older30d"
                ? t("sessions.confirmCleanOlder30d")
                : t("sessions.confirmCleanOffline")}
            </AlertDialogBody>
            <AlertDialogFooter>
              <Button
                ref={cancelRef}
                size="sm"
                variant="outline"
                onClick={() => setCleanupMode(null)}
                isDisabled={isDeleting}
              >
                {t("sessions.cancel")}
              </Button>
              <Button
                colorScheme="red"
                size="sm"
                ml={3}
                isLoading={isDeleting}
                onClick={handleConfirmCleanup}
              >
                {t("sessions.confirm")}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </>
  );
};
