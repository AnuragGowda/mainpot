import Image from "next/image";
import Link from "next/link";

export default function BrandHomeLink({ prefetch }: { prefetch?: boolean }) {
  return (
    <Link href="/" prefetch={prefetch} aria-label="Mainpot home" className="inline-flex min-h-[44px] shrink-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ante-accent)">
      <Image src="/illustrations/mainpot-wordmark.svg" alt="" width={114} height={33} unoptimized />
    </Link>
  );
}
