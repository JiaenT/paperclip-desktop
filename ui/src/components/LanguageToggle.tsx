import { Globe } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { type LocalePreference, useTranslation } from "@/i18n";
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
        className={cn(
          "inline-flex items-center rounded-md border border-border bg-muted p-0.5",
          className,
        )}
      >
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
                "inline-flex h-7 cursor-pointer items-center justify-center rounded-sm px-3 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(option.labelKey)}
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
        className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-muted/80 p-0.5"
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
                "cursor-pointer rounded-sm px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors",
                active
                  ? "bg-background text-foreground shadow-xs"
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
