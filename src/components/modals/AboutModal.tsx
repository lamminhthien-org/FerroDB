import React from "react";
import { Database, ExternalLink, Info, Scale, X } from "lucide-react";
import { useAppStore } from "../../store/useAppStore";

export const AboutModal: React.FC = () => {
  const setModal = useAppStore((s) => s.setModal);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[1px]"
      onClick={() => setModal("about", false)}
    >
      <div
        className="w-[500px] max-w-[92vw] bg-[#252526] border border-[#454545] rounded-lg shadow-2xl overflow-hidden text-[#d4d4d4]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#2d2d30] border-b border-[#3c3c3c]">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-[#3794ff]" />
            <h2 className="text-sm font-semibold text-white">About FerroLens</h2>
          </div>
          <button
            onClick={() => setModal("about", false)}
            className="p-1 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white transition-colors"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs leading-relaxed">
          {/* App Identity */}
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#094771] border border-[#3794ff]/40 flex items-center justify-center shrink-0">
              <Database className="w-5 h-5 text-[#3794ff]" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold text-white">FerroLens</span>
                <span className="px-1.5 py-0.5 rounded bg-[#333337] border border-[#454545] text-[10px] font-mono text-[#cccccc]">
                  v0.1.14
                </span>
              </div>
              <p className="text-[#a6a6a6]">
                A fast, lightweight, native desktop data analytics, visualization,
                and database workspace built with Rust, Tauri v2, and React.
              </p>
            </div>
          </div>

          {/* UI Reference & Attribution */}
          <div className="rounded-md bg-[#1e1e1e] border border-[#3c3c3c] p-3.5 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#3794ff]">
              UI Reference &amp; Attribution
            </div>
            <p className="text-[#cccccc]">
              FerroLens&apos;s workspace layout and user interface workflow are inspired
              by{" "}
              <a
                href="https://github.com/dbeaver/dbeaver"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#3794ff] hover:underline font-medium"
              >
                DBeaver Community Edition (Open Source)
                <ExternalLink className="w-3 h-3" />
              </a>
              , licensed under the Apache License 2.0.
            </p>
            <p className="text-[#969696] text-[11px]">
              Source:{" "}
              <a
                href="https://github.com/dbeaver/dbeaver"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#3794ff] hover:underline break-all"
              >
                https://github.com/dbeaver/dbeaver
              </a>
            </p>
            <p className="text-[#858585] text-[11px]">
              FerroLens is an independent, clean-room implementation written from
              scratch. It is not affiliated with, endorsed by, or sponsored by
              DBeaver Corp, and does not include any DBeaver source code,
              trademarks, or brand assets.
            </p>
          </div>

          {/* License & Repository */}
          <div className="flex items-center justify-between pt-1 text-[11px] text-[#969696]">
            <span className="flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5 text-[#858585]" />
              Licensed under Apache License 2.0
            </span>
            <a
              href="https://github.com/lamminhthien-org/Database-client-rust-tauri"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#3794ff] hover:underline"
            >
              GitHub Repository
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end px-4 py-2.5 bg-[#2d2d30] border-t border-[#3c3c3c]">
          <button
            onClick={() => setModal("about", false)}
            className="px-3.5 py-1.5 rounded bg-[#0e639c] hover:bg-[#1177bb] text-white text-xs font-medium transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
