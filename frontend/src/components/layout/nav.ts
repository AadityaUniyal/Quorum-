import {
  BarChart3,
  FileStack,
  Gauge,
  Globe,
  Inbox,
  LayoutGrid,
  Search,
  Settings,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** one line shown under the page title in the header */
  blurb: string;
  adminOnly?: boolean;
}

export const PRIMARY_NAV: NavItem[] = [
  { label: 'Overview', href: '/dashboard', icon: LayoutGrid, blurb: 'What came in, what was proven, what needs you' },
  { label: 'Review', href: '/review', icon: Inbox, blurb: 'Fields Quorum could not stand behind on its own' },
  { label: 'Documents', href: '/documents', icon: FileStack, blurb: 'Everything uploaded, with its verification status' },
  { label: 'Search', href: '/search', icon: Search, blurb: 'Find documents by what they say' },
  { label: 'Analytics', href: '/analytics', icon: BarChart3, blurb: 'Spend, volume and review load over time' },
  { label: 'Accuracy', href: '/benchmarks', icon: Gauge, blurb: 'Measured extraction accuracy on held-out data' },
  { label: 'Web sources', href: '/crawl', icon: Globe, blurb: 'Index public web pages so Search can find them' },
];

export const SECONDARY_NAV: NavItem[] = [
  { label: 'Admin', href: '/admin', icon: ShieldCheck, blurb: 'Users, roles and the audit trail', adminOnly: true },
  { label: 'Settings', href: '/settings', icon: Settings, blurb: 'Profile, security and workspace preferences' },
];

export function navFor(pathname: string): NavItem | undefined {
  return [...PRIMARY_NAV, ...SECONDARY_NAV].find((n) => pathname === n.href || pathname.startsWith(n.href + '/'));
}
