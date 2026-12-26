import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useAppStore } from "./store/useAppStore";
import { TopToolbar } from "./components/layout/TopToolbar";
import { LeftSidebar } from "./components/layout/LeftSidebar";
import { EditorWorkspace } from "./components/layout/EditorWorkspace";
import { StatusBar } from "./components/layout/StatusBar";
import { NewConnectionWizard } from "./components/modals/NewConnectionWizard";
import { DriverManagerModal } from "./components/modals/DriverManagerModal";
import { TransactionLogModal } from "./components/modals/TransactionLogModal";
import { GlobalSearchModal } from "./components/modals/GlobalSearchModal";
import { ThemePickerModal } from "./components/modals/ThemePickerModal";
import { AboutModal } from "./components/modals/AboutModal";
import { InstallExtensionsModal } from "./components/modals/InstallExtensionsModal";
import { CreateRoleModal } from "./components/modals/CreateRoleModal";
import { CreateTablespaceModal } from "./components/modals/CreateTablespaceModal";
import { CreateEventTriggerModal } from "./components/modals/CreateEventTriggerModal";
import { CreateFunctionModal } from "./components/modals/CreateFunctionModal";
import { CreateTriggerModal } from "./components/modals/CreateTriggerModal";
import { CreateViewModal } from "./components/modals/CreateViewModal";
import { CreatePublicationModal } from "./components/modals/CreatePublicationModal";
import { CreateSubscriptionModal } from "./components/modals/CreateSubscriptionModal";
import { ConnectionErrorModal } from "./components/modals/ConnectionErrorModal";
import { applyThemeToDocument } from "./themes/themeCatalog";

export default function App() {
  const loadConnections = useAppStore((s) => s.loadConnections);
  const loadScriptBookmarks = useAppStore((s) => s.loadScriptBookmarks);
  const openSqlFileFromDisk = useAppStore((s) => s.openSqlFileFromDisk);
  const modals = useAppStore((s) => s.modals);
  const installExtensionsConnectionId = useAppStore(
    (s) => s.installExtensionsConnectionId
  );
  const createRoleConnectionId = useAppStore((s) => s.createRoleConnectionId);
  const closeCreateRoleModal = useAppStore((s) => s.closeCreateRoleModal);
  const createTablespaceConnectionId = useAppStore(
    (s) => s.createTablespaceConnectionId
  );
  const closeCreateTablespaceModal = useAppStore(
    (s) => s.closeCreateTablespaceModal
  );
  const createEventTriggerConnectionId = useAppStore(
    (s) => s.createEventTriggerConnectionId
  );
  const closeCreateEventTriggerModal = useAppStore(
    (s) => s.closeCreateEventTriggerModal
  );
  const createFunctionTarget = useAppStore((s) => s.createFunctionTarget);
  const closeCreateFunctionModal = useAppStore(
    (s) => s.closeCreateFunctionModal
  );
  const createTriggerTarget = useAppStore((s) => s.createTriggerTarget);
  const closeCreateTriggerModal = useAppStore((s) => s.closeCreateTriggerModal);
  const createViewTarget = useAppStore((s) => s.createViewTarget);
  const closeCreateViewModal = useAppStore((s) => s.closeCreateViewModal);
  const createPublicationConnectionId = useAppStore(
    (s) => s.createPublicationConnectionId
  );
  const closeCreatePublicationModal = useAppStore(
    (s) => s.closeCreatePublicationModal
  );
  const createSubscriptionTarget = useAppStore(
    (s) => s.createSubscriptionTarget
  );
  const closeCreateSubscriptionModal = useAppStore(
    (s) => s.closeCreateSubscriptionModal
  );
  const zoomLevel = useAppStore((s) => s.zoomLevel);
  const zoomIn = useAppStore((s) => s.zoomIn);
  const zoomOut = useAppStore((s) => s.zoomOut);
  const resetZoom = useAppStore((s) => s.resetZoom);
  const closeActiveModalOrTab = useAppStore((s) => s.closeActiveModalOrTab);
  const themeId = useAppStore((s) => s.themeId);
  const customThemes = useAppStore((s) => s.customThemes);

  useEffect(() => {
    applyThemeToDocument(themeId, customThemes);
  }, [themeId, customThemes]);

  useEffect(() => {
    if (themeId !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyThemeToDocument("system", customThemes);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [themeId, customThemes]);

  useEffect(() => {
    loadConnections();
    loadScriptBookmarks();
  }, [loadConnections, loadScriptBookmarks]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await getCurrentWebview().setZoom(zoomLevel);
      } catch {
        if (!cancelled) {
          document.documentElement.style.zoom = String(zoomLevel);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [zoomLevel]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (!e.shiftKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        e.stopPropagation();
        closeActiveModalOrTab();
      } else if (!e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        void openSqlFileFromDisk();
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        zoomIn();
      } else if (e.key === "-") {
        e.preventDefault();
        zoomOut();
      } else if (e.key === "0") {
        e.preventDefault();
        resetZoom();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [zoomIn, zoomOut, resetZoom, closeActiveModalOrTab, openSqlFileFromDisk]);

  useEffect(() => {
    const textInputTypes = new Set([
      "text",
      "search",
      "url",
      "tel",
      "email",
      "password",
      "number",
    ]);
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target;
      if (target instanceof HTMLInputElement) {
        if (!target.disabled && textInputTypes.has(target.type)) return;
      } else if (target instanceof HTMLTextAreaElement) {
        if (!target.disabled) return;
      } else if (target instanceof HTMLElement && target.isContentEditable) {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener("contextmenu", onContextMenu);
    return () => window.removeEventListener("contextmenu", onContextMenu);
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    listen("app://close-active", () => {
      closeActiveModalOrTab();
    })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {
        // Ignore when running outside Tauri webview (e.g. plain browser dev)
      });
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [closeActiveModalOrTab]);

  return (
    <div className="flex flex-col h-screen w-screen bg-[#1e1e1e] text-[#d4d4d4] select-none overflow-hidden">
      <TopToolbar />
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <LeftSidebar />
        <EditorWorkspace />
      </div>
      <StatusBar />

      {modals.newConnection && <NewConnectionWizard />}
      {modals.driverManager && <DriverManagerModal />}
      {modals.transactionLog && <TransactionLogModal />}
      {modals.globalSearch && <GlobalSearchModal />}
      {modals.themePicker && <ThemePickerModal />}
      {modals.about && <AboutModal />}
      {installExtensionsConnectionId && <InstallExtensionsModal />}
      {createRoleConnectionId && (
        <CreateRoleModal
          connectionId={createRoleConnectionId}
          onClose={closeCreateRoleModal}
        />
      )}
      {createTablespaceConnectionId && (
        <CreateTablespaceModal
          connectionId={createTablespaceConnectionId}
          onClose={closeCreateTablespaceModal}
        />
      )}
      {createEventTriggerConnectionId && (
        <CreateEventTriggerModal
          connectionId={createEventTriggerConnectionId}
          onClose={closeCreateEventTriggerModal}
        />
      )}
      {createFunctionTarget && (
        <CreateFunctionModal
          connectionId={createFunctionTarget.connectionId}
          defaultSchema={createFunctionTarget.schema}
          onClose={closeCreateFunctionModal}
        />
      )}
      {createTriggerTarget && (
        <CreateTriggerModal
          connectionId={createTriggerTarget.connectionId}
          defaultTableName={createTriggerTarget.tableName}
          defaultSchema={createTriggerTarget.schema}
          onClose={closeCreateTriggerModal}
        />
      )}
      {createViewTarget && (
        <CreateViewModal
          connectionId={createViewTarget.connectionId}
          defaultSchema={createViewTarget.schema}
          editingViewName={createViewTarget.editingViewName}
          onClose={closeCreateViewModal}
        />
      )}
      {createPublicationConnectionId && (
        <CreatePublicationModal
          connectionId={createPublicationConnectionId}
          onClose={closeCreatePublicationModal}
        />
      )}
      {createSubscriptionTarget && (
        <CreateSubscriptionModal
          connectionId={createSubscriptionTarget.connectionId}
          editingSubscription={createSubscriptionTarget.editingSubscription}
          onClose={closeCreateSubscriptionModal}
        />
      )}
      <ConnectionErrorModal />
    </div>
  );
}
