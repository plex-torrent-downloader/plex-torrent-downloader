import express, { Router, Request, Response, NextFunction } from 'express';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { emit } from './socketio';

const execFileAsync = promisify(execFile);
const router = Router();

const REMOTE = 'origin';
const DEFAULT_BRANCH = 'master';
const BRANCH_PATTERN = /^[\w][\w./-]*$/;

type UpdateState = {
    running: boolean;
    log: string[];
    error: string | null;
    finished: boolean;
};

const state: UpdateState = { running: false, log: [], error: null, finished: false };

// Never let git wait on a password/passphrase prompt.
const gitEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -o BatchMode=yes',
};

async function git(...args: string[]): Promise<string> {
    const { stdout } = await execFileAsync('git', args, { cwd: process.cwd(), env: gitEnv, timeout: 60_000 });
    return stdout.trim();
}

/** Returns null if updates can run here, otherwise the reason they can't. */
async function gitProblem(): Promise<string | null> {
    try {
        if ((await git('rev-parse', '--is-inside-work-tree')) === 'true') {
            return null;
        }
        return `${process.cwd()} is not inside a git work tree.`;
    } catch (e: any) {
        if (e?.code === 'ENOENT') {
            return `git was not found on the PATH of the app process (PATH=${process.env.PATH}).`;
        }
        const stderr = String(e?.stderr || e?.message || e).trim();
        return `git failed in ${process.cwd()}: ${stderr}`;
    }
}

/**
 * GitHub SSH remotes need a key the app's user can use without a prompt, which
 * often isn't true under systemd. Public repos can be fetched over HTTPS with no
 * auth, so prefer that. Returns null for anything that isn't a GitHub SSH remote.
 */
export function githubHttpsUrl(remoteUrl: string): string | null {
    const match = remoteUrl.trim().match(/^(?:ssh:\/\/)?git@github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/);
    return match ? `https://github.com/${match[1]}/${match[2]}.git` : null;
}

/**
 * Fetch origin into refs/remotes/origin/*. For GitHub SSH remotes this tries
 * HTTPS first and falls back to the configured remote (e.g. for private forks).
 * The user's remote config is never changed.
 */
async function fetchOrigin(runner: (args: string[]) => Promise<unknown>) {
    const remoteUrl = await git('remote', 'get-url', REMOTE);
    const httpsUrl = githubHttpsUrl(remoteUrl);
    if (httpsUrl) {
        try {
            await runner(['fetch', '--prune', httpsUrl, `+refs/heads/*:refs/remotes/${REMOTE}/*`]);
            return;
        } catch {
            // Fall back to the remote as configured.
        }
    }
    await runner(['fetch', '--prune', REMOTE]);
}

async function remoteBranches(): Promise<string[]> {
    const out = await git('for-each-ref', '--format=%(refname:short)', `refs/remotes/${REMOTE}`);
    return out
        .split('\n')
        .map(b => b.replace(`${REMOTE}/`, ''))
        .filter(b => b && b !== 'HEAD' && b !== REMOTE);
}

function log(line: string) {
    state.log.push(line);
    emit('update:log', line);
}

/**
 * Run a command and stream its output to the update log.
 * npm is run via the same npm that started this process when possible,
 * since a systemd PATH may not include it.
 */
function run(cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
    log(`$ ${cmd} ${args.join(' ')}`);
    const npmCli = process.env.npm_execpath;
    if (cmd === 'npm' && npmCli && /npm-cli\.c?js$/.test(npmCli)) {
        args = [npmCli, ...args];
        cmd = process.execPath;
    }
    return new Promise((resolve, reject) => {
        const child = spawn(cmd, args, { cwd: process.cwd(), env });
        const onData = (data: Buffer) => {
            data.toString().split('\n').filter(l => l.trim()).forEach(log);
        };
        child.stdout.on('data', onData);
        child.stderr.on('data', onData);
        child.on('error', reject);
        child.on('close', code => {
            code === 0 ? resolve() : reject(new Error(`"${cmd} ${args.join(' ')}" exited with code ${code}`));
        });
    });
}

async function performUpdate(branch: string) {
    // npm install can rewrite the lockfile; discard that so it doesn't block the pull.
    await git('checkout', '--', 'package-lock.json').catch(() => {});

    const dirty = await git('status', '--porcelain', '--untracked-files=no');
    if (dirty) {
        throw new Error(`You have local changes, commit or stash them first:\n${dirty}`);
    }

    await fetchOrigin(args => run('git', args, gitEnv));

    const current = await git('rev-parse', '--abbrev-ref', 'HEAD');
    if (current !== branch) {
        const localExists = await git('rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).then(() => true, () => false);
        if (localExists) {
            await run('git', ['checkout', branch], gitEnv);
        } else {
            await run('git', ['checkout', '-b', branch, '--track', `${REMOTE}/${branch}`], gitEnv);
        }
    }
    await run('git', ['merge', '--ff-only', `${REMOTE}/${branch}`], gitEnv);

    await run('npm', ['install', '--omit=dev']);
    await run('npm', ['exec', '--', 'prisma', 'generate']);
    await run('npm', ['exec', '--', 'prisma', 'migrate', 'deploy']);
    await run('npm', ['run', 'build']);
}

router.get('/info', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const problem = await gitProblem();
        if (problem) {
            res.json({ available: false, reason: problem });
            return;
        }
        let fetchError: string | null = null;
        try {
            await fetchOrigin(args => git(...args));
        } catch (e) {
            fetchError = (e as Error).message;
        }
        const branch = await git('rev-parse', '--abbrev-ref', 'HEAD');
        const commit = await git('rev-parse', '--short', 'HEAD');
        const branches = await remoteBranches();
        let behind: number | null = null;
        if (branches.includes(branch)) {
            behind = parseInt(await git('rev-list', '--count', `HEAD..${REMOTE}/${branch}`), 10);
        }
        res.json({
            available: true,
            branch,
            commit,
            branches,
            behind,
            fetchError,
            defaultBranch: DEFAULT_BRANCH,
            running: state.running,
            log: state.log,
        });
    } catch (e) {
        next(e);
    }
});

router.post('/', express.json(), async (req: Request, res: Response, next: NextFunction) => {
    try {
        if (state.running || state.finished) {
            res.status(409).json({ error: 'An update is already in progress.' });
            return;
        }
        // Claim the lock before any await so two requests can't both start an update.
        Object.assign(state, { running: true, log: [], error: null, finished: false });

        const branch = String(req.body?.branch || DEFAULT_BRANCH);
        let validationError = await gitProblem();
        if (!validationError && (!BRANCH_PATTERN.test(branch) || !(await remoteBranches()).includes(branch))) {
            validationError = `Unknown branch "${branch}".`;
        }
        if (validationError) {
            state.running = false;
            res.status(400).json({ error: validationError });
            return;
        }

        res.status(202).json({ success: true });

        try {
            await performUpdate(branch);
            state.finished = true;
            log('Update complete, restarting...');
            emit('update:done', { success: true });
            // Exit non-zero so systemd restarts us under Restart=on-failure as well as Restart=always.
            setTimeout(() => process.exit(1), 1000);
        } catch (e) {
            state.error = (e as Error).message;
            log(`Update failed: ${state.error}`);
            emit('update:done', { success: false, error: state.error });
        } finally {
            state.running = false;
        }
    } catch (e) {
        next(e);
    }
});

export default router;
