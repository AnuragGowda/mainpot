import type { ReactNode } from "react";
import AceWait from "@/components/AceWait";
import PageHeader from "@/components/PageHeader";
import Button from "@/components/ui/Button";

/** The frame of You and the pages under it, which also covers the first load. */
export default function AccountScreen({ title, back, backLabel, action, wide = false, loadError, onRetry, children }: {
  /** Without one the place stays empty until the name arrives. */
  title?: string;
  back: string;
  backLabel: string;
  action?: ReactNode;
  /** Room for two columns on a wide window, as wide as the home page. */
  wide?: boolean;
  loadError: string | null;
  onRetry: () => void;
  /** Nothing until the data is there. */
  children: ReactNode;
}) {
  return (
    <main id="main-content" tabIndex={-1} className={`mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] wrap-anywhere focus:outline-none ${wide ? "lg:max-w-[1120px]" : "lg:max-w-[32rem]"}`}>
      <PageHeader title={title ?? "\u00a0"} back={back} backLabel={backLabel} action={action} />
      {/* As far below the header as on the home page. */}
      <div className="flex flex-1 flex-col lg:pt-[calc(7vh-0.5rem)]">
      {children ? children : loadError ? (
        <>
          <p role="alert" className="mt-3 text-gray-600">{loadError}</p>
          <Button className="mt-4 self-start" onClick={onRetry}>Retry</Button>
        </>
      ) : <AceWait label="Loading your page" className="mt-10" />}
      </div>
    </main>
  );
}
