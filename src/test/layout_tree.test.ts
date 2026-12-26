import { describe, expect, it } from "vitest";
import {
  addTabToPane,
  collapseAllSplits,
  collectAllTabIds,
  createInitialLayout,
  createPaneId,
  createSplitId,
  findLeaf,
  findLeafContainingTab,
  getFirstLeaf,
  isSplitLayout,
  moveTabBetweenPanes,
  pruneEmptyLeaves,
  removeTabFromLayout,
  resizeSplitNode,
  splitPaneEmpty,
  splitPaneWithTab,
  updateLeaf,
} from "../utils/layoutTree";
import type { LayoutNode } from "../types";

describe("utils/layoutTree", () => {
  it("generates unique pane/split IDs and creates initial layout", () => {
    expect(createPaneId()).not.toBe(createPaneId());
    expect(createSplitId()).not.toBe(createSplitId());

    const init = createInitialLayout();
    expect(init).toEqual({
      type: "leaf",
      id: "pane-main",
      tabIds: [],
      activeTabId: null,
    });
    expect(isSplitLayout(init)).toBe(false);
    expect(getFirstLeaf(init)).toBe(init);
    expect(collectAllTabIds(init)).toEqual([]);
    expect(findLeaf(init, "pane-main")).toBe(init);
    expect(findLeaf(init, "missing")).toBeNull();
    expect(findLeafContainingTab(init, "t1")).toBeNull();
  });

  it("adds, reorders, and removes tabs in a single leaf", () => {
    let layout: LayoutNode = createInitialLayout();
    layout = addTabToPane(layout, "pane-main", "t1");
    layout = addTabToPane(layout, "pane-main", "t2");
    layout = addTabToPane(layout, "pane-main", "t3", 1); // insert at index 1 -> [t1, t3, t2]
    expect(collectAllTabIds(layout)).toEqual(["t1", "t3", "t2"]);

    // Fallback to first leaf when paneId does not exist
    layout = addTabToPane(layout, "non-existent", "t4");
    expect(collectAllTabIds(layout)).toEqual(["t1", "t3", "t2", "t4"]);

    // Remove non-existent tab is a no-op returning same ref
    expect(removeTabFromLayout(layout, "nope")).toBe(layout);

    // Remove active tab (t4) -> active falls back to neighbor t2
    layout = removeTabFromLayout(layout, "t4");
    expect(findLeaf(layout, "pane-main")?.activeTabId).toBe("t2");

    // Remove inactive tab (t1) -> active stays t2
    layout = removeTabFromLayout(layout, "t1");
    expect(findLeaf(layout, "pane-main")?.activeTabId).toBe("t2");

    // Remove remaining tabs -> activeTabId becomes null
    layout = removeTabFromLayout(layout, "t2");
    layout = removeTabFromLayout(layout, "t3", false);
    expect(findLeaf(layout, "pane-main")?.activeTabId).toBeNull();
  });

  it("splits panes with tabs (all 4 drop positions + no-op self split) and traverses splits", () => {
    let layout: LayoutNode = createInitialLayout();
    layout = addTabToPane(layout, "pane-main", "t1");

    // Splitting the only tab in a pane onto itself is a no-op
    const noop = splitPaneWithTab(layout, "pane-main", "t1", "right");
    expect(noop.layout).toBe(layout);
    expect(noop.newPaneId).toBe("pane-main");

    // Add second tab and split right
    layout = addTabToPane(layout, "pane-main", "t2");
    const s1 = splitPaneWithTab(layout, "pane-main", "t2", "right");
    expect(isSplitLayout(s1.layout)).toBe(true);
    expect(getFirstLeaf(s1.layout).id).toBe("pane-main");
    expect(findLeaf(s1.layout, s1.newPaneId)?.tabIds).toEqual(["t2"]);
    expect(findLeafContainingTab(s1.layout, "t2")?.id).toBe(s1.newPaneId);
    expect(collectAllTabIds(s1.layout)).toEqual(["t1", "t2"]);

    // Split top (placeFirst = true, vertical) on a nested split node
    let nested = addTabToPane(s1.layout, s1.newPaneId, "t3");
    const s2 = splitPaneWithTab(nested, s1.newPaneId, "t3", "top");
    expect(findLeaf(s2.layout, s2.newPaneId)?.tabIds).toEqual(["t3"]);

    // Split left on non-existent target returns unchanged branch (pruned)
    const missingTarget = splitPaneWithTab(s2.layout, "ghost-pane", "t3", "left");
    expect(findLeafContainingTab(missingTarget.layout, "t3")).toBeNull();

    // Split bottom
    let withExtra = addTabToPane(s2.layout, "pane-main", "t4");
    const s3 = splitPaneWithTab(withExtra, "pane-main", "t4", "bottom");
    expect(findLeaf(s3.layout, s3.newPaneId)?.tabIds).toEqual(["t4"]);
  });

  it("handles splitPaneEmpty with <2 tabs and >=2 tabs, plus nested splits", () => {
    let layout: LayoutNode = createInitialLayout();
    layout = addTabToPane(layout, "pane-main", "t1");

    // With 1 tab -> new split pane is empty
    const e1 = splitPaneEmpty(layout, "pane-main", "horizontal");
    expect(findLeaf(e1.layout, e1.newPaneId)?.tabIds).toEqual([]);

    // With 2 tabs -> active tab moves to new split pane
    let twoTabs = addTabToPane(e1.layout, "pane-main", "t2");
    const e2 = splitPaneEmpty(twoTabs, "pane-main", "vertical");
    expect(findLeaf(e2.layout, e2.newPaneId)?.tabIds).toEqual(["t2"]);
    expect(findLeaf(e2.layout, "pane-main")?.activeTabId).toBe("t1");

    // Fallback when targetPaneId not found
    const e3 = splitPaneEmpty(e2.layout, "missing", "horizontal");
    expect(findLeaf(e3.layout, e3.newPaneId)).not.toBeNull();
  });

  it("moves tabs within same pane and across panes, and prunes empty leaves", () => {
    let layout: LayoutNode = createInitialLayout();
    layout = addTabToPane(layout, "pane-main", "t1");
    layout = addTabToPane(layout, "pane-main", "t2");
    layout = addTabToPane(layout, "pane-main", "t3");

    // Reorder within same pane (with and without insertIndex)
    layout = moveTabBetweenPanes(layout, "t3", "pane-main", 0);
    expect(collectAllTabIds(layout)).toEqual(["t3", "t1", "t2"]);
    layout = moveTabBetweenPanes(layout, "t3", "pane-main");
    expect(collectAllTabIds(layout)).toEqual(["t1", "t2", "t3"]);

    // Split and move across panes
    const { layout: splitLayout, newPaneId } = splitPaneWithTab(
      layout,
      "pane-main",
      "t3",
      "right"
    );
    // Moving t3 back to pane-main empties newPaneId -> pruned back to single leaf
    const collapsed = moveTabBetweenPanes(splitLayout, "t3", "pane-main", 1);
    expect(isSplitLayout(collapsed)).toBe(false);
    expect(collectAllTabIds(collapsed)).toEqual(["t1", "t3", "t2"]);

    // Explicit pruneEmptyLeaves checks (first empty, second empty, neither empty)
    const { layout: split2, newPaneId: p2 } = splitPaneWithTab(
      collapsed,
      "pane-main",
      "t2",
      "left"
    );
    expect(pruneEmptyLeaves(split2)).toBe(split2);
    const firstEmptied = removeTabFromLayout(split2, "t2", false);
    expect(pruneEmptyLeaves(firstEmptied).type).toBe("leaf");
    expect(findLeaf(pruneEmptyLeaves(firstEmptied), "pane-main")).not.toBeNull();

    // Update leaf no-op on split
    expect(updateLeaf(split2, "non-existent", (l) => l)).toBe(split2);
    // Remove missing tab on split
    expect(removeTabFromLayout(split2, "missing-tab")).toBe(split2);
    expect(p2).toBeTruthy();
  });

  it("resizes split nodes with clamping and collapses all splits", () => {
    let layout: LayoutNode = createInitialLayout();
    layout = addTabToPane(layout, "pane-main", "t1");
    layout = addTabToPane(layout, "pane-main", "t2");
    layout = addTabToPane(layout, "pane-main", "t3");

    // Resizing a leaf is a no-op
    expect(resizeSplitNode(layout, "any", 0.5)).toBe(layout);

    const s1 = splitPaneWithTab(layout, "pane-main", "t2", "right");
    const rootSplitId = s1.layout.type === "split" ? s1.layout.id : "";

    // Clamp below 0.15 and above 0.85
    const rLow = resizeSplitNode(s1.layout, rootSplitId, 0.01);
    expect(rLow.type === "split" && rLow.ratio).toBe(0.15);
    const rHigh = resizeSplitNode(s1.layout, rootSplitId, 0.99);
    expect(rHigh.type === "split" && rHigh.ratio).toBe(0.85);

    // Nested split resize + missing split id no-op
    const s2 = splitPaneWithTab(s1.layout, "pane-main", "t3", "bottom");
    expect(resizeSplitNode(s2.layout, "unknown-split", 0.6)).toBe(s2.layout);
    const childSplitId =
      s2.layout.type === "split" && s2.layout.first.type === "split"
        ? s2.layout.first.id
        : "";
    const rNested = resizeSplitNode(s2.layout, childSplitId, 0.4);
    expect(
      rNested.type === "split" &&
        rNested.first.type === "split" &&
        rNested.first.ratio
    ).toBe(0.4);

    // Collapse all splits with preferred active tab and without
    const flat1 = collapseAllSplits(s2.layout, "t2");
    expect(flat1.id).toBe("pane-main");
    expect(flat1.activeTabId).toBe("t2");
    expect(flat1.tabIds).toEqual(["t1", "t3", "t2"]);

    const flat2 = collapseAllSplits(s2.layout, "missing");
    expect(flat2.activeTabId).toBe("t1");

    const flatEmpty = collapseAllSplits(createInitialLayout(), null);
    expect(flatEmpty.activeTabId).toBeNull();
  });
});
