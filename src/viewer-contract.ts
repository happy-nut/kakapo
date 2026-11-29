import type { ProjectLayout } from "./project-layout.js";
import type { ReviewFileState, SourceFile } from "./types.js";

/** Element ids of the JSON islands embedded in the review document. */
export const REVIEW_ISLAND = {
  meta: "review-meta",
  i18n: "i18n-data",
  sourceFiles: "source-files-data",
  fileStates: "file-state-data",
  httpEnv: "http-env-data",
  projectLayout: "project-layout-data",
  changeSet: "change-set-data",
} as const;

export type ReviewIslandId = (typeof REVIEW_ISLAND)[keyof typeof REVIEW_ISLAND];

export type ReviewMetaDataset = {
  watch: "true" | "false";
  signature: string;
  generatedAt: string;
  lazy: "true" | "false";
  lazyLoad: "true" | "false";
};

export type SourceFilesIsland = SourceFile[];
export type FileStatesIsland = ReviewFileState[];
export type HttpEnvIsland = Record<string, Record<string, string>>;
export type ProjectLayoutIsland = ProjectLayout;

/**
 * Which lines this review changed, per path: `added` on the new side, `deleted` anchored to the last
 * new-side line before each gap. The viewer cannot read this off the page, because a lazy review has no
 * rows for a file nobody opened yet, and the reading-order panel has to rank files before they are opened.
 */
export type ChangeSetIsland = {
  added: Record<string, number[]>;
  deleted: Record<string, number[]>;
};
