import { WebIntentMark } from "@/components/chronicle/logo"

/**
 * The product's identity, in one place. Sidebar, landing header and footer,
 * sign-in and error pages read the name, mark and tagline from here.
 *
 * `credits` acknowledges the MIT-licensed dashboard template this app is built
 * on (see LICENSE). It appears in the landing footer.
 */
export const BRAND = {
  name: "WebIntentOS",
  tagline: "Intent-based web navigation for business operations",
  mark: WebIntentMark,
  credits: {
    show: true,
    by: "ShadcnStore",
    href: "https://shadcnstore.com",
  },
}
