import Link from "next/link";
import BrandHomeLink from "@/components/BrandHomeLink";

/** The logo and You over a game on a wide window. */
export default function DesktopTop({ userId }: { userId: string | null | undefined }) {
  return (
    <div className="mx-auto flex w-full max-w-[1120px] shrink-0 items-center justify-between px-5 py-2">
      <BrandHomeLink />
      <Link href={userId ? "/dashboard" : "/signin"} className="inline-flex min-h-11 items-center rounded-lg px-3 -mr-3 font-semibold text-gray-600">
        {userId ? "You" : "Sign in"}
      </Link>
    </div>
  );
}
