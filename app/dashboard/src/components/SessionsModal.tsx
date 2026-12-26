import {
  Badge,
  Box,
  Button,
  Center,
  chakra,
  HStack,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
  ModalOverlay,
  Select,
  Spinner,
  Table,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tr,
  VStack,
} from "@chakra-ui/react";
import { ClockIcon } from "@heroicons/react/24/outline";
import { useDashboard } from "contexts/DashboardContext";
import dayjs from "dayjs";
import { FC, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "react-query";
import { fetch } from "service/http";
import { UserSessionsResponse } from "types/Session";
import { formatDuration, formatUtcDateTime } from "utils/dateFormatter";
import { formatBytes } from "utils/formatByte";
import { Icon } from "./Icon";

const SessionsIcon = chakra(ClockIcon, {
  baseStyle: {
    w: 5,
    h: 5,
  },
});

type OnlineFilter = "all" | "online" | "offline";

export const SessionsModal: FC = () => {
  const {
    isShowingSessions,
    sessionsUsername,
    onShowingSessions,
  } = useDashboard();
  const { t } = useTranslation();
  const [onlineFilter, setOnlineFilter] = useState<OnlineFilter>("all");

  const requestQuery: Record<string, string | number | boolean> = {
    limit: 500,
  };
  if (onlineFilter === "online") requestQuery.is_online = true;
  if (onlineFilter === "offline") requestQuery.is_online = false;

  const endpoint = sessionsUsername
    ? `/user/${encodeURIComponent(sessionsUsername)}/sessions`
    : "/users/sessions";

  const { data, isLoading, isError, isFetching, refetch } =
    useQuery<UserSessionsResponse>(
      ["user-sessions", sessionsUsername ?? "all", onlineFilter],
      () => fetch(endpoint, { query: requestQuery }),
      {
        enabled: isShowingSessions,
        refetchInterval: isShowingSessions ? 15000 : false,
      }
    );

  const onClose = () => {
    onShowingSessions(false, null);
    setOnlineFilter("all");
  };

  const sessions = data?.sessions ?? [];

  return (
    <Modal
      isOpen={isShowingSessions}
      onClose={onClose}
      size="6xl"
      scrollBehavior="inside"
    >
      <ModalOverlay bg="blackAlpha.300" backdropFilter="blur(10px)" />
      <ModalContent mx="3" w="full">
        <ModalHeader pt={6}>
          <HStack gap={2} justifyContent="space-between" pr={8}>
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
            <HStack spacing={2}>
              <Select
                size="sm"
                w="130px"
                value={onlineFilter}
                onChange={(e) => setOnlineFilter(e.target.value as OnlineFilter)}
              >
                <option value="all">{t("sessions.allFilter")}</option>
                <option value="online">{t("sessions.online")}</option>
                <option value="offline">{t("sessions.offline")}</option>
              </Select>
              <Button
                size="sm"
                variant="outline"
                isLoading={isFetching}
                onClick={() => refetch()}
              >
                {t("sessions.refresh")}
              </Button>
            </HStack>
          </HStack>
        </ModalHeader>
        <ModalCloseButton mt={3} />
        <ModalBody pb={6}>
          {isLoading ? (
            <Center py={12}>
              <Spinner />
            </Center>
          ) : isError ? (
            <Text color="red.400" textAlign="center" py={8}>
              {t("sessions.loadError")}
            </Text>
          ) : sessions.length === 0 ? (
            <Text color="gray.500" textAlign="center" py={8}>
              {t("sessions.noSessions")}
            </Text>
          ) : (
            <VStack align="stretch" spacing={3}>
              <Text fontSize="sm" color="gray.500">
                {t("sessions.total", { count: data?.total ?? sessions.length })}
              </Text>
              <Box overflowX="auto">
                <Table size="sm" variant="simple">
                  <Thead>
                    <Tr>
                      {!sessionsUsername && <Th>{t("sessions.user")}</Th>}
                      <Th>{t("sessions.status")}</Th>
                      <Th>{t("sessions.ip")}</Th>
                      <Th>{t("sessions.destination")}</Th>
                      <Th>{t("sessions.inbound")}</Th>
                      <Th>{t("sessions.startedAt")}</Th>
                      <Th>{t("sessions.endedAt")}</Th>
                      <Th>{t("sessions.duration")}</Th>
                      <Th isNumeric>{t("sessions.traffic")}</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {sessions.map((session) => (
                      <Tr key={session.id}>
                        {!sessionsUsername && (
                          <Td fontWeight="medium">{session.username}</Td>
                        )}
                        <Td>
                          <Badge
                            colorScheme={session.is_online ? "green" : "gray"}
                            rounded="full"
                            px={2}
                            py={0.5}
                          >
                            {session.is_online
                              ? t("sessions.online")
                              : t("sessions.offline")}
                          </Badge>
                        </Td>
                        <Td>{session.ip_address || "-"}</Td>
                        <Td maxW="220px" isTruncated title={session.destination || ""}>
                          {session.destination || "-"}
                        </Td>
                        <Td>
                          <VStack align="flex-start" spacing={0}>
                            <Text fontSize="sm">{session.inbound_tag || "-"}</Text>
                            <Text fontSize="xs" color="gray.500">
                              {[session.protocol, session.network]
                                .filter(Boolean)
                                .join(" / ") || "-"}
                            </Text>
                          </VStack>
                        </Td>
                        <Td whiteSpace="nowrap">
                          {formatUtcDateTime(session.connected_at)}
                        </Td>
                        <Td whiteSpace="nowrap">
                          {session.disconnected_at
                            ? formatUtcDateTime(session.disconnected_at)
                            : session.is_online
                            ? t("sessions.stillOnline")
                            : "-"}
                        </Td>
                        <Td whiteSpace="nowrap">
                          {formatDuration(
                            session.duration_seconds ??
                              Math.max(
                                0,
                                dayjs.utc().diff(dayjs.utc(session.connected_at), "second")
                              )
                          )}
                        </Td>
                        <Td isNumeric>{formatBytes(session.used_traffic || 0)}</Td>
                      </Tr>
                    ))}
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
