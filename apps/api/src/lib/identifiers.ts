import { randomBytes } from "node:crypto";

export function slugify(value: string): string {
  const slug = value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

  return slug.length > 0 ? slug : "workspace";
}

/**
 * Slugs are user-visible but not relied on for authorization. A random suffix
 * keeps creation collision-free without a retry loop.
 */
export function uniqueSlug(value: string): string {
  return `${slugify(value)}-${randomBytes(3).toString("hex")}`;
}
