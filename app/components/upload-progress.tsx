"use client";

import { UPLOAD_PART_BYTES, type CourseInfo } from "@/lib/course-types";
import { friendlyStatus, OFFLINE_MESSAGE } from "./errors";

export type UploadProgress = { percent: number; label: string };

/**
 * Uploads a unit's assessment and reports progress as it goes:
 *  0–20%  uploading the file (real bytes sent)
 *  25%    reading the document on the server
 *  30–92% the AI finding fields and questions (no exact figure exists, so it moves with time)
 *  95%    saving
 * Resolves with the updated course list, or rejects with the server's message.
 *
 * Files larger than one part are first sent to /api/uploads in parts (the host refuses
 * bodies over 4.5 MB), and the scan request then names the upload instead of carrying the file.
 */
export async function uploadAssessment(
  url: string,
  file: File,
  onProgress: (p: UploadProgress) => void,
): Promise<CourseInfo[]> {
  if (file.size <= UPLOAD_PART_BYTES) return scanRequest(url, file, onProgress);
  const uploadId = crypto.randomUUID();
  const parts = await sendParts(uploadId, file, onProgress);
  return scanRequest(url, JSON.stringify({ uploadId, parts, fileName: file.name }), onProgress);
}

/** Sends the file in parts, one after another, reporting the bytes sent. Resolves with the part count. */
async function sendParts(uploadId: string, file: File, onProgress: (p: UploadProgress) => void): Promise<number> {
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
      await sendPart(uploadId, index, part, (loaded) => report(start + loaded));
    } catch {
      await sendPart(uploadId, index, part, (loaded) => report(start + loaded));
    }
  }
  return total;
}

function sendPart(uploadId: string, index: number, part: Blob, onLoaded: (bytes: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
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

/** Asks for the scan, sending the file itself or (as a JSON string) a reference to its uploaded parts. */
function scanRequest(url: string, body: File | string, onProgress: (p: UploadProgress) => void): Promise<CourseInfo[]> {
  const sendsFile = body instanceof File;
  return new Promise((resolve, reject) => {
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
        onProgress({ percent: 95, label: "Saving" });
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
