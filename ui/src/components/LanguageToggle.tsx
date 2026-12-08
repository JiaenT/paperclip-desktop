import { Globe } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { type LocalePreference, useTranslation } from "@/i18n";
import { GlassLens } from "@/components/liquid-glass/glass-lens";
import { cn } from "@/lib/utils";

type LanguageToggleVariant = "compact-menu-action" | "segmented";

interface LanguageToggleProps {
  className?: string;
  variant?: LanguageToggleVariant;
  onAfterSelect?: () => void;
}

const LOCALE_OPTIONS: readonly { value: LocalePreference; labelKey: string; shortKey: string }[] = [
  { value: "system", labelKey: "language.system", shortKey: "language.shortSystem" },
  { value: "zh-CN", labelKey: "language.zhCN", shortKey: "language.shortZhCN" },
  { value: "en", labelKey: "language.en", shortKey: "language.shortEn" },
];

export function LanguageToggle({
  className,
  variant = "compact-menu-action",
  onAfterSelect,
}: LanguageToggleProps) {
  const { preference, setPreference } = useLanguage();
  const { t } = useTranslation("desktop");

  function handleSelect(next: LocalePreference) {
    setPreference(next);
    onAfterSelect?.();
  }

  if (variant === "segmented") {
    return (
      <div
        role="radiogroup"
        aria-label={t("language.label")}
        data-glass-host=""
        className={cn(
          "relative isolate inline-flex items-center rounded-full bg-muted p-(--sz-3px)",
          className,
        )}
      >
        <GlassLens value={preference} />
        {LOCALE_OPTIONS.map((option) => {
          const active = preference === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => handleSelect(option.value)}
              className={cn(
                "relative inline-flex h-8 cursor-pointer items-center justify-center rounded-full px-3.5 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "text-foreground [[data-glass-traveling]_&]:text-foreground/75"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {active ? (
                <span
                  data-glass-highlight=""
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full bg-white shadow-xs dark:bg-white/18 [[data-glass-moving]_&]:opacity-0"
                />
              ) : null}
              <span className="relative z-20">{t(option.labelKey)}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex h-(--profile-popover-row-height) w-full items-center gap-(--profile-popover-row-gap) rounded-lg px-2.5 text-(length:--text-compact) font-medium leading-(--profile-popover-label-line-height) text-foreground",
        className,
      )}
    >
      <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
        <Globe className="size-4" />
      </span>
      <span className="min-w-0 flex-1 truncate">{t("language.label")}</span>
      <div
        role="radiogroup"
        aria-label={t("language.label")}
        className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-muted/80 p-0.5"
      >
        {LOCALE_OPTIONS.map((option) => {
          const active = preference === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              title={t(option.labelKey)}
              onClick={() => handleSelect(option.value)}
              className={cn(
                "cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors",
                active
                  ? "bg-background text-foreground shadow-xs dark:bg-white/15"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(option.shortKey)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
