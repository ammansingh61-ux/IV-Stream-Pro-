import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Loader2,
  MoreVertical,
  Pencil,
  RefreshCw,
  Server,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  connectXtreamPortal,
  fetchXtreamAccountInfo,
  fetchXtreamAllStreams,
  parseM3USource,
} from '../services/iptvService';
import type {
  MediaItem,
  PlaylistProfile,
  XtreamServerInfo,
  XtreamUserInfo,
} from '../types/iptv';

type ModalTab = 'xtream' | 'm3u_url' | 'm3u_file' | 'manage';

interface PlaylistModalProps {
  initialTab: ModalTab;
  playlists: PlaylistProfile[];
  activePlaylistId: string;
  onClose: () => void;
  onPlaylistAdded: (profile: PlaylistProfile, items: MediaItem[]) => void;
  onPlaylistUpdated: (profile: PlaylistProfile, items?: MediaItem[]) => void;
  onStartXtreamConnect: (payload: {
    name: string;
    serverUrl: string;
    username: string;
    password: string;
    useProxy: boolean;
  }) => void;
  onStartM3uUrlConnect: (payload: {
    name: string;
    url: string;
    epgUrl?: string;
    useProxy: boolean;
  }) => void;
  onStartM3uFileConnect: (payload: {
    name: string;
    content: string;
    useProxy: boolean;
  }) => void;
  onForceUpdatePlaylist?: (playlist: PlaylistProfile) => void;
  onSwitchPlaylist: (playlistId: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onToggleProxy: (playlistId: string) => void;
  defaultProxyEnabled?: boolean;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
}

function formatExpiry(exp?: string): string {
  if (!exp) return 'Unlimited';
  const num = Number(exp);
  if (!Number.isFinite(num) || num <= 0) return 'Unlimited';
  const d = new Date(num * 1000);
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatLastUpdated(ts?: number): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return 'Not synced yet';
  const d = new Date(ts);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const hh = p2(d.getHours());
  const mm = p2(d.getMinutes());
  const ss = p2(d.getSeconds());
  const dd = p2(d.getDate());
  const mo = p2(d.getMonth() + 1);
  const yyyy = d.getFullYear();
  return `Last updated at ${hh}:${mm}:${ss} ${dd}/${mo}/${yyyy}`;
}

export function PlaylistModal({
  initialTab,
  playlists,
  activePlaylistId,
  onClose,
  onPlaylistAdded,
  onPlaylistUpdated,
  onStartXtreamConnect,
  onStartM3uUrlConnect,
  onStartM3uFileConnect,
  onForceUpdatePlaylist,
  onSwitchPlaylist,
  onDeletePlaylist,
  onToggleProxy,
  defaultProxyEnabled = true,
  onRegisterBackHandler,
}: PlaylistModalProps) {
  const isNative = Capacitor.isNativePlatform();
  const defaultProxyState = isNative ? false : defaultProxyEnabled;

  const [tab, setTab] = useState<ModalTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Xtream form state
  const [xtreamName, setXtreamName] = useState('');
  const [xtreamServer, setXtreamServer] = useState('');
  const [xtreamUser, setXtreamUser] = useState('');
  const [xtreamPass, setXtreamPass] = useState('');
  const [xtreamProxy, setXtreamProxy] = useState(defaultProxyState);

  // M3U URL form state
  const [m3uName, setM3uName] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uEpgUrl, setM3uEpgUrl] = useState('');
  const [m3uProxy, setM3uProxy] = useState(defaultProxyState);

  // M3U File / Paste state
  const [fileNameLabel, setFileNameLabel] = useState('');
  const [rawM3uText, setRawM3uText] = useState('');
  const [fileProxy, setFileProxy] = useState(defaultProxyState);

  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionSheetPlaylistId, setActionSheetPlaylistId] = useState<string | null>(null);
  const [subscriptionModalPlaylist, setSubscriptionModalPlaylist] =
    useState<PlaylistProfile | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);
  const [subscriptionError, setSubscriptionError] = useState<string | null>(null);
  const [subscriptionAccount, setSubscriptionAccount] = useState<XtreamUserInfo | null>(null);
  const [subscriptionServer, setSubscriptionServer] = useState<XtreamServerInfo | null>(null);

  // Edit playlist state
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editServer, setEditServer] = useState('');
  const [editUser, setEditUser] = useState('');
  const [editPass, setEditPass] = useState('');
  const [editShowPass, setEditShowPass] = useState(false);
  const [editM3uUrl, setEditM3uUrl] = useState('');
  const [editEpgUrl, setEditEpgUrl] = useState('');
  const [editRawM3uText, setEditRawM3uText] = useState('');
  const [editProxy, setEditProxy] = useState(true);
  const [editResync, setEditResync] = useState(false);

  const editingPlaylist = editingPlaylistId
    ? playlists.find((p) => p.id === editingPlaylistId) || null
    : null;

  useEffect(() => {
    if (!onRegisterBackHandler) return;
    onRegisterBackHandler(() => {
      if (subscriptionModalPlaylist) {
        setSubscriptionModalPlaylist(null);
        return true;
      }
      if (confirmDeleteId) {
        setConfirmDeleteId(null);
        return true;
      }
      if (actionSheetPlaylistId) {
        setActionSheetPlaylistId(null);
        return true;
      }
      if (editingPlaylistId) {
        setEditingPlaylistId(null);
        setError(null);
        setStatusMessage(null);
        return true;
      }
      return false;
    });
    return () => onRegisterBackHandler(null);
  }, [
    actionSheetPlaylistId,
    confirmDeleteId,
    editingPlaylistId,
    onRegisterBackHandler,
    subscriptionModalPlaylist,
  ]);

  const startEditingPlaylist = (pl: PlaylistProfile) => {
    setError(null);
    setStatusMessage(null);
    setEditingPlaylistId(pl.id);
    setEditName(pl.name);
    setEditServer(pl.serverUrl || '');
    setEditUser(pl.username || '');
    setEditPass(pl.password || '');
    setEditShowPass(false);
    setEditM3uUrl(pl.m3uUrl || '');
    setEditEpgUrl(pl.epgUrl || '');
    setEditRawM3uText('');
    setEditProxy(pl.useProxy);
    setEditResync(false);
  };

  const handleXtreamSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const serverUrl = xtreamServer.trim();
    const username = xtreamUser.trim();
    const password = xtreamPass.trim();
    if (!serverUrl || !username || !password) {
      setError('Server URL, username, and password are required.');
      return;
    }
    onStartXtreamConnect({
      name: xtreamName.trim(),
      serverUrl,
      username,
      password,
      useProxy: xtreamProxy,
    });
    onClose();
  };

  const handleM3uUrlSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const url = m3uUrl.trim();
    if (!url) {
      setError('M3U playlist URL is required.');
      return;
    }
    onStartM3uUrlConnect({
      name: m3uName.trim(),
      url,
      epgUrl: m3uEpgUrl.trim() || undefined,
      useProxy: m3uProxy,
    });
    onClose();
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!fileNameLabel) {
      setFileNameLabel(file.name.replace(/\.(m3u8?|txt)$/i, ''));
    }
    const text = await file.text();
    setRawM3uText(text);
  };

  const handleM3uFileSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!rawM3uText.trim()) {
      setError('Please select an M3U file or paste playlist content.');
      return;
    }
    onStartM3uFileConnect({
      name: fileNameLabel.trim() || 'Local M3U List',
      content: rawM3uText,
      useProxy: fileProxy,
    });
    onClose();
  };

  const openSubscriptionInfo = async (pl: PlaylistProfile) => {
    setActionSheetPlaylistId(null);
    setConfirmDeleteId(null);
    setSubscriptionModalPlaylist(pl);
    setSubscriptionAccount(pl.accountInfo || null);
    setSubscriptionServer(pl.serverInfo || null);
    setSubscriptionError(null);

    if (pl.sourceType === 'xtream' && pl.serverUrl && pl.username && pl.password) {
      setSubscriptionLoading(true);
      try {
        const res = await fetchXtreamAccountInfo(pl);
        setSubscriptionAccount(res.accountInfo);
        setSubscriptionServer(res.serverInfo);
        onPlaylistUpdated({
          ...pl,
          accountInfo: res.accountInfo,
          serverInfo: res.serverInfo,
        });
      } catch (err) {
        setSubscriptionError(
          err instanceof Error ? err.message : 'Could not fetch live subscription info.'
        );
      } finally {
        setSubscriptionLoading(false);
      }
    }
  };

  const handleRefreshPlaylist = async (pl: PlaylistProfile) => {
    if (pl.sourceType === 'starter' || pl.sourceType === 'm3u_file') return;
    setError(null);
    setRefreshingId(pl.id);
    try {
      if (pl.sourceType === 'm3u_url' && pl.m3uUrl) {
        const parsed = await parseM3USource({ url: pl.m3uUrl, playlistId: pl.id });
        onPlaylistUpdated(
          {
            ...pl,
            lastSynced: Date.now(),
            categories: parsed.categories,
            counts: parsed.counts,
          },
          parsed.items
        );
      } else if (pl.sourceType === 'xtream' && pl.serverUrl && pl.username && pl.password) {
        const conn = await connectXtreamPortal({
          serverUrl: pl.serverUrl,
          username: pl.username,
          password: pl.password,
        });
        const updatedBase: PlaylistProfile = {
          ...pl,
          accountInfo: conn.accountInfo,
          serverInfo: conn.serverInfo,
          categories: conn.categories,
          lastSynced: Date.now(),
        };
        const { items, categories } = await fetchXtreamAllStreams(updatedBase);
        onPlaylistUpdated(
          {
            ...updatedBase,
            categories,
            counts: {
              live: items.filter((i) => i.type === 'live').length,
              movie: items.filter((i) => i.type === 'movie').length,
              series: items.filter((i) => i.type === 'series').length,
              sports: items.filter((i) => i.isSports).length,
            },
          },
          items
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh playlist.');
    } finally {
      setRefreshingId(null);
    }
  };

  const handleEditFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!editName.trim()) {
      setEditName(file.name.replace(/\.(m3u8?|txt)$/i, ''));
    }
    const text = await file.text();
    setEditRawM3uText(text);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPlaylist) return;
    setError(null);
    setStatusMessage(null);
    setLoading(true);

    try {
      const nextName = editName.trim() || editingPlaylist.name;

      if (editingPlaylist.sourceType === 'xtream') {
        const nextServer = editServer.trim();
        const nextUser = editUser.trim();
        const nextPass = editPass.trim();
        const credsChanged =
          nextServer !== (editingPlaylist.serverUrl || '') ||
          nextUser !== (editingPlaylist.username || '') ||
          nextPass !== (editingPlaylist.password || '');

        if (credsChanged || editResync) {
          setStatusMessage('Re-authenticating and syncing Xtream streams...');
          const conn = await connectXtreamPortal({
            serverUrl: nextServer,
            username: nextUser,
            password: nextPass,
          });
          const updatedBase: PlaylistProfile = {
            ...editingPlaylist,
            name: nextName,
            serverUrl: conn.normalizedServerUrl,
            username: nextUser,
            password: nextPass,
            useProxy: editProxy,
            accountInfo: conn.accountInfo,
            serverInfo: conn.serverInfo,
            categories: conn.categories,
            lastSynced: Date.now(),
          };
          const { items, categories } = await fetchXtreamAllStreams(updatedBase);
          onPlaylistUpdated(
            {
              ...updatedBase,
              categories,
              counts: {
                live: items.filter((i) => i.type === 'live').length,
                movie: items.filter((i) => i.type === 'movie').length,
                series: items.filter((i) => i.type === 'series').length,
                sports: items.filter((i) => i.isSports).length,
              },
            },
            items
          );
        } else {
          onPlaylistUpdated({
            ...editingPlaylist,
            name: nextName,
            useProxy: editProxy,
          });
        }
      } else if (editingPlaylist.sourceType === 'm3u_url') {
        const nextUrl = editM3uUrl.trim();
        const urlChanged = nextUrl !== (editingPlaylist.m3uUrl || '');
        if (urlChanged || editResync) {
          setStatusMessage('Fetching and parsing updated M3U playlist...');
          const parsed = await parseM3USource({
            url: nextUrl,
            playlistId: editingPlaylist.id,
          });
          onPlaylistUpdated(
            {
              ...editingPlaylist,
              name: nextName,
              m3uUrl: nextUrl,
              epgUrl: editEpgUrl.trim() || undefined,
              useProxy: editProxy,
              lastSynced: Date.now(),
              categories: parsed.categories,
              counts: parsed.counts,
            },
            parsed.items
          );
        } else {
          onPlaylistUpdated({
            ...editingPlaylist,
            name: nextName,
            epgUrl: editEpgUrl.trim() || undefined,
            useProxy: editProxy,
          });
        }
      } else if (editingPlaylist.sourceType === 'm3u_file') {
        if (editRawM3uText.trim().length > 0) {
          setStatusMessage('Parsing updated M3U channels and categories...');
          const parsed = await parseM3USource({
            content: editRawM3uText,
            playlistId: editingPlaylist.id,
          });
          onPlaylistUpdated(
            {
              ...editingPlaylist,
              name: nextName,
              useProxy: editProxy,
              lastSynced: Date.now(),
              categories: parsed.categories,
              counts: parsed.counts,
            },
            parsed.items
          );
        } else {
          onPlaylistUpdated({
            ...editingPlaylist,
            name: nextName,
            useProxy: editProxy,
          });
        }
      } else {
        onPlaylistUpdated({
          ...editingPlaylist,
          name: nextName,
          useProxy: editProxy,
        });
      }

      setEditingPlaylistId(null);
      setStatusMessage(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save playlist changes.');
      setStatusMessage(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm ${
        isNative ? 'pt-8 p-0 sm:p-4' : 'p-0 sm:p-4'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="iMStream — Connect Streaming Source"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-white/10 bg-[#0D1017] shadow-2xl">
        {/* Compact Top Bar: Tabs + Close (X) */}
        <div className="flex items-center justify-between gap-2 border-b border-white/8 bg-[#090B10] px-4 py-2.5">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {[
              { id: 'xtream' as ModalTab, label: 'Xtream Codes', icon: Server },
              { id: 'm3u_url' as ModalTab, label: 'M3U URL', icon: Globe },
              { id: 'm3u_file' as ModalTab, label: 'Upload / Paste M3U', icon: FileText },
              {
                id: 'manage' as ModalTab,
                label: `Saved (${playlists.length})`,
                icon: CheckCircle2,
              },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setEditingPlaylistId(null);
                    setConfirmDeleteId(null);
                    setError(null);
                    setStatusMessage(null);
                  }}
                  className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'bg-[#121621] text-slate-300 hover:bg-[#191F2E]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 pt-5 pb-16 sm:px-6 sm:pt-6 space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
              {error}
            </div>
          )}

          {statusMessage && !error && (
            <div className="flex items-center gap-2.5 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-sm text-blue-300">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {tab === 'xtream' && (
            <form onSubmit={handleXtreamSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Playlist Name
                </label>
                <input
                  type="text"
                  value={xtreamName}
                  onChange={(e) => setXtreamName(e.target.value)}
                  placeholder="My IPTV Portal"
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Server URL (Host &amp; Port)
                </label>
                <input
                  type="text"
                  required
                  value={xtreamServer}
                  onChange={(e) => setXtreamServer(e.target.value)}
                  placeholder="http://example-iptv.com:8080"
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 font-mono text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Username
                  </label>
                  <input
                    type="text"
                    required
                    value={xtreamUser}
                    onChange={(e) => setXtreamUser(e.target.value)}
                    placeholder="username"
                    className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    value={xtreamPass}
                    onChange={(e) => setXtreamPass(e.target.value)}
                    placeholder="password"
                    className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex items-start gap-3 rounded-xl border border-white/8 bg-[#10141D] p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={xtreamProxy}
                  onChange={(e) => setXtreamProxy(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-white/20 bg-[#0B0E14] text-blue-600 focus:ring-blue-500"
                />
                <div className="text-xs">
                  <span className="font-semibold text-white">
                    Enable Built-in Stream Proxy (Recommended)
                  </span>
                  <p className="mt-0.5 text-slate-400">
                    Routes HTTP &amp; CORS-restricted streams through the server so they play reliably in the browser.
                  </p>
                </div>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
              >
                {loading ? 'Connecting & Syncing Categories...' : 'Connect Xtream Codes'}
              </button>
            </form>
          )}

          {tab === 'm3u_url' && (
            <form onSubmit={handleM3uUrlSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Playlist Name
                </label>
                <input
                  type="text"
                  value={m3uName}
                  onChange={(e) => setM3uName(e.target.value)}
                  placeholder="Living Room M3U"
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  M3U / M3U8 Playlist URL
                </label>
                <input
                  type="url"
                  required
                  value={m3uUrl}
                  onChange={(e) => setM3uUrl(e.target.value)}
                  placeholder="https://example.com/playlist.m3u8"
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 font-mono text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  XMLTV EPG URL (Optional)
                </label>
                <input
                  type="url"
                  value={m3uEpgUrl}
                  onChange={(e) => setM3uEpgUrl(e.target.value)}
                  placeholder="https://example.com/epg.xml"
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 font-mono text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <label className="flex items-start gap-3 rounded-xl border border-white/8 bg-[#10141D] p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={m3uProxy}
                  onChange={(e) => setM3uProxy(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-white/20 bg-[#0B0E14] text-blue-600 focus:ring-blue-500"
                />
                <div className="text-xs">
                  <span className="font-semibold text-white">
                    Enable Built-in Stream Proxy
                  </span>
                  <p className="mt-0.5 text-slate-400">
                    Automatically proxies stream playback to prevent browser CORS or mixed-content blocks.
                  </p>
                </div>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
              >
                {loading ? 'Fetching & Parsing M3U...' : 'Import M3U Playlist'}
              </button>
            </form>
          )}

          {tab === 'm3u_file' && (
            <form onSubmit={handleM3uFileSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Playlist Name
                </label>
                <input
                  type="text"
                  value={fileNameLabel}
                  onChange={(e) => setFileNameLabel(e.target.value)}
                  placeholder="Custom Channels List"
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-[#10141D] p-5 text-center cursor-pointer hover:border-blue-500/50 transition-colors">
                  <Upload className="h-6 w-6 text-blue-400 mb-2" />
                  <span className="text-sm font-semibold text-white">
                    Choose .m3u or .m3u8 file
                  </span>
                  <span className="mt-0.5 text-xs text-slate-400">
                    Or paste raw #EXTM3U playlist lines below
                  </span>
                  <input
                    type="file"
                    accept=".m3u,.m3u8,.txt"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Raw M3U Content
                </label>
                <textarea
                  rows={5}
                  required
                  value={rawM3uText}
                  onChange={(e) => setRawM3uText(e.target.value)}
                  placeholder={'#EXTM3U\n#EXTINF:-1 group-title="News",Sample Channel\nhttps://example.com/live.m3u8'}
                  className="w-full rounded-xl border border-white/10 bg-[#121620] p-3 font-mono text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <label className="flex items-start gap-3 rounded-xl border border-white/8 bg-[#10141D] p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fileProxy}
                  onChange={(e) => setFileProxy(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-white/20 bg-[#0B0E14] text-blue-600 focus:ring-blue-500"
                />
                <div className="text-xs">
                  <span className="font-semibold text-white">
                    Enable Built-in Stream Proxy
                  </span>
                  <p className="mt-0.5 text-slate-400">
                    Recommended when playing external IPTV HTTP/HLS feeds inside the web player.
                  </p>
                </div>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
              >
                {loading ? 'Parsing Channels...' : 'Parse & Load Playlist'}
              </button>
            </form>
          )}

          {tab === 'manage' && editingPlaylist && (
            <form onSubmit={handleEditSubmit} className="space-y-4">
              <div className="flex items-center justify-between gap-3 border-b border-white/8 pb-3">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlaylistId(null);
                    setError(null);
                    setStatusMessage(null);
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#121620] px-3 text-xs font-semibold text-slate-200 hover:bg-[#191F2E]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to Saved</span>
                </button>
                <span className="text-xs font-medium text-slate-400">
                  {editingPlaylist.sourceType === 'xtream'
                    ? 'Edit Xtream Codes'
                    : editingPlaylist.sourceType === 'm3u_url'
                      ? 'Edit M3U URL'
                      : editingPlaylist.sourceType === 'm3u_file'
                        ? 'Edit M3U File'
                        : 'Edit Playlist'}
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Playlist Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="My IPTV Playlist"
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {editingPlaylist.sourceType === 'xtream' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Server URL (Host &amp; Port)
                    </label>
                    <input
                      type="text"
                      required
                      value={editServer}
                      onChange={(e) => setEditServer(e.target.value)}
                      placeholder="http://example-iptv.com:8080"
                      className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 font-mono text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Username
                      </label>
                      <input
                        type="text"
                        required
                        value={editUser}
                        onChange={(e) => setEditUser(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          type={editShowPass ? 'text' : 'password'}
                          required
                          value={editPass}
                          onChange={(e) => setEditPass(e.target.value)}
                          className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] pl-3.5 pr-11 text-sm text-white focus:border-blue-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setEditShowPass((s) => !s)}
                          aria-label={editShowPass ? 'Hide password' : 'Show password'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-white"
                        >
                          {editShowPass ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {editingPlaylist.sourceType === 'm3u_url' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      M3U / M3U8 Playlist URL
                    </label>
                    <input
                      type="url"
                      required
                      value={editM3uUrl}
                      onChange={(e) => setEditM3uUrl(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 font-mono text-sm text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      XMLTV EPG URL (Optional)
                    </label>
                    <input
                      type="url"
                      value={editEpgUrl}
                      onChange={(e) => setEditEpgUrl(e.target.value)}
                      placeholder="https://example.com/epg.xml"
                      className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-3.5 font-mono text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </>
              )}

              {editingPlaylist.sourceType === 'm3u_file' && (
                <div className="space-y-3">
                  <label className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-[#10141D] p-4 text-center cursor-pointer hover:border-blue-500/50 transition-colors">
                    <Upload className="h-5 w-5 text-blue-400 mb-1.5" />
                    <span className="text-xs font-semibold text-white">
                      Upload new .m3u / .m3u8 file (optional)
                    </span>
                    <span className="mt-0.5 text-[11px] text-slate-400">
                      Leave empty to keep your existing channels
                    </span>
                    <input
                      type="file"
                      accept=".m3u,.m3u8,.txt"
                      onChange={handleEditFileChange}
                      className="hidden"
                    />
                  </label>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Or Paste Replacement M3U Content (Optional)
                    </label>
                    <textarea
                      rows={4}
                      value={editRawM3uText}
                      onChange={(e) => setEditRawM3uText(e.target.value)}
                      placeholder="Leave blank to keep existing channels..."
                      className="w-full rounded-xl border border-white/10 bg-[#121620] p-3 font-mono text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <label className="flex items-start gap-3 rounded-xl border border-white/8 bg-[#10141D] p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editProxy}
                  onChange={(e) => setEditProxy(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-white/20 bg-[#0B0E14] text-blue-600 focus:ring-blue-500"
                />
                <div className="text-xs">
                  <span className="font-semibold text-white">
                    Enable Built-in Stream Proxy
                  </span>
                  <p className="mt-0.5 text-slate-400">
                    Routes HTTP and CORS-restricted streams through the server proxy.
                  </p>
                </div>
              </label>

              {(editingPlaylist.sourceType === 'xtream' ||
                editingPlaylist.sourceType === 'm3u_url') && (
                <label className="flex items-start gap-3 rounded-xl border border-white/8 bg-[#10141D] p-3.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editResync}
                    onChange={(e) => setEditResync(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-white/20 bg-[#0B0E14] text-blue-600 focus:ring-blue-500"
                  />
                  <div className="text-xs">
                    <span className="font-semibold text-white">
                      Re-sync channels &amp; categories on save
                    </span>
                    <p className="mt-0.5 text-slate-400">
                      Automatically runs if server URL, username, or password changed.
                    </p>
                  </div>
                </label>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlaylistId(null);
                    setError(null);
                    setStatusMessage(null);
                  }}
                  className="min-h-[44px] rounded-xl border border-white/10 bg-[#121620] px-4 text-sm font-semibold text-slate-300 hover:bg-[#191F2E]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="min-h-[44px] rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                >
                  {loading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          )}

          {tab === 'manage' && !editingPlaylist && (
            <div className="space-y-3">
              {playlists.map((pl) => {
                const isActive = pl.id === activePlaylistId;
                const typeCode =
                  pl.sourceType === 'xtream'
                    ? 'API'
                    : pl.sourceType === 'starter'
                      ? 'DEMO'
                      : 'M3U';
                const subtitleText =
                  pl.sourceType === 'xtream'
                    ? `Username: ${pl.username || 'N/A'}`
                    : pl.sourceType === 'm3u_url'
                      ? 'Source: M3U URL'
                      : pl.sourceType === 'm3u_file'
                        ? 'Source: Local File'
                        : 'Source: Starter Feed';

                return (
                  <div
                    key={pl.id}
                    onClick={() => {
                      if (!isActive) {
                        onSwitchPlaylist(pl.id);
                      }
                      onClose();
                    }}
                    className={`cursor-pointer rounded-2xl border p-4 transition-colors ${
                      isActive
                        ? 'border-blue-500/50 bg-[#121928]'
                        : 'border-white/8 bg-[#121620] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <div
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border font-mono text-xs font-bold tracking-wider ${
                            pl.sourceType === 'xtream'
                              ? 'border-blue-500/35 bg-blue-600/18 text-blue-300'
                              : 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {typeCode}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <h3 className="truncate font-display text-base font-bold text-white">
                              {pl.name}
                            </h3>
                            {isActive && (
                              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-slate-400">{subtitleText}</p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(null);
                          setActionSheetPlaylistId(pl.id);
                        }}
                        aria-label={`Playlist options for ${pl.name}`}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
                      >
                        <MoreVertical className="h-5 w-5" />
                      </button>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-2.5 text-[11px] font-mono text-slate-400 tabular-nums">
                      <span>{formatLastUpdated(pl.lastSynced)}</span>
                      <span>
                        {pl.counts.live} Live · {pl.counts.movie} Movies · {pl.counts.series} Series
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom-Sheet Action Drawer on Three-Dots Tap */}
      {(() => {
        const sheetPlaylist = actionSheetPlaylistId
          ? playlists.find((p) => p.id === actionSheetPlaylistId) || null
          : null;
        if (!sheetPlaylist) return null;
        const canSync =
          sheetPlaylist.sourceType === 'xtream' || sheetPlaylist.sourceType === 'm3u_url';
        const canRemove = sheetPlaylist.sourceType !== 'starter' || playlists.length > 1;
        const isRefreshing = refreshingId === sheetPlaylist.id;

        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setActionSheetPlaylistId(null);
                setConfirmDeleteId(null);
              }
            }}
            className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4"
          >
            <div
              className={`w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-white/12 bg-[#131722] px-5 pt-4 shadow-2xl ${
                isNative ? 'pb-14' : 'pb-8'
              }`}
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15 sm:hidden" />
              <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div className="min-w-0">
                  <h3 className="truncate font-display text-base font-bold text-white">
                    {sheetPlaylist.name}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {sheetPlaylist.sourceType === 'xtream'
                      ? `Xtream API · ${sheetPlaylist.username || ''}`
                      : sheetPlaylist.sourceType === 'm3u_url'
                        ? 'M3U Playlist URL'
                        : 'Local M3U Playlist'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActionSheetPlaylistId(null);
                    setConfirmDeleteId(null);
                  }}
                  aria-label="Close actions"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-2 space-y-1">
                {canSync && (
                  <button
                    type="button"
                    disabled={isRefreshing}
                    onClick={() => {
                      setActionSheetPlaylistId(null);
                      if (onForceUpdatePlaylist) {
                        onForceUpdatePlaylist(sheetPlaylist);
                        onClose();
                      } else {
                        void handleRefreshPlaylist(sheetPlaylist);
                      }
                    }}
                    className="flex w-full min-h-[48px] items-center gap-3.5 rounded-xl px-3.5 text-left text-sm font-semibold text-white hover:bg-white/8 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-4 w-4 text-blue-400 ${isRefreshing ? 'animate-spin' : ''}`}
                    />
                    <span>Force Update</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setActionSheetPlaylistId(null);
                    setConfirmDeleteId(null);
                    startEditingPlaylist(sheetPlaylist);
                  }}
                  className="flex w-full min-h-[48px] items-center gap-3.5 rounded-xl px-3.5 text-left text-sm font-semibold text-white hover:bg-white/8"
                >
                  <Pencil className="h-4 w-4 text-slate-300" />
                  <span>Edit Playlist</span>
                </button>

                <button
                  type="button"
                  onClick={() => void openSubscriptionInfo(sheetPlaylist)}
                  className="flex w-full min-h-[48px] items-center gap-3.5 rounded-xl px-3.5 text-left text-sm font-semibold text-white hover:bg-white/8"
                >
                  <AlertCircle className="h-4 w-4 text-emerald-400" />
                  <span>Subscription Info</span>
                </button>

                {canRemove && (
                  <div className="mt-2 border-t border-white/10 pt-2">
                    {confirmDeleteId === sheetPlaylist.id ? (
                      <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 space-y-2.5">
                        <p className="text-xs font-medium text-rose-200">
                          Remove &ldquo;{sheetPlaylist.name}&rdquo; and delete all its cached channels, movies, and series?
                        </p>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[38px] rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-semibold text-slate-300 hover:bg-white/10"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeletePlaylist(sheetPlaylist.id);
                              setConfirmDeleteId(null);
                              setActionSheetPlaylistId(null);
                            }}
                            className="min-h-[38px] rounded-lg bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-500"
                          >
                            Confirm Remove
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(sheetPlaylist.id)}
                        className="flex w-full min-h-[48px] items-center gap-3.5 rounded-xl px-3.5 text-left text-sm font-semibold text-rose-400 hover:bg-rose-500/12"
                      >
                        <Trash2 className="h-4 w-4 text-rose-400" />
                        <span>Remove Playlist</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Subscription Info Popup */}
      {subscriptionModalPlaylist && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setSubscriptionModalPlaylist(null);
          }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-3xl border border-white/12 bg-[#121620] p-5 text-white shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Subscription Info
                </h3>
                <p className="text-xs text-slate-400">{subscriptionModalPlaylist.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setSubscriptionModalPlaylist(null)}
                aria-label="Close subscription info"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {subscriptionLoading && (
              <div className="flex items-center gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 px-3.5 py-2.5 text-xs text-blue-300">
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span>Refreshing account details from Xtream server...</span>
              </div>
            )}

            {subscriptionError && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                {subscriptionError}
              </div>
            )}

            {subscriptionAccount ? (
              <div className="divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#0D1017] text-xs">
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-slate-400">Status</span>
                  <span
                    className={`font-semibold ${
                      subscriptionAccount.status.toLowerCase() === 'active'
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {subscriptionAccount.status}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-slate-400">Username</span>
                  <span className="font-mono text-white">{subscriptionAccount.username}</span>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-slate-400">Expiration Date</span>
                  <span className="font-mono tabular-nums text-white">
                    {formatExpiry(subscriptionAccount.expDate)}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-slate-400">Connections</span>
                  <span className="font-mono tabular-nums text-white">
                    {subscriptionAccount.activeCons || '0'} /{' '}
                    {subscriptionAccount.maxConnections || '1'}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-slate-400">Account Created</span>
                  <span className="font-mono tabular-nums text-white">
                    {subscriptionAccount.createdAt
                      ? formatExpiry(subscriptionAccount.createdAt)
                      : 'N/A'}
                  </span>
                </div>
                {subscriptionServer?.timezone && (
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-slate-400">Server Timezone</span>
                    <span className="font-mono text-slate-300">
                      {subscriptionServer.timezone}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[#0D1017] p-4 text-xs text-slate-300 space-y-1.5">
                <p>
                  <span className="text-slate-400">Playlist Type:</span>{' '}
                  {subscriptionModalPlaylist.sourceType.toUpperCase()}
                </p>
                <p>
                  <span className="text-slate-400">Items Loaded:</span>{' '}
                  {subscriptionModalPlaylist.counts.live} Live ·{' '}
                  {subscriptionModalPlaylist.counts.movie} Movies ·{' '}
                  {subscriptionModalPlaylist.counts.series} Series
                </p>
                <p className="text-slate-400 pt-1">
                  Subscription expiration &amp; connection limits are only provided by Xtream Codes API portals.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setSubscriptionModalPlaylist(null)}
              className="w-full min-h-[44px] rounded-xl bg-blue-600 text-sm font-semibold text-white hover:bg-blue-500"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
