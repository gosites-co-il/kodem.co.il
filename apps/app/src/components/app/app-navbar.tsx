'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  KodemMark,
  KodemWordmark,
} from '@kodem/design-system/components/ui/kodem-logo';
import { usePathname } from 'next/navigation';
import {
  ChevronLeft,
  ChevronRight,
  Building2,
  LogOut,
  Menu,
  Moon,
  Plug,
  Shield,
  Sun,
  UserRound,
} from 'lucide-react';
import { SystemRole } from '@kodem/contracts';
import { cn } from '@kodem/design-system/lib/utils';
import { Button } from '@kodem/design-system/components/ui/button';
import { Badge } from '@kodem/design-system/components/ui/badge';
import {
  AccountMenu,
  AccountMenuPanel,
  type AccountMenuAction,
  type AccountMenuLinkProps,
} from '@kodem/design-system/components/ui/account-menu';
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  navigationMenuTriggerStyle,
} from '@kodem/design-system/components/ui/navigation-menu';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@kodem/design-system/components/ui/sheet';
import { useIsMobile } from '@kodem/design-system/hooks/use-mobile';
import { useAuth } from '../../providers/auth-provider';
import { useTheme } from '../../providers/theme-provider';
import { ROUTES } from '../../lib/constants';
import {
  APP_NAV_SECTIONS,
  PRIMARY_NAV_LINK,
  type NavLinkItem,
  type NavSection,
} from './nav-config';

function NextAccountLink({ href, className, onClick, children }: AccountMenuLinkProps) {
  return (
    <Link href={href} className={className} onClick={onClick}>
      {children}
    </Link>
  );
}

function buildAccountItems(
  onLogout: () => void,
  isSuperAdmin: boolean,
): AccountMenuAction[] {
  return [
    ...(isSuperAdmin
      ? [
          {
            id: 'admin',
            label: 'ניהול',
            href: ROUTES.adminWorkspaces,
            icon: Shield,
          } satisfies AccountMenuAction,
        ]
      : []),
    {
      id: 'workspace-select',
      label: 'החלפת סביבה',
      href: ROUTES.workspaceSelect,
      icon: UserRound,
    },
    {
      id: 'workspace-settings',
      label: 'הגדרות סביבה',
      href: ROUTES.workspaceSettings,
      icon: Building2,
    },
    {
      id: 'workspace-connections',
      label: 'חיבורים',
      href: ROUTES.workspaceIntegrations,
      icon: Plug,
    },
    {
      id: 'logout',
      label: 'יציאה',
      icon: LogOut,
      destructive: true,
      separatorBefore: true,
      onSelect: onLogout,
    },
  ];
}

function MegaLinkCard({ item }: { item: NavLinkItem }) {
  const Icon = item.icon;

  return (
    <NavigationMenuLink asChild>
      <Link
        href={item.href}
        className="group flex gap-3 rounded-lg border bg-card p-3 text-start no-underline outline-none transition-colors hover:bg-accent focus:bg-accent"
      >
        <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted">
          <Icon className="size-5 text-muted-foreground transition-colors group-hover:text-foreground" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium leading-none">{item.title}</p>
            {item.badge ? (
              <Badge variant="secondary" className="text-[10px] font-normal">
                {item.badge}
              </Badge>
            ) : null}
          </div>
          <p className="line-clamp-2 text-xs text-muted-foreground">
            {item.description}
          </p>
        </div>
      </Link>
    </NavigationMenuLink>
  );
}

function FeatureGridLink({ item }: { item: NavLinkItem }) {
  const Icon = item.icon;

  return (
    <NavigationMenuLink asChild>
      <Link
        href={item.href}
        className="flex items-start gap-2 rounded-md p-2 text-sm no-underline outline-none transition-colors hover:bg-muted focus:bg-muted"
      >
        <Icon className="mt-0.5 size-5 shrink-0" />
        <span className="min-w-0">
          <span className="flex items-center gap-2 font-medium">
            {item.title}
            {item.badge ? (
              <Badge variant="secondary" className="text-[10px] font-normal">
                {item.badge}
              </Badge>
            ) : null}
          </span>
          <span className="block text-muted-foreground">{item.description}</span>
        </span>
      </Link>
    </NavigationMenuLink>
  );
}

function ModulesFeaturePanel({ section }: { section: NavSection }) {
  return (
    <NavigationMenuContent>
      <div className="grid w-[min(100vw-2rem,44rem)] grid-cols-1 gap-3 p-4 text-start sm:grid-cols-3">
        {section.items.map((item) => (
          <FeatureGridLink key={item.title} item={item} />
        ))}
      </div>
    </NavigationMenuContent>
  );
}

function DesktopMegaPanel({ section }: { section: NavSection }) {
  return (
    <NavigationMenuContent>
      <div className="w-[min(100vw-2rem,36rem)] p-4 text-start">
        <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {section.label}
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {section.items.map((item) => (
            <MegaLinkCard key={item.title} item={item} />
          ))}
        </div>
      </div>
    </NavigationMenuContent>
  );
}

function MobileNav({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [activeSection, setActiveSection] = useState<NavSection | null>(null);
  const { user, workspace, role, logout } = useAuth();
  const isSuperAdmin = user?.platformRole === SystemRole.SuperAdmin;

  function closeMenu() {
    onOpenChange(false);
    setActiveSection(null);
  }

  const accountItems = buildAccountItems(() => {
    closeMenu();
    logout();
  }, isSuperAdmin).map((item) =>
    item.href
      ? {
          ...item,
          onSelect: () => {
            closeMenu();
            item.onSelect?.();
          },
        }
      : item,
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col p-0 sm:max-w-sm">
        <SheetHeader className="border-b px-4 py-4 text-start">
          <SheetTitle className="text-base font-semibold">Kodem</SheetTitle>
          <p className="text-sm text-muted-foreground">{workspace?.name}</p>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-2 py-3">
          {activeSection ? (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setActiveSection(null)}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-accent"
              >
                <ChevronRight className="size-4" aria-hidden />
                חזרה
              </button>
              <p className="px-3 pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {activeSection.label}
              </p>
              {activeSection.items.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.title}
                    href={item.href}
                    onClick={closeMenu}
                    className="flex items-center gap-3 rounded-md px-3 py-3 text-start hover:bg-accent"
                  >
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
                      <Icon className="size-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{item.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.description}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1">
              <Link
                href={PRIMARY_NAV_LINK.href}
                onClick={closeMenu}
                className="flex items-center gap-3 rounded-md px-3 py-3 text-start hover:bg-accent"
              >
                <PRIMARY_NAV_LINK.icon className="size-4 shrink-0" />
                <span className="text-sm font-medium">{PRIMARY_NAV_LINK.label}</span>
              </Link>
              {isSuperAdmin ? (
                <Link
                  href={ROUTES.adminWorkspaces}
                  onClick={closeMenu}
                  className="flex items-center gap-3 rounded-md px-3 py-3 text-start hover:bg-accent"
                >
                  <Shield className="size-4 shrink-0" />
                  <span className="text-sm font-medium">ניהול</span>
                </Link>
              ) : null}
              {APP_NAV_SECTIONS.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => setActiveSection(section)}
                  className="flex w-full items-center gap-3 rounded-md px-3 py-3 text-start hover:bg-accent"
                >
                  <span className="flex-1 text-sm font-medium">{section.label}</span>
                  <ChevronLeft className="size-4 shrink-0 text-muted-foreground" />
                </button>
              ))}
            </div>
          )}
        </div>

        {user ? (
          <div className="mt-auto border-t p-4">
            <AccountMenuPanel
              user={{ name: user.name, email: user.email }}
              subtitle={
                workspace
                  ? `${workspace.name}${role ? ` · ${role}` : ''}`
                  : null
              }
              items={accountItems}
              linkComponent={NextAccountLink}
            />
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export function AppNavbar() {
  const pathname = usePathname();
  const isMobile = useIsMobile();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, workspace, role, logout } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const isSuperAdmin = user?.platformRole === SystemRole.SuperAdmin;

  const isDashboardActive = pathname === ROUTES.dashboard;
  const accountItems = buildAccountItems(logout, isSuperAdmin);
  const accountSubtitle = workspace
    ? `${workspace.name}${role ? ` · ${role}` : ''}`
    : null;

  return (
    <header
      dir="rtl"
      className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80"
    >
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-6">
          {isMobile ? (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="size-9 shrink-0"
                onClick={() => setMobileOpen(true)}
              >
                <Menu className="size-5" />
                <span className="sr-only">תפריט</span>
              </Button>
              <MobileNav open={mobileOpen} onOpenChange={setMobileOpen} />
            </>
          ) : null}

          <Link
            href={ROUTES.dashboard}
            className="flex shrink-0 items-center gap-2 text-[#3D1673] dark:text-white"
            aria-label="KODEM"
          >
            <KodemMark className="size-8" />
            <KodemWordmark className="hidden h-4 sm:block" title="" />
          </Link>

          {!isMobile ? (
            <NavigationMenu
              dir="rtl"
              viewport={false}
              className="hidden max-w-none md:flex"
            >
              <NavigationMenuList className="justify-start gap-1">
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <Link
                      href={PRIMARY_NAV_LINK.href}
                      className={cn(
                        navigationMenuTriggerStyle(),
                        isDashboardActive && 'bg-accent text-accent-foreground',
                      )}
                    >
                      {PRIMARY_NAV_LINK.label}
                    </Link>
                  </NavigationMenuLink>
                </NavigationMenuItem>

                {isSuperAdmin ? (
                  <NavigationMenuItem>
                    <NavigationMenuLink asChild>
                      <Link
                        href={ROUTES.adminWorkspaces}
                        className={cn(
                          navigationMenuTriggerStyle(),
                          pathname.startsWith(ROUTES.admin) &&
                            'bg-accent text-accent-foreground',
                        )}
                      >
                        ניהול
                      </Link>
                    </NavigationMenuLink>
                  </NavigationMenuItem>
                ) : null}

                {APP_NAV_SECTIONS.map((section) => (
                  <NavigationMenuItem key={section.id} className="relative">
                    <NavigationMenuTrigger>{section.label}</NavigationMenuTrigger>
                    {section.id === 'modules' ? (
                      <ModulesFeaturePanel section={section} />
                    ) : (
                      <DesktopMegaPanel section={section} />
                    )}
                  </NavigationMenuItem>
                ))}
              </NavigationMenuList>
            </NavigationMenu>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!isMobile ? (
            <Badge variant="outline" className="hidden font-normal lg:inline-flex">
              {workspace?.name}
            </Badge>
          ) : null}

          <Button
            variant="ghost"
            size="icon"
            className="size-9"
            onClick={() =>
              setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
            }
            aria-label="החלפת ערכת נושא"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="size-4" />
            ) : (
              <Moon className="size-4" />
            )}
          </Button>

          {!isMobile && user ? (
            <AccountMenu
              user={{ name: user.name, email: user.email }}
              subtitle={accountSubtitle}
              items={accountItems}
              linkComponent={NextAccountLink}
            />
          ) : null}
        </div>
      </div>
    </header>
  );
}
