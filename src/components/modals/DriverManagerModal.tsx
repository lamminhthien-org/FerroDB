import { useState, useEffect } from "react";
import {
  X,
  HardDriveDownload,
  RefreshCw,
  Download,
  CheckCircle2,
  ArrowUpCircle,
  Loader2,
  Database,
} from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";
import type { DriverInfo } from "../../types";

export function DriverManagerModal() {
  const setModal = useAppStore((s) => s.setModal);
  const [drivers, setDrivers] = useState<DriverInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [busyDriverId, setBusyDriverId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listDrivers();
      setDrivers(list);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCheckUpdates = async () => {
    setChecking(true);
    setError(null);
    try {
      const updated = await api.checkDriverUpdates();
      setDrivers(updated);
    } catch (err) {
      setError(String(err));
    } finally {
      setChecking(false);
    }
  };

  const handleDownloadOrUpdate = async (driverId: string) => {
    setBusyDriverId(driverId);
    setError(null);
    try {
      const updated = await api.downloadOrUpdateDriver(driverId);
      setDrivers((prev) =>
        prev.map((d) => (d.id === updated.id ? updated : d))
      );
    } catch (err) {
      setError(String(err));
    } finally {
      setBusyDriverId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="w-[780px] max-w-full max-h-[85vh] bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="h-11 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <HardDriveDownload className="w-4 h-4 text-sky-400" />
            <span className="font-semibold text-sm text-white">
              Driver Manager
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              disabled={checking}
              onClick={handleCheckUpdates}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#333337] hover:bg-[#3e3e42] border border-[#454545] text-xs text-[#d4d4d4]"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`}
              />
              Check for Updates
            </button>
            <button
              onClick={() => setModal("driverManager", false)}
              className="p-1 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {error && (
          <div className="px-4 py-2 bg-rose-500/15 border-b border-rose-500/30 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Table */}
        <div className="flex-1 overflow-auto p-3">
          {loading ? (
            <div className="h-48 flex items-center justify-center text-[#969696] gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading drivers...
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#3c3c3c] text-[#969696]">
                  <th className="py-2 px-2 font-medium">Driver</th>
                  <th className="py-2 px-2 font-medium">Installed</th>
                  <th className="py-2 px-2 font-medium">Latest</th>
                  <th className="py-2 px-2 font-medium">Status</th>
                  <th className="py-2 px-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {drivers.map((drv) => {
                  const isBusy = busyDriverId === drv.id;
                  return (
                    <tr
                      key={drv.id}
                      className="border-b border-[#2d2d2d] hover:bg-[#2a2d2e]"
                    >
                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-2">
                          <Database className="w-4 h-4 text-sky-400 shrink-0" />
                          <div>
                            <div className="font-medium text-white">
                              {drv.name}
                            </div>
                            <div className="text-[11px] text-[#858585]">
                              {drv.description}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[#cccccc]">
                        {drv.installedVersion ?? "—"}
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[#cccccc]">
                        {drv.latestVersion}
                      </td>
                      <td className="py-2.5 px-2">
                        {drv.status === "installed" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px]">
                            <CheckCircle2 className="w-3 h-3" />
                            Up to date
                          </span>
                        ) : drv.status === "update_available" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px]">
                            <ArrowUpCircle className="w-3 h-3" />
                            Update available
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-500/20 text-zinc-300 border border-zinc-500/30 text-[11px]">
                            Not downloaded
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right">
                        <button
                          disabled={isBusy}
                          onClick={() => handleDownloadOrUpdate(drv.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#007acc] hover:bg-[#1f8ad2] disabled:opacity-50 text-white text-[11px]"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                          {drv.status === "not_downloaded"
                            ? "Download"
                            : drv.status === "update_available"
                            ? "Update"
                            : "Re-download"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="h-11 px-4 bg-[#2d2d30] border-t border-[#3c3c3c] flex items-center justify-end shrink-0">
          <button
            onClick={() => setModal("driverManager", false)}
            className="px-3.5 py-1.5 rounded bg-[#333337] hover:bg-[#3e3e42] text-xs text-[#d4d4d4]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
