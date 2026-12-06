import {
  Baby,
  BookOpen,
  CircleHelp,
  ClipboardCheck,
  Globe,
  GraduationCap,
  HandHeart,
  House,
  Landmark,
  ListOrdered,
  Megaphone,
  Phone,
  Settings,
  Smartphone,
  UserRound,
  Users,
  Video,
  type LucideIcon,
} from "lucide-react";
import type { FeatureKey } from "@/lib/features/catalog";

/**
 * Sidebar groups follow a church's week, not the database: the things done
 * every week first, then the church's people and presence online.
 */
export type NavGroup = "home" | "weekly" | "online";

export const NAV_GROUP_LABELS: Record<Exclude<NavGroup, "home">, string> = {
  weekly: "Your weekly tools",
  online: "Your church online",
};

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  shortLabel?: string;
  group?: NavGroup;
  /** Hide from the mobile bottom bar's first four slots (still under More). */
  sidebarOnly?: boolean;
  /**
   * Gate this row behind features: it shows when the member holds any one of
   * them. Attendance lists both of its grants, so a pastor with Follow-up only
   * still reaches the section (its layout forwards them to the right tab).
   * Items with no features (Home, Help, Settings) are always available.
   */
  features?: FeatureKey[];
  /**
   * Parts of this section that live at their own routes under their own
   * feature. The row is active on them too, and a member who holds only a
   * part's feature still sees the row — it takes them straight to that part.
   */
  sections?: { href: string; features: FeatureKey[] }[];
  /**
   * Hide this row when the member holds any of these: the row has been folded
   * into a bigger section. Giving becomes part of Finance this way, so a church
   * with Finance switched on sees one "Finance" row and Giving inside it.
   */
  hiddenWhenAny?: FeatureKey[];
};

/** Keeps nav in sync with route guards: hidden rows are also unreachable. */
export function filterNavByFeatures(
  items: NavItem[],
  allowed: FeatureKey[],
): NavItem[] {
  return items.flatMap((item) => {
    if (item.hiddenWhenAny?.some((feature) => allowed.includes(feature))) return [];
    const own =
      !item.features?.length ||
      item.features.some((feature) => allowed.includes(feature));
    if (own) return [item];

    const part = item.sections?.find((section) =>
      section.features.some((feature) => allowed.includes(feature)),
    );
    return part ? [{ ...item, href: part.href }] : [];
  });
}

function isUnder(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Whether a row is the current section — its own route, or any of its parts. */
export function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (item.href === "/dashboard") return pathname === "/dashboard";
  return (
    isUnder(pathname, item.href) ||
    (item.sections ?? []).some((section) => isUnder(pathname, section.href))
  );
}

/**
 * The `data-coach` anchor tours point at for a row: `nav-home`, `nav-people`,
 * `nav-help`… The sidebar and the phone bar both carry it, and the first
 * visible one wins.
 */
export function navCoachSlug(item: Pick<NavItem, "href">): string {
  if (item.href === "/dashboard") return "home";
  return item.href.replace(/^\/dashboard\//, "").split("/")[0];
}

/** The current row's label, for the topbar title. */
export function currentNavLabel(pathname: string): string | null {
  const all = [...navItems, ...footerUtilityNavItems];
  const hit = all.find((item) => isNavItemActive(pathname, item));
  return hit?.label ?? null;
}

export const navItems: NavItem[] = [
  {
    label: "Home",
    shortLabel: "Home",
    href: "/dashboard",
    icon: House,
    group: "home",
  },
  {
    // Who came: the Sunday count, services and follow-up.
    label: "Attendance",
    shortLabel: "Attend",
    href: "/dashboard/attendance",
    icon: ClipboardCheck,
    features: ["attendance", "attendance_follow_up"],
    group: "weekly",
  },
  {
    // Its own row: used at speed while families are arriving, so it should be
    // one click from anywhere, not a tab inside another section's tabs.
    label: "Kids Check-in",
    shortLabel: "Check-in",
    href: "/dashboard/checkin",
    icon: Baby,
    features: ["checkin"],
    group: "weekly",
  },
  {
    label: "Events",
    shortLabel: "Events",
    href: "/dashboard/announcements",
    icon: Megaphone,
    features: ["announcements"],
    group: "weekly",
  },
  {
    // The order of service for each Sunday, between who came and what is said.
    label: "Plans",
    shortLabel: "Plans",
    href: "/dashboard/plans",
    icon: ListOrdered,
    features: ["service_plans"],
    group: "weekly",
  },
  {
    label: "Sermons",
    shortLabel: "Sermons",
    href: "/dashboard/sermon-builder",
    icon: BookOpen,
    features: ["sermon_builder"],
    group: "weekly",
  },
  {
    // Small-group lessons get their own list. A lesson made from a sermon
    // shows here too, with a link back to the sermon's slides.
    label: "Lessons",
    shortLabel: "Lessons",
    href: "/dashboard/lesson-builder",
    icon: GraduationCap,
    features: ["sermon_builder"],
    group: "weekly",
  },
  {
    // A pastor wants to read what the phone did, not tune what it is:
    // assistant configuration lives in the FaithForm control center.
    label: "Phone Calls",
    shortLabel: "Calls",
    href: "/dashboard/call-log",
    icon: Phone,
    features: ["voice_assistant"],
    group: "weekly",
  },
  {
    label: "People",
    shortLabel: "People",
    href: "/dashboard/people",
    icon: UserRound,
    features: ["people"],
    group: "online",
  },
  {
    label: "Groups",
    shortLabel: "Groups",
    href: "/dashboard/groups",
    icon: Users,
    features: ["groups"],
    group: "online",
  },
  {
    // Transcripts and clips live under Recordings here (each recording's
    // More options, and the Clips view beside the recording filters).
    label: "Live",
    shortLabel: "Live",
    href: "/dashboard/live-streaming",
    icon: Video,
    features: ["live_stream"],
    group: "online",
  },
  {
    label: "Giving",
    shortLabel: "Giving",
    href: "/dashboard/giving",
    icon: HandHeart,
    features: ["giving"],
    hiddenWhenAny: ["finance"],
    group: "online",
  },
  {
    // Replaces the Giving row when Finance is on; Giving lives inside it.
    label: "Finance",
    shortLabel: "Finance",
    href: "/dashboard/finance",
    icon: Landmark,
    features: ["finance"],
    // Only for lighting the row on Giving's pages; Finance holders already
    // see the row through `features`.
    sections: [{ href: "/dashboard/giving", features: ["finance"] }],
    group: "online",
  },
  {
    label: "Website",
    shortLabel: "Website",
    href: "/dashboard/website",
    icon: Globe,
    features: ["website"],
    group: "online",
  },
  {
    label: "Church App",
    shortLabel: "App",
    href: "/dashboard/app",
    icon: Smartphone,
    features: ["member_app"],
    group: "online",
  },
];

/** Always reachable, on every screen size (WCAG 3.2.6 consistent help). */
export const footerUtilityNavItems: NavItem[] = [
  {
    label: "Help",
    shortLabel: "Help",
    href: "/dashboard/support",
    icon: CircleHelp,
    sidebarOnly: true,
  },
  {
    label: "Settings",
    shortLabel: "Settings",
    href: "/dashboard/settings",
    icon: Settings,
    sidebarOnly: true,
  },
];
