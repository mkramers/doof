export const state = {
  settings: null,
  repo: null,
  repos: [],
  worktrees: [],
  files: [],
  visibleFiles: [],
  selectedPath: null,
  selectedFilePaths: [],
  diffRows: [],
  diffChangeBlocks: [],
  expandedContextBlocks: {},
  forceLoadedPaths: {},
  currentChangeIndex: -1,
  selectedBranchIndex: 0,
  selectedPaletteAction: "diff",
  paletteMode: "diff",
  paletteQuery: ""
};
