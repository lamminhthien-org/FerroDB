import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  Code2,
  Columns3,
  Copy,
  KeyRound,
  Layers,
  Link2,
  ListTree,
  RefreshCw,
  RotateCcw,
  Save,
  Share2,
  Table2,
  Zap,
} from "lucide-react";
import type { TableMetadata, TablePropSection } from "../../types";

type PropSection = TablePropSection;

interface TablePropertiesTabProps {
  metadata: TableMetadata | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  initialSection?: PropSection;
  highlightedIndexName?: string;
  highlightedTriggerName?: string;
  navNonce?: number;
}

const SQL_KEYWORDS = new Set([
  "CREATE",
  "TABLE",
  "VIEW",
  "INDEX",
  "UNIQUE",
  "PRIMARY",
  "KEY",
  "FOREIGN",
  "REFERENCES",
  "NOT",
  "NULL",
  "DEFAULT",
  "AUTO_INCREMENT",
  "AUTOINCREMENT",
  "CONSTRAINT",
  "ON",
  "DELETE",
  "UPDATE",
  "CASCADE",
  "RESTRICT",
  "SET",
  "NO",
  "ACTION",
  "CHECK",
  "INTEGER",
  "INT",
  "BIGINT",
  "SMALLINT",
  "TEXT",
  "VARCHAR",
  "CHAR",
  "BOOLEAN",
  "BOOL",
  "TIMESTAMP",
  "DATE",
  "DATETIME",
  "NUMERIC",
  "DECIMAL",
  "REAL",
  "FLOAT",
  "DOUBLE",
  "BLOB",
  "BYTEA",
  "JSON",
  "JSONB",
  "UUID",
  "SERIAL",
  "BIGSERIAL",
  "IF",
  "EXISTS",
  "AS",
  "SELECT",
  "FROM",
  "WHERE",
  "TRIGGER",
  "BEFORE",
  "AFTER",
  "INSERT",
  "FOR",
  "EACH",
  "ROW",
  "BEGIN",
  "END",
]);

function highlightSql(sql: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex =
    /(--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b|[^\sA-Za-z0-9_'"]+|\s+)/g;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(sql)) !== null) {
    const token = match[0];
    if (token.startsWith("--") || token.startsWith("/*")) {
      tokens.push(
        <span key={idx++} className="text-[#6a9955] italic">
          {token}
        </span>
      );
    } else if (token.startsWith("'")) {
      tokens.push(
        <span key={idx++} className="text-[#ce9178]">
          {token}
        </span>
      );
    } else if (token.startsWith('"')) {
      tokens.push(
        <span key={idx++} className="text-[#9cdcfe]">
          {token}
        </span>
      );
    } else if (/^\d/.test(token)) {
      tokens.push(
        <span key={idx++} className="text-[#b5cea8]">
          {token}
        </span>
      );
    } else if (/^[A-Za-z_]/.test(token) && SQL_KEYWORDS.has(token.toUpperCase())) {
      tokens.push(
        <span key={idx++} className="text-[#569cd6] font-semibold">
          {token}
        </span>
      );
    } else {
      tokens.push(<span key={idx++}>{token}</span>);
    }
  }
  return tokens;
}

export const TablePropertiesTab: React.FC<TablePropertiesTabProps> = ({
  metadata,
  loading,
  error,
  onRefresh,
  initialSection,
  highlightedIndexName,
  highlightedTriggerName,
  navNonce,
}) => {
  const [section, setSection] = useState<PropSection>(
    initialSection ?? "columns"
  );
  const [copiedDdl, setCopiedDdl] = useState(false);
  const [selectedTriggerName, setSelectedTriggerName] = useState<string | null>(
    highlightedTriggerName ?? null
  );
  const [copiedTriggerDef, setCopiedTriggerDef] = useState(false);

  useEffect(() => {
    if (initialSection) {
      setSection(initialSection);
    }
    if (highlightedTriggerName) {
      setSelectedTriggerName(highlightedTriggerName);
    }
  }, [navNonce, initialSection, highlightedTriggerName]);

  const selectedTrigger = useMemo(() => {
    if (!metadata || !selectedTriggerName) return null;
    return (
      metadata.triggers.find((tr) => tr.name === selectedTriggerName) ?? null
    );
  }, [metadata, selectedTriggerName]);

  const handleCopyTriggerDef = async () => {
    if (!selectedTrigger?.definition) return;
    try {
      await navigator.clipboard.writeText(selectedTrigger.definition);
      setCopiedTriggerDef(true);
      setTimeout(() => setCopiedTriggerDef(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const navItems: {
    id: PropSection;
    label: string;
    icon: React.ReactNode;
    count?: number;
  }[] = useMemo(
    () => [
      {
        id: "columns",
        label: "Columns",
        icon: <Columns3 className="w-3.5 h-3.5" />,
        count: metadata?.columns.length,
      },
      {
        id: "keys",
        label: "Keys",
        icon: <KeyRound className="w-3.5 h-3.5" />,
        count: metadata?.keys.length,
      },
      {
        id: "foreignKeys",
        label: "Foreign Keys",
        icon: <Link2 className="w-3.5 h-3.5" />,
        count: metadata?.foreignKeys.length,
      },
      {
        id: "indexes",
        label: "Indexes",
        icon: <ListTree className="w-3.5 h-3.5" />,
        count: metadata?.indexes.length,
      },
      {
        id: "references",
        label: "References",
        icon: <Share2 className="w-3.5 h-3.5" />,
        count: metadata?.references.length,
      },
      {
        id: "triggers",
        label: "Triggers",
        icon: <Zap className="w-3.5 h-3.5" />,
        count: metadata?.triggers.length,
      },
      {
        id: "ddl",
        label: "DDL",
        icon: <Code2 className="w-3.5 h-3.5" />,
      },
      {
        id: "virtual",
        label: "Virtual",
        icon: <Layers className="w-3.5 h-3.5" />,
        count: 0,
      },
    ],
    [metadata]
  );

  const currentItemCount = useMemo(() => {
    if (!metadata) return 0;
    switch (section) {
      case "columns":
        return metadata.columns.length;
      case "keys":
        return metadata.keys.length;
      case "foreignKeys":
        return metadata.foreignKeys.length;
      case "indexes":
        return metadata.indexes.length;
      case "references":
        return metadata.references.length;
      case "triggers":
        return metadata.triggers.length;
      case "ddl":
        return metadata.ddl ? metadata.ddl.split("\n").length : 0;
      case "virtual":
        return 0;
    }
  }, [metadata, section]);

  const handleCopyDdl = () => {
    if (!metadata?.ddl) return;
    navigator.clipboard.writeText(metadata.ddl);
    setCopiedDdl(true);
    setTimeout(() => setCopiedDdl(false), 1500);
  };

  if (loading && !metadata) {
    return (
      <div className="flex items-center justify-center h-full text-xs text-[#8c919b]">
        Loading table metadata...
      </div>
    );
  }

  if (error && !metadata) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-2 text-xs text-red-400">
        <span>Failed to load metadata: {error}</span>
        <button
          onClick={onRefresh}
          className="px-2.5 py-1 rounded bg-[#2b2d30] border border-[#393b40] text-[#dfe1e5] hover:bg-[#393b40] cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full bg-[#1e1f22] text-[#dfe1e5]">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-[#2b2d30] border-b border-[#393b40] shrink-0">
        <div className="flex items-center gap-6 text-xs">
          <div className="flex items-center gap-2">
            <Table2 className="w-4 h-4 text-[#3574f0]" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#8c919b]">
                Table Name
              </div>
              <div className="font-mono font-semibold text-[#dfe1e5]">
                {metadata?.schema ? `${metadata.schema}.` : ""}
                {metadata?.name ?? "—"}
              </div>
            </div>
          </div>

          <div className="h-6 w-px bg-[#393b40]" />

          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#8c919b]">
              Table Description
            </div>
            <div className="text-[#b5bac1]">
              {metadata?.description || "No description"}
            </div>
          </div>

          <div className="h-6 w-px bg-[#393b40]" />

          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#8c919b]">
              Table Type
            </div>
            <div className="font-medium text-[#dfe1e5]">
              {metadata?.tableType ?? "TABLE"}
            </div>
          </div>
        </div>

        <button
          onClick={onRefresh}
          disabled={loading}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] text-[#dfe1e5] cursor-pointer disabled:opacity-50"
          title="Refresh metadata"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Body: Left vertical sub-tabs + Right content */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left vertical nav */}
        <div className="w-44 bg-[#2b2d30] border-r border-[#393b40] py-1.5 flex flex-col gap-0.5 shrink-0">
          {navItems.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setSection(item.id)}
                className={`flex items-center justify-between px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                  active
                    ? "bg-[#3574f0]/20 text-[#dfe1e5] border-r-2 border-[#3574f0] font-medium"
                    : "text-[#b5bac1] hover:bg-[#33363b] hover:text-[#dfe1e5]"
                }`}
              >
                <span className="flex items-center gap-2">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.count !== undefined && (
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[#1e1f22] text-[#8c919b]">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Right content */}
        <div className="flex-1 min-w-0 overflow-auto bg-[#1e1f22]">
          {section === "columns" && (
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-[#2b2d30] text-[#b5bac1] border-b border-[#393b40]">
                <tr>
                  <th className="px-3 py-1.5 text-left font-medium w-10 border-r border-[#393b40]">
                    #
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Column Name
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Data Type
                  </th>
                  <th className="px-3 py-1.5 text-right font-medium w-20 border-r border-[#393b40]">
                    Length
                  </th>
                  <th className="px-3 py-1.5 text-center font-medium w-20 border-r border-[#393b40]">
                    Not Null
                  </th>
                  <th className="px-3 py-1.5 text-center font-medium w-28 border-r border-[#393b40]">
                    Auto Increment
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Default
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium w-24">
                    Keys
                  </th>
                </tr>
              </thead>
              <tbody>
                {metadata?.columns.map((col, idx) => (
                  <tr
                    key={col.name}
                    className="border-b border-[#2b2d30] hover:bg-[#2b2d30]/70"
                  >
                    <td className="px-3 py-1.5 text-[#8c919b] font-mono border-r border-[#2b2d30]">
                      {col.ordinal || idx + 1}
                    </td>
                    <td className="px-3 py-1.5 font-mono font-medium text-[#dfe1e5] border-r border-[#2b2d30]">
                      {col.name}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[#6cb6ff] border-r border-[#2b2d30]">
                      {col.dataType}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono text-[#b5bac1] border-r border-[#2b2d30]">
                      {col.length ?? "—"}
                    </td>
                    <td className="px-3 py-1.5 text-center border-r border-[#2b2d30]">
                      {col.notNull ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400 inline" />
                      ) : (
                        <span className="text-[#5a5e66]">—</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-center border-r border-[#2b2d30]">
                      {col.autoIncrement ? (
                        <Check className="w-3.5 h-3.5 text-amber-400 inline" />
                      ) : (
                        <span className="text-[#5a5e66]">—</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[#b5bac1] border-r border-[#2b2d30]">
                      {col.defaultValue ?? (
                        <span className="text-[#5a5e66] italic">NULL</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-1">
                        {col.isPrimaryKey && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            PK
                          </span>
                        )}
                        {col.isForeignKey && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-500/20 text-sky-300 border border-sky-500/40">
                            FK
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {(!metadata || metadata.columns.length === 0) && (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-[#8c919b]"
                    >
                      No columns found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {section === "keys" && (
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-[#2b2d30] text-[#b5bac1] border-b border-[#393b40]">
                <tr>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Key Name
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium w-32 border-r border-[#393b40]">
                    Type
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium">Columns</th>
                </tr>
              </thead>
              <tbody>
                {metadata?.keys.map((k) => (
                  <tr
                    key={k.name}
                    className="border-b border-[#2b2d30] hover:bg-[#2b2d30]/70"
                  >
                    <td className="px-3 py-1.5 font-mono border-r border-[#2b2d30]">
                      {k.name}
                    </td>
                    <td className="px-3 py-1.5 border-r border-[#2b2d30]">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          k.keyType.toUpperCase() === "PRIMARY"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-indigo-500/20 text-indigo-300"
                        }`}
                      >
                        {k.keyType}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[#b5bac1]">
                      {k.columns.join(", ")}
                    </td>
                  </tr>
                ))}
                {(!metadata || metadata.keys.length === 0) && (
                  <tr>
                    <td
                      colSpan={3}
                      className="px-4 py-8 text-center text-[#8c919b]"
                    >
                      No keys defined
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {section === "foreignKeys" && (
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-[#2b2d30] text-[#b5bac1] border-b border-[#393b40]">
                <tr>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Name
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Columns
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Referenced Table
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Referenced Columns
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    On Update
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium">
                    On Delete
                  </th>
                </tr>
              </thead>
              <tbody>
                {metadata?.foreignKeys.map((fk) => (
                  <tr
                    key={fk.name}
                    className="border-b border-[#2b2d30] hover:bg-[#2b2d30]/70"
                  >
                    <td className="px-3 py-1.5 font-mono border-r border-[#2b2d30]">
                      {fk.name}
                    </td>
                    <td className="px-3 py-1.5 font-mono border-r border-[#2b2d30]">
                      {fk.columns.join(", ")}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-sky-400 border-r border-[#2b2d30]">
                      {fk.referencedTable}
                    </td>
                    <td className="px-3 py-1.5 font-mono border-r border-[#2b2d30]">
                      {fk.referencedColumns.join(", ")}
                    </td>
                    <td className="px-3 py-1.5 text-[#b5bac1] border-r border-[#2b2d30]">
                      {fk.onUpdate || "NO ACTION"}
                    </td>
                    <td className="px-3 py-1.5 text-[#b5bac1]">
                      {fk.onDelete || "NO ACTION"}
                    </td>
                  </tr>
                ))}
                {(!metadata || metadata.foreignKeys.length === 0) && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-[#8c919b]"
                    >
                      No foreign keys defined
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {section === "indexes" && (
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-[#2b2d30] text-[#b5bac1] border-b border-[#393b40]">
                <tr>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Index Name
                  </th>
                  <th className="px-3 py-1.5 text-center font-medium w-24 border-r border-[#393b40]">
                    Unique
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium">Columns</th>
                </tr>
              </thead>
              <tbody>
                {metadata?.indexes.map((idx) => {
                  const isHighlighted =
                    Boolean(highlightedIndexName) &&
                    idx.name === highlightedIndexName;
                  return (
                    <tr
                      key={idx.name}
                      className={`border-b border-[#2b2d30] transition-colors ${
                        isHighlighted
                          ? "bg-[#3574f0]/25 hover:bg-[#3574f0]/30"
                          : "hover:bg-[#2b2d30]/70"
                      }`}
                    >
                      <td className="px-3 py-1.5 font-mono border-r border-[#2b2d30]">
                        {idx.name}
                      </td>
                      <td className="px-3 py-1.5 text-center border-r border-[#2b2d30]">
                        {idx.unique ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400 inline" />
                        ) : (
                          <span className="text-[#5a5e66]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-[#b5bac1]">
                        {idx.columns.join(", ")}
                      </td>
                    </tr>
                  );
                })}
                {(!metadata || metadata.indexes.length === 0) && (
                  <tr>
                    <td
                      colSpan={3}
                      className="px-4 py-8 text-center text-[#8c919b]"
                    >
                      No indexes defined
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {section === "references" && (
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-[#2b2d30] text-[#b5bac1] border-b border-[#393b40]">
                <tr>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Constraint Name
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Referencing Table
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Referencing Columns
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium">
                    Target Columns
                  </th>
                </tr>
              </thead>
              <tbody>
                {metadata?.references.map((ref) => (
                  <tr
                    key={`${ref.name}-${ref.referencedTable}`}
                    className="border-b border-[#2b2d30] hover:bg-[#2b2d30]/70"
                  >
                    <td className="px-3 py-1.5 font-mono border-r border-[#2b2d30]">
                      {ref.name}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-sky-400 border-r border-[#2b2d30]">
                      {ref.referencedTable}
                    </td>
                    <td className="px-3 py-1.5 font-mono border-r border-[#2b2d30]">
                      {ref.columns.join(", ")}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[#b5bac1]">
                      {ref.referencedColumns.join(", ")}
                    </td>
                  </tr>
                ))}
                {(!metadata || metadata.references.length === 0) && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-8 text-center text-[#8c919b]"
                    >
                      No incoming references
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {section === "triggers" && (
            <div className="flex flex-col h-full min-h-0">
              <div className="flex-1 min-h-0 overflow-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-[#2b2d30] text-[#b5bac1] border-b border-[#393b40]">
                    <tr>
                      <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                        Trigger Name
                      </th>
                      <th className="px-3 py-1.5 text-left font-medium w-28 border-r border-[#393b40]">
                        Timing
                      </th>
                      <th className="px-3 py-1.5 text-left font-medium w-28 border-r border-[#393b40]">
                        Event
                      </th>
                      <th className="px-3 py-1.5 text-left font-medium">
                        Definition
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {metadata?.triggers.map((tr, idx) => {
                      const isSelected =
                        Boolean(selectedTriggerName) &&
                        tr.name === selectedTriggerName;
                      const isHighlighted =
                        isSelected ||
                        (Boolean(highlightedTriggerName) &&
                          tr.name === highlightedTriggerName);
                      return (
                        <tr
                          key={`${tr.name}:${tr.event ?? ""}:${idx}`}
                          onClick={() => setSelectedTriggerName(tr.name)}
                          className={`border-b border-[#2b2d30] align-top transition-colors cursor-pointer ${
                            isHighlighted
                              ? "bg-[#3574f0]/25 hover:bg-[#3574f0]/30"
                              : "hover:bg-[#2b2d30]/70"
                          }`}
                        >
                          <td className="px-3 py-1.5 font-mono border-r border-[#2b2d30]">
                            {tr.name}
                          </td>
                          <td className="px-3 py-1.5 border-r border-[#2b2d30]">
                            {tr.timing || "—"}
                          </td>
                          <td className="px-3 py-1.5 border-r border-[#2b2d30]">
                            {tr.event || "—"}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-[#b5bac1] whitespace-pre-wrap">
                            {tr.definition || "—"}
                          </td>
                        </tr>
                      );
                    })}
                    {(!metadata || metadata.triggers.length === 0) && (
                      <tr>
                        <td
                          colSpan={4}
                          className="px-4 py-8 text-center text-[#8c919b]"
                        >
                          No triggers defined
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {selectedTrigger && (
                <div className="border-t border-[#393b40] bg-[#25262a] p-3 shrink-0 select-text">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Zap className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                      <span className="font-semibold text-[#dfe1e5] truncate">
                        Trigger: {selectedTrigger.name}
                      </span>
                      {selectedTrigger.timing && (
                        <span className="px-1.5 py-0.5 rounded bg-[#393b40] text-[10px] font-mono text-[#b5bac1]">
                          {selectedTrigger.timing}
                        </span>
                      )}
                      {selectedTrigger.event && (
                        <span className="px-1.5 py-0.5 rounded bg-[#393b40] text-[10px] font-mono text-[#b5bac1]">
                          {selectedTrigger.event}
                        </span>
                      )}
                    </div>
                    {selectedTrigger.definition && (
                      <button
                        type="button"
                        onClick={handleCopyTriggerDef}
                        className="flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] text-[#dfe1e5] cursor-pointer shrink-0"
                      >
                        {copiedTriggerDef ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy Definition</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <pre className="p-2.5 rounded bg-[#1e1f22] border border-[#393b40] font-mono text-xs leading-relaxed whitespace-pre-wrap overflow-auto max-h-44">
                    {selectedTrigger.definition
                      ? highlightSql(selectedTrigger.definition)
                      : "No trigger definition available."}
                  </pre>
                </div>
              )}
            </div>
          )}

          {section === "ddl" && (
            <div className="flex flex-col h-full">
              <div className="flex items-center justify-between px-3 py-1.5 bg-[#2b2d30] border-b border-[#393b40]">
                <span className="text-xs text-[#8c919b]">
                  Generated DDL Statement
                </span>
                <button
                  onClick={handleCopyDdl}
                  className="flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] text-[#dfe1e5] cursor-pointer"
                >
                  {copiedDdl ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy DDL</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="flex-1 p-4 font-mono text-xs leading-relaxed overflow-auto select-text text-[#dfe1e5]">
                {metadata?.ddl ? highlightSql(metadata.ddl) : "-- No DDL available"}
              </pre>
            </div>
          )}

          {section === "virtual" && (
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-[#2b2d30] text-[#b5bac1] border-b border-[#393b40]">
                <tr>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Virtual Name
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium border-r border-[#393b40]">
                    Type
                  </th>
                  <th className="px-3 py-1.5 text-left font-medium">Expression</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-[#8c919b]">
                    No virtual columns or constraints defined
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Bottom Bar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#2b2d30] border-t border-[#393b40] text-xs shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            onClick={onRefresh}
            disabled={loading}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] text-[#dfe1e5] cursor-pointer disabled:opacity-50"
            title="Refresh metadata"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <button
            disabled
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] opacity-40 cursor-not-allowed"
            title="No pending metadata changes"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
          <button
            disabled
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] opacity-40 cursor-not-allowed"
            title="Revert metadata changes"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Revert</span>
          </button>
        </div>

        <div className="text-[#8c919b]">
          {currentItemCount} {currentItemCount === 1 ? "item" : "items"}
        </div>
      </div>
    </div>
  );
};
