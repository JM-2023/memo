/** Hand the reader a file, as if they had followed a link to it. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Deferred revoke — WebKit may still be reading the blob at click time.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
