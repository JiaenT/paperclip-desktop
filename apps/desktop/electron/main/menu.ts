import { Menu, app, type MenuItemConstructorOptions } from 'electron';
import type { DesktopLocalePreference, DesktopResolvedLocale } from './config.js';

export function installApplicationMenu(options: {
  localePreference: DesktopLocalePreference;
  resolvedLocale: DesktopResolvedLocale;
  isLocalMode: boolean;
  onOpenSettings: () => void;
  onRestartLocalServer: () => void;
  onSetLocale: (next: DesktopLocalePreference) => void;
}): void {
  const isZh = options.resolvedLocale === 'zh-CN';

  const languageSubmenu: MenuItemConstructorOptions[] = [
    {
      label: isZh ? '跟随系统 (System)' : 'Follow System',
      type: 'radio',
      checked: options.localePreference === 'system',
      click: () => options.onSetLocale('system'),
    },
    {
      label: '简体中文',
      type: 'radio',
      checked: options.localePreference === 'zh-CN',
      click: () => options.onSetLocale('zh-CN'),
    },
    {
      label: 'English',
      type: 'radio',
      checked: options.localePreference === 'en',
      click: () => options.onSetLocale('en'),
    },
  ];

  const macAppMenu: MenuItemConstructorOptions[] =
    process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about', label: isZh ? '关于 Paperclip Desktop' : 'About Paperclip Desktop' },
              { type: 'separator' },
              {
                label: isZh ? '服务器与 Supabase 设置…' : 'Server & Supabase Settings…',
                accelerator: 'CmdOrCtrl+,',
                click: options.onOpenSettings,
              },
              {
                label: isZh ? '重启本地服务' : 'Restart Local Server',
                enabled: options.isLocalMode,
                click: options.onRestartLocalServer,
              },
              { type: 'separator' },
              { label: isZh ? '语言 / Language' : 'Language', submenu: languageSubmenu },
              { type: 'separator' },
              { role: 'hide', label: isZh ? '隐藏 Paperclip Desktop' : 'Hide Paperclip Desktop' },
              { role: 'hideOthers', label: isZh ? '隐藏其他应用' : 'Hide Others' },
              { role: 'unhide', label: isZh ? '显示全部' : 'Show All' },
              { type: 'separator' },
              { role: 'quit', label: isZh ? '退出 Paperclip Desktop' : 'Quit Paperclip Desktop' },
            ],
          },
        ]
      : [];

  const fileSubmenu: MenuItemConstructorOptions[] = [
    {
      label: isZh ? '服务器设置…' : 'Server Settings…',
      accelerator: 'CmdOrCtrl+,',
      click: options.onOpenSettings,
    },
    process.platform === 'darwin'
      ? { role: 'close', label: isZh ? '关闭窗口' : 'Close Window' }
      : { role: 'quit', label: isZh ? '退出' : 'Quit' },
  ];

  const windowSubmenu: MenuItemConstructorOptions[] = [
    { role: 'minimize', label: isZh ? '最小化' : 'Minimize' },
    { role: 'zoom', label: isZh ? '缩放' : 'Zoom' },
    ...(process.platform === 'darwin'
      ? ([
          { type: 'separator' },
          { role: 'front', label: isZh ? '前置全部窗口' : 'Bring All to Front' },
        ] satisfies MenuItemConstructorOptions[])
      : ([{ role: 'close' }] satisfies MenuItemConstructorOptions[])),
  ];

  const template: MenuItemConstructorOptions[] = [
    ...macAppMenu,
    {
      label: isZh ? '文件' : 'File',
      submenu: fileSubmenu,
    },
    {
      label: isZh ? '编辑' : 'Edit',
      submenu: [
        { role: 'undo', label: isZh ? '撤销' : 'Undo' },
        { role: 'redo', label: isZh ? '重做' : 'Redo' },
        { type: 'separator' },
        { role: 'cut', label: isZh ? '剪切' : 'Cut' },
        { role: 'copy', label: isZh ? '拷贝' : 'Copy' },
        { role: 'paste', label: isZh ? '粘贴' : 'Paste' },
        { role: 'selectAll', label: isZh ? '全选' : 'Select All' },
      ],
    },
    {
      label: isZh ? '显示' : 'View',
      submenu: [
        { label: isZh ? '语言 / Language' : 'Language', submenu: languageSubmenu },
        { type: 'separator' },
        { role: 'reload', label: isZh ? '重新加载' : 'Reload' },
        { role: 'forceReload', label: isZh ? '强制重新加载' : 'Force Reload' },
        { role: 'toggleDevTools', label: isZh ? '开发者工具' : 'Toggle Developer Tools' },
        { type: 'separator' },
        { role: 'resetZoom', label: isZh ? '实际大小' : 'Actual Size' },
        { role: 'zoomIn', label: isZh ? '放大' : 'Zoom In' },
        { role: 'zoomOut', label: isZh ? '缩小' : 'Zoom Out' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: isZh ? '进入全屏幕' : 'Toggle Full Screen' },
      ],
    },
    {
      label: isZh ? '窗口' : 'Window',
      submenu: windowSubmenu,
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
