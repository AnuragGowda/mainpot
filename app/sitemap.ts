import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/poker-settlement-calculator", "/poker-night-planner", "/self-host"]
    .map((path) => ({ url: `${SITE_URL}${path}` }));
}
