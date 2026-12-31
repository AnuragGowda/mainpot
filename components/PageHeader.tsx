import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { MouseEventHandler, ReactNode } from "react";

/** A page's way back, its title and one quiet action. */
export default function PageHeader({ title, detail, back, backLabel, onBack, action }: {
  title?: string;
  /** A line under the title, such as a past game's date. The title then only names the screen below, which has its own heading. */
  detail?: string;
  back: string;
  backLabel: string;
  onBack?: MouseEventHandler<HTMLAnchorElement>;
  action?: ReactNode;
}) {
  return (
    <header className="flex min-h-[60px] flex-wrap items-center gap-x-2 pt-2 lg:pt-0">
      <Link href={back} aria-label={backLabel} onClick={onBack} className="-ml-3 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-gray-600">
        <ChevronLeft aria-hidden className="size-6" />
      </Link>
      {detail ? (
        <div className="min-w-0 flex-[1_1_8rem]">
          <p className="font-semibold"><bdi>{title}</bdi></p>
          <p className="text-sm text-gray-600">{detail}</p>
        </div>
      ) : title ? <h1 className="app-display-title min-w-0 flex-[1_1_8rem] text-[1.75rem]"><bdi>{title}</bdi></h1> : null}
      {action}
    </header>
  );
}
