import { useState } from "react";
import { X, UserPlus, Eye, EyeOff, Loader2, AlertCircle } from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";

interface CreateRoleModalProps {
  connectionId: string | null;
  onClose: () => void;
}

export function CreateRoleModal({
  connectionId,
  onClose,
}: CreateRoleModalProps) {
  const { refreshSchema, setStatusMessage } = useAppStore();

  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isUser, setIsUser] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!connectionId) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.createRole(connectionId, {
        name: trimmed,
        password: password || null,
        isUser,
      });
      await refreshSchema(connectionId);
      setStatusMessage(`Created role "${trimmed}"`);
      setName("");
      setPassword("");
      setIsUser(true);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-[440px] max-w-full bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-10 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold text-sm text-white">Create role</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 text-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#969696] border-b border-[#3c3c3c] pb-1">
            Settings
          </div>

          <div className="grid grid-cols-[80px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Name:</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="role_name"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[80px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Password:</label>
            <div className="relative flex items-center">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Optional password"
                className="w-full h-7 pl-2.5 pr-8 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-1.5 p-1 text-[#858585] hover:text-[#d4d4d4]"
                title={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-[80px_1fr] items-center gap-2">
            <span />
            <label className="flex items-center gap-2 text-[#cccccc] cursor-pointer">
              <input
                type="checkbox"
                checked={isUser}
                onChange={(e) => setIsUser(e.target.checked)}
                className="accent-[#007acc]"
              />
              <span>Is user</span>
            </label>
          </div>

          {error && (
            <div className="flex items-center gap-2 px-3 py-2 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="break-all">{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="h-12 px-4 bg-[#2d2d30] border-t border-[#3c3c3c] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-[#333337] hover:bg-[#3e3e42] border border-[#454545] text-xs text-[#d4d4d4]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim() || submitting}
            className="flex items-center gap-1.5 px-5 py-1.5 rounded bg-[#007acc] hover:bg-[#1f8ad2] disabled:opacity-40 disabled:cursor-not-allowed text-xs text-white font-medium"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            OK
          </button>
        </div>
      </form>
    </div>
  );
}
