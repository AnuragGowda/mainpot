import BrandHomeLink from "@/components/BrandHomeLink";

/** The pages outside a game offer one way out: the logo, home. */
export default function SiteNav() {
  return (
    <header className="app-site-nav relative top-0! z-30 border-b">
      <div className="mx-auto flex min-h-[64px] w-full max-w-6xl items-center px-[16px] sm:px-[24px]">
        <BrandHomeLink />
      </div>
    </header>
  );
}
