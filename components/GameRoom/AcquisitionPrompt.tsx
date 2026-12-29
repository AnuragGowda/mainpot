"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { setGameAcquisitionSource } from "@/lib/data";
import { getTabHint, setTabHint } from "@/lib/session";
import type { AcquisitionSource, Game } from "@/lib/types";

const POST_CREATE_SOURCE_KEY = "ante_post_create_source_game";

const options: Array<{ label: string; value: AcquisitionSource }> = [
  { label: "Personal invite", value: "personal_invite" },
  { label: "Poker group", value: "poker_group" },
  { label: "Search", value: "search" },
  { label: "Other", value: "other" },
];

export interface AcquisitionPromptCardProps {
  saving: AcquisitionSource | null;
  onSelect: (source: AcquisitionSource) => void;
  onDismiss: () => void;
}

export function AcquisitionPromptCard({ saving, onSelect, onDismiss }: AcquisitionPromptCardProps) {
  return (
    <section
      aria-labelledby="acquisition-heading"
      className="mt-4 rounded-xl border border-dashed border-(--ante-border) bg-(--ante-surface) p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2
            id="acquisition-heading"
            className="text-sm font-semibold text-gray-950"
          >
            How did you hear about Mainpot?
          </h2>
          <p className="mt-0.5 text-xs text-gray-500">
            Optional · one tap
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss acquisition question"
          className="-mr-2 -mt-2 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950"
        >
          <X aria-hidden size={18} />
        </button>
      </div>
      <div
        id="acquisition-options"
        className="mt-3 flex flex-wrap gap-2"
      >
        {options.map((option) => (
          <Button
            key={option.value}
            size="sm"
            variant="secondary"
            loading={saving === option.value}
            disabled={saving !== null}
            onClick={() => onSelect(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </section>
  );
}

export default function AcquisitionPrompt({ game }: { game: Game }) {
  const { toast } = useToast();
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState<AcquisitionSource | null>(null);

  useEffect(() => {
    const nextVisible =
      game.acquisition_source == null &&
      getTabHint(POST_CREATE_SOURCE_KEY) === game.code;
    setVisible(nextVisible);
  }, [game.acquisition_source, game.code]);

  function dismiss() {
    setTabHint(POST_CREATE_SOURCE_KEY, null);
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <AcquisitionPromptCard
      saving={saving}
      onDismiss={dismiss}
      onSelect={async (value) => {
        setSaving(value);
        try {
          await setGameAcquisitionSource(game.id, value);
          dismiss();
          toast("Thanks — game on.", "success");
        } catch (error) {
          toast(
            error instanceof Error
              ? error.message
              : "Could not save that answer.",
            "error",
          );
        } finally {
          setSaving(null);
        }
      }}
    />
  );
}
