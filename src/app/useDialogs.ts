import { useRef, useState } from "react";
import type { SettingsPlace } from "../components/settings/SettingsShell";
import { useLatest } from "../hooks/useLatest";
import type { LightboxItem, Memo } from "../lib/types";

/**
 * Everything that opens over the page.
 */
export function useDialogs() {

  /** Where the Settings panel stands; null while it is closed. */
  const [settings, setSettings] = useState<SettingsPlace | null>(null);
  // Non-zero when the Brain button opened the panel to show unfinished work:
  // the panel washes its progress block and scrolls it into view. Reset on
  // close so a plain menu open stays quiet.
  const [modelSettingsAttend, setModelSettingsAttend] = useState(0);
  // Remembers that the settings panel was opened by a failed first Brain
  // toggle. Once download + self-test succeeds, honour that original click
  // and begin indexing without asking for a second click.
  const [enableSemanticWhenReady, setEnableSemanticWhenReady] = useState(false);

  // Two-step batch delete, mirroring Empty Trash: arm, then fire.
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const confirmBatchDeleteRef = useLatest(confirmBatchDelete);

  const [bulkTagOpen, setBulkTagOpen] = useState(false);
  // The same sheet aimed at one card, opened from its ⋯ menu. Held by id so a
  // sync that edits or deletes the memo mid-flight is reflected, not stale.
  const [tagMemoId, setTagMemoId] = useState<string | null>(null);
  // Related memos, opened from a card's ⋯ (or a review card's row); by id,
  // as the tag sheet is.
  const [relatedMemoId, setRelatedMemoId] = useState<string | null>(null);

  const [renameTagTarget, setRenameTagTarget] = useState<string | null>(null);
  /** A tag whose removal waits for a yes: these AI access keys hide its memos. */
  const [revealTag, setRevealTag] = useState<{ path: string; keys: string } | null>(null);

  const [dialogBusy, setDialogBusy] = useState(false);
  // Two-step Empty Trash: first click arms the button, second click fires.
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  // While the delete request is in flight the pill must hold its armed look
  // (blur/timeout disarms would snap it back to "Empty Trash" mid-flight),
  // so the disarm paths and re-fires check this ref.
  const emptyTrashBusyRef = useRef(false);
  // Backup file waiting for the user's go-ahead: only the File handle and its
  // counts are kept; the records are re-read from it as they are sent.
  const [importTarget, setImportTarget] = useState<{ file: File; memoCount: number; imageCount: number } | null>(null);

  const [lightbox, setLightbox] = useState<{ items: LightboxItem[]; index: number } | null>(null);
  // Memo being shared as an image card; holds a snapshot until dismissed.
  const [shareMemo, setShareMemo] = useState<Memo | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  // Back over an open Stats panel or lightbox asks it to leave with its own
  // exit (bumped here, watched by both) rather than unmounting it mid-frame.
  const [layerCloseSignal, setLayerCloseSignal] = useState(0);
  /** Sync and sending wait while the passcode page is open: the change re-seals the session under them. */
  const changingPasscode = settings?.page === "passcode";

  // The keyboard shortcuts sheet (?).
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // The search box's list: open while it has focus, until an action, Esc or
  // a scroll of the page puts it away (SearchJump).
  const [jumpOpen, setJumpOpen] = useState(false);

  return {
    emptyTrashBusyRef, confirmBatchDeleteRef, setConfirmBatchDelete, setBulkTagOpen, setTagMemoId, setRelatedMemoId, setRenameTagTarget,
    setRevealTag, setDialogBusy, setConfirmEmptyTrash, setImportTarget, setLightbox, setShareMemo, setStatsOpen, setSettings,
    setModelSettingsAttend, setEnableSemanticWhenReady, setShortcutsOpen, setJumpOpen, changingPasscode, tagMemoId, relatedMemoId,
    settings, bulkTagOpen, shareMemo, importTarget, renameTagTarget, revealTag, shortcutsOpen, statsOpen, setLayerCloseSignal, lightbox,
    confirmEmptyTrash, confirmBatchDelete, jumpOpen, layerCloseSignal, enableSemanticWhenReady, modelSettingsAttend, dialogBusy
  };
}

export type Dialogs = ReturnType<typeof useDialogs>;
