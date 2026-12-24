import { useMemo } from "react";
import { memoVectorsOf, recommendTags } from "../lib/semanticNeighbors";
import { tagsOf } from "../lib/tags";
import { EMPTY_TAGS } from "./model";
import type { Notebook } from "./notebook";
import type { Dialogs } from "./useDialogs";
import type { Feed } from "./useFeed";
import type { Records } from "./useRecords";
import type { SemanticState } from "./useSemanticState";

interface DialogSubjectsDeps {
  records: Records;
  notebook: Notebook;
  dialogs: Dialogs;
  semantics: SemanticState;
  feed: Feed;
}

/**
 * The memos the open dialogs are about.
 */
export function useDialogSubjects({ records, notebook, dialogs, semantics, feed }: DialogSubjectsDeps) {
  const { syncState } = records;
  const { syncStateRef } = notebook;
  const { bulkTagOpen, relatedMemoId, settings, tagMemoId } = dialogs;
  const { semantic } = semantics;
  const { visibleSelected } = feed;

  // Resolved every render, so a sync that deletes the memo closes its sheet.
  const tagMemoMatch = tagMemoId ? syncState.memos.get(tagMemoId) : null;
  const tagMemo = tagMemoMatch && !tagMemoMatch.deletedAt ? tagMemoMatch : null;
  const relatedMemoMatch = relatedMemoId ? syncState.memos.get(relatedMemoId) : null;
  const relatedMemo = relatedMemoMatch && !relatedMemoMatch.deletedAt ? relatedMemoMatch : null;

  // One vector per memo, from the index semantic search keeps: built only
  // while a surface that compares memos is up, and cached on the index object
  // (lib/semanticNeighbors), so reopening one costs nothing.
  const comparingMemos = relatedMemo !== null || settings?.section === "storage" || tagMemo !== null || bulkTagOpen;
  const semanticVectors = useMemo(
    () => (comparingMemos && semantic.index ? memoVectorsOf(semantic.index) : null),
    [comparingMemos, semantic.index]
  );
  // Tags the nearest tagged memos carry, offered first in the tag sheet. Read
  // when the sheet opens (and when the index changes under it), not on every
  // sync, so its chips don't reshuffle while the reader is choosing.
  const recommendedTags = useMemo(() => {
    if (!semanticVectors) return EMPTY_TAGS;
    const targets = tagMemo ? [tagMemo.id] : bulkTagOpen ? [...visibleSelected] : [];
    if (targets.length === 0) return EMPTY_TAGS;
    const memosNow = syncStateRef.current.memos;
    const liveTagsOf = (id: string) => {
      const memo = memosNow.get(id);
      return memo && !memo.deletedAt ? tagsOf(memo) : EMPTY_TAGS;
    };
    // Never a tag every target already carries: adding it would change nothing.
    let owned: Set<string> | undefined;
    for (const id of targets) {
      const tags = liveTagsOf(id);
      owned = owned ? new Set(tags.filter((tag) => owned!.has(tag))) : new Set(tags);
    }
    const found = recommendTags(semanticVectors, targets, liveTagsOf, { owned });
    return found.length > 0 ? found : EMPTY_TAGS;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the targets' identity, not each sync's copy of them
  }, [semanticVectors, tagMemo?.id, bulkTagOpen, visibleSelected]);

  return { tagMemo, relatedMemo, semanticVectors, recommendedTags };
}

export type DialogSubjects = ReturnType<typeof useDialogSubjects>;
