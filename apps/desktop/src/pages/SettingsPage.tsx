import { useEffect, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { CloudIcon, Folder01Icon, Settings01Icon } from '@hugeicons/core-free-icons';
import { GlassActionButton, GlassButton, GlassTabs } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { toast } from '@/components/liquid-glass/glass-toast';
import type { DesktopPublicConfig, ThemeMode } from '../../electron/main/config.js';
import type { SaveSettingsPayload } from '../../electron/main/ipc.js';

interface SettingsPageProps {
  config: DesktopPublicConfig;
  onSaveSettings: (payload: SaveSettingsPayload) => Promise<void>;
  onStartOAuth: (provider: 'github' | 'google') => Promise<void>;
  onThemeChange: (theme: ThemeMode) => Promise<void>;
  onPickDirectory: () => Promise<string | null>;
}

const MODE_OPTIONS = [
  { value: 'local-dev', label: 'Local Dev Mode' },
  { value: 'cloud', label: 'Cloud Control Plane + Supabase' },
] as const;

const THEME_OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const;

export function SettingsPage({
  config,
  onSaveSettings,
  onStartOAuth,
  onThemeChange,
}: SettingsPageProps) {
  const [mode, setMode] = useState<'local-dev' | 'cloud'>(config.mode);
  const [controlPlaneUrl, setControlPlaneUrl] = useState(config.controlPlaneUrl);
  const [supabaseUrl, setSupabaseUrl] = useState(config.supabaseUrl);
  const [supabaseAnonKey, setSupabaseAnonKey] = useState(config.supabaseAnonKey);
  const [agyPath, setAgyPath] = useState(config.customPaths.antigravity ?? '');
  const [codexPath, setCodexPath] = useState(config.customPaths.codex ?? '');
  const [manualToken, setManualToken] = useState('');

  useEffect(() => {
    setMode(config.mode);
    setControlPlaneUrl(config.controlPlaneUrl);
    setSupabaseUrl(config.supabaseUrl);
    setSupabaseAnonKey(config.supabaseAnonKey);
    setAgyPath(config.customPaths.antigravity ?? '');
    setCodexPath(config.customPaths.codex ?? '');
  }, [config]);

  const handleSave = async () => {
    await onSaveSettings({
      mode,
      controlPlaneUrl:
        mode === 'local-dev' ? 'http://127.0.0.1:3100' : controlPlaneUrl.trim(),
      supabaseUrl: supabaseUrl.trim(),
      supabaseAnonKey: supabaseAnonKey.trim(),
      theme: config.theme,
      customPaths: {
        ...(agyPath.trim() ? { antigravity: agyPath.trim() } : {}),
        ...(codexPath.trim() ? { codex: codexPath.trim() } : {}),
      },
      ...(manualToken.trim() ? { authToken: manualToken.trim() } : {}),
    });
    setManualToken('');
    toast.success('Settings saved & local node updated');
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-auto pr-1">
      <div className="opc-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div>
          <div className="flex items-center gap-2">
            <HugeiconsIcon icon={Settings01Icon} size={18} />
            <h1 className="text-xl font-semibold tracking-tight">Settings & Cloud Connect</h1>
          </div>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Route 2 security invariant: the desktop app never stores Supabase database passwords—only your Control Plane URL and Auth JWT.
          </p>
        </div>

        <GlassActionButton
          size="md"
          material="tinted"
          className="bg-blue-600 text-white"
          pendingLabel="Saving…"
          successLabel="Saved"
          onAction={handleSave}
          onActionError={(err) =>
            toast.error(err instanceof Error ? err.message : 'Failed to save settings')
          }
        >
          Save Configuration
        </GlassActionButton>
      </div>

      {/* Control Plane & Supabase Auth */}
      <div className="opc-panel flex flex-col gap-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Control Plane Connection</h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              Switch between embedded Local Dev Control Plane and your hosted Cloud Control Plane backed by Supabase.
            </p>
          </div>
          <GlassTabs
            aria-label="Control Plane Mode"
            options={MODE_OPTIONS}
            value={mode}
            onValueChange={(next) => {
              setMode(next);
              if (next === 'local-dev') {
                setControlPlaneUrl('http://127.0.0.1:3100');
              }
            }}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--muted-foreground)]">
              Control Plane URL
            </label>
            <GlassInput
              value={controlPlaneUrl}
              onValueChange={setControlPlaneUrl}
              placeholder="https://api.opc.example.com"
              disabled={mode === 'local-dev'}
              size="md"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--muted-foreground)]">
              Supabase Project URL
            </label>
            <GlassInput
              value={supabaseUrl}
              onValueChange={setSupabaseUrl}
              placeholder="https://<project-ref>.supabase.co"
              size="md"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--muted-foreground)]">
              Supabase Anon Key (Public)
            </label>
            <GlassInput
              value={supabaseAnonKey}
              onValueChange={setSupabaseAnonKey}
              placeholder="eyJ..."
              size="md"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--muted-foreground)]">
              Bearer JWT Override (optional)
            </label>
            <GlassInput
              value={manualToken}
              onValueChange={setManualToken}
              placeholder={config.hasAuthToken ? 'Token stored in Keychain' : 'Paste JWT or sign in via OAuth'}
              size="md"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <GlassButton
            size="md"
            icon={<HugeiconsIcon icon={CloudIcon} />}
            onClick={async () => {
              try {
                await onStartOAuth('github');
                toast('Opened system browser for GitHub Sign-In (callback opc://auth/callback)');
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'OAuth launch failed');
              }
            }}
          >
            Sign in with GitHub (Browser)
          </GlassButton>
          <GlassButton
            size="md"
            icon={<HugeiconsIcon icon={CloudIcon} />}
            onClick={async () => {
              try {
                await onStartOAuth('google');
                toast('Opened system browser for Google Sign-In (callback opc://auth/callback)');
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'OAuth launch failed');
              }
            }}
          >
            Sign in with Google (Browser)
          </GlassButton>
        </div>
      </div>

      {/* Local Harness Paths & Appearance */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="opc-panel flex flex-col gap-3 rounded-2xl p-5">
          <div className="flex items-center gap-2">
            <HugeiconsIcon icon={Folder01Icon} size={16} />
            <h2 className="text-base font-semibold">Local Harness Binaries</h2>
          </div>
          <p className="text-xs text-[var(--muted-foreground)]">
            Leave empty to auto-discover from your login shell PATH.
          </p>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--muted-foreground)]">
              Antigravity (agy) Binary Path
            </label>
            <GlassInput
              value={agyPath}
              onValueChange={setAgyPath}
              placeholder="/Users/.../.local/bin/agy"
              size="md"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--muted-foreground)]">
              Codex Binary Path
            </label>
            <GlassInput
              value={codexPath}
              onValueChange={setCodexPath}
              placeholder="/opt/homebrew/bin/codex"
              size="md"
            />
          </div>
        </div>

        <div className="opc-panel flex flex-col justify-between gap-4 rounded-2xl p-5">
          <div>
            <h2 className="text-base font-semibold">Appearance</h2>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Synchronizes native macOS window appearance, CSS <span className="font-mono">color-scheme</span>, and Liquid Glass refraction surfaces.
            </p>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium">Theme</span>
            <GlassTabs
              aria-label="Color Theme"
              options={THEME_OPTIONS}
              value={config.theme}
              onValueChange={(next) => {
                void onThemeChange(next);
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
