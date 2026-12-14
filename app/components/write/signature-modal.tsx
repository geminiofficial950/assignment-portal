"use client";

import { useRef, useState } from "react";
import { UploadIcon } from "../icons";
import { Modal } from "../unit-modal";
import { btnGhost, btnPrimarySmall } from "../ui";

/** Every signature is saved as a 600×200 PNG, so it always fits the same space in the documents. */
export const SIGNATURE_WIDTH = 600;
export const SIGNATURE_HEIGHT = 200;

/**
 * Draw a signature with mouse, finger or pen, or upload an image of one.
 * The signature stays in the browser and goes straight into the Word files; nothing is uploaded to a server.
 */
export function SignatureModal({
  title,
  initial,
  onSave,
  onClose,
}: {
  title: string;
  initial?: string;
  onSave: (dataUrl: string) => void;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(!initial);
  const [error, setError] = useState<string | null>(null);

  // Set up the canvas once it exists, and show the current signature if there is one.
  const attach = (canvas: HTMLCanvasElement | null) => {
    if (!canvas || canvasRef.current === canvas) return;
    canvasRef.current = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = "#1d1d1f";
    if (initial) drawImageFit(canvas, initial).catch(() => undefined);
  };

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * SIGNATURE_WIDTH,
      y: ((e.clientY - rect.top) / rect.height) * SIGNATURE_HEIGHT,
    };
  };

  function clear() {
    const canvas = canvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, SIGNATURE_WIDTH, SIGNATURE_HEIGHT);
    setEmpty(true);
  }

  async function upload(file: File) {
    setError(null);
    if (!file.type.startsWith("image/")) return setError("Choose an image file, such as PNG or JPG.");
    if (file.size > 5 * 1024 * 1024) return setError("The image is larger than 5 MB.");
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const url = await readAsDataUrl(file);
      await drawImageFit(canvas, url);
      setEmpty(false);
    } catch {
      setError("Could not read this image.");
    }
  }

  function save() {
    const canvas = canvasRef.current;
    if (!canvas || empty) return;
    onSave(canvas.toDataURL("image/png"));
    onClose();
  }

  return (
    <Modal size="sm" eyebrow="Signature" title={title} onClose={onClose}>
      <p className="text-[14px] text-ink-3">Sign with your mouse, finger or pen, or upload an image of a signature.</p>
      <canvas
        ref={attach}
        width={SIGNATURE_WIDTH}
        height={SIGNATURE_HEIGHT}
        aria-label="Signature pad"
        className="mt-4 aspect-[3/1] w-full cursor-crosshair touch-none rounded-[11px] border border-line-strong bg-white"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          last.current = point(e);
        }}
        onPointerMove={(e) => {
          if (!drawing.current || !last.current) return;
          const ctx = e.currentTarget.getContext("2d");
          const p = point(e);
          ctx?.beginPath();
          ctx?.moveTo(last.current.x, last.current.y);
          ctx?.lineTo(p.x, p.y);
          ctx?.stroke();
          last.current = p;
          if (empty) setEmpty(false);
        }}
        onPointerUp={() => {
          drawing.current = false;
          last.current = null;
        }}
        onPointerCancel={() => {
          drawing.current = false;
          last.current = null;
        }}
      />
      {error && <p className="mt-2 text-[14px] text-negative">{error}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className={`${btnGhost} cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-hover`}>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
              e.target.value = "";
            }}
          />
          <UploadIcon />
          Upload image
        </label>
        <button type="button" className={btnGhost} onClick={clear} disabled={empty}>
          Clear
        </button>
        <button type="button" className={`${btnPrimarySmall} ml-auto`} onClick={save} disabled={empty}>
          Use signature
        </button>
      </div>
    </Modal>
  );
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Draws an image centred in the canvas, scaled to fit, replacing what was there. */
function drawImageFit(canvas: HTMLCanvasElement, src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("no canvas"));
      const scale = Math.min(SIGNATURE_WIDTH / img.width, SIGNATURE_HEIGHT / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.clearRect(0, 0, SIGNATURE_WIDTH, SIGNATURE_HEIGHT);
      ctx.drawImage(img, (SIGNATURE_WIDTH - w) / 2, (SIGNATURE_HEIGHT - h) / 2, w, h);
      resolve();
    };
    img.onerror = () => reject(new Error("bad image"));
    img.src = src;
  });
}
