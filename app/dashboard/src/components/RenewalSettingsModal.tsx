import {
  Badge,
  Box,
  Button,
  chakra,
  Divider,
  FormControl,
  FormLabel,
  HStack,
  IconButton,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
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
  useToast,
  VStack,
} from "@chakra-ui/react";
import {
  ArrowPathIcon,
  BanknotesIcon,
  CheckIcon,
  PencilSquareIcon,
  PlusIcon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { useDashboard } from "contexts/DashboardContext";
import useGetUser from "hooks/useGetUser";
import { FC, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "react-query";
import { fetch } from "service/http";
import {
  formatToman,
  RenewalLogsResponse,
  RenewalPlan,
} from "types/Renewal";
import {
  formatUnixDate,
  formatUtcDateTime,
} from "utils/dateFormatter";
import { formatBytes } from "utils/formatByte";
import { queryClient } from "utils/react-query";
import { Icon } from "./Icon";

const BanknotesSmallIcon = chakra(BanknotesIcon, { baseStyle: { w: 5, h: 5 } });
const EditRowIcon = chakra(PencilSquareIcon, { baseStyle: { w: 4, h: 4 } });
const DeleteRowIcon = chakra(TrashIcon, { baseStyle: { w: 4, h: 4 } });
const SaveRowIcon = chakra(CheckIcon, { baseStyle: { w: 4, h: 4 } });
const CancelRowIcon = chakra(XMarkIcon, { baseStyle: { w: 4, h: 4 } });
const AddIcon = chakra(PlusIcon, { baseStyle: { w: 4, h: 4 } });
const RefreshIcon = chakra(ArrowPathIcon, { baseStyle: { w: 4, h: 4 } });

const LOGS_PAGE_SIZE = 20;

export const RenewalSettingsModal: FC = () => {
  const { isShowingRenewalSettings, onShowingRenewalSettings } = useDashboard();
  const { userData } = useGetUser();
  const isSudo = !!userData?.is_sudo;
  const { t } = useTranslation();
  const toast = useToast();

  // New plan form
  const [newName, setNewName] = useState("");
  const [newGb, setNewGb] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [savingNew, setSavingNew] = useState(false);

  // Editing row state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editGb, setEditGb] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete confirm state
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // Logs filter & pagination
  const [searchUsername, setSearchUsername] = useState("");
  const [logsOffset, setLogsOffset] = useState(0);

  const {
    data: plans = [],
    isLoading: plansLoading,
    refetch: refetchPlans,
  } = useQuery<RenewalPlan[]>(
    ["renewal-plans"],
    () => fetch("/renewal/plans"),
    {
      enabled: isShowingRenewalSettings,
    }
  );

  const {
    data: logsData,
    isLoading: logsLoading,
    isFetching: logsFetching,
    refetch: refetchLogs,
  } = useQuery<RenewalLogsResponse>(
    ["renewal-logs", "settings", searchUsername.trim(), logsOffset],
    () =>
      fetch("/renewal/logs", {
        query: {
          username: searchUsername.trim() || undefined,
          offset: logsOffset,
          limit: LOGS_PAGE_SIZE,
        },
      }),
    {
      enabled: isShowingRenewalSettings,
      keepPreviousData: true,
    }
  );

  const onClose = () => {
    setEditingId(null);
    setConfirmDeleteId(null);
    onShowingRenewalSettings(false);
  };

  const handleAddPlan = async () => {
    const name = newName.trim();
    const gb = Number(newGb);
    const price = Number(newPrice);
    if (
      !name ||
      !Number.isFinite(gb) ||
      gb < 0 ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      toast({
        title: t("renewalSettings.invalidPlan"),
        status: "warning",
        position: "top",
        isClosable: true,
      });
      return;
    }

    setSavingNew(true);
    try {
      await fetch("/renewal/plans", {
        method: "POST",
        body: {
          name,
          data_limit_gb: gb,
          monthly_price: Math.round(price),
        },
      });
      setNewName("");
      setNewGb("");
      setNewPrice("");
      await queryClient.invalidateQueries(["renewal-plans"]);
      refetchPlans();
      toast({
        title: t("renewalSettings.planAdded"),
        status: "success",
        position: "top",
        isClosable: true,
      });
    } catch (err: any) {
      toast({
        title: err?.data?.detail || t("renewalSettings.saveError"),
        status: "error",
        position: "top",
        isClosable: true,
      });
    } finally {
      setSavingNew(false);
    }
  };

  const startEdit = (plan: RenewalPlan) => {
    setConfirmDeleteId(null);
    setEditingId(plan.id);
    setEditName(plan.name);
    setEditGb(String(plan.data_limit_gb));
    setEditPrice(String(plan.monthly_price));
  };

  const handleSaveEdit = async () => {
    if (editingId === null) return;
    const name = editName.trim();
    const gb = Number(editGb);
    const price = Number(editPrice);
    if (
      !name ||
      !Number.isFinite(gb) ||
      gb < 0 ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      toast({
        title: t("renewalSettings.invalidPlan"),
        status: "warning",
        position: "top",
        isClosable: true,
      });
      return;
    }

    setSavingEdit(true);
    try {
      await fetch(`/renewal/plans/${editingId}`, {
        method: "PUT",
        body: {
          name,
          data_limit_gb: gb,
          monthly_price: Math.round(price),
        },
      });
      setEditingId(null);
      await queryClient.invalidateQueries(["renewal-plans"]);
      refetchPlans();
      toast({
        title: t("renewalSettings.planUpdated"),
        status: "success",
        position: "top",
        isClosable: true,
      });
    } catch (err: any) {
      toast({
        title: err?.data?.detail || t("renewalSettings.saveError"),
        status: "error",
        position: "top",
        isClosable: true,
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeletePlan = async (planId: number) => {
    setDeletingId(planId);
    try {
      await fetch(`/renewal/plans/${planId}`, { method: "DELETE" });
      setConfirmDeleteId(null);
      await queryClient.invalidateQueries(["renewal-plans"]);
      refetchPlans();
      toast({
        title: t("renewalSettings.planDeleted"),
        status: "success",
        position: "top",
        isClosable: true,
      });
    } catch (err: any) {
      toast({
        title: err?.data?.detail || t("renewalSettings.saveError"),
        status: "error",
        position: "top",
        isClosable: true,
      });
    } finally {
      setDeletingId(null);
    }
  };

  const totalLogs = logsData?.total ?? 0;
  const totalAmount = logsData?.total_amount ?? 0;
  const logs = logsData?.logs ?? [];
  const hasNextPage = logsOffset + LOGS_PAGE_SIZE < totalLogs;
  const hasPrevPage = logsOffset > 0;

  return (
    <Modal
      isCentered
      isOpen={isShowingRenewalSettings}
      onClose={onClose}
      size="4xl"
      scrollBehavior="inside"
    >
      <ModalOverlay bg="blackAlpha.300" backdropFilter="blur(10px)" />
      <ModalContent mx="3">
        <ModalHeader pt={5} pb={2}>
          <HStack spacing={3}>
            <Icon color="green">
              <BanknotesSmallIcon />
            </Icon>
            <Box>
              <Text fontWeight="semibold" fontSize="lg">
                {t("renewalSettings.title")}
              </Text>
              <Text fontSize="xs" fontWeight="normal" color="gray.500">
                {t("renewalSettings.subtitle")}
              </Text>
            </Box>
          </HStack>
        </ModalHeader>
        <ModalCloseButton mt={3} />
        <ModalBody>
          <Tabs colorScheme="primary" variant="enclosed">
            <TabList>
              <Tab fontSize="sm">{t("renewalSettings.tabPlans")}</Tab>
              <Tab fontSize="sm">{t("renewalSettings.tabHistory")}</Tab>
            </TabList>
            <TabPanels>
              {/* Plans Tab */}
              <TabPanel px={0} pt={4}>
                <VStack align="stretch" spacing={4}>
                  {plansLoading ? (
                    <HStack justify="center" py={6}>
                      <Spinner size="sm" />
                    </HStack>
                  ) : (
                    <Box overflowX="auto" borderWidth="1px" rounded="md">
                      <Table size="sm">
                        <Thead>
                          <Tr>
                            <Th>{t("renewalSettings.planName")}</Th>
                            <Th>{t("renewalSettings.planLimitGb")}</Th>
                            <Th>
                              {t("renewalSettings.monthlyPrice")} (
                              {t("renewal.toman")})
                            </Th>
                            {isSudo && <Th textAlign="end">{t("renewalSettings.actions")}</Th>}
                          </Tr>
                        </Thead>
                        <Tbody>
                          {plans.length === 0 ? (
                            <Tr>
                              <Td colSpan={isSudo ? 4 : 3} textAlign="center" color="gray.500">
                                {t("renewalSettings.noPlans")}
                              </Td>
                            </Tr>
                          ) : (
                            plans.map((plan) => {
                              const isEditing = editingId === plan.id;
                              return (
                                <Tr key={plan.id}>
                                  <Td>
                                    {isEditing ? (
                                      <Input
                                        size="xs"
                                        value={editName}
                                        onChange={(e) => setEditName(e.target.value)}
                                      />
                                    ) : (
                                      <Text fontWeight="medium">{plan.name}</Text>
                                    )}
                                  </Td>
                                  <Td>
                                    {isEditing ? (
                                      <Input
                                        size="xs"
                                        type="number"
                                        min={0}
                                        step="any"
                                        value={editGb}
                                        onChange={(e) => setEditGb(e.target.value)}
                                      />
                                    ) : (
                                      <Badge variant="subtle">
                                        {plan.data_limit_gb === 0
                                          ? "∞"
                                          : `${plan.data_limit_gb} GB`}
                                      </Badge>
                                    )}
                                  </Td>
                                  <Td>
                                    {isEditing ? (
                                      <Input
                                        size="xs"
                                        type="number"
                                        min={0}
                                        value={editPrice}
                                        onChange={(e) => setEditPrice(e.target.value)}
                                      />
                                    ) : (
                                      <Text fontWeight="semibold">
                                        {formatToman(plan.monthly_price)}{" "}
                                        <Text as="span" fontSize="xs" color="gray.500">
                                          {t("renewal.toman")}
                                        </Text>
                                      </Text>
                                    )}
                                  </Td>
                                  {isSudo && (
                                    <Td>
                                      <HStack justify="flex-end" spacing={1}>
                                        {isEditing ? (
                                          <>
                                            <IconButton
                                              size="xs"
                                              colorScheme="green"
                                              aria-label="save plan"
                                              icon={
                                                savingEdit ? (
                                                  <Spinner size="xs" />
                                                ) : (
                                                  <SaveRowIcon />
                                                )
                                              }
                                              onClick={handleSaveEdit}
                                              isDisabled={savingEdit}
                                            />
                                            <IconButton
                                              size="xs"
                                              variant="outline"
                                              aria-label="cancel edit"
                                              icon={<CancelRowIcon />}
                                              onClick={() => setEditingId(null)}
                                            />
                                          </>
                                        ) : confirmDeleteId === plan.id ? (
                                          <>
                                            <Button
                                              size="xs"
                                              colorScheme="red"
                                              onClick={() => handleDeletePlan(plan.id)}
                                              isLoading={deletingId === plan.id}
                                            >
                                              {t("delete")}
                                            </Button>
                                            <Button
                                              size="xs"
                                              variant="ghost"
                                              onClick={() => setConfirmDeleteId(null)}
                                            >
                                              {t("cancel")}
                                            </Button>
                                          </>
                                        ) : (
                                          <>
                                            <Tooltip label={t("renewalSettings.edit")}>
                                              <IconButton
                                                size="xs"
                                                variant="ghost"
                                                aria-label="edit plan"
                                                icon={<EditRowIcon />}
                                                onClick={() => startEdit(plan)}
                                              />
                                            </Tooltip>
                                            <Tooltip label={t("delete")}>
                                              <IconButton
                                                size="xs"
                                                variant="ghost"
                                                colorScheme="red"
                                                aria-label="delete plan"
                                                icon={<DeleteRowIcon />}
                                                onClick={() => setConfirmDeleteId(plan.id)}
                                              />
                                            </Tooltip>
                                          </>
                                        )}
                                      </HStack>
                                    </Td>
                                  )}
                                </Tr>
                              );
                            })
                          )}
                        </Tbody>
                      </Table>
                    </Box>
                  )}

                  {isSudo && (
                    <>
                      <Divider />
                      <Box>
                        <Text fontSize="sm" fontWeight="semibold" mb={2}>
                          {t("renewalSettings.addNewPlan")}
                        </Text>
                        <SimpleGrid columns={{ base: 1, sm: 4 }} spacing={3} alignItems="end">
                          <FormControl>
                            <FormLabel fontSize="xs" mb={1}>
                              {t("renewalSettings.planName")}
                            </FormLabel>
                            <Input
                              size="sm"
                              placeholder={t("renewalSettings.planNamePlaceholder")}
                              value={newName}
                              onChange={(e) => setNewName(e.target.value)}
                            />
                          </FormControl>
                          <FormControl>
                            <FormLabel fontSize="xs" mb={1}>
                              {t("renewalSettings.planLimitGb")}
                            </FormLabel>
                            <Input
                              size="sm"
                              type="number"
                              min={0}
                              step="any"
                              placeholder="50"
                              value={newGb}
                              onChange={(e) => setNewGb(e.target.value)}
                            />
                          </FormControl>
                          <FormControl>
                            <FormLabel fontSize="xs" mb={1}>
                              {t("renewalSettings.monthlyPrice")} ({t("renewal.toman")})
                            </FormLabel>
                            <Input
                              size="sm"
                              type="number"
                              min={0}
                              placeholder="400000"
                              value={newPrice}
                              onChange={(e) => setNewPrice(e.target.value)}
                            />
                          </FormControl>
                          <Button
                            size="sm"
                            colorScheme="primary"
                            leftIcon={savingNew ? <Spinner size="xs" /> : <AddIcon />}
                            onClick={handleAddPlan}
                            isDisabled={savingNew}
                          >
                            {t("renewalSettings.addPlan")}
                          </Button>
                        </SimpleGrid>
                        <Text fontSize="xs" color="gray.500" mt={1.5}>
                          {t("renewalSettings.unlimitedHint")}
                        </Text>
                      </Box>
                    </>
                  )}
                </VStack>
              </TabPanel>

              {/* History Tab */}
              <TabPanel px={0} pt={4}>
                <VStack align="stretch" spacing={4}>
                  <SimpleGrid columns={{ base: 1, sm: 2 }} spacing={3}>
                    <Box
                      p={3}
                      rounded="md"
                      borderWidth="1px"
                      bg="gray.50"
                      _dark={{ bg: "whiteAlpha.50", borderColor: "gray.700" }}
                    >
                      <Text fontSize="xs" color="gray.500">
                        {t("renewalSettings.totalRenewals")}
                      </Text>
                      <Text fontSize="xl" fontWeight="bold">
                        {totalLogs.toLocaleString("en-US")}
                      </Text>
                    </Box>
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
                      <Text fontSize="xs" color="gray.600" _dark={{ color: "gray.300" }}>
                        {t("renewalSettings.totalRevenue")}
                      </Text>
                      <Text fontSize="xl" fontWeight="bold">
                        {formatToman(totalAmount)}{" "}
                        <Text as="span" fontSize="sm" fontWeight="medium">
                          {t("renewal.toman")}
                        </Text>
                      </Text>
                    </Box>
                  </SimpleGrid>

                  <HStack>
                    <Input
                      size="sm"
                      placeholder={t("renewalSettings.searchUsername")}
                      value={searchUsername}
                      onChange={(e) => {
                        setSearchUsername(e.target.value);
                        setLogsOffset(0);
                      }}
                    />
                    <IconButton
                      size="sm"
                      variant="outline"
                      aria-label="refresh logs"
                      icon={logsFetching ? <Spinner size="xs" /> : <RefreshIcon />}
                      onClick={() => refetchLogs()}
                    />
                  </HStack>

                  {logsLoading ? (
                    <HStack justify="center" py={6}>
                      <Spinner size="sm" />
                    </HStack>
                  ) : logs.length === 0 ? (
                    <Text fontSize="sm" color="gray.500" textAlign="center" py={6}>
                      {t("renewal.noHistory")}
                    </Text>
                  ) : (
                    <Box overflowX="auto" borderWidth="1px" rounded="md">
                      <Table size="sm">
                        <Thead>
                          <Tr>
                            <Th>{t("username")}</Th>
                            <Th>{t("renewal.plan")}</Th>
                            <Th>{t("renewal.durationShort")}</Th>
                            <Th>{t("renewal.amountLabel")}</Th>
                            <Th>{t("renewal.newExpire")}</Th>
                            <Th>{t("renewalSettings.admin")}</Th>
                            <Th>{t("renewal.date")}</Th>
                            <Th>{t("renewal.note")}</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {logs.map((log) => (
                            <Tr key={log.id}>
                              <Td fontWeight="medium" whiteSpace="nowrap">
                                {log.username}
                              </Td>
                              <Td whiteSpace="nowrap" fontSize="xs">
                                {log.plan_name ||
                                  (log.data_limit
                                    ? formatBytes(log.data_limit)
                                    : "∞")}
                              </Td>
                              <Td whiteSpace="nowrap" fontSize="xs">
                                {t("renewal.monthsOption", { count: log.months })}
                              </Td>
                              <Td whiteSpace="nowrap" fontWeight="semibold" fontSize="xs">
                                {formatToman(log.amount)} {t("renewal.toman")}
                              </Td>
                              <Td whiteSpace="nowrap" fontSize="xs">
                                {log.old_expire
                                  ? `${formatUnixDate(log.old_expire)} ← `
                                  : ""}
                                {formatUnixDate(log.new_expire)}
                              </Td>
                              <Td whiteSpace="nowrap" fontSize="xs" color="gray.500">
                                {log.admin_username || "-"}
                              </Td>
                              <Td whiteSpace="nowrap" fontSize="xs" color="gray.500">
                                {formatUtcDateTime(log.created_at)}
                              </Td>
                              <Td fontSize="xs" maxW="160px" isTruncated title={log.note || ""}>
                                {log.note || "-"}
                              </Td>
                            </Tr>
                          ))}
                        </Tbody>
                      </Table>
                    </Box>
                  )}

                  {totalLogs > LOGS_PAGE_SIZE && (
                    <HStack justify="space-between">
                      <Button
                        size="xs"
                        variant="outline"
                        isDisabled={!hasPrevPage}
                        onClick={() =>
                          setLogsOffset((prev) => Math.max(0, prev - LOGS_PAGE_SIZE))
                        }
                      >
                        {t("previous")}
                      </Button>
                      <Text fontSize="xs" color="gray.500">
                        {logsOffset + 1} - {Math.min(logsOffset + LOGS_PAGE_SIZE, totalLogs)} /{" "}
                        {totalLogs}
                      </Text>
                      <Button
                        size="xs"
                        variant="outline"
                        isDisabled={!hasNextPage}
                        onClick={() => setLogsOffset((prev) => prev + LOGS_PAGE_SIZE)}
                      >
                        {t("next")}
                      </Button>
                    </HStack>
                  )}
                </VStack>
              </TabPanel>
            </TabPanels>
          </Tabs>
        </ModalBody>
        <ModalFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
