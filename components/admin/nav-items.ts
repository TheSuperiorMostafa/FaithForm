import {
  BarChart3,
  Building2,
  Compass,
  Globe,
  HelpCircle,
  LayoutDashboard,
  Palette,
  Users,
} from "lucide-react";

export const adminNavItems = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/churches", label: "Churches", icon: Building2 },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/domains", label: "Domains", icon: Globe },
  { href: "/admin/themes", label: "Themes", icon: Palette },
  { href: "/admin/support", label: "Support", icon: HelpCircle },
  { href: "/admin/onboarding-coach", label: "Onboarding coach", icon: Compass },
  { href: "/admin/analytics", label: "Analytics", icon: BarChart3 },
];
