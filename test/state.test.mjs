import test from "node:test";
import assert from "node:assert/strict";
import { createInitialState, createStore, reduceState } from "../public/state.js";

test("store dispatches explicit immutable transitions", () => {
  const initial = createInitialState({ settings: { fileView: "flat", compareBranch: "main" } });
  const store = createStore(reduceState, initial);
  const actions = [];
  store.subscribe((_next, _previous, action) => actions.push(action.type));

  store.dispatch({ type: "settings/patched", patch: { fileView: "tree" } });
  store.dispatch({ type: "selection/set", path: "src/app.py", paths: ["src/app.py"] });
  store.dispatch({ type: "diff/current-change-set", index: 2 });

  assert.equal(initial.settings.fileView, "flat");
  assert.equal(store.getState().settings.fileView, "tree");
  assert.equal(store.getState().selectedPath, "src/app.py");
  assert.equal(store.getState().currentChangeIndex, 2);
  assert.deepEqual(actions, ["settings/patched", "selection/set", "diff/current-change-set"]);
});

test("hydration derives the active selection from persisted settings", () => {
  const store = createStore(reduceState, createInitialState());
  store.dispatch({
    type: "app/hydrated",
    repo: {
      root: "/repo",
      settings: { compareBranch: "main", selectedPath: "README.md" }
    }
  });
  assert.equal(store.getState().selectedPath, "README.md");
  assert.deepEqual(store.getState().selectedFilePaths, ["README.md"]);
  assert.equal(store.getState().settings.expandedPaths, null);
});

test("branch sync results are ignored after a repository switch", () => {
  const store = createStore(reduceState, createInitialState({
    repo: { root: "/new", branchDetails: [{ name: "main" }] }
  }));
  store.dispatch({
    type: "repo/branch-sync-loaded",
    root: "/old",
    branches: [{ name: "main", originSync: { status: "synced" } }]
  });
  assert.equal(store.getState().repo.branchDetails[0].originSync, undefined);
});

test("diff loading stores branch comparison metadata", () => {
  const store = createStore(reduceState, createInitialState());
  const comparison = { mode: "merge-base", currentAhead: 4, targetAhead: 2 };
  store.dispatch({ type: "files/loaded", files: [], signature: "empty", comparison });
  assert.deepEqual(store.getState().comparison, comparison);
});
