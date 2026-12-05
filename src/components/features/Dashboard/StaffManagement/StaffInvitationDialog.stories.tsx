import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import type { Id } from "@/convex/_generated/dataModel";
import {
  OrganizationPeopleCandidateListView,
  type OrganizationPersonCandidate,
} from "./OrganizationPeopleCandidateList";
import {
  StaffInvitationDialogView,
  type StaffInvitationMethod,
  type StaffInvitationViewModel,
} from "./StaffInvitationDialog";

const personId = (value: string) => value as Id<"organizationPeople">;
const registrationLinkId = (value: string) => value as Id<"shopRegistrationLinks">;

const candidates: OrganizationPersonCandidate[] = [
  {
    personId: personId("person-1"),
    name: "佐藤 真由美",
    email: "mayumi.sato@example.com",
    shopNames: ["新宿店", "渋谷店"],
    isManager: true,
  },
  {
    personId: personId("person-2"),
    name: "高橋 健太",
    email: "kenta.takahashi@example.com",
    shopNames: ["新宿店"],
    isManager: false,
  },
  {
    personId: personId("person-3"),
    name: "鈴木 美咲",
    email: "misaki.suzuki@example.com",
    shopNames: [],
    isManager: false,
  },
];

const noop = () => {};

function createInvitation(
  selectedMethod: StaffInvitationMethod | null,
  overrides: Partial<StaffInvitationViewModel> = {},
): StaffInvitationViewModel {
  return {
    dialog: { isOpen: true, onOpenChange: noop },
    selectedMethod,
    showOrganizationPeopleAddition: true,
    registrationLinkId: registrationLinkId("registration-link-1"),
    registrationUrl: "https://shiftori.example.com/staff/register/shop_123",
    registrationUrlError: false,
    peopleCapacityResolution: null,
    isRegistrationUrlLoading: false,
    isConfirmingRegistrationLinkRotation: false,
    isRotatingRegistrationLink: false,
    isAddingStaffs: false,
    selectedOrganizationPersonIds: [],
    isAddingOrganizationPeople: false,
    onOpen: noop,
    onClose: noop,
    onSelectMethod: noop,
    onBackToMethods: noop,
    onRetryRegistrationUrl: noop,
    onRequestRegistrationLinkRotation: noop,
    onCancelRegistrationLinkRotation: noop,
    onRotateRegistrationLink: noop,
    onAddStaffs: noop,
    onToggleOrganizationPerson: noop,
    onSyncOrganizationPersonCandidates: noop,
    onAddOrganizationPeople: noop,
    ...overrides,
  };
}

const candidateList = (
  <OrganizationPeopleCandidateListView
    candidates={candidates}
    selectedPersonIds={[]}
    isAdding={false}
    onToggle={noop}
  />
);

const meta = {
  title: "Features/Dashboard/StaffInvitationDialog",
  component: StaffInvitationDialogView,
  parameters: { layout: "fullscreen" },
  args: {
    invitation: createInvitation(null),
    organizationPeopleContent: candidateList,
  },
} satisfies Meta<typeof StaffInvitationDialogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MethodSelection: Story = {};

export const LinkInvitation: Story = {
  args: {
    invitation: createInvitation("link"),
  },
};

export const LinkInvitationLoading: Story = {
  args: {
    invitation: createInvitation("link", {
      registrationUrl: null,
      isRegistrationUrlLoading: true,
    }),
  },
};

export const LinkInvitationError: Story = {
  args: {
    invitation: createInvitation("link", {
      registrationUrl: null,
      registrationUrlError: true,
    }),
  },
};

export const LinkRotationConfirmation: Story = {
  args: {
    invitation: createInvitation("link", {
      isConfirmingRegistrationLinkRotation: true,
    }),
  },
};

export const LinkRotationConfirmationMobile: Story = {
  tags: ["vrt-mobile1"],
  globals: { viewport: { value: "mobile1", isRotated: false } },
  args: {
    invitation: createInvitation("link", {
      isConfirmingRegistrationLinkRotation: true,
    }),
  },
};

export const LinkRotationConfirmationBehavior: Story = {
  parameters: { screenshot: { skip: true } },
  render: () => <RegistrationLinkRotationDialogHarness />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);

    const trigger = await page.findByRole("button", { name: "登録リンクを再発行" });
    await userEvent.click(trigger);

    const confirmation = await page.findByRole("alertdialog", { name: "登録リンクを再発行" });
    await expect(confirmation).toHaveTextContent(
      "いたずら等防止目的でリンクを再発行します。これまでのリンクは利用できなくなります。よろしいですか？",
    );
    await userEvent.click(within(confirmation).getByRole("button", { name: "キャンセル" }));

    const restoredTrigger = await page.findByRole("button", { name: "登録リンクを再発行" });
    await waitFor(() => expect(restoredTrigger).toHaveFocus());

    await userEvent.click(restoredTrigger);
    await userEvent.click(
      within(await page.findByRole("alertdialog", { name: "登録リンクを再発行" })).getByRole("button", {
        name: "再発行する",
      }),
    );
    const dialog = await page.findByRole("dialog", { name: "スタッフを追加" });
    await expect(
      within(dialog).getByText("https://shiftori.example.com/staff/register/shop_456?openExternalBrowser=1"),
    ).toBeInTheDocument();
  },
};

export const ManualRegistration: Story = {
  args: {
    invitation: createInvitation("manual"),
  },
};

export const OrganizationPeople: Story = {
  args: {
    invitation: createInvitation("organization"),
  },
};

const selectedPersonIds = [personId("person-1"), personId("person-3")];

export const OrganizationPeopleSelected: Story = {
  args: {
    invitation: createInvitation("organization", { selectedOrganizationPersonIds: selectedPersonIds }),
    organizationPeopleContent: (
      <OrganizationPeopleCandidateListView
        candidates={candidates}
        selectedPersonIds={selectedPersonIds}
        isAdding={false}
        onToggle={noop}
      />
    ),
  },
};

export const OrganizationPeopleAdding: Story = {
  args: {
    invitation: createInvitation("organization", {
      selectedOrganizationPersonIds: selectedPersonIds,
      isAddingOrganizationPeople: true,
    }),
    organizationPeopleContent: (
      <OrganizationPeopleCandidateListView
        candidates={candidates}
        selectedPersonIds={selectedPersonIds}
        isAdding
        onToggle={noop}
      />
    ),
  },
};

export const OrganizationPeopleEmpty: Story = {
  args: {
    invitation: createInvitation("organization"),
    organizationPeopleContent: (
      <OrganizationPeopleCandidateListView candidates={[]} selectedPersonIds={[]} isAdding={false} onToggle={noop} />
    ),
  },
};

export const OrganizationPeopleLoading: Story = {
  args: {
    invitation: createInvitation("organization"),
    organizationPeopleContent: (
      <OrganizationPeopleCandidateListView
        candidates={[]}
        isLoading
        selectedPersonIds={[]}
        isAdding={false}
        onToggle={noop}
      />
    ),
  },
};

export const OrganizationPeopleError: Story = {
  args: {
    invitation: createInvitation("organization"),
    organizationPeopleContent: (
      <OrganizationPeopleCandidateListView
        candidates={[]}
        errorMessage="追加方法に戻って、もう一度お試しください。"
        selectedPersonIds={[]}
        isAdding={false}
        onToggle={noop}
      />
    ),
  },
};

export const MethodSelectionMobile: Story = {
  tags: ["vrt-mobile1"],
  globals: { viewport: { value: "mobile1", isRotated: false } },
};

export const OrganizationPeopleMobile: Story = {
  tags: ["vrt-mobile1"],
  globals: { viewport: { value: "mobile1", isRotated: false } },
  args: {
    invitation: createInvitation("organization"),
  },
};

export const LinkInvitationMobile: Story = {
  tags: ["vrt-mobile1"],
  globals: { viewport: { value: "mobile1", isRotated: false } },
  args: {
    invitation: createInvitation("link"),
  },
};

export const ManualRegistrationMobile: Story = {
  tags: ["vrt-mobile1"],
  globals: { viewport: { value: "mobile1", isRotated: false } },
  args: {
    invitation: createInvitation("manual"),
  },
};

export const CandidateSelectionAddsOnSubmit: Story = {
  parameters: { screenshot: { skip: true } },
  render: () => <CandidateDialogHarness />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "スタッフを追加" });
    const submit = within(dialog).getByRole("button", { name: "追加する" });

    expect(within(dialog).queryByRole("button", { name: "戻る" })).not.toBeInTheDocument();
    expect(submit).toBeDisabled();

    await userEvent.click(within(dialog).getByRole("button", { name: "佐藤 真由美を追加する人に選ぶ" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "高橋 健太を追加する人に選ぶ" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "佐藤 真由美を追加する人から外す" }));

    expect(page.getByRole("dialog", { name: "スタッフを追加" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "佐藤 真由美を追加する人に選ぶ" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(within(dialog).getByRole("button", { name: "高橋 健太を追加する人から外す" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(page.queryByText("追加した人: person-2")).not.toBeInTheDocument();

    await userEvent.click(submit);

    await waitFor(() => expect(page.queryByRole("dialog", { name: "スタッフを追加" })).not.toBeInTheDocument());
    expect(await page.findByText("追加した人: person-2")).toBeInTheDocument();
  },
};

export const CandidateSelectionCancel: Story = {
  parameters: { screenshot: { skip: true } },
  render: () => <CandidateDialogHarness />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "スタッフを追加" });

    await userEvent.click(within(dialog).getByRole("button", { name: "高橋 健太を追加する人に選ぶ" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));

    await waitFor(() => expect(page.queryByRole("dialog", { name: "スタッフを追加" })).not.toBeInTheDocument());
    expect(await page.findByText("追加した人: なし")).toBeInTheDocument();
  },
};

/** 押した人を選ぶだけにし、「追加する」で選んだ人をまとめて渡すまでを再現する。 */
function CandidateDialogHarness() {
  const [selectedMethod, setSelectedMethod] = useState<StaffInvitationMethod | null>("organization");
  const [isOpen, setIsOpen] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Id<"organizationPeople">[]>([]);
  const [addedIds, setAddedIds] = useState<Id<"organizationPeople">[] | null>(null);

  const closeDialog = () => {
    setIsOpen(false);
    setSelectedMethod(null);
    setSelectedIds([]);
    setAddedIds((current) => current ?? []);
  };
  const invitation = createInvitation(selectedMethod, {
    dialog: {
      isOpen,
      onOpenChange: ({ open }) => {
        if (open) {
          setSelectedMethod(null);
          setIsOpen(true);
          return;
        }
        closeDialog();
      },
    },
    selectedOrganizationPersonIds: selectedIds,
    onClose: closeDialog,
    onSelectMethod: setSelectedMethod,
    onBackToMethods: () => setSelectedMethod(null),
    onToggleOrganizationPerson: (targetPersonId) =>
      setSelectedIds((current) =>
        current.includes(targetPersonId) ? current.filter((id) => id !== targetPersonId) : [...current, targetPersonId],
      ),
    onAddOrganizationPeople: () => {
      setAddedIds(selectedIds);
      closeDialog();
    },
  });

  return (
    <>
      {addedIds && <p>追加した人: {addedIds.length > 0 ? addedIds.join("、") : "なし"}</p>}
      {isOpen && (
        <StaffInvitationDialogView
          invitation={invitation}
          organizationPeopleContent={
            <OrganizationPeopleCandidateListView
              candidates={candidates}
              selectedPersonIds={selectedIds}
              isAdding={false}
              onToggle={invitation.onToggleOrganizationPerson}
            />
          }
        />
      )}
    </>
  );
}

function RegistrationLinkRotationDialogHarness() {
  const [isConfirming, setIsConfirming] = useState(false);
  const [url, setUrl] = useState("https://shiftori.example.com/staff/register/shop_123");
  const invitation = createInvitation("link", {
    registrationUrl: url,
    isConfirmingRegistrationLinkRotation: isConfirming,
    onRequestRegistrationLinkRotation: () => setIsConfirming(true),
    onCancelRegistrationLinkRotation: () => setIsConfirming(false),
    onRotateRegistrationLink: () => {
      setUrl("https://shiftori.example.com/staff/register/shop_456");
      setIsConfirming(false);
    },
  });

  return <StaffInvitationDialogView invitation={invitation} organizationPeopleContent={candidateList} />;
}
