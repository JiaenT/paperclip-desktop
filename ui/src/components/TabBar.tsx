import type { ReactNode } from "react";
import { ToggleGroup } from "radix-ui";
import { GlassLens } from "@/components/liquid-glass/glass-lens";
import { TabsList, TabsTrigger } from "./ui/tabs";
import { cn } from "@/lib/utils";

export type TabSize = "compact" | "standard";
export interface TabBarItem<T extends string = string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}
interface TabBarProps {
  items: readonly TabBarItem[];
  size?: TabSize;
  label?: string;
  className?: string;
}

/** Canonical content tabs. Compose inside Tabs with matching TabsContent panels. */
export function TabBar({ items, size = "standard", label, className }: TabBarProps) {
  return (
    <TabsList
      variant="default"
      data-canonical-tabs={size}
      aria-label={label}
      className={cn("canonical-tab-list", className)}
    >
      {items.map((item) => (
        <TabsTrigger
          key={item.value}
          value={item.value}
          disabled={item.disabled}
          className="canonical-tab"
        >
          {item.label}
        </TabsTrigger>
      ))}
    </TabsList>
  );
}

/** Same two visual sizes for collection filters; radio choices are not panels. */
export function TabFilters<T extends string>({
  items,
  value,
  onValueChange,
  size = "standard",
  label,
  className,
}: {
  items: readonly TabBarItem<T>[];
  value: T;
  onValueChange: (value: T) => void;
  size?: TabSize;
  label: string;
  className?: string;
}) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next as T);
      }}
      data-glass-host=""
      data-canonical-tabs={size}
      aria-label={label}
      className={cn("canonical-tab-list relative isolate rounded-full", className)}
    >
      <GlassLens value={value} />
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <ToggleGroup.Item
            key={item.value}
            value={item.value}
            disabled={item.disabled}
            className="canonical-tab"
          >
            {selected ? (
              <span
                data-glass-highlight=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full bg-white shadow-xs dark:bg-white/18 [[data-glass-moving]_&]:opacity-0"
              />
            ) : null}
            <span className="relative z-20 inline-flex items-center justify-center gap-1.5 [[data-glass-traveling]_&]:text-foreground/75">
              {item.label}
            </span>
          </ToggleGroup.Item>
        );
      })}
    </ToggleGroup.Root>
  );
}
