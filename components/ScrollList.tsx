"use client";

import { useEffect, useRef, useState, type HTMLAttributes, type Ref } from "react";

/**
 * A box that scrolls by itself and fades at the foot while there is more below. Give it a max height,
 * or `min-h-0 flex-1` to take the room left in a column.
 * `--under` is the height of anything stuck to its foot, which the fade stops above. Short windows and large text show all of it.
 */
export default function ScrollList({ as: Tag = "div", ref, className = "", children, ...props }: HTMLAttributes<HTMLElement> & {
  as?: "div" | "ul" | "ol";
  ref?: Ref<HTMLElement>;
}) {
  const box = useRef<HTMLElement | null>(null);
  const foot = useRef<HTMLElement | null>(null);
  const [more, setMore] = useState(false);
  const Foot = Tag === "div" ? "div" : "li";

  useEffect(() => {
    // The end of the content, out of sight while there is more.
    const observer = new IntersectionObserver((entries) => setMore(!entries.at(-1)!.isIntersecting), { root: box.current });
    observer.observe(foot.current!);
    // A keyboard that shrinks the screen must not leave the field being typed in behind.
    const reveal = () => {
      const field = document.activeElement;
      if (field instanceof HTMLInputElement && box.current!.contains(field)) field.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("resize", reveal);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", reveal);
    };
  }, []);

  return (
    <Tag {...props} data-scroll-list="" ref={(element: HTMLElement | null) => {
      box.current = element;
      if (typeof ref === "function") ref(element);
      else if (ref) ref.current = element;
    }}
      className={`scroll-pb-16 overscroll-contain [@media(min-height:30em)]:overflow-y-auto ${more ? "[mask-image:linear-gradient(to_bottom,black_calc(100%-var(--under,0px)-4rem),transparent_calc(100%-var(--under,0px)),black_0)]" : ""} ${className}`}>
      {children}
      <Foot ref={(element: HTMLElement | null) => { foot.current = element; }} aria-hidden="true" className="-mt-px h-px" />
    </Tag>
  );
}
