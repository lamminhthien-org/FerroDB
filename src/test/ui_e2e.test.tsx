import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { InstallExtensionsModal } from "../components/modals/InstallExtensionsModal";
import { CreateRoleModal } from "../components/modals/CreateRoleModal";
import { RolePropertiesTab } from "../components/editors/RolePropertiesTab";
import { api } from "../api/tauri";
import type { EditorTab, RoleDetailInfo } from "../types";

const mockRefreshSchema = vi.fn().mockResolvedValue(undefined);
const mockSetStatusMessage = vi.fn();
const mockCloseInstallExtensionsModal = vi.fn();
const mockSwitchDatabase = vi.fn().mockResolvedValue(true);
const mockCloseTab = vi.fn();

const mockStoreState = {
  installExtensionsConnectionId: "conn-1" as string | null,
  closeInstallExtensionsModal: mockCloseInstallExtensionsModal,
  schemas: {
    "conn-1": {
      databaseName: "testdb",
      databases: ["testdb"],
      roles: [{ name: "app_user", oid: 100, isSuperuser: false, canLogin: true }],
      schemas: [
        {
          name: "public",
          tables: ["users", "orders"],
          foreignTables: [],
          views: [],
          materializedViews: [],
          functions: [],
          sequences: [],
          extensions: [],
        },
      ],
    },
  },
  refreshSchema: mockRefreshSchema,
  switchDatabase: mockSwitchDatabase,
  closeTab: mockCloseTab,
  setStatusMessage: mockSetStatusMessage,
};

vi.mock("../store/useAppStore", () => ({
  useAppStore: () => mockStoreState,
  getBaseConnectionId: (id: string) => id.split("::")[0],
  makeDbConnectionId: (baseId: string, dbName: string) => `${baseId}::${dbName}`,
}));

vi.mock("../api/tauri", () => ({
  api: {
    listExtensions: vi.fn(),
    installExtension: vi.fn(),
    createRole: vi.fn(),
    getRoleDetails: vi.fn(),
    updateRole: vi.fn(),
    getRolePermissions: vi.fn(),
    updateRolePermissions: vi.fn(),
    dropRole: vi.fn(),
    setRoleMembership: vi.fn(),
  },
}));

describe("UI E2E interactions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStoreState.installExtensionsConnectionId = "conn-1";
  });

  it("InstallExtensionsModal: searching for pgcrypto and double-clicking installs pgcrypto in public", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listExtensions).mockResolvedValue([
      {
        name: "uuid-ossp",
        defaultVersion: "1.1",
        installedVersion: null,
        installed: false,
        schema: null,
        description: "generate universally unique identifiers",
      },
      {
        name: "pgcrypto",
        defaultVersion: "1.3",
        installedVersion: null,
        installed: false,
        schema: null,
        description: "cryptographic functions",
      },
    ]);
    vi.mocked(api.installExtension).mockResolvedValue("ok");

    render(<InstallExtensionsModal />);

    await screen.findByText("pgcrypto");

    const filterInput = screen.getByPlaceholderText("Filter available extensions...");
    await user.type(filterInput, "pgcrypto");

    expect(screen.queryByText("uuid-ossp")).not.toBeInTheDocument();
    const pgcryptoCell = screen.getByText("pgcrypto");
    await user.dblClick(pgcryptoCell);

    await waitFor(() => {
      expect(api.installExtension).toHaveBeenCalledWith("conn-1", "pgcrypto", "public");
    });
    expect(mockRefreshSchema).toHaveBeenCalledWith("conn-1");
    expect(mockCloseInstallExtensionsModal).toHaveBeenCalled();
  });

  it("CreateRoleModal: typing role name and password and submitting calls api.createRole", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    vi.mocked(api.createRole).mockResolvedValue("ok");

    render(<CreateRoleModal connectionId="conn-1" onClose={onClose} />);

    const nameInput = screen.getByPlaceholderText("role_name");
    const passwordInput = screen.getByPlaceholderText("Optional password");
    await user.type(nameInput, "analytics_ro");
    await user.type(passwordInput, "s3cr3t!");

    const submitButton = screen.getByRole("button", { name: "OK" });
    await user.click(submitButton);

    await waitFor(() => {
      expect(api.createRole).toHaveBeenCalledWith("conn-1", {
        name: "analytics_ro",
        password: "s3cr3t!",
        isUser: true,
      });
    });
    expect(mockRefreshSchema).toHaveBeenCalledWith("conn-1");
    expect(onClose).toHaveBeenCalled();
  });

  it("RolePropertiesTab: updates and clears Valid Until in Settings, and applies SELECT/INSERT in Permissions", async () => {
    const user = userEvent.setup();
    const baseRole: RoleDetailInfo = {
      name: "app_user",
      oid: 100,
      description: null,
      isSuperuser: false,
      inherit: true,
      createRole: false,
      createDb: false,
      canLogin: true,
      replication: false,
      bypassRls: false,
      connLimit: -1,
      validUntil: null,
      members: [],
      roles: [],
      ddl: "CREATE ROLE app_user LOGIN;",
    };

    let currentValidUntil: string | null = null;
    vi.mocked(api.getRoleDetails).mockImplementation(async () => ({
      ...baseRole,
      validUntil: currentValidUntil,
    }));
    vi.mocked(api.updateRole).mockImplementation(async (_connId, req) => {
      currentValidUntil = req.validUntil ?? null;
      return "ok";
    });
    vi.mocked(api.getRolePermissions).mockResolvedValue([
      { privilege: "SELECT", granted: false, withGrant: false, withHierarchy: false },
      { privilege: "INSERT", granted: false, withGrant: false, withHierarchy: false },
      { privilege: "UPDATE", granted: false, withGrant: false, withHierarchy: false },
    ]);
    vi.mocked(api.updateRolePermissions).mockResolvedValue("ok");

    const tab: EditorTab = {
      id: "role-tab-1",
      type: "role",
      title: "app_user",
      connectionId: "conn-1",
      roleName: "app_user",
    };

    render(<RolePropertiesTab tab={tab} />);

    // Wait for role details to load
    await screen.findByDisplayValue("app_user");

    // Switch to Settings tab
    await user.click(screen.getByRole("button", { name: "Settings" }));

    const validUntilInput = screen.getByPlaceholderText(
      "e.g. 2030-01-01 00:00:00+00 (empty = never expires)"
    );
    await user.type(validUntilInput, "2030-01-01 00:00:00+00");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(api.updateRole).toHaveBeenCalledWith(
        "conn-1",
        expect.objectContaining({
          name: "app_user",
          validUntil: "2030-01-01 00:00:00+00",
        })
      );
    });

    // Clear Valid Until and save again
    await user.clear(validUntilInput);
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(api.updateRole).toHaveBeenLastCalledWith(
        "conn-1",
        expect.objectContaining({
          name: "app_user",
          validUntil: null,
        })
      );
    });

    // Switch to Permissions tab
    await user.click(screen.getByRole("button", { name: "Permissions" }));

    // Select the "users" table in the tree
    const usersTableBtn = await screen.findByRole("button", { name: "users" });
    await user.click(usersTableBtn);

    // Wait for permissions table to load and check SELECT and INSERT
    const selectCheckbox = await screen.findByLabelText("SELECT");
    const insertCheckbox = screen.getByLabelText("INSERT");
    await user.click(selectCheckbox);
    await user.click(insertCheckbox);

    // Click Apply Permissions and confirm in the SQL preview modal
    await user.click(screen.getByRole("button", { name: "Apply Permissions" }));
    await user.click(
      await screen.findByRole("button", { name: "Confirm & Run" })
    );

    await waitFor(() => {
      expect(api.updateRolePermissions).toHaveBeenCalledWith("conn-1", {
        roleName: "app_user",
        schema: "public",
        objectName: "users",
        objectType: "table",
        grants: [
          { privilege: "SELECT", withGrant: false },
          { privilege: "INSERT", withGrant: false },
        ],
        revokes: [],
      });
    });
  });
});
