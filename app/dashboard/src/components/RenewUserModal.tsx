import {
  Badge,
  Box,
  Button,
  chakra,
  Divider,
  FormControl,
  FormHelperText,
  FormLabel,
  HStack,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  NumberDecrementStepper,
  NumberIncrementStepper,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  Select,
  SimpleGrid,
  Spinner,
  Table,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tr,
  useToast,
  VStack,
  Input,
} from "@chakra-ui/react";
import { CalendarDaysIcon } from "@heroicons/react/24/outline";
import { StatisticsQueryKey } from "components/Statistics";
import { useDashboard } from "contexts/DashboardContext";
import { FC, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "react-query";
import { fetch } from "service/http";
import {
  BYTES_PER_GB,
  DAYS_PER_RENEWAL_MONTH,
  findMatchingPlan,
  formatToman,
  RenewalLogsResponse,
  RenewalPlan,
  RenewUserResponse,
} from "types/Renewal";
import {
  formatUnixDate,
  formatUtcDateTime,
} from "utils/dateFormatter";
import { formatBytes } from "utils/formatByte";
import { queryClient } from "utils/react-query";
import { Icon } from "./Icon";
import { StatusBadge } from "./StatusBadge";

export const RenewIcon = chakra(CalendarDaysIcon, {
  baseStyle: {
    w: 5,
    h: 5,
  },
});

const QUICK_MONTHS = [1, 2, 3];

export const RenewUserModal: FC = () => {
  const { renewUserTarget: user, onRenewUser, refetchUsers, editingUser } =
    useDashboard();
  const { t } = useTranslation();
  const toast = useToast();

  const [months, setMonths] = useState<number>(1);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [customAmount, setCustomAmount] = useState<string>("");
  const [note, setNote] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);

  const { data: plans = [], isLoading: plansLoading } = useQuery<RenewalPlan[]>(
    ["renewal-plans"],
    () => fetch("/renewal/plans"),
    {
      enabled: !!user,
      staleTime: 10000,
    }
  );

  const { data: historyData, isLoading: historyLoading } =
    useQuery<RenewalLogsResponse>(
      ["renewal-logs", "user", user?.username],
      () =>
        fetch("/renewal/logs", {
          query: { username: user?.username, limit: 5, offset: 0 },
        }),
      {
        enabled: !!user,
      }
    );

  // Filter exact username matches (API uses substring ilike)
  const userRecentLogs = useMemo(() => {
    if (!historyData?.logs || !user) return [];
    return historyData.logs.filter(
      (log) => log.username.toLowerCase() === user.username.toLowerCase()
    );
  }, [historyData, user]);

  useEffect(() => {
    if (!user) return;
    setMonths(1);
    setCustomAmount("");
    setNote("");
  }, [user]);

  useEffect(() => {
    if (!user || plansLoading) return;
    const matched = findMatchingPlan(plans, user.data_limit);
    setSelectedPlanId(matched ? String(matched.id) : "");
  }, [user, plans, plansLoading]);

  const selectedPlan = useMemo(
    () => plans.find((p) => String(p.id) === selectedPlanId) || null,
    [plans, selectedPlanId]
  );

  const matchedCurrentPlan = useMemo(
    () => (user ? findMatchingPlan(plans, user.data_limit) || null : null),
    [plans, user]
  );

  const safeMonths = useMemo(() => {
    if (!Number.isFinite(months) || months < 1) return 1;
    return Math.min(120, Math.floor(months));
  }, [months]);

  const suggestedAmount = useMemo(() => {
    const planForPrice = selectedPlan || matchedCurrentPlan;
    if (!planForPrice) return null;
    return planForPrice.monthly_price * safeMonths;
  }, [selectedPlan, matchedCurrentPlan, safeMonths]);

  const effectiveAmount = useMemo(() => {
    const trimmed = customAmount.trim();
    if (trimmed !== "") {
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null;
    }
    return suggestedAmount;
  }, [customAmount, suggestedAmount]);

  const newExpireTs = useMemo(() => {
    if (!user) return null;
    const nowTs = Math.floor(Date.now() / 1000);
    const hasFutureExpire =
      user.status !== "on_hold" && !!user.expire && user.expire > nowTs;
    const baseTs = hasFutureExpire ? (user.expire as number) : nowTs;
    return baseTs + safeMonths * DAYS_PER_RENEWAL_MONTH * 86400;
  }, [user, safeMonths]);

  const newDataLimitBytes = useMemo(() => {
    if (!user) return null;
    if (selectedPlan) {
      return selectedPlan.data_limit_gb === 0
        ? null
        : Math.round(selectedPlan.data_limit_gb * BYTES_PER_GB);
    }
    return user.data_limit;
  }, [user, selectedPlan]);

  const isPlanChanged = useMemo(() => {
    if (!user || !selectedPlan) return false;
    const currentBytes = user.data_limit || 0;
    const nextBytes =
      selectedPlan.data_limit_gb === 0
        ? 0
        : Math.round(selectedPlan.data_limit_gb * BYTES_PER_GB);
    return Math.abs(currentBytes - nextBytes) > BYTES_PER_GB * 0.05;
  }, [user, selectedPlan]);

  const isAmountOverridden = customAmount.trim() !== "";

  const onClose = () => {
    onRenewUser(null);
  };

  const handlePlanChange = (value: string) => {
    setSelectedPlanId(value);
    setCustomAmount("");
  };

  const handleMonthsChange = (value: number) => {
    const normalized = Number.isFinite(value)
      ? Math.max(1, Math.min(120, Math.floor(value)))
      : 1;
    setMonths(normalized);
    setCustomAmount("");
  };

  const handleSubmit = async () => {
    if (!user) return;
    if (effectiveAmount === null) {
      toast({
        title: t("renewal.amountRequired"),
        status: "warning",
        isClosable: true,
        position: "top",
        duration: 3000,
      });
      return;
    }

    setSubmitting(true);
    try {
      const response = (await fetch(`/user/${user.username}/renew`, {
        method: "POST",
        body: {
          months: safeMonths,
          plan_id: selectedPlan ? selectedPlan.id : null,
          amount: isAmountOverridden ? effectiveAmount : null,
          note: note.trim() || null,
        },
      })) as RenewUserResponse;

      toast({
        title: t("renewal.success", {
          username: user.username,
          months: safeMonths,
          amount: formatToman(response.log.amount),
        }),
        status: "success",
        isClosable: true,
        position: "top",
        duration: 4000,
      });

      refetchUsers();
      queryClient.invalidateQueries(StatisticsQueryKey);
      queryClient.invalidateQueries(["renewal-logs"]);

      if (editingUser && editingUser.username === user.username) {
        useDashboard.setState({ editingUser: response.user });
      }
      onClose();
    } catch (err: any) {
      toast({
        title: err?.data?.detail || t("renewal.error"),
        status: "error",
        isClosable: true,
        position: "top",
        duration: 4000,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const currentIsFromNow =
    !!user &&
    (user.status === "on_hold" ||
      !user.expire ||
      user.expire <= Math.floor(Date.now() / 1000));

  return (
    <Modal isCentered isOpen={!!user} onClose={onClose} size="lg" scrollBehavior="inside">
      <ModalOverlay bg="blackAlpha.300" backdropFilter="blur(10px)" />
      <ModalContent mx="3">
        <ModalHeader pt={5} pb={3}>
          <HStack spacing={3}>
            <Icon color="green">
              <RenewIcon />
            </Icon>
            <Box>
              <Text fontWeight="semibold" fontSize="lg">
                {t("renewal.title")}
              </Text>
              {user && (
                <Text fontSize="sm" fontWeight="normal" color="gray.500">
                  {user.username}
                </Text>
              )}
            </Box>
          </HStack>
        </ModalHeader>
        <ModalCloseButton mt={3} />
        <ModalBody>
          {user && (
            <VStack spacing={4} align="stretch">
              {/* Current user summary */}
              <Box
                p={3}
                rounded="md"
                borderWidth="1px"
                borderColor="gray.200"
                _dark={{ borderColor: "gray.700", bg: "whiteAlpha.50" }}
                bg="gray.50"
              >
                <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={3}>
                  <Box>
                    <Text fontSize="xs" color="gray.500">
                      {t("renewal.currentStatus")}
                    </Text>
                    <Box mt={1}>
                      <StatusBadge
                        compact
                        expiryDate={user.expire}
                        status={user.status}
                      />
                    </Box>
                  </Box>
                  <Box>
                    <Text fontSize="xs" color="gray.500">
                      {t("renewal.currentUsage")}
                    </Text>
                    <Text fontSize="sm" fontWeight="semibold" mt={1}>
                      {formatBytes(user.used_traffic)} /{" "}
                      {!user.data_limit ? "∞" : formatBytes(user.data_limit)}
                    </Text>
                  </Box>
                  <Box>
                    <Text fontSize="xs" color="gray.500">
                      {t("renewal.currentExpire")}
                    </Text>
                    <Text fontSize="sm" fontWeight="semibold" mt={1}>
                      {user.expire ? formatUnixDate(user.expire) : "∞"}
                    </Text>
                  </Box>
                </SimpleGrid>
              </Box>

              {/* Plan selection */}
              <FormControl>
                <FormLabel fontSize="sm" mb={1}>
                  {t("renewal.plan")}
                </FormLabel>
                {plansLoading ? (
                  <HStack py={2}>
                    <Spinner size="xs" />
                    <Text fontSize="xs" color="gray.500">
                      {t("hostsDialog.loading")}
                    </Text>
                  </HStack>
                ) : (
                  <Select
                    size="sm"
                    value={selectedPlanId}
                    onChange={(e) => handlePlanChange(e.target.value)}
                  >
                    <option value="">
                      {t("renewal.keepCurrentLimit")} (
                      {!user.data_limit ? "∞" : formatBytes(user.data_limit)})
                    </option>
                    {plans.map((plan) => (
                      <option key={plan.id} value={String(plan.id)}>
                        {plan.name} —{" "}
                        {plan.data_limit_gb === 0
                          ? "∞"
                          : `${plan.data_limit_gb} GB`}{" "}
                        ({formatToman(plan.monthly_price)} {t("renewal.toman")}/
                        {t("renewal.month")})
                      </option>
                    ))}
                  </Select>
                )}
                {!matchedCurrentPlan && !selectedPlan && !plansLoading && (
                  <FormHelperText fontSize="xs" color="orange.500">
                    {t("renewal.noAutoMatchHint")}
                  </FormHelperText>
                )}
                {isPlanChanged && selectedPlan && (
                  <FormHelperText fontSize="xs" color="blue.500">
                    {t("renewal.planChangeNotice", {
                      old: !user.data_limit ? "∞" : formatBytes(user.data_limit),
                      next:
                        selectedPlan.data_limit_gb === 0
                          ? "∞"
                          : `${selectedPlan.data_limit_gb} GB`,
                    })}
                  </FormHelperText>
                )}
              </FormControl>

              {/* Duration picker */}
              <FormControl>
                <FormLabel fontSize="sm" mb={1}>
                  {t("renewal.durationMonths")}
                </FormLabel>
                <HStack spacing={2} flexWrap="wrap">
                  {QUICK_MONTHS.map((m) => (
                    <Button
                      key={m}
                      size="sm"
                      variant={safeMonths === m ? "solid" : "outline"}
                      colorScheme={safeMonths === m ? "primary" : undefined}
                      onClick={() => handleMonthsChange(m)}
                    >
                      {t("renewal.monthsOption", { count: m })}
                    </Button>
                  ))}
                  <NumberInput
                    size="sm"
                    maxW="110px"
                    min={1}
                    max={120}
                    value={safeMonths}
                    onChange={(_, val) => handleMonthsChange(val)}
                  >
                    <NumberInputField />
                    <NumberInputStepper>
                      <NumberIncrementStepper />
                      <NumberDecrementStepper />
                    </NumberInputStepper>
                  </NumberInput>
                </HStack>
              </FormControl>

              {/* Amount override */}
              <FormControl>
                <FormLabel fontSize="sm" mb={1}>
                  {t("renewal.amountLabel")} ({t("renewal.toman")})
                </FormLabel>
                <HStack>
                  <Input
                    size="sm"
                    type="number"
                    min={0}
                    value={
                      isAmountOverridden
                        ? customAmount
                        : suggestedAmount !== null
                        ? String(suggestedAmount)
                        : ""
                    }
                    placeholder={t("renewal.enterAmount")}
                    onChange={(e) => setCustomAmount(e.target.value)}
                  />
                  {isAmountOverridden && suggestedAmount !== null && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setCustomAmount("")}
                    >
                      {t("reset")}
                    </Button>
                  )}
                </HStack>
                <FormHelperText fontSize="xs">
                  {suggestedAmount !== null
                    ? t("renewal.autoCalcHint", {
                        months: safeMonths,
                        price: formatToman(
                          (selectedPlan || matchedCurrentPlan)?.monthly_price
                        ),
                        total: formatToman(suggestedAmount),
                      })
                    : t("renewal.manualAmountHint")}
                </FormHelperText>
              </FormControl>

              {/* Note */}
              <FormControl>
                <FormLabel fontSize="sm" mb={1}>
                  {t("renewal.note")}
                </FormLabel>
                <Input
                  size="sm"
                  maxLength={255}
                  value={note}
                  placeholder={t("renewal.notePlaceholder")}
                  onChange={(e) => setNote(e.target.value)}
                />
              </FormControl>

              {/* Preview summary */}
              <Box
                p={3}
                rounded="md"
                borderWidth="1px"
                borderColor="green.200"
                bg="green.50"
                _dark={{
                  borderColor: "green.700",
                  bg: "rgba(56, 161, 105, 0.12)",
                }}
              >
                <VStack align="stretch" spacing={1.5} fontSize="sm">
                  <HStack justify="space-between">
                    <Text color="gray.600" _dark={{ color: "gray.300" }}>
                      {t("renewal.newExpire")}
                    </Text>
                    <HStack spacing={2}>
                      <Text fontWeight="bold">{formatUnixDate(newExpireTs)}</Text>
                      <Badge colorScheme="green" fontSize="2xs">
                        {currentIsFromNow
                          ? t("renewal.fromNow")
                          : t("renewal.addedToCurrent")}
                      </Badge>
                    </HStack>
                  </HStack>
                  <HStack justify="space-between">
                    <Text color="gray.600" _dark={{ color: "gray.300" }}>
                      {t("renewal.newMonthlyLimit")}
                    </Text>
                    <Text fontWeight="semibold">
                      {newDataLimitBytes === null || newDataLimitBytes === 0
                        ? "∞"
                        : formatBytes(newDataLimitBytes)}
                    </Text>
                  </HStack>
                  <HStack justify="space-between">
                    <Text color="gray.600" _dark={{ color: "gray.300" }}>
                      {t("renewal.resetEffect")}
                    </Text>
                    <Text fontSize="xs" fontWeight="medium">
                      {t("renewal.resetAndActivate")}
                    </Text>
                  </HStack>
                  <Divider my={1} />
                  <HStack justify="space-between">
                    <Text fontWeight="semibold">{t("renewal.payableAmount")}</Text>
                    <Text fontWeight="extrabold" fontSize="md">
                      {effectiveAmount !== null
                        ? `${formatToman(effectiveAmount)} ${t("renewal.toman")}`
                        : "—"}
                    </Text>
                  </HStack>
                </VStack>
              </Box>

              {/* Recent renewals for this user */}
              <Box>
                <Text fontSize="xs" fontWeight="semibold" color="gray.500" mb={2}>
                  {t("renewal.recentHistory")}
                </Text>
                {historyLoading ? (
                  <Spinner size="xs" />
                ) : userRecentLogs.length === 0 ? (
                  <Text fontSize="xs" color="gray.500">
                    {t("renewal.noHistory")}
                  </Text>
                ) : (
                  <Box overflowX="auto" borderWidth="1px" rounded="md">
                    <Table size="sm">
                      <Thead>
                        <Tr>
                          <Th fontSize="2xs">{t("renewal.date")}</Th>
                          <Th fontSize="2xs">{t("renewal.durationShort")}</Th>
                          <Th fontSize="2xs">{t("renewal.amountLabel")}</Th>
                          <Th fontSize="2xs">{t("renewal.newExpire")}</Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {userRecentLogs.map((log) => (
                          <Tr key={log.id}>
                            <Td fontSize="xs" whiteSpace="nowrap">
                              {formatUtcDateTime(log.created_at)}
                            </Td>
                            <Td fontSize="xs" whiteSpace="nowrap">
                              {t("renewal.monthsOption", { count: log.months })}
                            </Td>
                            <Td fontSize="xs" whiteSpace="nowrap">
                              {formatToman(log.amount)} {t("renewal.toman")}
                            </Td>
                            <Td fontSize="xs" whiteSpace="nowrap">
                              {formatUnixDate(log.new_expire)}
                            </Td>
                          </Tr>
                        ))}
                      </Tbody>
                    </Table>
                  </Box>
                )}
              </Box>
            </VStack>
          )}
        </ModalBody>
        <ModalFooter display="flex" gap={3}>
          <Button size="sm" onClick={onClose} w="full" variant="outline">
            {t("cancel")}
          </Button>
          <Button
            size="sm"
            w="full"
            colorScheme="primary"
            onClick={handleSubmit}
            isDisabled={effectiveAmount === null || submitting}
            leftIcon={submitting ? <Spinner size="xs" /> : undefined}
          >
            {t("renewal.confirm")}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
