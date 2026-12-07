import type { Metadata, Viewport } from "next";
// Watch page styles live with the routes that render the watch page, not the
// components, so route tests that bundle the site page never meet a CSS import.
import "@/components/watch/watch.css";
import "@/app/give/[slug]/give-branding.css";
import { getChurchBySlug } from "@/lib/queries/giving";

type LayoutProps = {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: LayoutProps): Promise<Metadata> {
  const { slug } = await params;
  const church = await getChurchBySlug(slug);
  return {
    title: church ? `Live — ${church.churchName}` : "Live | FaithForm",
    description: church
      ? `Watch ${church.churchName} live on FaithForm`
      : "Watch live on FaithForm",
  };
}

/**
 * Edge to edge, so the tab bar can sit above the home indicator, and the
 * on-screen keyboard resizes the page instead of covering the panel.
 */
export const viewport: Viewport = {
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function LiveLayout({ children }: LayoutProps) {
  return children;
}
