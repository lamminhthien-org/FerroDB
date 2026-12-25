import React, { useCallback, useEffect, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useViewport,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ChevronDown,
  Download,
  KeyRound,
  Link2,
  Maximize2,
  RefreshCw,
  Table2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api } from "../../api/tauri";
import type { ColumnInfo, TableMetadata } from "../../types";

interface EntityNodeData extends Record<string, unknown> {
  tableName: string;
  isPrimary: boolean;
  columns: ColumnInfo[];
}

type EntityFlowNode = Node<EntityNodeData, "entity">;

function getTypeBadge(dataType: string): { label: string; color: string } {
  const dt = dataType.toUpperCase();
  if (
    dt.includes("INT") ||
    dt.includes("NUM") ||
    dt.includes("DEC") ||
    dt.includes("FLOAT") ||
    dt.includes("DOUBLE") ||
    dt.includes("REAL") ||
    dt.includes("SERIAL")
  ) {
    return { label: "123", color: "text-sky-400" };
  }
  if (dt.includes("BOOL") || dt.includes("BIT") || dt.includes("BLOB")) {
    return { label: "01", color: "text-purple-400" };
  }
  return { label: "A-Z", color: "text-emerald-400" };
}

const EntityNode: React.FC<NodeProps<EntityFlowNode>> = ({ data }) => {
  return (
    <div className="min-w-[220px] max-w-[280px] rounded-md overflow-hidden bg-[#2b2d30] border border-[#393b40] shadow-xl text-xs">
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-[#3574f0] !border-[#1e1f22]"
      />
      <Handle
        id="self-target"
        type="target"
        position={Position.Top}
        className="!w-2 !h-2 !bg-[#6cb6ff] !border-[#1e1f22]"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!w-2 !h-2 !bg-[#3574f0] !border-[#1e1f22]"
      />

      {/* Header */}
      <div
        className={`flex items-center gap-1.5 px-2.5 py-1.5 font-semibold text-white ${
          data.isPrimary ? "bg-[#c2651c]" : "bg-[#2563eb]"
        }`}
      >
        <Table2 className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate font-mono">{data.tableName}</span>
      </div>

      {/* Columns */}
      <div className="divide-y divide-[#393b40]/60 max-h-[260px] overflow-auto">
        {data.columns.map((col) => {
          const badge = getTypeBadge(col.dataType);
          return (
            <div
              key={col.name}
              className="flex items-center justify-between gap-2 px-2.5 py-1 hover:bg-[#33363b]"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className={`text-[9px] font-mono font-bold ${badge.color}`}>
                  {badge.label}
                </span>
                <span className="font-mono text-[#dfe1e5] truncate">{col.name}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {col.isPrimaryKey && (
                  <span className="flex items-center gap-0.5 px-1 rounded text-[9px] font-bold bg-amber-500/20 text-amber-300">
                    <KeyRound className="w-2.5 h-2.5" />
                    PK
                  </span>
                )}
                {col.isForeignKey && (
                  <span className="flex items-center gap-0.5 px-1 rounded text-[9px] font-bold bg-sky-500/20 text-sky-300">
                    <Link2 className="w-2.5 h-2.5" />
                    FK
                  </span>
                )}
              </div>
            </div>
          );
        })}
        {data.columns.length === 0 && (
          <div className="px-2.5 py-2 text-[#8c919b] italic">No columns</div>
        )}
      </div>
    </div>
  );
};

const nodeTypes = { entity: EntityNode };

interface ErDiagramInnerProps {
  connectionId: string;
  tableName: string;
  metadata: TableMetadata | null;
}

const ZOOM_LEVELS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

const ErDiagramInner: React.FC<ErDiagramInnerProps> = ({
  connectionId,
  tableName,
  metadata,
}) => {
  const { fitView, zoomIn, zoomOut, zoomTo } = useReactFlow();
  const { zoom } = useViewport();
  const [nodes, setNodes, onNodesChange] = useNodesState<EntityFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [loading, setLoading] = useState(false);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);

  const buildGraph = useCallback(async () => {
    if (!metadata) return;
    setLoading(true);
    try {
      const relatedNames = new Set<string>();
      metadata.foreignKeys.forEach((fk) => {
        if (fk.referencedTable && fk.referencedTable !== tableName) {
          relatedNames.add(fk.referencedTable);
        }
      });
      metadata.references.forEach((ref) => {
        if (ref.referencedTable && ref.referencedTable !== tableName) {
          relatedNames.add(ref.referencedTable);
        }
      });

      const relatedMetaList = await Promise.all(
        Array.from(relatedNames).map(async (relName) => {
          try {
            return await api.getTableMetadata(connectionId, relName);
          } catch {
            return {
              name: relName,
              tableType: "TABLE",
              columns: [],
              keys: [],
              foreignKeys: [],
              indexes: [],
              references: [],
              triggers: [],
              ddl: "",
            } as TableMetadata;
          }
        })
      );

      const nextNodes: EntityFlowNode[] = [
        {
          id: tableName,
          type: "entity",
          position: { x: 360, y: 180 },
          data: {
            tableName,
            isPrimary: true,
            columns: metadata.columns,
          },
        },
      ];

      // Layout related tables in a circle/grid around the center table
      const radiusX = 360;
      const radiusY = 240;
      relatedMetaList.forEach((rel, idx) => {
        const angle = (2 * Math.PI * idx) / Math.max(1, relatedMetaList.length);
        nextNodes.push({
          id: rel.name,
          type: "entity",
          position: {
            x: 360 + Math.round(Math.cos(angle) * radiusX),
            y: 180 + Math.round(Math.sin(angle) * radiusY),
          },
          data: {
            tableName: rel.name,
            isPrimary: false,
            columns: rel.columns,
          },
        });
      });

      const nextEdges: Edge[] = [];
      metadata.foreignKeys.forEach((fk, idx) => {
        const isSelf = fk.referencedTable === tableName;
        nextEdges.push({
          id: `fk-${fk.name}-${idx}`,
          source: tableName,
          target: fk.referencedTable,
          targetHandle: isSelf ? "self-target" : undefined,
          label: `${fk.columns.join(",")} → ${fk.referencedColumns.join(",")}`,
          type: isSelf ? "smoothstep" : "default",
          animated: false,
          style: { stroke: "#6cb6ff", strokeWidth: 1.5 },
          labelStyle: { fill: "#dfe1e5", fontSize: 10, fontFamily: "monospace" },
          labelBgStyle: { fill: "#1e1f22", fillOpacity: 0.85 },
          markerEnd: { type: MarkerType.ArrowClosed, color: "#6cb6ff" },
        });
      });

      metadata.references.forEach((ref, idx) => {
        if (ref.referencedTable === tableName) return;
        nextEdges.push({
          id: `ref-${ref.name}-${idx}`,
          source: ref.referencedTable,
          target: tableName,
          label: `${ref.columns.join(",")} → ${ref.referencedColumns.join(",")}`,
          style: { stroke: "#f59e0b", strokeWidth: 1.5, strokeDasharray: "4 2" },
          labelStyle: { fill: "#dfe1e5", fontSize: 10, fontFamily: "monospace" },
          labelBgStyle: { fill: "#1e1f22", fillOpacity: 0.85 },
          markerEnd: { type: MarkerType.ArrowClosed, color: "#f59e0b" },
        });
      });

      setNodes(nextNodes);
      setEdges(nextEdges);
      setTimeout(() => fitView({ padding: 0.2 }), 50);
    } finally {
      setLoading(false);
    }
  }, [connectionId, tableName, metadata, fitView]);

  useEffect(() => {
    buildGraph();
  }, [buildGraph]);

  useEffect(() => {
    const close = () => setZoomMenuOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, []);

  const handleExportSvg = () => {
    const pad = 40;
    const nodeW = 240;
    const rowH = 22;
    const headerH = 28;
    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

    const boxes = nodes.map((n) => {
      const h = headerH + Math.max(1, n.data.columns.length) * rowH + 8;
      return { id: n.id, x: n.position.x, y: n.position.y, w: nodeW, h, data: n.data };
    });

    const minX = Math.min(0, ...boxes.map((b) => b.x)) - pad;
    const minY = Math.min(0, ...boxes.map((b) => b.y)) - pad;
    const maxX = Math.max(600, ...boxes.map((b) => b.x + b.w)) + pad;
    const maxY = Math.max(400, ...boxes.map((b) => b.y + b.h)) + pad;
    const width = maxX - minX;
    const height = maxY - minY;
    const boxMap = new Map(boxes.map((b) => [b.id, b]));

    const edgeSvgs = edges
      .map((e) => {
        const src = boxMap.get(e.source);
        const tgt = boxMap.get(e.target);
        if (!src || !tgt) return "";
        const stroke = (e.style?.stroke as string) || "#6cb6ff";
        if (src.id === tgt.id) {
          const sx = src.x + src.w;
          const sy = src.y + headerH / 2;
          const tx = src.x + src.w / 2;
          const ty = src.y;
          return `<path d="M ${sx} ${sy} C ${sx + 50} ${sy}, ${tx + 50} ${ty - 50}, ${tx} ${ty}" fill="none" stroke="${stroke}" stroke-width="1.5" />`;
        }
        const sx = src.x + src.w;
        const sy = src.y + src.h / 2;
        const tx = tgt.x;
        const ty = tgt.y + tgt.h / 2;
        return `<line x1="${sx}" y1="${sy}" x2="${tx}" y2="${ty}" stroke="${stroke}" stroke-width="1.5" />`;
      })
      .join("\n");

    const nodeSvgs = boxes
      .map((b) => {
        const hdrColor = b.data.isPrimary ? "#c2651c" : "#2563eb";
        const colsSvg = b.data.columns
          .map((c, i) => {
            const cy = b.y + headerH + 16 + i * rowH;
            const tags = [c.isPrimaryKey ? "PK" : "", c.isForeignKey ? "FK" : ""]
              .filter(Boolean)
              .join(" ");
            return `<text x="${b.x + 10}" y="${cy}" fill="#dfe1e5" font-family="monospace" font-size="11">${esc(c.name)}</text>${
              tags
                ? `<text x="${b.x + b.w - 10}" y="${cy}" text-anchor="end" fill="#fbbf24" font-family="monospace" font-size="10">${tags}</text>`
                : ""
            }`;
          })
          .join("\n");
        return `<g>
          <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="6" fill="#2b2d30" stroke="#393b40" />
          <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${headerH}" rx="6" fill="${hdrColor}" />
          <text x="${b.x + 10}" y="${b.y + 18}" fill="#ffffff" font-family="monospace" font-size="12" font-weight="bold">${esc(b.data.tableName)}</text>
          ${colsSvg}
        </g>`;
      })
      .join("\n");

    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${width}" height="${height}">
  <rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#1e1f22" />
  ${edgeSvgs}
  ${nodeSvgs}
</svg>`;

    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${tableName}-er-diagram.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#1e1f22]">
      <div className="flex-1 min-h-0 relative">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          nodeTypes={nodeTypes}
          fitView
          colorMode="dark"
          proOptions={{ hideAttribution: true }}
        >
          <Background color="#393b40" gap={20} size={1} />
          <Controls showInteractive={false} />
          <MiniMap
            pannable
            zoomable
            nodeColor={(n) => ((n.data as EntityNodeData)?.isPrimary ? "#c2651c" : "#2563eb")}
            maskColor="rgba(30, 31, 34, 0.7)"
            style={{ backgroundColor: "#2b2d30", border: "1px solid #393b40" }}
          />
        </ReactFlow>
      </div>

      {/* Bottom Diagram Toolbar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#2b2d30] border-t border-[#393b40] text-xs shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            onClick={buildGraph}
            disabled={loading}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={() => fitView({ padding: 0.2 })}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Fit</span>
          </button>

          {/* Zoom dropdown */}
          <div className="relative">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setZoomMenuOpen((o) => !o);
              }}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer font-mono"
              title="Zoom level"
            >
              <span>{Math.round(zoom * 100)}%</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {zoomMenuOpen && (
              <div className="absolute bottom-full left-0 mb-1 w-24 bg-[#2b2d30] border border-[#393b40] rounded shadow-xl py-1 z-50">
                {ZOOM_LEVELS.map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => {
                      zoomTo(lvl);
                      setZoomMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-1 font-mono hover:bg-[#3574f0] cursor-pointer ${
                      Math.round(zoom * 100) === Math.round(lvl * 100)
                        ? "text-[#6cb6ff] font-semibold"
                        : ""
                    }`}
                  >
                    {Math.round(lvl * 100)}%
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={() => zoomIn()}
            className="p-1 rounded bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => zoomOut()}
            className="p-1 rounded bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-[#393b40] mx-0.5" />

          <button
            onClick={handleExportSvg}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
            title="Export ER Diagram as SVG"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export SVG</span>
          </button>
        </div>

        <div className="text-[#8c919b]">
          {nodes.length} {nodes.length === 1 ? "table" : "tables"} · {edges.length}{" "}
          {edges.length === 1 ? "relation" : "relations"}
        </div>
      </div>
    </div>
  );
};

export const ErDiagramTab: React.FC<ErDiagramInnerProps> = (props) => {
  return (
    <ReactFlowProvider>
      <ErDiagramInner {...props} />
    </ReactFlowProvider>
  );
};
