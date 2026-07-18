export const state = {
  settings: null,
  repo: null,
  worktrees: [],
  files: [],
  visibleFiles: [],
  selectedPath: null,
  diffRows: [],
  diffChangeBlocks: [],
  expandedContextBlocks: {},
  forceLoadedPaths: {},
  currentChangeIndex: -1,
  showGitMeta: false,
  selectedBranchIndex: 0,
  selectedPaletteAction: "diff",
  paletteMode: "diff",
  paletteQuery: ""
};
