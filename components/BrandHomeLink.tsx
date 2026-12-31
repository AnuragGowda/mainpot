import Link from "next/link";
import Logo from "@/components/Logo";

export default function BrandHomeLink({ prefetch, animate }: { prefetch?: boolean; animate?: boolean }) {
  return (
    <Link href="/" prefetch={prefetch} aria-label="Mainpot home" className="inline-flex min-h-[44px] shrink-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ante-accent)">
      <Logo animate={animate} className="text-[1.6875rem]" />
    </Link>
  );
}
