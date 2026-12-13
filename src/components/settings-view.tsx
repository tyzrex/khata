"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Bell, ChevronDown, Code2, Globe, Monitor, Moon, RotateCcw, Sun, UserRound, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useState, type ReactNode } from "react";
import { requestJson } from "@/lib/api-client";
import { toast } from "@/lib/status";
import { ApiKeysCard } from "@/components/api-keys-card";
import { Card } from "@/components/balances-card";
import { InstallCard } from "@/components/install-card";
import { NotificationsCard } from "@/components/notifications-card";
import { PageHeader } from "@/components/page-header";
import { GettingPaidCard } from "@/components/payment-details";
import { ReceiptReaderCard } from "@/components/receipt-reader-card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDateStyle } from "@/components/use-date-style";
import { useMounted } from "@/components/use-mounted";
import { setLanguage, useLanguage } from "@/components/use-language";
import { LANGUAGES, type Lang } from "@/lib/i18n";
import { CURRENCIES } from "@/lib/constants";
import { formatLongDate, formatMoney, formatMonthYear } from "@/lib/format";
import { BOOK_LOCALES, BOOK_TIMEZONES, type BookPreferences } from "@/lib/localization";
import type { CalendarKind, DateStyle, Script } from "@/lib/nepali-date";
import { cn } from "cn";

const SECTIONS = [
  { id: "general", label: "General", icon: Globe },
  { id: "notifications", label: "Notifications & app", icon: Bell },
  { id: "api", label: "API & automation", icon: Code2 },
  { id: "account", label: "Account & security", icon: UserRound },
] as const;

/** One option in a radio group: small label, a live sample of what it looks like. */
function Choice<T extends string>({
  value,
  current,
  title,
  detail,
  icon: Icon,
  onSelect,
}: {
  value: T;
  current: T | undefined;
  title: string;
  detail?: string;
  icon?: LucideIcon;
  onSelect: (value: T) => void;
}) {
  const active = value === current;
  const { t } = useLanguage();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={() => onSelect(value)}
      className={cn(
        "flex min-w-0 items-center gap-3 rounded-xl px-4 py-3 text-left outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring",
        active ? "bg-accent text-accent-foreground ring-1 ring-primary ring-inset" : "text-display ring-1 ring-border ring-inset hover:bg-secondary",
      )}
    >
      {Icon ? <Icon className="size-4 shrink-0" aria-hidden /> : null}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={detail ? cn("text-[13px] font-medium", active ? "text-accent-foreground/80" : "text-muted-foreground") : "text-sm font-semibold"}>{t(title)}</span>
        {detail ? <span className="deva max-w-full truncate text-[15px] font-semibold tracking-[-0.01em]">{detail}</span> : null}
      </span>
    </button>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const { t } = useLanguage();
  return (
    <div className="grid gap-2.5 py-4 first:pt-1 last:pb-0">
      <div>
        <h3 className="text-[14px] font-semibold text-display">{t(title)}</h3>
        {hint ? <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{t(hint)}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function SettingsView({
  today,
  preferences,
  onSavePreferences,
  account,
}: {
  today: string;
  preferences: BookPreferences;
  onSavePreferences: (next: BookPreferences) => Promise<BookPreferences>;
  /** The editable account controls, rendered below the preference cards. */
  account: ReactNode;
}) {
  const { style, setCalendar, setScript } = useDateStyle();
  const { lang, t } = useLanguage();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirmReset, setConfirmReset] = useState(false);
  const [resettingBook, setResettingBook] = useState(false);
  const [nepaliOpen, setNepaliOpen] = useState(style.calendar === "BS" || style.script === "np");
  const { theme: stored, setTheme } = useTheme();
  // The saved theme is only known in the browser, so wait for it to avoid a hydration mismatch.
  const mounted = useMounted();
  const theme = mounted ? stored : undefined;
  const as = (next: Partial<DateStyle>): DateStyle => ({ ...style, ...next });
  const [savingRegion, setSavingRegion] = useState(false);

  const browserZone = mounted ? Intl.DateTimeFormat().resolvedOptions().timeZone : "";
  const timezoneOptions = BOOK_TIMEZONES.some((zone) => zone.id === preferences.timezone)
    ? BOOK_TIMEZONES
    : [...BOOK_TIMEZONES, { id: preferences.timezone, label: preferences.timezone }];
  const currencyOptions = CURRENCIES.some((item) => item.code === preferences.currency)
    ? CURRENCIES
    : [{ code: preferences.currency, symbol: `${preferences.currency} `, name: preferences.currency }, ...CURRENCIES];

  async function saveRegion(patch: Partial<BookPreferences>) {
    const next = { ...preferences, ...patch };
    setSavingRegion(true);
    try {
      await onSavePreferences(next);
      toast.success("Region preferences saved");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not save preferences.");
    } finally {
      setSavingRegion(false);
    }
  }

  return (
    <div className="rise flex flex-col gap-6">
      <PageHeader
        eyebrow="Preferences"
        title="Settings"
        description="Region, appearance, notifications and your account. Changing display preferences never converts or alters existing entries."
      />

      <Tabs defaultValue="general" className="gap-6">
        <TabsList variant="line" className="min-h-10 w-full justify-start gap-5 overflow-x-auto overflow-y-hidden no-scrollbar border-b border-border p-0">
          {SECTIONS.map((section) => (
            <TabsTrigger
              key={section.id}
              value={section.id}
              className="h-10 flex-none gap-1.5 px-0.5 text-[13px] text-muted-foreground after:bottom-0! after:bg-brand-tint! data-active:text-display"
            >
              <section.icon className="size-3.5" />
              {t(section.label)}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="general">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card
          title="Currency & Region"
          hint="Base currency, number format and local day boundary"
          aside={<span className="rounded-md bg-secondary px-2 py-0.5 text-[12px] font-semibold text-muted-foreground">{preferences.currency}</span>}
        >
          <div className="divide-y divide-border">
            <Row title="Base currency" hint="Used for new entries, budgets and totals. Existing amounts stay untouched.">
              <Select
                value={preferences.currency}
                disabled={savingRegion}
                items={Object.fromEntries(currencyOptions.map((item) => [item.code, `${item.code} — ${item.name}`]))}
                onValueChange={(value) => {
                  if (value && value !== preferences.currency) void saveRegion({ currency: value });
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencyOptions.map((item) => (
                    <SelectItem key={item.code} value={item.code}>
                      {item.code} — {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Row>

            <Row title="Number format" hint="Decimal and thousands separators across the app.">
              <div role="radiogroup" aria-label="Number format" className="grid gap-2 sm:grid-cols-2">
                {BOOK_LOCALES.map((loc) => (
                  <Choice<string>
                    key={loc.id}
                    value={loc.id}
                    current={preferences.locale}
                    title={loc.label}
                    detail={formatMoney(1234.56, { currency: preferences.currency, locale: loc.id })}
                    onSelect={(locale) => {
                      if (!savingRegion && locale !== preferences.locale) void saveRegion({ locale });
                    }}
                  />
                ))}
              </div>
            </Row>

            <Row title="Timezone" hint="Controls what “today” means for entries and dashboard periods.">
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select
                  value={preferences.timezone}
                  disabled={savingRegion}
                  items={Object.fromEntries(timezoneOptions.map((zone) => [zone.id, zone.label]))}
                  onValueChange={(value) => {
                    if (value && value !== preferences.timezone) void saveRegion({ timezone: value });
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {timezoneOptions.map((zone) => (
                      <SelectItem key={zone.id} value={zone.id}>
                        {zone.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {browserZone && browserZone !== preferences.timezone ? (
                  <Button type="button" variant="outline" size="sm" disabled={savingRegion} onClick={() => void saveRegion({ timezone: browserZone })}>
                    Use {browserZone}
                  </Button>
                ) : null}
              </div>
            </Row>
          </div>
        </Card>

        <Card title="Language and dates" hint="Menus, labels and month names">
          <div className="divide-y divide-border">
            <Row title="Language">
              <div role="radiogroup" aria-label="Language" className="grid gap-2 sm:grid-cols-2">
                {LANGUAGES.map((option) => (
                  <Choice<Lang>
                    key={option.id}
                    value={option.id}
                    current={lang}
                    title={option.label}
                    detail={formatMonthYear(today, { calendar: "AD", script: option.id })}
                    onSelect={setLanguage}
                  />
                ))}
              </div>
            </Row>
            <div className="pt-4">
              <button
                type="button"
                aria-expanded={nepaliOpen}
                onClick={() => setNepaliOpen((value) => !value)}
                className="flex w-full items-center justify-between gap-3 rounded-lg text-left text-[13px] font-medium text-muted-foreground transition-colors hover:text-display"
              >
                {t("Nepali calendar and digits")}
                <ChevronDown className={cn("size-4 transition-transform", nepaliOpen && "rotate-180")} />
              </button>
              {nepaliOpen ? (
                <div className="mt-3 divide-y divide-border">
                  <Row title="Calendar" hint="Used in every date picker, list and dashboard period.">
                    <div role="radiogroup" aria-label="Calendar" className="grid gap-2 sm:grid-cols-2">
                      <Choice<CalendarKind> value="AD" current={style.calendar} title="AD · Gregorian" detail={formatLongDate(today, as({ calendar: "AD" }))} onSelect={setCalendar} />
                      <Choice<CalendarKind> value="BS" current={style.calendar} title="BS · Bikram Sambat" detail={formatLongDate(today, as({ calendar: "BS" }))} onSelect={setCalendar} />
                    </div>
                  </Row>
                  <Row title="Names and numbers" hint="Month names, weekdays and digits.">
                    <div role="radiogroup" aria-label="Names and numbers" className="grid gap-2 sm:grid-cols-2">
                      <Choice<Script> value={lang === "de" ? "de" : "en"} current={style.script === "np" ? undefined : style.script} title={lang === "de" ? "Deutsch" : "English"} detail={formatMonthYear(today, as({ script: lang === "de" ? "de" : "en" }))} onSelect={setScript} />
                      <Choice<Script> value="np" current={style.script} title="नेपाली" detail={formatMonthYear(today, as({ script: "np" }))} onSelect={setScript} />
                    </div>
                  </Row>
                </div>
              ) : null}
            </div>
          </div>
        </Card>

        <GettingPaidCard />

        <Card title="Appearance" hint="System follows your device">
          <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
            <Choice value="light" current={theme} title="Light" icon={Sun} onSelect={setTheme} />
            <Choice value="dark" current={theme} title="Dark" icon={Moon} onSelect={setTheme} />
            <Choice value="system" current={theme} title="System" icon={Monitor} onSelect={setTheme} />
          </div>
        </Card>

      </div>
        </TabsContent>

        <TabsContent value="notifications" className="grid items-start gap-4 lg:grid-cols-2">
          <NotificationsCard />
          <InstallCard />
        </TabsContent>

        <TabsContent value="api" className="grid items-start gap-4">
          <ApiKeysCard />
          <ReceiptReaderCard />
        </TabsContent>

        <TabsContent value="account" className="grid items-start gap-4">
          {account}
          <Card
            title="Start fresh"
            hint="Clear all transactions, shared splits, settlements, budgets, pantry, and shopping basket while keeping your login, AI keys, accounts, categories, and friends."
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                This permanently removes your recorded expenses and shared splits so you can re-enter everything cleanly.
              </p>
              {confirmReset ? (
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={resettingBook} onClick={() => setConfirmReset(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={resettingBook}
                    onClick={async () => {
                      setResettingBook(true);
                      try {
                        await requestJson("/api/account/reset-book", { method: "POST", json: { confirm: "RESET" } });
                        await queryClient.invalidateQueries();
                        router.refresh();
                        setConfirmReset(false);
                        toast.success("All entries, splits, budgets, and grocery history have been cleared.");
                      } catch (caught) {
                        toast.error(caught instanceof Error ? caught.message : "Could not reset entries.");
                      } finally {
                        setResettingBook(false);
                      }
                    }}
                  >
                    <RotateCcw className="size-3.5" />
                    {resettingBook ? "Resetting…" : "Confirm reset"}
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" size="sm" onClick={() => setConfirmReset(true)}>
                  <RotateCcw className="size-3.5" />
                  Reset entries
                </Button>
              )}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
