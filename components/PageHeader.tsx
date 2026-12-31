import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";

/** A signed-in page's way back, title and one quiet action. */
export default function PageHeader({ title, back, backLabel, action }: {
  title: string;
  back: string;
  backLabel: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex min-h-[60px] flex-wrap items-center gap-x-2 pt-2 lg:pt-0">
      <Link href={back} aria-label={backLabel} className="-ml-3 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-gray-600">
        <ChevronLeft aria-hidden className="size-6" />
      </Link>
      <h1 className="app-display-title min-w-0 flex-[1_1_8rem] text-[1.6875rem]"><bdi>{title}</bdi></h1>
      {action}
    </header>
  );
}
