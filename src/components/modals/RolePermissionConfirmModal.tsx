import { useEffect, useState } from "react";
import {
  X,
  Lock,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  Play,
} from "lucide-react";
import type { RolePermissionUpdateRequest } from "../../types";

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`;
}

export function buildRolePermissionSql(
  req: RolePermissionUpdateRequest
): string[] {
  const objectKind =
    req.objectType === "sequence"
      ? "SEQUENCE"
      : req.objectType === "function"
        ? "FUNCTION"
        : "TABLE";
  const qualified = `${quoteIdent(req.schema)}.${quoteIdent(req.objectName)}`;
  const qRole = quoteIdent(req.roleName);

  const statements: string[] = [];

  for (const privName of req.revokes) {
    const p = privName.trim().toUpperCase();
    if (!p) continue;
    statements.push(
      `REVOKE ${p} ON ${objectKind} ${qualified} FROM ${qRole};`
    );
  }

  for (const grant of req.grants) {
    const p = grant.privilege.trim().toUpperCase();
    if (!p) continue;
    const suffix = grant.withGrant ? " WITH GRANT OPTION" : "";
    statements.push(
      `GRANT ${p} ON ${objectKind} ${qualified} TO ${qRole}${suffix};`
    );
  }

  return statements;
}

interface RolePermissionConfirmModalProps {
  request: RolePermissionUpdateRequest | null;
  executing: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function RolePermissionConfirmModal({
  request,
  executing,
  error,
  onCancel,
  onConfirm,
}: RolePermissionConfirmModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!request) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !executing) {
        onCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [request, executing, onCancel]);

  if (!request) return null;

  const statements = buildRolePermissionSql(request);
  const sqlPreview = statements.join("\n");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(sqlPreview);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={() => {
        if (!executing) onCancel();
      }}
    >
      <div
        className="w-[620px] max-w-full bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-10 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-purple-400" />
            <span className="font-semibold text-sm text-white">
              Confirm Permission Changes
            </span>
          </div>
          <button
            type="button"
            disabled={executing}
            onClick={onCancel}
            className="p-1 rounded hover:bg-[#3e3e42] disabled:opacity-40 text-[#969696] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 text-xs">
          <p className="text-[#cccccc] leading-relaxed">
            The following {statements.length}{" "}
            {statements.length === 1 ? "SQL statement" : "SQL statements"} will
            be executed for role{" "}
            <span className="font-mono text-white">{request.roleName}</span> on{" "}
            <span className="font-mono text-white">
              {request.schema}.{request.objectName}
            </span>
            :
          </p>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#969696]">
                SQL Preview
              </span>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#333337] hover:bg-[#3e3e42] text-[#d4d4d4] text-[11px]"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy SQL</span>
                  </>
                )}
              </button>
            </div>
            <pre className="max-h-64 overflow-auto p-3 bg-[#1e1e1e] border border-[#3c3c3c] rounded font-mono text-xs text-[#d4d4d4] select-text whitespace-pre-wrap break-all">
              {sqlPreview}
            </pre>
          </div>

          {error && (
            <div className="px-3 py-2 bg-rose-500/15 border border-rose-500/40 rounded text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-all">{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-[#2d2d30] border-t border-[#3c3c3c] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={executing}
            onClick={onCancel}
            className="px-3 py-1.5 rounded bg-[#333337] hover:bg-[#3e3e42] disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-xs"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={executing || statements.length === 0}
            onClick={onConfirm}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#007acc] hover:bg-[#1f8ad2] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium"
          >
            {executing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>{executing ? "Executing..." : "Confirm & Run"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
