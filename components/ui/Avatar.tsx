"use client";

import { useState } from "react";
import type { Profile } from "@/lib/types";

export interface AvatarProps {
  profile?: Pick<Profile, "display_name" | "username" | "avatar_url"> | null;
  email?: string | null;
  size?: "sm" | "md" | "lg";
}

const sizes = {
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-16 w-16 text-xl",
};

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function initials(profile: AvatarProps["profile"], email?: string | null) {
  const source = profile?.display_name?.trim() || profile?.username?.trim() || email?.trim() || "A";
  const [first, second] = source.split(/\s+/);
  const start = [...graphemes.segment(first)];
  return (second
    ? start[0].segment + [...graphemes.segment(second)][0].segment
    : start.slice(0, 2).map(({ segment }) => segment).join("")).toUpperCase();
}

export default function Avatar({ profile, email, size = "md" }: AvatarProps) {
  const classes = `${sizes[size]} shrink-0 rounded-full`;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = profile?.avatar_url;

  if (url && url !== failedUrl) {
    return (
      // A user-controlled remote avatar does not need Next image optimization.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        key={url}
        src={url}
        onError={() => setFailedUrl(url)}
        alt=""
        className={`${classes} object-cover ring-1 ring-black/5`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${classes} inline-flex items-center justify-center bg-gray-100 font-semibold text-gray-700 ring-1 ring-inset ring-gray-200`}
    >
      {initials(profile, email)}
    </span>
  );
}
