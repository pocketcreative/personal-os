'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

const TABS = [
  { href: '/tasks', label: 'Tasks' },
  { href: '/agents', label: 'Agents' },
  { href: '/skills', label: 'Skills' },
  { href: '/boards', label: 'Boards' },
  { href: '/reflections', label: 'Reflections' },
  { href: '/scorecard', label: 'Scorecard' },
  { href: '/media', label: 'Media' },
  { href: '/analytics', label: 'Analytics' },
  { href: '/ta-offer', label: 'TA & Offer' },
  { href: '/positioning', label: 'Positioning' },
  { href: '/systems', label: 'Systems' },
  { href: '/links', label: 'Links' },
  { href: '/data', label: 'Data' },
];

export default function TopRail() {
  const pathname = usePathname();
  const router = useRouter();
  const [time, setTime] = useState('');
  const [dateStr, setDateStr] = useState('');
  useEffect(() => {
    const tick = () => {
      setDateStr(new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Singapore', weekday: 'short', month: 'short', day: 'numeric',
      }).format(new Date()));
      setTime(new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Singapore', hour: 'numeric', minute: '2-digit', hour12: true,
      }).format(new Date()));
    };
    tick();
    const id = setInterval(tick, 10_000);
    return () => clearInterval(id);
  }, []);
  // Public share pages show only the shared item, with no way into the app.
  if (pathname.startsWith('/share/')) return null;
  return (
    <nav
      id="app-top-rail"
      className="flex items-center justify-between px-6 py-3"
      style={{ background: 'var(--ink-1)', borderBottom: '1px solid var(--ink-2)' }}
    >
      <span style={{ font: "800 15px 'Archivo', sans-serif", color: 'var(--ink-4)', letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}>
        Acquire Clients OS
      </span>
      <div className="hidden md:flex gap-7">
        {TABS.map((t) => {
          // startsWith covers this tab's own sub-routes (e.g. /skills/library,
          // /skills/[slug]) -- exact-match alone only worked while every tab
          // was a single flat page.
          const active = pathname === t.href || pathname.startsWith(`${t.href}/`);
          return (
            <Link
              key={t.href}
              href={t.href}
              style={{
                fontFamily: "'Inter Tight', sans-serif",
                fontSize: 13,
                fontWeight: active ? 700 : 600,
                color: active ? 'var(--ink-4)' : 'var(--ink-3)',
                borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
                paddingBottom: 2,
                whiteSpace: 'nowrap',
              }}
            >
              {t.label}
            </Link>
          );
        })}
      </div>

      {/* Below md, the 4 tab labels plus the logo and clock don't fit on one
          row (the logo text was getting visually cut/overlapped by the first
          tab). A native <select> is the most reliable cross-browser way to
          get dropdown navigation without a custom menu component. */}
      <select
        className="md:hidden"
        value={TABS.find((t) => pathname === t.href || pathname.startsWith(`${t.href}/`))?.href ?? pathname}
        onChange={(e) => router.push(e.target.value)}
        style={{
          fontFamily: "'Inter Tight', sans-serif", fontSize: 13, fontWeight: 700,
          color: 'var(--ink-4)', background: 'var(--ink-1)', border: '1px solid var(--ink-2)',
          borderRadius: 6, padding: '4px 8px',
        }}
      >
        {TABS.map((t) => (
          <option key={t.href} value={t.href}>{t.label}</option>
        ))}
      </select>
      <span style={{ font: "500 12px 'Inter Tight', sans-serif", color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>
        <span className="hidden sm:inline">{dateStr} · </span>{time}
      </span>
    </nav>
  );
}
