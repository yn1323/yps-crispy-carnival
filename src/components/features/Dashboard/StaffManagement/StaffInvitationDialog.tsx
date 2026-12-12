import { Box, Flex, Heading, HStack, Stack, Text } from "@chakra-ui/react";
import { forwardRef, type ReactNode, type RefObject, useEffect, useRef } from "react";
import type { IconType } from "react-icons";
import { LuChevronRight, LuClipboardPenLine, LuQrCode, LuUsersRound } from "react-icons/lu";
import type { Id } from "@/convex/_generated/dataModel";
import { PeopleCapacityResolutionAlert } from "@/src/components/shared/PeopleCapacityResolutionAlert";
import { Button } from "@/src/components/ui/Button";
import type { PeopleCapacityResolution } from "@/src/domains/organizationBilling/peopleCapacity";
import type { AddStaffFormData } from "../AddStaffForm";
import { AddStaffForm } from "../AddStaffForm";
import { StaffRegistrationLinkPanel } from "../StaffRegistrationLinkPanel";
import { OrganizationPeopleCandidateList } from "./OrganizationPeopleCandidateList";
import { getStaffInvitationSelectedMethod, StaffInvitationDialogShell } from "./StaffInvitationDialogShell";

type DialogState = {
  isOpen: boolean;
  onOpenChange: (details: { open: boolean }) => void;
};

export type StaffInvitationMethod = "link" | "manual" | "organization";

export type StaffInvitationViewModel = {
  dialog: DialogState;
  selectedMethod: StaffInvitationMethod | null;
  showOrganizationPeopleAddition: boolean;
  registrationLinkId: Id<"shopRegistrationLinks"> | null;
  registrationUrl: string | null;
  registrationUrlError: boolean;
  peopleCapacityResolution: PeopleCapacityResolution | null;
  isRegistrationUrlLoading: boolean;
  isConfirmingRegistrationLinkRotation: boolean;
  isRotatingRegistrationLink: boolean;
  isAddingStaffs: boolean;
  selectedOrganizationPersonIds: Id<"organizationPeople">[];
  isAddingOrganizationPeople: boolean;
  onOpen: () => void | Promise<void>;
  onClose: () => void;
  onSelectMethod: (method: StaffInvitationMethod) => void;
  onBackToMethods: () => void;
  onRetryRegistrationUrl: () => void | Promise<void>;
  onRequestRegistrationLinkRotation: () => void;
  onCancelRegistrationLinkRotation: () => void;
  onRotateRegistrationLink: () => void | Promise<void>;
  onAddStaffs: (data: AddStaffFormData) => void | Promise<void>;
  onToggleOrganizationPerson: (personId: Id<"organizationPeople">) => void;
  onSyncOrganizationPersonCandidates: (personIds: Id<"organizationPeople">[]) => void;
  onAddOrganizationPeople: () => void | Promise<void>;
  onOpenBillingSettings?: () => void;
};

type Props = {
  invitation: StaffInvitationViewModel;
  isReadOnly?: boolean;
};

export function StaffInvitationDialog({ invitation, isReadOnly = false }: Props) {
  return (
    <StaffInvitationDialogView
      invitation={invitation}
      isReadOnly={isReadOnly}
      organizationPeopleContent={getOrganizationPeopleContent(invitation, isReadOnly)}
    />
  );
}

/** Dialogのガワを親で保持する間、遅延読み込みする本文だけを返す。 */
export function StaffInvitationDialogContent({ invitation, isReadOnly = false }: Props) {
  return (
    <StaffInvitationDialogBody
      invitation={invitation}
      organizationPeopleContent={getOrganizationPeopleContent(invitation, isReadOnly)}
    />
  );
}

function getOrganizationPeopleContent(invitation: StaffInvitationViewModel, isReadOnly: boolean) {
  return (
    <OrganizationPeopleCandidateList
      enabled={
        !isReadOnly &&
        invitation.showOrganizationPeopleAddition &&
        invitation.dialog.isOpen &&
        invitation.selectedMethod === "organization"
      }
      isReadOnly={isReadOnly}
      selectedPersonIds={invitation.selectedOrganizationPersonIds}
      isAdding={invitation.isAddingOrganizationPeople}
      onToggle={invitation.onToggleOrganizationPerson}
      onCandidatesChange={invitation.onSyncOrganizationPersonCandidates}
    />
  );
}

type ViewProps = Props & {
  organizationPeopleContent: ReactNode;
};

type BodyProps = {
  invitation: StaffInvitationViewModel;
  organizationPeopleContent: ReactNode;
};

export function StaffInvitationDialogView({ invitation, isReadOnly = false, organizationPeopleContent }: ViewProps) {
  return (
    <StaffInvitationDialogShell invitation={invitation} isReadOnly={isReadOnly}>
      <StaffInvitationDialogBody invitation={invitation} organizationPeopleContent={organizationPeopleContent} />
    </StaffInvitationDialogShell>
  );
}

function StaffInvitationDialogBody({ invitation, organizationPeopleContent }: BodyProps) {
  const selectedMethod = getStaffInvitationSelectedMethod(invitation);
  const isBusy =
    invitation.isAddingStaffs || invitation.isAddingOrganizationPeople || invitation.isRotatingRegistrationLink;
  const methodButtonRefs = useRef<Partial<Record<StaffInvitationMethod, HTMLButtonElement | null>>>({});
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const rotationTriggerRef = useRef<HTMLButtonElement>(null);
  const lastSelectedMethodRef = useRef<StaffInvitationMethod>("link");
  const wasConfirmingRegistrationLinkRotationRef = useRef(false);

  useEffect(() => {
    if (!invitation.dialog.isOpen) return;

    if (selectedMethod) {
      detailHeadingRef.current?.focus();
      return;
    }

    const previousButton = methodButtonRefs.current[lastSelectedMethodRef.current];
    (previousButton ?? methodButtonRefs.current.link)?.focus();
  }, [invitation.dialog.isOpen, selectedMethod]);

  useEffect(() => {
    const wasConfirming = wasConfirmingRegistrationLinkRotationRef.current;
    wasConfirmingRegistrationLinkRotationRef.current = invitation.isConfirmingRegistrationLinkRotation;
    if (!invitation.dialog.isOpen || !wasConfirming || invitation.isConfirmingRegistrationLinkRotation) return;

    const restoreFocus = () => rotationTriggerRef.current?.focus();
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(restoreFocus);
    else restoreFocus();
  }, [invitation.dialog.isOpen, invitation.isConfirmingRegistrationLinkRotation]);

  const handleSelectMethod = (method: StaffInvitationMethod) => {
    lastSelectedMethodRef.current = method;
    invitation.onSelectMethod(method);
  };

  if (invitation.isConfirmingRegistrationLinkRotation) {
    return <RegistrationLinkRotationConfirmation />;
  }

  return (
    <Stack gap={5} pt={2} minH={0}>
      {selectedMethod === null && (
        <StaffInvitationMethodMenu
          showOrganizationPeopleAddition={invitation.showOrganizationPeopleAddition}
          disabled={isBusy}
          buttonRefs={methodButtonRefs}
          onSelect={handleSelectMethod}
        />
      )}

      {selectedMethod !== null && <StaffInvitationDetailHeader ref={detailHeadingRef} method={selectedMethod} />}

      {selectedMethod === "link" && (
        <Stack gap={6}>
          <StaffRegistrationLinkPanel
            registrationUrl={invitation.registrationUrl}
            isLoading={invitation.isRegistrationUrlLoading}
            hasError={invitation.registrationUrlError}
            onRetry={invitation.onRetryRegistrationUrl}
            onRequestRegistrationLinkRotation={
              invitation.registrationLinkId ? invitation.onRequestRegistrationLinkRotation : undefined
            }
            rotationTriggerRef={rotationTriggerRef}
          />
        </Stack>
      )}

      <Box hidden={selectedMethod !== "manual"}>
        <Stack gap={4}>
          {invitation.peopleCapacityResolution && (
            <PeopleCapacityResolutionAlert
              resolution={invitation.peopleCapacityResolution}
              retryActionLabel="スタッフを追加"
              onOpenBillingSettings={invitation.onOpenBillingSettings}
            />
          )}
          <AddStaffForm onSubmit={invitation.onAddStaffs} />
        </Stack>
      </Box>

      {selectedMethod === "organization" && invitation.showOrganizationPeopleAddition && (
        <Box>{organizationPeopleContent}</Box>
      )}
    </Stack>
  );
}

function RegistrationLinkRotationConfirmation() {
  return (
    <Stack gap={3} pt={2} color="gray.800">
      <Text lineHeight="tall">
        いたずら等防止目的でリンクを再発行します。
        <br />
        これまでのリンクは利用できなくなります。
        <br />
        よろしいですか？
      </Text>
    </Stack>
  );
}

type MethodOption = {
  method: StaffInvitationMethod;
  title: string;
  description: string;
  icon: IconType;
};

const METHOD_OPTIONS: MethodOption[] = [
  {
    method: "link",
    title: "スタッフ本人に登録してもらう",
    description: "招待リンクからスタッフ本人が名前、メールアドレスを登録します",
    icon: LuQrCode,
  },
  {
    method: "manual",
    title: "あなたが情報を入力する",
    description: "管理者がスタッフの氏名とメールアドレスを登録します",
    icon: LuClipboardPenLine,
  },
  {
    method: "organization",
    title: "組織から探して追加する",
    description: "別店舗、店舗未所属のスタッフを追加します",
    icon: LuUsersRound,
  },
];

type MethodMenuProps = {
  showOrganizationPeopleAddition: boolean;
  disabled: boolean;
  buttonRefs: RefObject<Partial<Record<StaffInvitationMethod, HTMLButtonElement | null>>>;
  onSelect: (method: StaffInvitationMethod) => void;
};

function StaffInvitationMethodMenu({
  showOrganizationPeopleAddition,
  disabled,
  buttonRefs,
  onSelect,
}: MethodMenuProps) {
  const options = METHOD_OPTIONS.filter(({ method }) => method !== "organization" || showOrganizationPeopleAddition);

  return (
    <Stack gap={4}>
      <Stack gap={3}>
        {options.map(({ method, title, description, icon: MethodIcon }) => {
          const titleId = `staff-addition-method-${method}-title`;
          const descriptionId = `staff-addition-method-${method}-description`;

          return (
            <Button
              key={method}
              ref={(node) => {
                buttonRefs.current[method] = node;
              }}
              type="button"
              variant="outline"
              aria-labelledby={titleId}
              aria-describedby={descriptionId}
              disabled={disabled}
              w="full"
              h="auto"
              minH={{ base: "92px", sm: "88px" }}
              px={{ base: 3.5, sm: 4 }}
              py={3.5}
              justifyContent="flex-start"
              textAlign="left"
              whiteSpace="normal"
              bg="white"
              borderColor="border.default"
              borderRadius="xl"
              boxShadow="xs"
              transition="background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease"
              _hover={disabled ? undefined : { bg: "gray.50", borderColor: "gray.300", boxShadow: "sm" }}
              _active={disabled ? undefined : { bg: "gray.100" }}
              _focusVisible={{
                outlineWidth: "2px",
                outlineStyle: "solid",
                outlineColor: "teal.500",
                outlineOffset: "2px",
              }}
              onClick={() => onSelect(method)}
            >
              <HStack gap={3.5} align="center" w="full" minW={0}>
                <Flex
                  boxSize={{ base: "42px", sm: "44px" }}
                  borderRadius="lg"
                  bg="teal.50"
                  color="teal.700"
                  align="center"
                  justify="center"
                  flexShrink={0}
                  fontSize="xl"
                  aria-hidden
                >
                  <MethodIcon />
                </Flex>
                <Stack gap={1} flex={1} minW={0}>
                  <Text id={titleId} fontWeight="semibold" color="gray.900" lineHeight="short">
                    {title}
                  </Text>
                  <Text id={descriptionId} fontSize="sm" color="fg.muted" lineHeight="tall">
                    {description}
                  </Text>
                </Stack>
                <Flex color="gray.400" fontSize="lg" flexShrink={0} aria-hidden>
                  <LuChevronRight />
                </Flex>
              </HStack>
            </Button>
          );
        })}
      </Stack>
    </Stack>
  );
}

const METHOD_TITLES: Record<StaffInvitationMethod, string> = {
  link: "スタッフ本人に登録してもらう",
  manual: "管理者が情報を入力して追加する",
  organization: "組織から探して追加する",
};

type DetailHeaderProps = {
  method: StaffInvitationMethod;
};

const StaffInvitationDetailHeader = forwardRef<HTMLHeadingElement, DetailHeaderProps>(({ method }, ref) => (
  <Heading
    ref={ref}
    as="h3"
    fontSize="lg"
    fontWeight="bold"
    color="gray.900"
    tabIndex={-1}
    _focusVisible={{
      outlineWidth: "2px",
      outlineStyle: "solid",
      outlineColor: "teal.500",
      outlineOffset: "2px",
    }}
  >
    {METHOD_TITLES[method]}
  </Heading>
));

StaffInvitationDetailHeader.displayName = "StaffInvitationDetailHeader";
