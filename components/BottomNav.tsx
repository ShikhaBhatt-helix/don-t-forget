"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  {
    href: "/",
    label: "Tasks",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12.5l2.7 2.7L16 9.8" />
      </svg>
    ),
  },
  {
    href: "/create",
    label: "Create",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v8M8 12h8" />
      </svg>
    ),
  },
  {
    href: "/profile",
    label: "Profile",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="8.5" r="3.5" />
        <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
      </svg>
    ),
  },
];

/** Bottom navigation, shown only on the three main screens. */
export default function BottomNav() {
  const path = usePathname();
  if (!ITEMS.some((i) => i.href === path)) return null;
  return (
    <nav className="nav" aria-label="Main">
      <div className="inner">
        {ITEMS.map((i) => (
          <Link key={i.href} href={i.href} className={path === i.href ? "active" : ""} aria-current={path === i.href ? "page" : undefined}>
            {i.icon}
            {i.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
