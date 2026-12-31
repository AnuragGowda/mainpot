"use client";

import { useEffect, useRef, type ReactNode } from "react";
import ScrollList from "@/components/ScrollList";
import Input from "@/components/ui/Input";

export interface PickRow {
  key: string;
  name: ReactNode;
  sub?: string | null;
  /** Said for the whole row, which is the button. */
  label: string;
  action?: string;
  inert: boolean;
}

/** A short list of people, one tap each, with an optional search field. In a sheet only the list scrolls. */
export default function PickList<Row extends PickRow>({ search, rows, onPick, children }: {
  search?: {
    label: string;
    placeholder: string;
    value: string;
    maxLength?: number;
    onChange: (value: string) => void;
    onEnter?: () => void;
    beside?: ReactNode;
  };
  rows: Row[];
  onPick: (row: Row) => void;
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const filled = rows.length > 0;
  // Braces: a browser may answer scrollIntoView with a promise, which is no cleanup.
  useEffect(() => { box.current?.scrollIntoView({ block: "nearest" }); }, [filled]);

  return (
    <div ref={box} data-pick-list className="mt-3 flex min-h-0 flex-col">
      {search ? (
        <div data-keyboard-top className="flex flex-wrap items-center gap-2 pb-1">
          <div className="min-w-0 flex-[1_1_8rem]">
            <Input type="search" aria-label={search.label} placeholder={search.placeholder} value={search.value} maxLength={search.maxLength}
              autoComplete="off" enterKeyHint="done" onChange={(event) => search.onChange(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) search.onEnter?.(); }} />
          </div>
          {search.beside}
        </div>
      ) : null}
      {/* Gives up height to fit the sheet, down to two rows. */}
      <ScrollList as="ul" className={`[@media(min-height:30em)]:max-h-[17.75rem] ${rows.length > 1 ? "min-h-[6.125rem]" : "shrink-0"}`}>
        {rows.map((row) => (
          <li key={row.key} className="border-gray-100 not-first:border-t">
            <button type="button" aria-label={row.label} aria-disabled={row.inert} onClick={() => onPick(row)}
              className="flex min-h-12 w-full items-center justify-between gap-3 py-1 text-left wrap-anywhere focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ante-accent)">
              <span className="min-w-0 font-medium">
                <bdi>{row.name}</bdi>
                {row.sub ? <span className="block text-xs font-normal text-gray-600"><bdi>{row.sub}</bdi></span> : null}
              </span>
              <span className="shrink-0 text-sm font-semibold text-gray-600">{row.action}</span>
            </button>
          </li>
        ))}
      </ScrollList>
      {children}
    </div>
  );
}
