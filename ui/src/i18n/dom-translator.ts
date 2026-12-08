import type { ResolvedLocale } from "./index";
import { translateUiChromeText } from "./ui-chrome-zh-cn";

/**
 * React-safe DOM auto-translator for upstream UI chrome strings.
 *
 * Design invariants:
 * - Never wrap, replace, remove, or reorder DOM nodes (React Fiber reconciles
 *   against exact Text/Element node identities; replacing nodes causes
 *   `NotFoundError: removeChild` crashes).
 * - Only mutate `Text.nodeValue` and selected UI attributes (`placeholder`,
 *   `title`, `aria-label`) in-place, recording the original English value in
 *   WeakMaps so React updates and `zh-CN` -> `en` restores work losslessly.
 * - Uses structural DOM interfaces and numeric `nodeType` checks rather than
 *   `instanceof HTMLElement` so it works identically in Electron and Node tests.
 */

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
const DOCUMENT_NODE = 9;
const DOCUMENT_FRAGMENT_NODE = 11;

export const TRANSLATABLE_ATTRS = ["placeholder", "title", "aria-label"] as const;

const SKIP_TEXT_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "TEXTAREA",
  "INPUT",
  "SVG",
  "MATH",
  "CODE",
  "PRE",
  "KBD",
  "SAMP",
  "VAR",
]);

/**
 * Note: intentionally excludes `.ph-mask` (`ANALYTICS_MASK_CLASS`) because
 * upstream wraps entire `DialogContent` / `AlertDialogContent` surfaces in it.
 * `.ph-work-content` and `.ph-no-capture` ARE excluded to protect user work
 * documents, artifacts, and credentials.
 */
const SKIP_TEXT_CLASSES = [
  "xterm",
  "cm-editor",
  "ProseMirror",
  "mdxeditor",
  "prose",
  "ph-no-capture",
  "ph-work-content",
] as const;

const SKIP_ATTR_CLASSES = ["xterm", "cm-editor", "ph-no-capture"] as const;

export interface DomNodeLike {
  readonly nodeType: number;
  nodeValue: string | null;
  readonly parentNode: DomNodeLike | null;
  readonly parentElement?: DomElementLike | null;
  readonly childNodes: ArrayLike<DomNodeLike>;
}

export type DomTextLike = DomNodeLike;

export interface DomElementLike extends DomNodeLike {
  readonly tagName: string;
  readonly classList?: { contains(token: string): boolean };
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
}

export interface DomMutationRecordLike {
  readonly type: "childList" | "characterData" | "attributes";
  readonly target: DomNodeLike;
  readonly addedNodes: ArrayLike<DomNodeLike>;
}

export interface DomMutationObserverLike {
  observe(target: DomNodeLike, options: MutationObserverInit): void;
  disconnect(): void;
  takeRecords?(): DomMutationRecordLike[];
}

export type MutationObserverConstructorLike = new (
  callback: (mutations: DomMutationRecordLike[]) => void,
) => DomMutationObserverLike;

export interface DomAutoTranslatorController {
  setLocale(locale: ResolvedLocale): void;
  flush(): void;
  dispose(): void;
}

interface TranslationRecord {
  en: string;
  zh: string;
}

function isTextNode(node: DomNodeLike): boolean {
  return node.nodeType === TEXT_NODE;
}

function asElementNode(node: DomNodeLike): DomElementLike | null {
  return node.nodeType === ELEMENT_NODE && typeof (node as Partial<DomElementLike>).getAttribute === "function"
    ? (node as DomElementLike)
    : null;
}

function isContainerNode(node: DomNodeLike): boolean {
  return (
    asElementNode(node) !== null
    || node.nodeType === DOCUMENT_NODE
    || node.nodeType === DOCUMENT_FRAGMENT_NODE
  );
}

function parentElementOf(node: DomNodeLike): DomElementLike | null {
  if (node.parentElement) {
    const parentEl = asElementNode(node.parentElement);
    if (parentEl) return parentEl;
  }
  if (node.parentNode) {
    return asElementNode(node.parentNode);
  }
  return null;
}

function hasAnyClass(el: DomElementLike, targets: readonly string[]): boolean {
  if (el.classList && typeof el.classList.contains === "function") {
    for (const cls of targets) {
      if (el.classList.contains(cls)) return true;
    }
    return false;
  }
  const rawClass = el.getAttribute("class");
  if (!rawClass) return false;
  const tokens = rawClass.trim().split(/\s+/);
  for (const cls of targets) {
    if (tokens.includes(cls)) return true;
  }
  return false;
}

function isTextSkippedElement(el: DomElementLike): boolean {
  if (SKIP_TEXT_TAGS.has(el.tagName.toUpperCase())) return true;
  if (el.getAttribute("data-i18n-ignore") === "true") return true;
  const editable = el.getAttribute("contenteditable");
  if (editable !== null && editable !== "false") return true;
  return hasAnyClass(el, SKIP_TEXT_CLASSES);
}

export function shouldSkipTextNode(node: DomNodeLike): boolean {
  let current = asElementNode(node) ?? parentElementOf(node);
  while (current) {
    if (isTextSkippedElement(current)) return true;
    current = parentElementOf(current);
  }
  return false;
}

export function shouldSkipElementAttributes(el: DomElementLike): boolean {
  let current: DomElementLike | null = el;
  while (current) {
    if (current.getAttribute("data-i18n-ignore") === "true") return true;
    if (hasAnyClass(current, SKIP_ATTR_CLASSES)) return true;
    current = parentElementOf(current);
  }
  return false;
}

export interface DomAutoTranslatorEngine {
  translateTextNode(node: DomTextLike): void;
  translateElementAttributes(el: DomElementLike): void;
  translateTree(root: DomNodeLike): void;
  restoreTree(root: DomNodeLike): void;
}

export function createDomAutoTranslatorEngine(): DomAutoTranslatorEngine {
  const textOriginals = new WeakMap<DomTextLike, TranslationRecord>();
  const attrOriginals = new WeakMap<DomElementLike, Map<string, TranslationRecord>>();

  const translateTextNode = (node: DomTextLike): void => {
    if (shouldSkipTextNode(node)) return;
    const current = node.nodeValue ?? "";
    if (!current) return;

    const prev = textOriginals.get(node);
    if (prev && current === prev.zh) return;

    const translated = translateUiChromeText(current);
    if (translated && translated !== current) {
      textOriginals.set(node, { en: current, zh: translated });
      node.nodeValue = translated;
    } else if (prev) {
      // React updated this node to non-translatable dynamic text; drop stale record.
      textOriginals.delete(node);
    }
  };

  const translateElementAttributes = (el: DomElementLike): void => {
    if (shouldSkipElementAttributes(el)) return;
    let map = attrOriginals.get(el);

    for (const attr of TRANSLATABLE_ATTRS) {
      const current = el.getAttribute(attr);
      const prev = map?.get(attr);

      if (!current) {
        if (prev) map?.delete(attr);
        continue;
      }

      if (prev && current === prev.zh) continue;

      const translated = translateUiChromeText(current);
      if (translated && translated !== current) {
        if (!map) {
          map = new Map<string, TranslationRecord>();
          attrOriginals.set(el, map);
        }
        map.set(attr, { en: current, zh: translated });
        el.setAttribute(attr, translated);
      } else if (prev) {
        map?.delete(attr);
      }
    }
  };

  const translateTree = (root: DomNodeLike): void => {
    if (isTextNode(root)) {
      translateTextNode(root);
      return;
    }

    const el = asElementNode(root);
    if (el) {
      translateElementAttributes(el);
      if (shouldSkipTextNode(el)) return;
      const children = el.childNodes;
      for (let i = 0; i < children.length; i += 1) {
        translateTree(children[i]!);
      }
      return;
    }

    if (isContainerNode(root)) {
      const children = root.childNodes;
      for (let i = 0; i < children.length; i += 1) {
        translateTree(children[i]!);
      }
    }
  };

  const restoreTree = (root: DomNodeLike): void => {
    if (isTextNode(root)) {
      const prev = textOriginals.get(root);
      if (prev) {
        if (root.nodeValue === prev.zh) {
          root.nodeValue = prev.en;
        }
        textOriginals.delete(root);
      }
      return;
    }

    const el = asElementNode(root);
    if (el) {
      const map = attrOriginals.get(el);
      if (map) {
        for (const [attr, prev] of map.entries()) {
          if (el.getAttribute(attr) === prev.zh) {
            el.setAttribute(attr, prev.en);
          }
        }
        attrOriginals.delete(el);
      }
    }

    if (isContainerNode(root)) {
      const children = root.childNodes;
      for (let i = 0; i < children.length; i += 1) {
        restoreTree(children[i]!);
      }
    }
  };

  return {
    translateTextNode,
    translateElementAttributes,
    translateTree,
    restoreTree,
  };
}

export function translateElementTree(root: DomNodeLike, locale: ResolvedLocale): void {
  const engine = createDomAutoTranslatorEngine();
  if (locale === "zh-CN") {
    engine.translateTree(root);
  }
}

export function installDomAutoTranslator(
  root: DomNodeLike,
  options?: {
    MutationObserverImpl?: MutationObserverConstructorLike;
    scheduleMicrotask?: (fn: () => void) => void;
  },
): DomAutoTranslatorController {
  const engine = createDomAutoTranslatorEngine();
  const pendingNodes = new Set<DomNodeLike>();
  let currentLocale: ResolvedLocale = "en";
  let isApplying = false;
  let scheduled = false;
  let observing = false;

  const ObserverCtor =
    options?.MutationObserverImpl
    ?? (typeof MutationObserver !== "undefined" ? (MutationObserver as unknown as MutationObserverConstructorLike) : undefined);

  const enqueueTask =
    options?.scheduleMicrotask
    ?? ((fn: () => void) => {
      queueMicrotask(fn);
    });

  const runApplying = (fn: () => void): void => {
    isApplying = true;
    try {
      fn();
    } finally {
      observer?.takeRecords?.();
      isApplying = false;
    }
  };

  const flush = (): void => {
    scheduled = false;
    if (currentLocale !== "zh-CN" || pendingNodes.size === 0) {
      pendingNodes.clear();
      return;
    }
    const batch = Array.from(pendingNodes);
    pendingNodes.clear();
    runApplying(() => {
      for (const node of batch) {
        if (isTextNode(node)) {
          engine.translateTextNode(node);
        } else {
          engine.translateTree(node);
        }
      }
    });
  };

  const scheduleFlush = (): void => {
    if (scheduled) return;
    scheduled = true;
    enqueueTask(flush);
  };

  const observer: DomMutationObserverLike | null = ObserverCtor
    ? new ObserverCtor((mutations) => {
        if (isApplying || currentLocale !== "zh-CN") return;
        for (const mutation of mutations) {
          if (mutation.type === "characterData" || mutation.type === "attributes") {
            pendingNodes.add(mutation.target);
          } else if (mutation.type === "childList") {
            for (let i = 0; i < mutation.addedNodes.length; i += 1) {
              pendingNodes.add(mutation.addedNodes[i]!);
            }
          }
        }
        if (pendingNodes.size > 0) {
          scheduleFlush();
        }
      })
    : null;

  const startObserving = (): void => {
    if (!observer || observing) return;
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRS],
    });
    observing = true;
  };

  const stopObserving = (): void => {
    if (!observer || !observing) return;
    observer.disconnect();
    observing = false;
  };

  return {
    setLocale(nextLocale: ResolvedLocale): void {
      if (nextLocale === "zh-CN") {
        currentLocale = "zh-CN";
        runApplying(() => {
          engine.translateTree(root);
        });
        startObserving();
      } else {
        stopObserving();
        pendingNodes.clear();
        scheduled = false;
        if (currentLocale === "zh-CN") {
          runApplying(() => {
            engine.restoreTree(root);
          });
        }
        currentLocale = "en";
      }
    },
    flush,
    dispose(): void {
      stopObserving();
      pendingNodes.clear();
      scheduled = false;
      if (currentLocale === "zh-CN") {
        runApplying(() => {
          engine.restoreTree(root);
        });
      }
      currentLocale = "en";
    },
  };
}
