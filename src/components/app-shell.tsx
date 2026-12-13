"use client";

import {
  Activity,
  ArrowLeftRight,
  BookOpen,
  ChevronsUpDown,
  Eye,
  EyeOff,
  HandCoins,
  House,
  LogOut,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Settings,
  ShoppingBasket,
  Tags,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Mark } from "@/components/mark";
import { NotificationsBell } from "@/components/notifications-bell";
import { useNotifications } from "@/components/notifications-provider";
import { SignOutDialog } from "@/components/sign-out-dialog";
import { ThemeToggle } from "@/components/theme-toggle";
import { usePrivacy, usePrivacyShortcut } from "@/components/use-privacy";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "cn";
import { useLanguage } from "@/components/use-language";

export const views = [
  { id: "overview", href: "/", label: "Dashboard", short: "Home", icon: House, mobile: true, group: "Money" },
  { id: "ledger", href: "/ledger", label: "Ledger", short: "Ledger", icon: BookOpen, mobile: true, group: "Money" },
  { id: "groceries", href: "/groceries", label: "Groceries", short: "Groceries", icon: ShoppingBasket, mobile: true, group: "Money" },
  { id: "finance", href: "/finance", label: "Planning & bills", short: "Planning", icon: Scale, mobile: false, group: "Money" },
  { id: "accounts", href: "/accounts", label: "Accounts", short: "Accounts", icon: Wallet, mobile: false, group: "Money" },
  { id: "categories", href: "/categories", label: "Categories", short: "Categories", icon: Tags, mobile: false, group: "Money" },
  { id: "friends", href: "/friends", label: "Friends", short: "Friends", icon: Users, mobile: true, group: "Splits" },
  { id: "groups", href: "/groups", label: "Groups", short: "Groups", icon: UsersRound, mobile: true, group: "Splits" },
  { id: "balances", href: "/balances", label: "Balances", short: "Balances", icon: HandCoins, mobile: false, group: "Splits" },
  { id: "activity", href: "/activity", label: "Activity", short: "Activity", icon: Activity, mobile: false, group: "Splits" },
  { id: "sync", href: "/sync", label: "Import & export", short: "Sync", icon: RefreshCw, mobile: false, group: "Workspace" },
  { id: "settings", href: "/settings", label: "Settings", short: "Settings", icon: Settings, mobile: false, group: "Workspace" },
] as const satisfies readonly { id: string; href: string; label: string; short: string; icon: LucideIcon; mobile: boolean; group: string }[];

export type ViewId = (typeof views)[number]["id"];

/** The section a path belongs to: `/groups/abc` is still Groups. */
export function viewForPath(pathname: string): ViewId {
  const match = views.find((item) => item.href !== "/" && (pathname === item.href || pathname.startsWith(`${item.href}/`)));
  return match?.id ?? "overview";
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0]![0]! + (parts[1]?.[0] ?? "")).toUpperCase();
}

const groupLabel = "h-7 px-2 text-[12px] font-medium text-muted-foreground";

function AppSidebar({
  user,
  view,
  unread,
  onAdd,
  onSplit,
  onSearch,
  onSignOutClick,
}: {
  user: { name: string; email: string };
  view: ViewId;
  unread: number;
  onAdd: () => void;
  onSplit: () => void;
  onSearch?: () => void;
  onSignOutClick: () => void;
}) {
  const { setOpenMobile } = useSidebar();
  const { t } = useLanguage();
  const groups = ["Money", "Splits", "Workspace"] as const;

  function closeMobile() {
    setOpenMobile(false);
  }

  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader className="gap-2 px-2 pt-3 pb-1">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" tooltip="Khata" render={<Link href="/" onClick={closeMobile} />} className="h-12 [&_svg]:size-9! group-data-[collapsible=icon]:[&_svg]:size-7!">
              <Mark className="size-9 shrink-0" />
              <div className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
                <span className="truncate text-[15px] font-semibold tracking-tight text-display">Khata</span>
                <span className="truncate text-[11px] text-muted-foreground">{t("Personal ledger")}</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem className="mt-1">
            <SidebarMenuButton
              variant="outline"
              tooltip={t("New entry")}
              onClick={() => {
                closeMobile();
                onAdd();
              }}
              className="h-9 rounded-lg bg-card text-[13px] font-medium text-display shadow-xs"
            >
              <Plus className="size-4" />
              <span>{t("New entry")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="scroll-quiet gap-0">
        {groups.map((group) => (
          <SidebarGroup key={group} className="py-1.5">
            <SidebarGroupLabel className={groupLabel}>{t(group)}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {views
                  .filter((item) => item.group === group)
                  .map((item) => {
                    const active = view === item.id;
                    const Icon = item.icon;
                    return (
                      <SidebarMenuItem key={item.id}>
                        <SidebarMenuButton
                          isActive={active}
                          tooltip={t(item.label)}
                          render={<Link href={item.href} onClick={closeMobile} />}
                          className={cn(
                            "h-8 rounded-lg text-[13px]",
                            active ? "font-medium text-display [&_svg]:text-brand-tint" : "text-muted-foreground hover:text-display",
                          )}
                        >
                          <Icon className="size-4" strokeWidth={active ? 2.1 : 1.75} />
                          <span>{t(item.label)}</span>
                        </SidebarMenuButton>
                        {item.id === "activity" && unread > 0 ? (
                          <SidebarMenuBadge className="rounded-md bg-brand/12 px-1.5 font-mono text-[10px] font-semibold text-brand-tint">
                            {unread > 99 ? "99+" : unread}
                          </SidebarMenuBadge>
                        ) : null}
                      </SidebarMenuItem>
                    );
                  })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}

        <SidebarGroup className="mt-auto py-1.5">
          <SidebarGroupLabel className={groupLabel}>{t("Shortcuts")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={t("Split an expense")}
                  onClick={() => {
                    closeMobile();
                    onSplit();
                  }}
                  className="h-8 rounded-lg text-[13px] text-muted-foreground hover:text-display"
                >
                  <HandCoins className="size-4 text-warning" />
                  <span>{t("Split an expense")}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {onSearch ? (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    tooltip={t("Search")}
                    onClick={() => {
                      closeMobile();
                      onSearch();
                    }}
                    className="h-8 rounded-lg text-[13px] text-muted-foreground hover:text-display"
                  >
                    <Search className="size-4 text-brand-tint" />
                    <span>{t("Search")}</span>
                  </SidebarMenuButton>
                  <SidebarMenuBadge className="font-mono text-[10px] text-muted-foreground">⌘K</SidebarMenuBadge>
                </SidebarMenuItem>
              ) : null}
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={t("Invite a friend")}
                  render={<Link href="/friends" onClick={closeMobile} />}
                  className="h-8 rounded-lg text-[13px] text-muted-foreground hover:text-display"
                >
                  <UserPlus className="size-4 text-credit" />
                  <span>{t("Invite a friend")}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<SidebarMenuButton size="lg" className="data-popup-open:bg-sidebar-accent data-popup-open:text-display" />}
              >
                <Avatar size="default" className="size-8 rounded-full">
                  <AvatarFallback className="rounded-full bg-brand text-xs font-semibold text-brand-foreground">
                    {initials(user.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
                  <span className="truncate text-[13px] font-semibold text-display">{user.name}</span>
                  <span className="truncate text-[11px] text-muted-foreground">{user.email}</span>
                </div>
                <ChevronsUpDown className="ml-auto size-4 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden" />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="end" sideOffset={8} className="w-60 rounded-xl p-1.5">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="flex items-center gap-2.5 px-2 py-2 font-normal">
                    <Avatar size="default" className="size-8 rounded-full">
                      <AvatarFallback className="rounded-full bg-brand text-xs font-semibold text-brand-foreground">
                        {initials(user.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1 leading-tight">
                      <p className="truncate text-sm font-semibold text-display">{user.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                    </div>
                  </DropdownMenuLabel>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem render={<Link href="/settings" onClick={closeMobile} />} className="gap-2 rounded-lg py-2">
                  <Settings className="size-4" />
                  {t("Preferences & localization")}
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link href="/sync" onClick={closeMobile} />} className="gap-2 rounded-lg py-2">
                  <RefreshCw className="size-4" />
                  {t("Import, export & backup")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => {
                    closeMobile();
                    onSignOutClick();
                  }}
                  className="gap-2 rounded-lg py-2"
                >
                  <LogOut className="size-4" />
                  {t("Sign out")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}

function DockLink({ item, active }: { item: (typeof views)[number]; active: boolean }) {
  const Icon = item.icon;
  const { t } = useLanguage();
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] outline-none transition-colors",
        active ? "font-semibold text-brand-tint" : "font-medium text-muted-foreground hover:text-display",
      )}
    >
      <Icon className="size-5" strokeWidth={active ? 2.2 : 1.75} />
      {t(item.short)}
      {active ? <span className="absolute bottom-2 h-0.5 w-5 rounded-full bg-brand-tint" aria-hidden /> : null}
    </Link>
  );
}

export function AppShell({
  user,
  today: _today,
  onAdd,
  onSplit,
  onSearch,
  onSignOut,
  children,
}: {
  user: { name: string; email: string };
  today: string;
  onAdd: () => void;
  onSplit: () => void;
  onSearch?: () => void;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const view = viewForPath(usePathname());
  const activeView = views.find((item) => item.id === view) ?? views[0];
  const { unread } = useNotifications();
  void _today;
  const docked = views.filter((item) => item.mobile);
  const { t } = useLanguage();
  const { hidden, toggleHidden } = usePrivacy();
  usePrivacyShortcut();

  function signOut() {
    setSignOutOpen(false);
    onSignOut();
  }

  const quiet = "border-transparent bg-transparent text-muted-foreground shadow-none hover:bg-secondary hover:text-display";

  return (
    <TooltipProvider delay={150}>
      <SidebarProvider defaultOpen>
        <AppSidebar
          user={user}
          view={view}
          unread={unread}
          onAdd={onAdd}
          onSplit={onSplit}
          onSearch={onSearch}
          onSignOutClick={() => setSignOutOpen(true)}
        />

        <SidebarInset className="min-w-0 bg-background">
          <header className="sticky top-0 z-30 h-16 shrink-0 border-b border-border bg-white backdrop-blur-md md:h-14 dark:bg-background/80">
            <div className="gutter-safe mx-auto grid h-full w-full max-w-[2200px] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 [--gutter:0.875rem] sm:[--gutter:1rem] md:px-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,26rem)_minmax(0,1fr)] 2xl:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <Link href="/" className="flex min-w-0 items-center gap-2 md:hidden">
                <Mark className="size-8 shrink-0" />
                <span className="min-w-0 leading-tight">
                  <span className="block truncate text-[15px] font-semibold tracking-tight text-display">Khata</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{t(activeView.label)}</span>
                </span>
              </Link>
              <Breadcrumb className="hidden min-w-0 md:block">
                <BreadcrumbList className="flex-nowrap gap-1.5 sm:gap-1.5">
                  <BreadcrumbItem className="hidden sm:inline-flex">
                    <BreadcrumbLink render={<Link href="/" />} className="text-[13px] text-muted-foreground hover:text-display">
                      Khata
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator className="hidden sm:inline-flex">/</BreadcrumbSeparator>
                  <BreadcrumbItem className="min-w-0">
                    <BreadcrumbPage className="truncate text-[13px] font-medium text-display">{t(activeView.label)}</BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
            </div>

            {onSearch ? (
              <button
                type="button"
                onClick={onSearch}
                className="hidden h-9 w-full items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 text-[13px] text-muted-foreground shadow-xs transition-colors hover:border-input hover:text-display lg:flex"
              >
                <span className="flex items-center gap-2 truncate">
                  <Search className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{t("Search entries, people, groups…")}</span>
                </span>
                <kbd className="rounded-md border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">⌘K</kbd>
              </button>
            ) : (
              <span className="hidden lg:block" />
            )}

            <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-1.5">
              {onSearch ? (
                <Button type="button" variant="outline" size="icon-sm" onClick={onSearch} aria-label="Search" className={cn("size-8 rounded-lg lg:hidden", quiet)}>
                  <Search className="size-4" />
                </Button>
              ) : null}
              <Button
                type="button"
                variant={hidden ? "secondary" : "outline"}
                size="icon-sm"
                onClick={toggleHidden}
                aria-pressed={hidden}
                aria-label={hidden ? t("Show balances") : t("Hide balances")}
                title={hidden ? `${t("Show balances")} (Shift+H)` : `${t("Hide balances")} (Shift+H)`}
                className={cn("size-8 rounded-lg [&_svg]:size-4", !hidden && quiet)}
              >
                {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </Button>
              <ThemeToggle className={cn("size-8 rounded-lg [&_svg]:size-4", quiet)} />
              <NotificationsBell variant="outline" size="icon-sm" align="end" side="bottom" className={cn("size-8 overflow-visible rounded-lg", quiet)} />
              <SidebarTrigger className="size-8 rounded-lg text-muted-foreground hover:bg-secondary hover:text-display [&_svg]:size-4" />
              <Separator orientation="vertical" className="mx-1 hidden h-4 bg-border md:block" />
              <Button type="button" variant="outline" size="sm" className="hidden h-8 gap-1.5 rounded-lg px-2.5 md:inline-flex" onClick={onSplit}>
                <HandCoins className="size-3.5" />
                {t("Split")}
              </Button>
              <Button type="button" size="sm" className="hidden h-8 gap-1.5 rounded-lg px-3 sm:inline-flex" onClick={onAdd}>
                <Plus className="size-3.5" />
                {t("Add entry")}
              </Button>
            </div>
            </div>
          </header>

          <div className="gutter-safe mx-auto w-full max-w-[2200px] flex-1 pt-4 pb-28 [--gutter:0.875rem] sm:[--gutter:1rem] md:px-4 md:pt-6 md:pb-10 2xl:px-5">
            {children}
          </div>
        </SidebarInset>

        <nav
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-white backdrop-blur-md md:hidden dark:bg-card/95"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          aria-label="Mobile sections"
        >
          <ul className="gutter-safe grid grid-cols-5 [--gutter:0.25rem]">
            {docked.slice(0, 2).map((item) => (
              <li key={item.id}>
                <DockLink item={item} active={view === item.id} />
              </li>
            ))}

            <li className="flex items-center justify-center">
              <button
                type="button"
                aria-label="Quick actions"
                onClick={() => setActionsOpen(true)}
                className="group relative flex size-14 -translate-y-4 items-center justify-center rounded-full bg-brand text-brand-foreground ring-4 ring-card outline-none transition duration-200 ease-out active:scale-95 focus-visible:ring-4 focus-visible:ring-ring/40"
              >
                <ArrowLeftRight className="size-5.5 transition-transform duration-300 ease-out group-hover:rotate-180" strokeWidth={2.25} />
              </button>
            </li>

            {docked.slice(2, 4).map((item) => (
              <li key={item.id}>
                <DockLink item={item} active={view === item.id} />
              </li>
            ))}
          </ul>
        </nav>

        <SignOutDialog open={signOutOpen} onOpenChange={setSignOutOpen} onSignOut={signOut} />

        <Drawer open={actionsOpen} onOpenChange={setActionsOpen} showSwipeHandle>
          <DrawerContent className="max-h-[92dvh]">
            <DrawerHeader>
              <DrawerTitle>{t("Quick actions")}</DrawerTitle>
            </DrawerHeader>
            <div className="grid grid-cols-3 gap-2.5 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              {[
                { label: "Add entry", icon: Plus, run: onAdd },
                { label: "Split bill", icon: HandCoins, run: onSplit },
                ...(onSearch ? [{ label: "Search", icon: Search, run: onSearch }] : []),
              ].map((action) => (
                <button
                  key={action.label}
                  type="button"
                  onClick={() => {
                    setActionsOpen(false);
                    action.run();
                  }}
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border bg-secondary/60 py-4 text-[12px] font-medium text-display transition-colors active:bg-secondary"
                >
                  <action.icon className="size-5" />
                  {t(action.label)}
                </button>
              ))}
            </div>
          </DrawerContent>
        </Drawer>
      </SidebarProvider>
    </TooltipProvider>
  );
}
