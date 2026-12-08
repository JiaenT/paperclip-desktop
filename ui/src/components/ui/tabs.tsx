import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Tabs as TabsPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { GlassLens } from "@/components/liquid-glass/glass-lens"

type TabsGlassContextValue = {
  value: string | null
  reportValue: (nextValue: string) => void
}

const TabsGlassContext = React.createContext<TabsGlassContextValue | null>(null)
const TabsListVariantContext = React.createContext<"default" | "line">("default")

function Tabs({
  className,
  orientation = "horizontal",
  value,
  defaultValue,
  onValueChange,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  const [uncontrolledValue, setUncontrolledValue] = React.useState<string | null>(
    defaultValue ?? null,
  )
  const activeValue = value !== undefined ? value : uncontrolledValue

  const reportValue = React.useCallback(
    (nextValue: string) => {
      if (value === undefined) {
        setUncontrolledValue((prev) => (prev === null ? nextValue : prev))
      }
    },
    [value],
  )

  const handleValueChange = React.useCallback(
    (nextValue: string) => {
      if (value === undefined) {
        setUncontrolledValue(nextValue)
      }
      onValueChange?.(nextValue)
    },
    [value, onValueChange],
  )

  const glassContext = React.useMemo(
    () => ({ value: activeValue ?? null, reportValue }),
    [activeValue, reportValue],
  )

  return (
    <TabsGlassContext.Provider value={glassContext}>
      <TabsPrimitive.Root
        data-slot="tabs"
        data-orientation={orientation}
        orientation={orientation}
        value={value}
        defaultValue={defaultValue}
        onValueChange={handleValueChange}
        className={cn(
          "group/tabs flex gap-2 data-[orientation=horizontal]:flex-col",
          className
        )}
        {...props}
      />
    </TabsGlassContext.Provider>
  )
}

const tabsListVariants = cva(
  "p-(--sz-3px) group-data-[orientation=horizontal]/tabs:h-9 group/tabs-list text-muted-foreground inline-flex w-fit items-center justify-center group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col",
  {
    variants: {
      variant: {
        default: "relative isolate rounded-full bg-muted",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  const glassCtx = React.useContext(TabsGlassContext)
  const resolvedVariant = variant ?? "default"
  const useGlass = resolvedVariant === "default"

  return (
    <TabsListVariantContext.Provider value={resolvedVariant}>
      <TabsPrimitive.List
        data-slot="tabs-list"
        data-variant={resolvedVariant}
        data-glass-host={useGlass ? "" : undefined}
        className={cn(tabsListVariants({ variant: resolvedVariant }), className)}
        {...props}
      >
        {useGlass ? <GlassLens value={glassCtx?.value ?? null} /> : null}
        {children}
      </TabsPrimitive.List>
    </TabsListVariantContext.Provider>
  )
}

function TabsTrigger({
  className,
  children,
  value,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  const glassCtx = React.useContext(TabsGlassContext)
  const listVariant = React.useContext(TabsListVariantContext)
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)
  const useGlass = listVariant === "default"

  React.useLayoutEffect(() => {
    if (!useGlass || value === undefined) return
    if (glassCtx?.value == null && triggerRef.current?.getAttribute("data-state") === "active") {
      glassCtx?.reportValue(value)
    }
  }, [useGlass, value, glassCtx])

  const isSelected = useGlass && value !== undefined && glassCtx?.value === value

  return (
    <TabsPrimitive.Trigger
      ref={triggerRef}
      value={value}
      data-slot="tabs-trigger"
      className={cn(
        "focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-ring text-foreground/60 hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground relative inline-flex h-(--sz-calc-27) flex-1 items-center justify-center gap-1.5 border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap transition-(--tp-color-background-color-border-color-box-shadow) group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start focus-visible:ring-(length:--rad-3) focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 group-data-[variant=default]/tabs-list:rounded-full group-data-[variant=default]/tabs-list:data-[state=active]:shadow-none group-data-[variant=line]/tabs-list:data-[state=active]:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-[state=active]:bg-transparent dark:group-data-[variant=line]/tabs-list:data-[state=active]:border-transparent dark:group-data-[variant=line]/tabs-list:data-[state=active]:bg-transparent",
        "group-data-[variant=default]/tabs-list:data-[state=active]:bg-transparent dark:group-data-[variant=default]/tabs-list:data-[state=active]:border-transparent dark:group-data-[variant=default]/tabs-list:data-[state=active]:bg-transparent data-[state=active]:text-foreground dark:data-[state=active]:text-foreground",
        "after:bg-foreground after:absolute after:opacity-0 after:transition-opacity group-data-[orientation=horizontal]/tabs:after:inset-x-0 group-data-[orientation=horizontal]/tabs:after:bottom-(--sz-neg-5px) group-data-[orientation=horizontal]/tabs:after:h-0.5 group-data-[orientation=vertical]/tabs:after:inset-y-0 group-data-[orientation=vertical]/tabs:after:-right-1 group-data-[orientation=vertical]/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-[state=active]:after:opacity-100",
        className
      )}
      {...props}
    >
      {useGlass ? (
        <>
          {isSelected ? (
            <span
              data-glass-highlight
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full bg-background shadow-xs dark:bg-white/15 [[data-glass-moving]_&]:opacity-0"
            />
          ) : null}
          <span className="relative z-20 inline-flex items-center justify-center gap-1.5 [[data-glass-traveling]_&]:text-foreground/75">
            {children}
          </span>
        </>
      ) : (
        children
      )}
    </TabsPrimitive.Trigger>
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
