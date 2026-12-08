import { describe, expect, it } from "vitest";
import {
  installDomAutoTranslator,
  type DomElementLike,
  type DomMutationObserverLike,
  type DomMutationRecordLike,
  type DomNodeLike,
  type DomTextLike,
} from "./dom-translator";
import { desktopZhCN } from "./desktop-locales";
import { translateUiChromeText, UI_CHROME_EXACT_ZH_CN } from "./ui-chrome-zh-cn";

class FakeText implements DomTextLike {
  readonly nodeType = 3 as const;
  readonly childNodes: DomNodeLike[] = [];
  parentNode: DomNodeLike | null = null;
  nodeValue: string | null;

  constructor(text: string) {
    this.nodeValue = text;
  }

  get parentElement(): DomElementLike | null {
    return this.parentNode && this.parentNode.nodeType === 1
      ? (this.parentNode as DomElementLike)
      : null;
  }
}

class FakeElement implements DomElementLike {
  readonly nodeType = 1 as const;
  readonly tagName: string;
  readonly childNodes: DomNodeLike[] = [];
  nodeValue: string | null = null;
  parentNode: DomNodeLike | null = null;
  private readonly attrs = new Map<string, string>();

  constructor(tagName: string, attrs: Record<string, string> = {}, children: DomNodeLike[] = []) {
    this.tagName = tagName.toUpperCase();
    for (const [k, v] of Object.entries(attrs)) {
      this.attrs.set(k, v);
    }
    for (const child of children) {
      this.appendChild(child);
    }
  }

  get parentElement(): DomElementLike | null {
    return this.parentNode && this.parentNode.nodeType === 1
      ? (this.parentNode as DomElementLike)
      : null;
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  appendChild(child: DomNodeLike): void {
    (child as FakeElement | FakeText).parentNode = this;
    this.childNodes.push(child);
  }
}

class FakeMutationObserver implements DomMutationObserverLike {
  static instances: FakeMutationObserver[] = [];
  private readonly callback: (mutations: DomMutationRecordLike[]) => void;
  observedTarget: DomNodeLike | null = null;
  connected = false;

  constructor(callback: (mutations: DomMutationRecordLike[]) => void) {
    this.callback = callback;
    FakeMutationObserver.instances.push(this);
  }

  observe(target: DomNodeLike): void {
    this.observedTarget = target;
    this.connected = true;
  }

  disconnect(): void {
    this.connected = false;
  }

  takeRecords(): DomMutationRecordLike[] {
    return [];
  }

  emit(mutations: DomMutationRecordLike[]): void {
    if (!this.connected) return;
    this.callback(mutations);
  }
}

describe("ui-chrome-zh-cn dictionary & pattern engine", () => {
  it("translates every label, placeholder, and button from the New routine screenshot", () => {
    const screenshotStrings: Array<[string, string]> = [
      ["New routine", "新建例行任务"],
      ["Title", "标题"],
      ["Send the weekly digest", "发送每周摘要"],
      ["Instructions", "执行指令"],
      [
        "What should the agent do each time? Type / for skills and routines, @ to mention, {{name}} to ask for a value.",
        "Agent 每次应该执行什么？输入 / 插入技能和例行任务，@ 提及对象，{{name}} 定义变量参数。",
      ],
      ["Repeats", "重复计划"],
      ["Add schedule", "添加定时计划"],
      ["Default agent", "默认 Agent"],
      ["Choose an agent", "选择 Agent"],
      ["Project", "项目"],
      ["No project", "无项目"],
      ["Default responsible user", "默认负责人"],
      ["Choose a person", "选择成员"],
      ["Secrets", "密钥"],
      ["Add secret", "添加密钥"],
      ["Cancel", "取消"],
      ["Create routine", "创建例行任务"],
      ["View all tasks", "查看全部任务"],
    ];

    for (const [english, expectedChinese] of screenshotStrings) {
      expect(translateUiChromeText(english), english).toBe(expectedChinese);
    }
  });

  it("enforces locked glossary rules across every curated translation", () => {
    const forbiddenTerm = "\u667a\u80fd\u4f53"; // never translate Agent as this
    for (const [en, zh] of Object.entries(UI_CHROME_EXACT_ZH_CN)) {
      expect(zh.trim().length, `empty translation for "${en}"`).toBeGreaterThan(0);
      expect(zh.includes(forbiddenTerm), `forbidden term in "${en}" -> "${zh}"`).toBe(false);
    }

    const inspectNested = (obj: Record<string, unknown>, path = ""): void => {
      for (const [k, v] of Object.entries(obj)) {
        const nextPath = path ? `${path}.${k}` : k;
        if (typeof v === "string") {
          expect(v.includes(forbiddenTerm), `desktopZhCN.${nextPath}`).toBe(false);
        } else if (v && typeof v === "object") {
          inspectNested(v as Record<string, unknown>, nextPath);
        }
      }
    };
    inspectNested(desktopZhCN);

    expect(translateUiChromeText("Agent")).toBe("Agent");
    expect(translateUiChromeText("Agents")).toBe("Agent");
    expect(translateUiChromeText("Tasks")).toBe("任务");
    expect(translateUiChromeText("Routines")).toBe("例行任务");
    expect(translateUiChromeText("Dashboard")).toBe("总览");
    expect(translateUiChromeText("Inbox")).toBe("收件箱");
    expect(translateUiChromeText("Chat")).toBe("对话");
    expect(translateUiChromeText("Costs")).toBe("用量与成本");
    expect(translateUiChromeText("Organization")).toBe("组织");
    expect(translateUiChromeText("Backlog")).toBe("待规划");
    expect(translateUiChromeText("Todo")).toBe("待办");
    expect(translateUiChromeText("In Progress")).toBe("进行中");
    expect(translateUiChromeText("In Review")).toBe("审核中");
    expect(translateUiChromeText("Done")).toBe("已完成");
    expect(translateUiChromeText("Blocked")).toBe("已阻塞");
    expect(translateUiChromeText("Cancelled")).toBe("已取消");
  });

  it("preserves leading/trailing whitespace and normalizes punctuation variants", () => {
    expect(translateUiChromeText("  Create routine  ")).toBe("  创建例行任务  ");
    expect(translateUiChromeText("\n  Save changes\t")).toBe("\n  保存更改\t");
    expect(translateUiChromeText("Search tasks...")).toBe("搜索任务…");
    expect(translateUiChromeText("Search tasks…")).toBe("搜索任务…");
    expect(translateUiChromeText("Couldn\u2019t load organizations")).toBe("无法加载组织列表");
    expect(translateUiChromeText("Couldn't load organizations")).toBe("无法加载组织列表");
    expect(translateUiChromeText("NEW PROJECT")).toBe("新建项目");
  });

  it("matches anchored dynamic UI patterns", () => {
    expect(translateUiChromeText("Filters (3)")).toBe("筛选 (3)");
    expect(translateUiChromeText("Filter routines (2)")).toBe("筛选例行任务 (2)");
    expect(translateUiChromeText("Filter agents (2)")).toBe("筛选 Agent (2)");
    expect(translateUiChromeText("12 tasks")).toBe("12 个任务");
    expect(translateUiChromeText("1 agent")).toBe("1 个 Agent");
    expect(translateUiChromeText("5 projects")).toBe("5 个项目");
    expect(translateUiChromeText("4 unread")).toBe("4 条未读");
    expect(translateUiChromeText("View all projects")).toBe("查看全部项目");
    expect(translateUiChromeText("View all agents")).toBe("查看全部 Agent");
    expect(translateUiChromeText("Search workspaces...")).toBe("搜索工作区…");
    expect(translateUiChromeText("Loading environments…")).toBe("正在加载运行环境…");
    expect(translateUiChromeText("No routines found.")).toBe("未找到例行任务。");
    expect(translateUiChromeText("No tasks yet.")).toBe("暂无任务。");
    expect(translateUiChromeText("Last 14 days")).toBe("最近 14 天");
    expect(translateUiChromeText("Every day at 9:00 AM")).toBe("每天 9:00 AM");
    expect(translateUiChromeText("Weekdays at 9:00 AM")).toBe("工作日 9:00 AM");
    expect(translateUiChromeText("Every Mon at 10:00 AM")).toBe("每周一 10:00 AM");
    expect(translateUiChromeText("Use exactly 5 fields; this has 3.")).toBe("请使用恰好 5 个字段；当前有 3 个。");
    expect(translateUiChromeText("5m ago")).toBe("5 分钟前");
    expect(translateUiChromeText("just now")).toBe("刚刚");
  });

  it("refuses to translate user titles, URLs, CJK strings, or short ambiguous fragments", () => {
    expect(translateUiChromeText("Fix OAuth callback timeout on Safari")).toBeNull();
    expect(translateUiChromeText("https://supabase.com/dashboard")).toBeNull();
    expect(translateUiChromeText("/routines/abc-123")).toBeNull();
    expect(translateUiChromeText("例行任务")).toBeNull();
    expect(translateUiChromeText("in")).toBeNull();
    expect(translateUiChromeText("at")).toBeNull();
    expect(translateUiChromeText("me")).toBeNull();
    expect(translateUiChromeText("")).toBeNull();
    expect(translateUiChromeText("   ")).toBeNull();
  });
});

describe("React-safe DOM auto-translator", () => {
  it("mutates Text nodes and attributes in-place, respects skip subtrees, handles React updates, and restores cleanly", () => {
    FakeMutationObserver.instances = [];

    const headingText = new FakeText("New routine");
    const buttonText = new FakeText("Create routine");
    const input = new FakeElement("input", {
      placeholder: "Send the weekly digest",
      "aria-label": "Title",
    });
    const codeText = new FakeText("Cancel");
    const editorText = new FakeText("Add secret");
    const xtermText = new FakeText("Running");
    const ignoredText = new FakeText("Projects");
    const workContentText = new FakeText("Tasks");
    const maskDialogText = new FakeText("Choose connection");

    const createButton = new FakeElement("button", { title: "Create routine" }, [buttonText]);
    const codeEl = new FakeElement("code", {}, [codeText]);
    const editorEl = new FakeElement("div", { class: "mdxeditor", contenteditable: "true" }, [editorText]);
    const xtermEl = new FakeElement("div", { class: "xterm" }, [xtermText]);
    const ignoredEl = new FakeElement("span", { "data-i18n-ignore": "true" }, [ignoredText]);
    const workContentEl = new FakeElement("div", { class: "ph-work-content" }, [workContentText]);
    const maskDialogEl = new FakeElement("div", { class: "ph-mask ph-sensitive" }, [maskDialogText]);
    const preEl = new FakeElement("pre", {});

    const root = new FakeElement("div", {}, [
      new FakeElement("h2", {}, [headingText]),
      input,
      createButton,
      codeEl,
      editorEl,
      xtermEl,
      ignoredEl,
      workContentEl,
      maskDialogEl,
      preEl,
    ]);

    const snapshotChildren = [...root.childNodes];
    const scheduled: Array<() => void> = [];
    const controller = installDomAutoTranslator(root, {
      MutationObserverImpl: FakeMutationObserver,
      scheduleMicrotask: (fn) => {
        scheduled.push(fn);
      },
    });

    const observer = FakeMutationObserver.instances[0]!;
    expect(observer.connected).toBe(false);

    // Switch to Simplified Chinese: translates UI chrome & dialog mask container, preserves node identities.
    controller.setLocale("zh-CN");
    expect(observer.connected).toBe(true);
    expect(root.childNodes).toEqual(snapshotChildren);
    expect(headingText.nodeValue).toBe("新建例行任务");
    expect(buttonText.nodeValue).toBe("创建例行任务");
    expect(input.getAttribute("placeholder")).toBe("发送每周摘要");
    expect(input.getAttribute("aria-label")).toBe("标题");
    expect(createButton.getAttribute("title")).toBe("创建例行任务");
    expect(maskDialogText.nodeValue).toBe("选择连接");

    // Protected subtrees must remain untouched.
    expect(codeText.nodeValue).toBe("Cancel");
    expect(editorText.nodeValue).toBe("Add secret");
    expect(xtermText.nodeValue).toBe("Running");
    expect(ignoredText.nodeValue).toBe("Projects");
    expect(workContentText.nodeValue).toBe("Tasks");

    // Simulate React updating the button label ("Saving…") and adding a new button dynamically.
    buttonText.nodeValue = "Saving…";
    const dynamicBtnText = new FakeText("View all tasks");
    const dynamicBtn = new FakeElement("button", {}, [dynamicBtnText]);
    root.appendChild(dynamicBtn);

    // Also simulate syntax highlighting adding a token inside <pre> (must stay skipped!).
    const preChildText = new FakeText("Loading…");
    const preChildSpan = new FakeElement("span", { class: "token" }, [preChildText]);
    preEl.appendChild(preChildSpan);

    observer.emit([
      { type: "characterData", target: buttonText, addedNodes: [] },
      { type: "childList", target: root, addedNodes: [dynamicBtn] },
      { type: "childList", target: preEl, addedNodes: [preChildSpan] },
    ]);

    expect(scheduled.length).toBe(1);
    scheduled.shift()!();

    expect(buttonText.nodeValue).toBe("保存中…");
    expect(dynamicBtnText.nodeValue).toBe("查看全部任务");
    expect(preChildText.nodeValue).toBe("Loading…");

    // Switch back to English: must restore "Saving…" (not stale "Create routine"!) and all attributes.
    controller.setLocale("en");
    expect(observer.connected).toBe(false);
    expect(headingText.nodeValue).toBe("New routine");
    expect(buttonText.nodeValue).toBe("Saving…");
    expect(dynamicBtnText.nodeValue).toBe("View all tasks");
    expect(input.getAttribute("placeholder")).toBe("Send the weekly digest");
    expect(input.getAttribute("aria-label")).toBe("Title");
    expect(createButton.getAttribute("title")).toBe("Create routine");
    expect(maskDialogText.nodeValue).toBe("Choose connection");

    // Re-enable zh-CN and then dispose() should clean up & restore.
    controller.setLocale("zh-CN");
    expect(headingText.nodeValue).toBe("新建例行任务");
    controller.dispose();
    expect(observer.connected).toBe(false);
    expect(headingText.nodeValue).toBe("New routine");
  });
});
