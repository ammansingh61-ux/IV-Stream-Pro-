export type DiagnosticLevel = 'error' | 'warn' | 'info';

export interface DiagnosticLogEntry {
  id: string;
  timestamp: number;
  level: DiagnosticLevel;
  source: string;
  message: string;
  details?: string;
}

const MAX_LOGS = 50;
let initialized = false;
let seq = 0;
let lastActiveEngineLabel = 'Standby (Exo/HLS/TS)';
const logs: DiagnosticLogEntry[] = [];
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

function formatUnknown(val: unknown): string {
  if (val instanceof Error) {
    return val.stack ? `${val.message}\n${val.stack}` : val.message;
  }
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export function logDiagnostic(
  level: DiagnosticLevel,
  source: string,
  message: string,
  details?: string
): void {
  const cleanMsg = message.trim().slice(0, 500);
  const cleanDetails = details ? details.trim().slice(0, 1200) : undefined;
  const entry: DiagnosticLogEntry = {
    id: `diag-${Date.now()}-${++seq}`,
    timestamp: Date.now(),
    level,
    source,
    message: cleanMsg,
    details: cleanDetails,
  };
  logs.unshift(entry);
  if (logs.length > MAX_LOGS) {
    logs.length = MAX_LOGS;
  }
  notifyListeners();
}

export function getDiagnosticLogs(): DiagnosticLogEntry[] {
  return [...logs];
}

export function clearDiagnosticLogs(): void {
  logs.length = 0;
  notifyListeners();
}

export function subscribeDiagnosticLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setLastActiveEngineLabel(label: string): void {
  if (label && label !== lastActiveEngineLabel) {
    lastActiveEngineLabel = label;
    notifyListeners();
  }
}

export function getLastActiveEngineLabel(): string {
  return lastActiveEngineLabel;
}

export function initDiagnostics(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const originalConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    originalConsoleError(...args);
    try {
      const text = args.map((a) => formatUnknown(a)).join(' ');
      if (text) {
        logDiagnostic('error', 'console.error', text);
      }
    } catch {
      // Never throw inside console wrapper
    }
  };

  window.addEventListener('error', (event) => {
    const errMsg = event.message || (event.error instanceof Error ? event.error.message : 'Uncaught window error');
    const loc = event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined;
    logDiagnostic('error', 'window.onerror', errMsg, loc);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    logDiagnostic('error', 'unhandledrejection', msg, formatUnknown(reason));
  });

  logDiagnostic('info', 'startup', 'NexaPlay diagnostics initialized');
}

export function buildDiagnosticReport(params: {
  platformLabel: string;
  capacitorHttpLabel: string;
  activeEngine: string;
  playlistName: string;
  playlistType: string;
  counts: {
    live: number;
    movieCategories: number;
    movies: number;
    series: number;
    epgCached: number;
  };
}): string {
  const header = [
    '=== NexaPlay Diagnostic Report ===',
    `Generated: ${new Date().toISOString()}`,
    `Platform: ${params.platformLabel}`,
    `HTTP Transport: ${params.capacitorHttpLabel}`,
    `Active Player Engine: ${params.activeEngine}`,
    `Active Playlist: ${params.playlistName} (${params.playlistType})`,
    `Cached Counts: Live=${params.counts.live}, MovieCategories=${params.counts.movieCategories}, Movies=${params.counts.movies}, Series=${params.counts.series}, EPGChannels=${params.counts.epgCached}`,
    `User Agent: ${typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown'}`,
    '',
    `=== Error & Event Log (${logs.length} entries) ===`,
  ];

  const logLines =
    logs.length === 0
      ? ['(No errors or warnings recorded)']
      : logs.map((entry) => {
          const ts = new Date(entry.timestamp).toISOString();
          const detailPart = entry.details ? `\n  details: ${entry.details}` : '';
          return `[${ts}] [${entry.level.toUpperCase()}] [${entry.source}] ${entry.message}${detailPart}`;
        });

  return [...header, ...logLines].join('\n');
}
