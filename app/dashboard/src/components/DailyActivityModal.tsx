import {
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
import { ChartBarIcon } from "@heroicons/react/24/outline";
import { useDashboard } from "contexts/DashboardContext";
import { FC } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "react-query";
import { fetch } from "service/http";
import { UserDailyActivityResponse } from "types/Session";
import {
  formatDuration,
  formatLocalDateTime,
  formatTehranDate,
} from "utils/dateFormatter";
import { formatBytes } from "utils/formatByte";
import { Icon } from "./Icon";

const ActivityIcon = chakra(ChartBarIcon, {
  baseStyle: {
    w: 5,
    h: 5,
  },
});

export const DailyActivityModal: FC = () => {
  const {
    isShowingDailyActivity,
    dailyActivityUsername,
    onShowingDailyActivity,
  } = useDashboard();
  const { t } = useTranslation();

  const tzOffsetMinutes = -new Date().getTimezoneOffset();
  const endpoint = dailyActivityUsername
    ? `/user/${encodeURIComponent(dailyActivityUsername)}/daily-activity`
    : "/users/daily-activity";

  const { data, isLoading, isError, isFetching, refetch } =
    useQuery<UserDailyActivityResponse>(
      ["user-daily-activity", dailyActivityUsername ?? "all", tzOffsetMinutes],
      () =>
        fetch(endpoint, {
          query: {
            tz_offset_minutes: tzOffsetMinutes,
            min_sleep_minutes: 180,
          },
        }),
      {
        enabled: isShowingDailyActivity,
        refetchInterval: isShowingDailyActivity ? 15000 : false,
      }
    );

  const onClose = () => onShowingDailyActivity(false, null);
  const activities = data?.activities ?? [];

  return (
    <Modal
      isOpen={isShowingDailyActivity}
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
                <ActivityIcon color="white" />
              </Icon>
              <Text fontWeight="semibold" fontSize="lg">
                {dailyActivityUsername
                  ? `${t("dailyActivity.title")}: ${dailyActivityUsername}`
                  : t("dailyActivity.allTitle")}
              </Text>
            </HStack>
            <Button
              size="sm"
              variant="outline"
              isLoading={isFetching}
              onClick={() => refetch()}
            >
              {t("dailyActivity.refresh")}
            </Button>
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
              {t("dailyActivity.loadError")}
            </Text>
          ) : activities.length === 0 ? (
            <Text color="gray.500" textAlign="center" py={8}>
              {t("dailyActivity.noActivity")}
            </Text>
          ) : (
            <VStack align="stretch" spacing={3}>
              <HStack justifyContent="space-between" flexWrap="wrap" gap={2}>
                <Text fontSize="sm" color="gray.500">
                  {t("dailyActivity.total", { count: data?.total ?? activities.length })}
                </Text>
                <Text fontSize="xs" color="gray.500">
                  {t("dailyActivity.note", {
                    hours: (data?.min_sleep_minutes ?? 180) / 60,
                  })}
                </Text>
              </HStack>
              <Box overflowX="auto">
                <Table size="sm" variant="simple">
                  <Thead>
                    <Tr>
                      <Th>{t("dailyActivity.date")}</Th>
                      {!dailyActivityUsername && <Th>{t("dailyActivity.user")}</Th>}
                      <Th>{t("dailyActivity.wakeUp")}</Th>
                      <Th>{t("dailyActivity.sleep")}</Th>
                      <Th isNumeric>{t("dailyActivity.sleepDuration")}</Th>
                      <Th isNumeric>{t("dailyActivity.activeDuration")}</Th>
                      <Th isNumeric>{t("dailyActivity.sessions")}</Th>
                      <Th isNumeric>{t("dailyActivity.traffic")}</Th>
                      <Th>{t("dailyActivity.ips")}</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {activities.map((activity) => (
                      <Tr key={`${activity.user_id}-${activity.date}`}>
                        <Td fontWeight="medium" whiteSpace="nowrap">
                          {formatTehranDate(activity.date)}
                        </Td>
                        {!dailyActivityUsername && (
                          <Td fontWeight="medium">{activity.username}</Td>
                        )}
                        <Td whiteSpace="nowrap">
                          {formatLocalDateTime(
                            activity.wake_up_at ?? activity.first_online_at
                          )}
                        </Td>
                        <Td>
                          {activity.sleep_intervals.length > 0 ? (
                            <VStack align="flex-start" spacing={0.5}>
                              {activity.sleep_intervals.map((interval, index) => (
                                <Text key={index} fontSize="xs" whiteSpace="nowrap">
                                  {formatLocalDateTime(interval.sleep_started_at)} →{" "}
                                  {formatLocalDateTime(interval.sleep_ended_at)}
                                </Text>
                              ))}
                            </VStack>
                          ) : (
                            "-"
                          )}
                        </Td>
                        <Td isNumeric whiteSpace="nowrap">
                          {formatDuration(activity.sleep_duration_seconds)}
                        </Td>
                        <Td isNumeric whiteSpace="nowrap">
                          {formatDuration(activity.total_duration_seconds)}
                        </Td>
                        <Td isNumeric>{activity.session_count}</Td>
                        <Td isNumeric whiteSpace="nowrap">
                          {formatBytes(activity.total_traffic || 0)}
                        </Td>
                        <Td maxW="180px" fontSize="xs" whiteSpace="normal">
                          {activity.unique_ips.length > 0
                            ? activity.unique_ips.join(", ")
                            : "-"}
                        </Td>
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
