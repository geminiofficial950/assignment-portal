"use client";

import { useState, type FormEvent } from "react";
import { isEmail, missingTrainerFields, TRAINER_LIMITS, type AskedTrainerField, type TrainerExtra, type TrainerInfo } from "@/lib/trainer-types";
import { AlertIcon, PenIcon, PlusIcon, SpinnerIcon, XIcon } from "./icons";
import { api, btnGhost, btnIcon, btnPrimary, btnPrimarySmall, btnSecondary, card, glassBar, inputBase } from "./ui";
import { Modal } from "./unit-modal";
import { SignatureModal } from "./write/signature-modal";

type TrainersResponse = { trainers: TrainerInfo[]; id?: string };

/** The Trainers page: add trainers once, then pick one for the students on the Write page. */
export function TrainersManager({
  initialTrainers,
  asked = [],
}: {
  initialTrainers: TrainerInfo[];
  /** Trainer details the uploaded assessments ask for; any a trainer lacks are shown as missing. */
  asked?: AskedTrainerField[];
}) {
  const [trainers, setTrainers] = useState(initialTrainers);
  // null: no form open; "new": adding; otherwise the trainer being changed.
  const [editing, setEditing] = useState<TrainerInfo | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(t: TrainerInfo) {
    if (!confirm(`Delete trainer ${t.name}?`)) return;
    setError(null);
    try {
      setTrainers((await api<TrainersResponse>(`/api/trainers/${t.id}`, { method: "DELETE" }, `Deleting ${t.name}`)).trainers);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the trainer.");
    }
  }

  const form = editing && (
    <Modal
      size="sm"
      eyebrow="Trainers"
      title={editing === "new" ? "New trainer" : `Edit ${editing.name}`}
      onClose={() => setEditing(null)}
    >
      <TrainerForm
        trainer={editing === "new" ? undefined : editing}
        asked={asked}
        onSaved={(res) => {
          setTrainers(res.trainers);
          setEditing(null);
        }}
      />
    </Modal>
  );

  if (trainers.length === 0) {
    return (
      <main className="flex-1">
        <div className="mx-auto w-full max-w-[980px] px-6 pb-24 pt-20 text-center">
          <h1 className="font-display text-[48px] font-semibold leading-[1.07] tracking-[-0.01em] sm:text-[56px]">
            Add your first trainer
          </h1>
          <p className="mx-auto mt-4 max-w-[36rem] text-[21px] leading-[1.38] text-ink-2">
            Add a trainer’s name, email and signature once. Then pick them when you add students, and their details
            go at the end of every copy.
          </p>
          <div className={`mx-auto mt-12 max-w-[480px] p-8 text-left ${card}`}>
            <TrainerForm asked={asked} onSaved={(res) => setTrainers(res.trainers)} />
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1">
      <div className={`sticky top-14 z-30 md:top-0 ${glassBar}`}>
        <div className="mx-auto flex h-[52px] max-w-[1440px] items-center gap-3 px-6 lg:px-8">
          <h1 className="text-[21px] font-semibold leading-[1.19]">Trainers</h1>
          <span className="text-[14px] text-ink-3">
            {trainers.length} {trainers.length === 1 ? "trainer" : "trainers"}
          </span>
          <button type="button" className={`${btnPrimarySmall} ml-auto`} onClick={() => setEditing("new")}>
            <PlusIcon />
            New trainer
          </button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1440px] px-6 lg:px-8 pb-24 pt-8">
        {error && (
          <p role="alert" className="mb-6 flex items-start gap-2 text-[14px] text-negative">
            <AlertIcon className="mt-0.5 shrink-0" />
            {error}
          </p>
        )}
        <div className={`overflow-hidden ${card}`}>
          <div className="hidden grid-cols-[1fr_140px_140px_120px] gap-4 border-b border-line px-6 py-3 text-[12px] font-semibold text-ink-3 md:grid">
            <span>Trainer</span>
            <span>Signature</span>
            <span>Other fields</span>
            <span className="sr-only">Actions</span>
          </div>
          <ul className="divide-y divide-line">
            {trainers.map((t) => (
              <li key={t.id}>
                <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-6 py-4 md:grid-cols-[1fr_140px_140px_120px]">
                  <div className="min-w-0">
                    <div className="truncate text-[17px] font-semibold leading-[1.24]">{t.name}</div>
                    <div className="truncate text-[14px] text-ink-3">{t.email || "No email"}</div>
                    {(() => {
                      const missing = missingTrainerFields(t, asked);
                      return missing.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setEditing(t)}
                          className="mt-1 flex items-start gap-1.5 text-left text-[14px] text-negative hover:underline"
                        >
                          <AlertIcon width={14} height={14} className="mt-0.5 shrink-0" />
                          Missing: {missing.map((f) => `${f.label} (asked by ${f.units.join(", ")})`).join(", ")}
                        </button>
                      ) : null;
                    })()}
                  </div>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a stored data URL, not a remote image */}
                  <img src={t.signature} alt={`Signature of ${t.name}`} className="hidden h-9 w-[108px] object-contain md:block" />
                  <span className="hidden truncate text-[14px] text-ink-3 md:block">
                    {t.extras.length ? t.extras.map((f) => f.label).join(", ") : "—"}
                  </span>
                  <div className="flex items-center justify-end gap-1">
                    <button type="button" className={btnSecondary} onClick={() => setEditing(t)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className={btnIcon}
                      aria-label={`Delete ${t.name}`}
                      title="Delete trainer"
                      onClick={() => void remove(t)}
                    >
                      <XIcon />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {form}
    </main>
  );
}

let extraCounter = 0;
const newExtraId = () => `f${Date.now().toString(36)}${++extraCounter}`;

const rowInput =
  "h-9 w-full rounded-[8px] border border-line-strong bg-card px-3 text-[14px] text-ink placeholder:text-ink-3/70 transition-colors focus:border-accent-hover focus:outline-none";

/** Name, email (optional), signature, and any fields the user adds. */
function TrainerForm({
  trainer,
  asked = [],
  onSaved,
}: {
  trainer?: TrainerInfo;
  asked?: AskedTrainerField[];
  onSaved: (res: TrainersResponse) => void;
}) {
  const [name, setName] = useState(trainer?.name ?? "");
  const [email, setEmail] = useState(trainer?.email ?? "");
  const [signature, setSignature] = useState(trainer?.signature ?? "");
  const [extras, setExtras] = useState<TrainerExtra[]>(trainer?.extras ?? []);
  // "main" for the trainer's signature, otherwise the id of an added signature field.
  const [signing, setSigning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const emailBad = Boolean(email.trim()) && !isEmail(email.trim());
  const canSave = Boolean(name.trim()) && Boolean(signature) && !emailBad && !busy;
  const updateExtra = (id: string, change: Partial<TrainerExtra>) =>
    setExtras((prev) => prev.map((f) => (f.id === id ? { ...f, ...change } : f)));
  const addExtra = (kind: TrainerExtra["kind"]) =>
    setExtras((prev) => (prev.length >= TRAINER_LIMITS.extras ? prev : [...prev, { id: newExtraId(), label: "", value: "", kind }]));
  const signingExtra = extras.find((f) => f.id === signing);
  // What the assessments ask for that this form does not fill yet (checked live as the form changes).
  const missing = missingTrainerFields(
    { id: "", createdAt: "", name: name.trim(), email: email.trim(), signature, extras: extras.filter((f) => f.label.trim() && f.value) },
    asked,
  );
  const addAsked = (label: string) =>
    setExtras((prev) => {
      if (prev.length >= TRAINER_LIMITS.extras) return prev;
      const kind = /signature|\bsign(ed)?\b/i.test(label) ? "signature" : "text";
      const existing = prev.find((f) => f.label.trim().toLowerCase() === label.toLowerCase());
      return existing ? prev : [...prev, { id: newExtraId(), label, value: "", kind }];
    });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(
        await api<TrainersResponse>(trainer ? `/api/trainers/${trainer.id}` : "/api/trainers", {
          method: trainer ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, email, signature, extras }),
        }, trainer ? "Saving trainer" : "Adding trainer"),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the trainer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <label className="block">
        <span className="mb-2 block text-[14px] font-semibold text-ink">Trainer name</span>
        <input
          className={inputBase}
          placeholder="Trainer name"
          value={name}
          maxLength={TRAINER_LIMITS.name}
          onChange={(e) => setName(e.target.value)}
          data-autofocus
        />
      </label>
      <label className="block">
        <span className="mb-2 block text-[14px] font-semibold text-ink">
          Trainer email <span className="font-normal text-ink-3">(optional)</span>
        </span>
        <input
          type="email"
          className={inputBase}
          placeholder="Trainer email"
          value={email}
          maxLength={TRAINER_LIMITS.email}
          aria-invalid={emailBad || undefined}
          onChange={(e) => setEmail(e.target.value)}
        />
        {emailBad && <span className="mt-1 block text-[14px] text-negative">Enter a valid email, or leave it empty.</span>}
      </label>
      <div>
        <span className="mb-2 block text-[14px] font-semibold text-ink">Trainer signature</span>
        {signature ? (
          <button
            type="button"
            aria-label="Change trainer signature"
            onClick={() => setSigning("main")}
            className="flex h-16 w-full items-center justify-center rounded-[11px] border border-line-strong bg-white transition-colors hover:bg-raised"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL, not a remote image */}
            <img src={signature} alt="Trainer signature" className="h-12 w-36 object-contain" />
          </button>
        ) : (
          <button type="button" className={btnSecondary} onClick={() => setSigning("main")}>
            <PenIcon width={14} height={14} />
            Sign
          </button>
        )}
      </div>

      {missing.length > 0 && (
        <div className="rounded-[14px] bg-negative/[0.06] px-4 py-3">
          <p className="flex items-start gap-2 text-[14px] text-negative">
            <AlertIcon width={14} height={14} className="mt-0.5 shrink-0" />
            Your assessments also ask for these. Add them so they fill in automatically:
          </p>
          <ul className="mt-2 space-y-1">
            {missing.map((f) => (
              <li key={f.label} className="flex flex-wrap items-center gap-2 text-[14px]">
                <span className="font-medium">{f.label}</span>
                <span className="text-ink-3">asked by {f.units.join(", ")}</span>
                {/e-?mail/i.test(f.label) ? (
                  <span className="text-ink-3">· fill in the email above</span>
                ) : (
                  <button type="button" className={`${btnGhost} h-7 px-2`} onClick={() => addAsked(f.label)}>
                    <PlusIcon width={14} height={14} />
                    Add
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {extras.length > 0 && (
        <div className="space-y-2">
          <span className="block text-[14px] font-semibold text-ink">Other fields</span>
          {extras.map((f) => (
            <div key={f.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px] items-center gap-2">
              <input
                aria-label="Field name"
                placeholder={f.kind === "signature" ? "e.g. Assessor Signature" : "e.g. Trainer ID"}
                value={f.label}
                maxLength={TRAINER_LIMITS.label}
                onChange={(e) => updateExtra(f.id, { label: e.target.value })}
                className={rowInput}
              />
              {f.kind === "signature" ? (
                f.value ? (
                  <button
                    type="button"
                    aria-label={`Change ${f.label || "signature"}`}
                    onClick={() => setSigning(f.id)}
                    className="flex h-9 w-fit items-center rounded-[8px] px-2 transition-colors hover:bg-raised"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL, not a remote image */}
                    <img src={f.value} alt={f.label || "Signature"} className="h-7 w-[84px] object-contain" />
                  </button>
                ) : (
                  <button type="button" className={`${btnGhost} w-fit`} onClick={() => setSigning(f.id)}>
                    <PenIcon width={14} height={14} />
                    Sign
                  </button>
                )
              ) : (
                <input
                  aria-label={f.label || "Field value"}
                  placeholder="Value"
                  value={f.value}
                  maxLength={TRAINER_LIMITS.value}
                  onChange={(e) => updateExtra(f.id, { value: e.target.value })}
                  className={rowInput}
                />
              )}
              <button
                type="button"
                className={btnIcon}
                aria-label={`Remove ${f.label || "field"}`}
                onClick={() => setExtras((prev) => prev.filter((x) => x.id !== f.id))}
              >
                <XIcon width={14} height={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="-ml-3 flex flex-wrap gap-1">
        <button type="button" className={btnGhost} disabled={extras.length >= TRAINER_LIMITS.extras} onClick={() => addExtra("text")}>
          <PlusIcon />
          Add field
        </button>
        <button
          type="button"
          className={btnGhost}
          disabled={extras.length >= TRAINER_LIMITS.extras}
          onClick={() => addExtra("signature")}
        >
          <PlusIcon />
          Add signature field
        </button>
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-2 text-[14px] text-negative">
          <AlertIcon className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-3 pt-2">
        {!canSave && !busy && (
          <span className="text-[14px] text-ink-3">
            {!name.trim() ? "Add a name" : !signature ? "Add a signature" : emailBad ? "Fix the email" : ""}
          </span>
        )}
        <button type="submit" className={btnPrimary} disabled={!canSave}>
          {busy && <SpinnerIcon />}
          {trainer ? "Save trainer" : "Add trainer"}
        </button>
      </div>

      {signing && (
        <SignatureModal
          title={signing === "main" ? "Trainer signature" : signingExtra?.label || "Signature"}
          initial={(signing === "main" ? signature : signingExtra?.value) || undefined}
          onSave={(url) => (signing === "main" ? setSignature(url) : updateExtra(signing, { value: url }))}
          onClose={() => setSigning(null)}
        />
      )}
    </form>
  );
}
