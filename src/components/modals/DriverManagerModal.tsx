import { useState, useEffect } from "react";
import { X, Cpu, CheckCircle2, Loader2, Database } from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";
import type { DriverInfo } from "../../types";

export function DriverManagerModal() {
  const setModal = useAppStore((s) => s.setModal);
  const [drivers, setDrivers] = useState<DriverInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .listDrivers()
      .then((list) => {
        if (active) setDrivers(list);
      })
      .catch((err) => {
        if (active) setError(String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="w-[780px] max-w-full max-h-[85vh] bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="h-11 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-400" />
            <span className="font-semibold text-sm text-white">
              Native Rust Drivers
            </span>
          </div>
          <button
            onClick={() => setModal("driverManager", false)}
            className="p-1 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2 bg-[#1e1e1e] border-b border-[#3c3c3c] text-[11px] text-[#969696]">
          All database drivers are compiled directly into FerroLensDB as native Rust
          crates — no external JARs, JDBC downloads, or JVM required.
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
                  <th className="py-2 px-2 font-medium">Rust Crate</th>
                  <th className="py-2 px-2 font-medium">Version</th>
                  <th className="py-2 px-2 font-medium">Default Port</th>
                  <th className="py-2 px-2 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {drivers.map((drv) => (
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
                    <td className="py-2.5 px-2 font-mono text-sky-300">
                      {drv.crateName}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[#cccccc]">
                      {drv.version}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[#969696]">
                      {drv.defaultPort ?? "File / Embedded"}
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px]">
                        <CheckCircle2 className="w-3 h-3" />
                        Built-in Native
                      </span>
                    </td>
                  </tr>
                ))}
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
