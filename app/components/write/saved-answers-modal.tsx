"use client";

import { Modal } from "../unit-modal";
import { btnPrimarySmall, btnSecondary } from "../ui";
import type { ReadyUnit } from "./units-panel";
import type { Library } from "./workspace";

/** Lists the units the AI has already written answers for; the user picks which to load. */
export function SavedAnswersModal({
  units,
  library,
  onUse,
  onClose,
}: {
  units: ReadyUnit[];
  library: Library;
  onUse: (unitIds: string[]) => void;
  onClose: () => void;
}) {
  const use = (ids: string[]) => {
    onUse(ids);
    onClose();
  };

  return (
    <Modal eyebrow="Answers" title="Saved answers" onClose={onClose}>
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-[14px] text-ink-3">
          Answers the AI wrote earlier. Using them fills those units’ answer boxes; you can still edit or rewrite any.
        </p>
        <button type="button" className={btnPrimarySmall} onClick={() => use(units.map((u) => u.id))}>
          Use all
        </button>
      </div>

      <ul className="mt-5 divide-y divide-line overflow-hidden rounded-[18px] border border-line bg-white/60">
        {units.map((u) => {
          const saved = library[u.id];
          const count = u.assessment.questions.filter((q) => saved?.answers[q.id]?.trim()).length;
          return (
            <li key={u.id} className="flex items-center gap-4 px-5 py-4">
              <div className="min-w-0 flex-1">
                <div className="text-[12px] text-ink-3">{u.code}</div>
                <div className="truncate text-[17px]">{u.title}</div>
                <div className="mt-0.5 text-[14px] text-ink-3">
                  {count} of {u.assessment.questions.length} answered
                  {saved?.savedAt &&
                    ` · saved ${new Date(saved.savedAt).toLocaleString("en-AU", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}`}
                </div>
              </div>
              <button type="button" className={btnSecondary} onClick={() => use([u.id])}>
                Use
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
