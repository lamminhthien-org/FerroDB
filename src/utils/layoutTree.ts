/**
 * @module utils/layoutTree
 *
 * Immutable binary-tree layout engine for drag-and-drop split editor panes.
 *
 * The workspace is represented as a recursive {@link LayoutNode}:
 * - A {@link LeafNode} holds an ordered list of `tabIds` and its `activeTabId`.
 * - A `SplitNode` divides space horizontally or vertically between `first` and `second`
 *   children with a clamped `ratio` in `[0.15, 0.85]`.
 *
 * All tree operations return a new tree reference only when modified, preserving
 * structural sharing for React/Zustand selectors.
 *
 * @example
 * ```ts
 * let tree: LayoutNode = createInitialLayout();
 * tree = addTabToPane(tree, "pane-main", "tab-1");
 * tree = addTabToPane(tree, "pane-main", "tab-2");
 * const { layout, newPaneId } = splitPaneWithTab(tree, "pane-main", "tab-2", "right");
 * ```
 */
import type { DropPosition, LayoutNode, LeafNode, SplitDirection } from "../types";

let nodeCounter = 1;

/** Generates a unique pane identifier for a new {@link LeafNode}. */
export function createPaneId(): string {
  return `pane-${Date.now()}-${nodeCounter++}`;
}

/** Generates a unique split container identifier for a new split node. */
export function createSplitId(): string {
  return `split-${Date.now()}-${nodeCounter++}`;
}

/** Creates the default single-pane workspace layout (`pane-main`). */
export function createInitialLayout(): LeafNode {
  return {
    type: "leaf",
    id: "pane-main",
    tabIds: [],
    activeTabId: null,
  };
}

/** Finds a {@link LeafNode} by its `paneId`, or returns `null` if not found. */
export function findLeaf(node: LayoutNode, paneId: string): LeafNode | null {
  if (node.type === "leaf") {
    return node.id === paneId ? node : null;
  }
  return findLeaf(node.first, paneId) ?? findLeaf(node.second, paneId);
}

/** Finds the {@link LeafNode} currently hosting `tabId`, or returns `null`. */
export function findLeafContainingTab(
  node: LayoutNode,
  tabId: string
): LeafNode | null {
  if (node.type === "leaf") {
    return node.tabIds.includes(tabId) ? node : null;
  }
  return (
    findLeafContainingTab(node.first, tabId) ??
    findLeafContainingTab(node.second, tabId)
  );
}

/** Returns the left-most / top-most {@link LeafNode} in the layout tree. */
export function getFirstLeaf(node: LayoutNode): LeafNode {
  if (node.type === "leaf") return node;
  return getFirstLeaf(node.first);
}

/** Collects all tab IDs across every pane in depth-first left-to-right order. */
export function collectAllTabIds(node: LayoutNode): string[] {
  if (node.type === "leaf") return [...node.tabIds];
  return [...collectAllTabIds(node.first), ...collectAllTabIds(node.second)];
}

/** Returns `true` when the workspace contains at least one active split. */
export function isSplitLayout(node: LayoutNode): boolean {
  return node.type === "split";
}

/**
 * Immutably transforms a single {@link LeafNode} matching `paneId`.
 * Returns the original `node` reference if `paneId` is not present.
 */
export function updateLeaf(
  node: LayoutNode,
  paneId: string,
  updater: (leaf: LeafNode) => LeafNode
): LayoutNode {
  if (node.type === "leaf") {
    return node.id === paneId ? updater(node) : node;
  }
  const first = updateLeaf(node.first, paneId, updater);
  const second = updateLeaf(node.second, paneId, updater);
  if (first === node.first && second === node.second) return node;
  return { ...node, first, second };
}

/**
 * Inserts (or moves) `tabId` into `paneId` and marks it active.
 * Falls back to the first leaf if `paneId` does not exist.
 */
export function addTabToPane(
  node: LayoutNode,
  paneId: string,
  tabId: string,
  insertIndex?: number
): LayoutNode {
  const targetLeaf = findLeaf(node, paneId) ?? getFirstLeaf(node);
  return updateLeaf(node, targetLeaf.id, (leaf) => {
    const filtered = leaf.tabIds.filter((id) => id !== tabId);
    if (
      insertIndex !== undefined &&
      insertIndex >= 0 &&
      insertIndex <= filtered.length
    ) {
      filtered.splice(insertIndex, 0, tabId);
    } else {
      filtered.push(tabId);
    }
    return {
      ...leaf,
      tabIds: filtered,
      activeTabId: tabId,
    };
  });
}

/**
 * Removes `tabId` from whichever pane contains it, updating `activeTabId` to a neighbor.
 * When `pruneEmpty` is `true` (default), empty split branches collapse automatically.
 */
export function removeTabFromLayout(
  node: LayoutNode,
  tabId: string,
  pruneEmpty = true
): LayoutNode {
  const updated = removeTabRaw(node, tabId);
  return pruneEmpty ? pruneEmptyLeaves(updated) : updated;
}

function removeTabRaw(node: LayoutNode, tabId: string): LayoutNode {
  if (node.type === "leaf") {
    if (!node.tabIds.includes(tabId)) return node;
    const idx = node.tabIds.indexOf(tabId);
    const nextTabIds = node.tabIds.filter((id) => id !== tabId);
    let nextActive = node.activeTabId;
    if (nextActive === tabId) {
      nextActive =
        nextTabIds[Math.min(idx, nextTabIds.length - 1)] ?? null;
    }
    return {
      ...node,
      tabIds: nextTabIds,
      activeTabId: nextActive,
    };
  }
  const first = removeTabRaw(node.first, tabId);
  const second = removeTabRaw(node.second, tabId);
  if (first === node.first && second === node.second) return node;
  return { ...node, first, second };
}

export function pruneEmptyLeaves(node: LayoutNode): LayoutNode {
  if (node.type === "leaf") return node;
  const first = pruneEmptyLeaves(node.first);
  const second = pruneEmptyLeaves(node.second);
  if (first.type === "leaf" && first.tabIds.length === 0) {
    return second;
  }
  if (second.type === "leaf" && second.tabIds.length === 0) {
    return first;
  }
  if (first === node.first && second === node.second) return node;
  return { ...node, first, second };
}

export function splitPaneWithTab(
  node: LayoutNode,
  targetPaneId: string,
  tabId: string,
  position: Exclude<DropPosition, "center">
): { layout: LayoutNode; newPaneId: string } {
  // If the tab is the ONLY tab in the target pane, splitting onto itself is a no-op
  const targetLeaf = findLeaf(node, targetPaneId);
  if (
    targetLeaf &&
    targetLeaf.tabIds.length === 1 &&
    targetLeaf.tabIds[0] === tabId
  ) {
    return { layout: node, newPaneId: targetPaneId };
  }

  // First remove the tab from its current pane (without pruning yet so targetPaneId stays valid)
  const withoutTab = removeTabRaw(node, tabId);
  const newPaneId = createPaneId();
  const newLeaf: LeafNode = {
    type: "leaf",
    id: newPaneId,
    tabIds: [tabId],
    activeTabId: tabId,
  };

  const direction: SplitDirection =
    position === "left" || position === "right" ? "horizontal" : "vertical";
  const placeFirst = position === "left" || position === "top";

  const replaceTarget = (cur: LayoutNode): LayoutNode => {
    if (cur.type === "leaf") {
      if (cur.id !== targetPaneId) return cur;
      return {
        type: "split",
        id: createSplitId(),
        direction,
        ratio: 0.5,
        first: placeFirst ? newLeaf : cur,
        second: placeFirst ? cur : newLeaf,
      };
    }
    const first = replaceTarget(cur.first);
    const second = replaceTarget(cur.second);
    if (first === cur.first && second === cur.second) return cur;
    return { ...cur, first, second };
  };

  const splitResult = replaceTarget(withoutTab);
  const pruned = pruneEmptyLeaves(splitResult);
  return { layout: pruned, newPaneId };
}

export function splitPaneEmpty(
  node: LayoutNode,
  targetPaneId: string,
  direction: SplitDirection
): { layout: LayoutNode; newPaneId: string } {
  const targetLeaf = findLeaf(node, targetPaneId) ?? getFirstLeaf(node);
  const newPaneId = createPaneId();

  // If the target pane has >= 2 tabs, move its active tab into the new split pane
  let moveTabId: string | null = null;
  if (targetLeaf.tabIds.length >= 2 && targetLeaf.activeTabId) {
    moveTabId = targetLeaf.activeTabId;
  }

  const newLeaf: LeafNode = {
    type: "leaf",
    id: newPaneId,
    tabIds: moveTabId ? [moveTabId] : [],
    activeTabId: moveTabId,
  };

  const replaceTarget = (cur: LayoutNode): LayoutNode => {
    if (cur.type === "leaf") {
      if (cur.id !== targetLeaf.id) return cur;
      const remainingTabs = moveTabId
        ? cur.tabIds.filter((id) => id !== moveTabId)
        : cur.tabIds;
      const updatedCur: LeafNode = {
        ...cur,
        tabIds: remainingTabs,
        activeTabId: moveTabId
          ? remainingTabs[remainingTabs.length - 1] ?? null
          : cur.activeTabId,
      };
      return {
        type: "split",
        id: createSplitId(),
        direction,
        ratio: 0.5,
        first: updatedCur,
        second: newLeaf,
      };
    }
    const first = replaceTarget(cur.first);
    const second = replaceTarget(cur.second);
    if (first === cur.first && second === cur.second) return cur;
    return { ...cur, first, second };
  };

  return { layout: replaceTarget(node), newPaneId };
}

export function moveTabBetweenPanes(
  node: LayoutNode,
  tabId: string,
  targetPaneId: string,
  insertIndex?: number
): LayoutNode {
  const sourceLeaf = findLeafContainingTab(node, tabId);
  if (sourceLeaf && sourceLeaf.id === targetPaneId) {
    // Reorder within same pane
    return updateLeaf(node, targetPaneId, (leaf) => {
      const next = leaf.tabIds.filter((id) => id !== tabId);
      const idx =
        insertIndex !== undefined
          ? Math.max(0, Math.min(insertIndex, next.length))
          : next.length;
      next.splice(idx, 0, tabId);
      return { ...leaf, tabIds: next, activeTabId: tabId };
    });
  }

  const withoutTab = removeTabRaw(node, tabId);
  const added = addTabToPane(withoutTab, targetPaneId, tabId, insertIndex);
  return pruneEmptyLeaves(added);
}

export function resizeSplitNode(
  node: LayoutNode,
  splitId: string,
  ratio: number
): LayoutNode {
  const clamped = Math.max(0.15, Math.min(0.85, ratio));
  if (node.type === "leaf") return node;
  if (node.id === splitId) {
    return { ...node, ratio: clamped };
  }
  const first = resizeSplitNode(node.first, splitId, clamped);
  const second = resizeSplitNode(node.second, splitId, clamped);
  if (first === node.first && second === node.second) return node;
  return { ...node, first, second };
}

export function collapseAllSplits(
  node: LayoutNode,
  preferredActiveTabId: string | null
): LeafNode {
  const allTabIds = collectAllTabIds(node);
  const uniqueTabIds = Array.from(new Set(allTabIds));
  const activeTabId =
    preferredActiveTabId && uniqueTabIds.includes(preferredActiveTabId)
      ? preferredActiveTabId
      : uniqueTabIds[0] ?? null;
  return {
    type: "leaf",
    id: "pane-main",
    tabIds: uniqueTabIds,
    activeTabId,
  };
}
