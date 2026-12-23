"use client";

import { useSyncExternalStore } from "react";
import { MAX_UPLOAD_MB, UPLOAD_PART_BYTES, type CourseInfo } from "@/lib/course-types";
import { friendlyStatus, OFFLINE_MESSAGE } from "./errors";
import { btnGhost } from "./ui";

/** saving: the server is storing the file, so it is too late to cancel. */
export type UploadProgress = { percent: number; label: string; saving?: boolean };

// ---- Running uploads ----
// Kept outside the components, one per upload address, so an upload can still be seen and cancelled
// after its popup was closed and opened again.

type UploadState = { progress?: UploadProgress; error?: string; cancelled?: boolean };
const IDLE: UploadState = {};
/** How long "Upload cancelled" stays. */
const CANCELLED_MS = 6000;
const states = new Map<string, UploadState>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function setState(url: string, state: UploadState) {
  states.set(url, state);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

async function startUpload(url: string, file: File, onDone: (courses: CourseInfo[]) => void) {
  if (controllers.has(url)) return;
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    setState(url, { error: `This file is larger than ${MAX_UPLOAD_MB} MB. Save it without images or as a smaller PDF, then upload it again.` });
    return;
  }
  const controller = new AbortController();
  controllers.set(url, controller);
  // After a cancel, a new upload may already be using this address: only the current one may report.
  const current = () => controllers.get(url) === controller;
  setState(url, { progress: { percent: 0, label: "Uploading 0%" } });
  try {
    const courses = await uploadFile(url, file, (progress) => current() && setState(url, { progress }), controller.signal);
    if (!current()) return;
    setState(url, IDLE);
    onDone(courses);
  } catch (err) {
    if (current()) setState(url, { error: err instanceof Error ? err.message : "Upload failed." });
  } finally {
    if (current()) controllers.delete(url);
  }
}

function cancelUpload(url: string) {
  const controller = controllers.get(url);
  if (!controller || states.get(url)?.progress?.saving) return;
  controllers.delete(url);
  controller.abort();
  const cancelled = { cancelled: true };
  setState(url, cancelled);
  setTimeout(() => states.get(url) === cancelled && setState(url, IDLE), CANCELLED_MS);
}

/** The upload of one assessment or guide: its progress, its last problem, and how to start and cancel it. */
export function useUpload(url: string, onDone: (courses: CourseInfo[]) => void) {
  const state = useSyncExternalStore(subscribe, () => states.get(url) ?? IDLE, () => IDLE);
  return { ...state, start: (file: File) => void startUpload(url, file, onDone), cancel: () => cancelUpload(url) };
}

/**
 * Uploads a unit's assessment or guide and reports progress as it goes:
 *  0–20%  uploading the file (real bytes sent)
 *  25%    reading the document on the server
 *  30–92% the AI finding fields and questions (no exact figure exists, so it moves with time)
 *  95%    saving
 * Resolves with the updated course list, or rejects with the server's message.
 *
 * Files larger than one part are first sent to /api/uploads in parts (the host refuses
 * bodies over 4.5 MB), and the scan request then names the upload instead of carrying the file.
 *
 * Aborting `signal` closes the request, which makes the server stop the AI and save nothing.
 */
async function uploadFile(
  url: string,
  file: File,
  onProgress: (p: UploadProgress) => void,
  signal: AbortSignal,
): Promise<CourseInfo[]> {
  if (file.size <= UPLOAD_PART_BYTES) return scanRequest(url, file, onProgress, signal);
  const uploadId = crypto.randomUUID();
  let parts: number;
  try {
    parts = await sendParts(uploadId, file, onProgress, signal);
  } catch (err) {
    // The parts already sent are of no use now. If this fails, they expire on their own.
    void fetch(`/api/uploads?id=${uploadId}`, { method: "DELETE" }).catch(() => undefined);
    throw err;
  }
  return scanRequest(url, JSON.stringify({ uploadId, parts, fileName: file.name }), onProgress, signal);
}

/** Sends the file in parts, one after another, reporting the bytes sent. Resolves with the part count. */
async function sendParts(uploadId: string, file: File, onProgress: (p: UploadProgress) => void, signal: AbortSignal): Promise<number> {
  const total = Math.ceil(file.size / UPLOAD_PART_BYTES);
  const report = (sentBytes: number) => {
    const sent = sentBytes / file.size;
    onProgress({ percent: 20 * sent, label: `Uploading ${Math.round(sent * 100)}%` });
  };
  report(0);
  for (let index = 0; index < total; index++) {
    const start = index * UPLOAD_PART_BYTES;
    const part = file.slice(start, Math.min(file.size, start + UPLOAD_PART_BYTES));
    // One retry per part, so a brief network drop does not lose the whole upload.
    try {
      await sendPart(uploadId, index, part, (loaded) => report(start + loaded), signal);
    } catch {
      signal.throwIfAborted();
      await sendPart(uploadId, index, part, (loaded) => report(start + loaded), signal);
    }
  }
  return total;
}

function sendPart(uploadId: string, index: number, part: Blob, onLoaded: (bytes: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    abortWith(signal, xhr, reject);
    xhr.open("PUT", `/api/uploads?id=${uploadId}&index=${index}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onLoaded(e.loaded);
    };
    xhr.onload = () => {
      if (xhr.status === 200) return resolve();
      let message = friendlyStatus(xhr.status);
      try {
        message = JSON.parse(xhr.responseText).error ?? message;
      } catch {
        // keep the status message
      }
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error(OFFLINE_MESSAGE));
    xhr.send(part);
  });
}

/** Closes the request when the upload is cancelled. */
function abortWith(signal: AbortSignal, xhr: XMLHttpRequest, reject: (reason: unknown) => void) {
  const abort = () => {
    xhr.abort();
    reject(signal.reason);
  };
  signal.addEventListener("abort", abort, { once: true });
  xhr.addEventListener("loadend", () => signal.removeEventListener("abort", abort));
}

/** Asks for the scan, sending the file itself or (as a JSON string) a reference to its uploaded parts. */
function scanRequest(url: string, body: File | string, onProgress: (p: UploadProgress) => void, signal: AbortSignal): Promise<CourseInfo[]> {
  const sendsFile = body instanceof File;
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    let read = 0; // characters of the response already handled
    let settled = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (timer) clearInterval(timer);
      fn();
    };

    abortWith(signal, xhr, (reason) => finish(() => reject(reason)));

    const startScanTimer = (attempt: number) => {
      if (timer) clearInterval(timer);
      const started = Date.now();
      const tick = () => {
        const seconds = Math.round((Date.now() - started) / 1000);
        // Approaches 92% but never reaches it until the server says it's saving.
        const percent = 30 + 62 * (1 - Math.exp(-seconds / 25));
        const retry = attempt > 1 ? `, trying model ${attempt}` : "";
        onProgress({ percent, label: `Finding fields and questions${retry} · ${seconds}s` });
      };
      tick();
      timer = setInterval(tick, 500);
    };

    const handleEvent = (event: Record<string, unknown>) => {
      if (event.error) return finish(() => reject(new Error(String(event.error))));
      if (event.done) return finish(() => resolve(event.courses as CourseInfo[]));
      if (event.stage === "reading") onProgress({ percent: 25, label: "Reading the document" });
      if (event.stage === "scanning") startScanTimer(Number(event.attempt) || 1);
      if (event.stage === "saving") {
        if (timer) clearInterval(timer);
        onProgress({ percent: 95, label: "Saving", saving: true });
      }
    };

    const readLines = () => {
      const text = xhr.responseText;
      let end = text.indexOf("\n", read);
      while (end !== -1) {
        const line = text.slice(read, end).trim();
        read = end + 1;
        if (line) {
          try {
            handleEvent(JSON.parse(line));
          } catch {
            // ignore a malformed line; the final result still arrives
          }
        }
        end = text.indexOf("\n", read);
      }
    };

    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => {
      if (!sendsFile || !e.lengthComputable) return;
      const sent = e.loaded / e.total;
      onProgress({ percent: 20 * sent, label: `Uploading ${Math.round(sent * 100)}%` });
    };
    xhr.upload.onload = () => onProgress({ percent: 22, label: "Reading the document" });
    xhr.onprogress = () => {
      if (xhr.status === 200) readLines();
    };
    xhr.onload = () => {
      if (xhr.status !== 200) {
        // Errors found before the work starts come back as plain JSON.
        let message = friendlyStatus(xhr.status);
        try {
          message = JSON.parse(xhr.responseText).error ?? message;
        } catch {
          // keep the status message
        }
        return finish(() => reject(new Error(message)));
      }
      readLines();
      finish(() => reject(new Error("The upload stopped before it finished. Try again.")));
    };
    xhr.onerror = () => finish(() => reject(new Error(OFFLINE_MESSAGE)));

    if (sendsFile) {
      onProgress({ percent: 0, label: "Uploading 0%" });
      const form = new FormData();
      form.append("file", body);
      xhr.send(form);
    } else {
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.send(body);
    }
  });
}

/** The progress of an upload with a Cancel button, which goes away once the file is being saved. */
export function UploadStatus({ progress, what, onCancel }: { progress: UploadProgress; what: string; onCancel: () => void }) {
  return (
    <div className="flex w-full items-center gap-2">
      <div className="min-w-0 flex-1">
        <ProgressBar progress={progress} />
      </div>
      {!progress.saving && (
        <button type="button" className={`${btnGhost} shrink-0`} onClick={onCancel} aria-label={`Cancel upload of ${what}`}>
          Cancel
        </button>
      )}
    </div>
  );
}

/** Shown for a few seconds after a cancel. */
export function UploadCancelled({ className = "" }: { className?: string }) {
  return (
    <p role="status" className={`text-[12px] text-ink-3 ${className}`}>
      Upload cancelled. Nothing was changed.
    </p>
  );
}

/** A labelled progress bar. */
export function ProgressBar({ progress }: { progress: UploadProgress }) {
  const pct = Math.max(0, Math.min(100, progress.percent));
  return (
    <div className="w-full min-w-[220px]">
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[14px]">
        <span className="text-ink-2">{progress.label}</span>
        <span className="tabular-nums text-ink-3">{Math.round(pct)}%</span>
      </div>
      <div
        role="progressbar"
        aria-label={progress.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        className="h-1.5 overflow-hidden rounded-full bg-raised"
      >
        <div
          className="h-full origin-left rounded-full bg-accent transition-transform duration-500 ease-out"
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
    </div>
  );
}
