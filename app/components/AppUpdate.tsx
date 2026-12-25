import { useEffect, useRef, useState } from 'react';
import { RefreshCw, Download, Check, AlertTriangle } from 'lucide-react';
import { useSocket } from '../contexts/QueueContext';

type UpdateInfo = {
    available: boolean;
    reason?: string;
    branch?: string;
    commit?: string;
    branches?: string[];
    behind?: number | null;
    fetchError?: string | null;
    defaultBranch?: string;
    running?: boolean;
    log?: string[];
};

type Status = 'idle' | 'running' | 'restarting' | 'failed';

async function fetchInfo(): Promise<UpdateInfo> {
    const res = await fetch('/actions/update/info');
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return res.json();
}

export default function AppUpdate() {
    const { socket } = useSocket();
    const [info, setInfo] = useState<UpdateInfo | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [branch, setBranch] = useState<string>('');
    const [status, setStatus] = useState<Status>('idle');
    const [log, setLog] = useState<string[]>([]);
    const logRef = useRef<HTMLPreElement>(null);

    const load = async () => {
        setLoadError(null);
        try {
            const data = await fetchInfo();
            setInfo(data);
            if (data.available) {
                const branches = data.branches ?? [];
                const fallback = data.defaultBranch && branches.includes(data.defaultBranch) ? data.defaultBranch : branches[0];
                setBranch(b => b || (data.branch && branches.includes(data.branch) ? data.branch : fallback) || '');
                if (data.running) {
                    setStatus('running');
                    setLog(data.log ?? []);
                }
            }
        } catch (e) {
            setLoadError((e as Error).message);
        }
    };

    useEffect(() => { load(); }, []);

    useEffect(() => {
        if (!socket) return;
        const onLog = (line: string) => setLog(l => [...l, line]);
        const onDone = ({ success }: { success: boolean }) => {
            setStatus(success ? 'restarting' : 'failed');
        };
        socket.on('update:log', onLog);
        socket.on('update:done', onDone);
        return () => {
            socket.off('update:log', onLog);
            socket.off('update:done', onDone);
        };
    }, [socket]);

    // Once the update has finished, wait for the server to go down and come back, then reload.
    useEffect(() => {
        if (status !== 'restarting') return;
        const oldCommit = info?.commit;
        let wentDown = false;
        const timer = setInterval(async () => {
            try {
                const data = await fetchInfo();
                if (wentDown || (data.commit && data.commit !== oldCommit)) {
                    window.location.reload();
                }
            } catch {
                wentDown = true;
            }
        }, 2000);
        return () => clearInterval(timer);
    }, [status]);

    useEffect(() => {
        logRef.current?.scrollTo(0, logRef.current.scrollHeight);
    }, [log]);

    const startUpdate = async () => {
        if (!confirm(`Update to the latest "${branch}" and restart the app?`)) return;
        setLog([]);
        setStatus('running');
        const res = await fetch('/actions/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ branch }),
        });
        if (!res.ok) {
            const { error } = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
            setLog([error]);
            setStatus('failed');
        }
    };

    const busy = status === 'running' || status === 'restarting';

    return (
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-700">
                <div className="flex items-center space-x-3">
                    <Download className="h-5 w-5 text-blue-500" />
                    <h2 className="text-base font-semibold text-gray-900 dark:text-white">App Updates</h2>
                </div>
                {info?.available && (
                    <button
                        type="button"
                        onClick={load}
                        disabled={busy}
                        className="inline-flex items-center text-sm text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
                    >
                        <RefreshCw className="h-4 w-4 mr-1" />
                        Check
                    </button>
                )}
            </div>
            <div className="px-5 py-4 space-y-4">
                {!info && !loadError && (
                    <p className="text-sm text-gray-500 dark:text-gray-400">Checking for updates...</p>
                )}
                {loadError && (
                    <p className="text-sm text-red-600 dark:text-red-400">Could not check for updates: {loadError}</p>
                )}
                {info && !info.available && (
                    <div className="space-y-2">
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                            Updates need git installed and the app running from a git clone.
                        </p>
                        {info.reason && (
                            <pre data-testid="updateUnavailableReason" className="rounded-lg bg-gray-100 dark:bg-gray-900 text-gray-700 dark:text-gray-300 text-xs p-3 whitespace-pre-wrap">
                                {info.reason}
                            </pre>
                        )}
                    </div>
                )}
                {info?.available && (
                    <>
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                                    Current version
                                </p>
                                <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 font-mono">
                                    {info.branch} @ {info.commit}
                                </p>
                            </div>
                            {info.behind === 0 && (
                                <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300">
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Up to date</span>
                                </span>
                            )}
                            {!!info.behind && (
                                <span data-testid="updateBehind" className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                                    {info.behind} new commit{info.behind === 1 ? '' : 's'}
                                </span>
                            )}
                        </div>

                        {info.fetchError && (
                            <p className="text-xs text-amber-600 dark:text-amber-400">
                                Could not reach the remote, branch info may be stale.
                            </p>
                        )}

                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                Branch
                            </label>
                            <div className="flex space-x-3">
                                <select
                                    data-testid="updateBranch"
                                    value={branch}
                                    onChange={(e) => setBranch(e.target.value)}
                                    disabled={busy}
                                    className="block w-full rounded-lg border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white shadow-sm focus:border-blue-500 focus:ring-blue-500 dark:focus:border-blue-400 dark:focus:ring-blue-400"
                                >
                                    {(info.branches ?? []).map(b => (
                                        <option key={b} value={b}>{b}</option>
                                    ))}
                                </select>
                                <button
                                    data-testid="updateApp"
                                    type="button"
                                    onClick={startUpdate}
                                    disabled={busy || !branch}
                                    className="shrink-0 inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-lg shadow-sm text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 disabled:opacity-50"
                                >
                                    <RefreshCw className={`h-4 w-4 mr-2 ${busy ? 'animate-spin' : ''}`} />
                                    {status === 'running' ? 'Updating...' : status === 'restarting' ? 'Restarting...' : 'Update & Restart'}
                                </button>
                            </div>
                            <p className="mt-1.5 text-xs text-gray-400 dark:text-gray-500">
                                Pulls the latest code, installs packages, runs migrations, rebuilds, then exits the app.
                                Run it under systemd with <code>Restart=always</code> so it comes back up.
                            </p>
                        </div>

                        {status === 'failed' && (
                            <div className="flex items-center space-x-2 text-sm text-red-600 dark:text-red-400">
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                <span>Update failed. The app is still running the previous version.</span>
                            </div>
                        )}

                        {log.length > 0 && (
                            <pre
                                ref={logRef}
                                data-testid="updateLog"
                                className="max-h-64 overflow-auto rounded-lg bg-gray-900 text-gray-100 text-xs p-3 whitespace-pre-wrap"
                            >
                                {log.join('\n')}
                            </pre>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
