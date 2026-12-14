import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

function git(cwd, args, encoding = null) {
  return execFileSync('git', args, { cwd, encoding, maxBuffer: 16 * 1024 * 1024 });
}

function validRepo(repository) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error('invalid GitHub repository');
}

function validBranch(branch) {
  if (!/^[A-Za-z0-9._/-]+$/.test(branch) || branch.startsWith('/') || branch.includes('..')) throw new Error('invalid GitHub branch');
}

export function githubSource(repository, branch) {
  validRepo(repository);
  validBranch(branch);
  const remoteUrl = `https://github.com/${repository}.git`;
  let initialized;

  async function readRepo() {
    if (!initialized) initialized = (async () => {
      const root = await mkdtemp(path.join(tmpdir(), 'checkpoint-source-read-'));
      try {
        git(root, ['init', '-q']);
        git(root, ['remote', 'add', 'checkpoint-source', remoteUrl]);
        git(root, ['fetch', '--no-tags', '--depth=64', 'checkpoint-source', `+refs/heads/${branch}:refs/remotes/checkpoint-source/task`]);
        const headSha = git(root, ['rev-parse', 'refs/remotes/checkpoint-source/task'], 'utf8').trim();
        git(root, ['fetch', '--no-tags', '--depth=64', 'checkpoint-source', '+refs/heads/main:refs/remotes/checkpoint-source/main']);
        return { root, headSha };
      } catch (error) {
        await rm(root, { recursive: true, force: true });
        throw error;
      }
    })();
    return initialized;
  }

  return {
    async getBranchHead(_repository, requestedBranch) {
      if (_repository !== repository || requestedBranch !== branch) throw new Error('branch source locator mismatch');
      const result = git(process.cwd(), ['ls-remote', remoteUrl, `refs/heads/${branch}`], 'utf8').trim();
      const sha = result.split(/\s+/)[0];
      if (!/^[a-f0-9]{40}$/.test(sha ?? '')) throw new Error('remote task branch is unavailable');
      return sha;
    },

    async getChangedFiles(_repository, baseSha, candidateSha) {
      if (_repository !== repository) throw new Error('repository mismatch');
      const { root, headSha } = await readRepo();
      if (candidateSha !== headSha) throw new Error('fetched branch head does not match candidate');
      let hasBase = true;
      try { git(root, ['cat-file', '-e', `${baseSha}^{commit}`]); } catch { hasBase = false; }
      for (let attempt = 0; !hasBase && attempt < 5; attempt++) {
        git(root, ['fetch', '--no-tags', '--deepen=128', 'checkpoint-source', `+refs/heads/${branch}:refs/remotes/checkpoint-source/task`]);
        git(root, ['fetch', '--no-tags', '--deepen=128', 'checkpoint-source', '+refs/heads/main:refs/remotes/checkpoint-source/main']);
        try { git(root, ['cat-file', '-e', `${baseSha}^{commit}`]); hasBase = true; } catch { /* bounded deepen */ }
      }
      if (!hasBase) throw new Error('pinned baseline commit is unavailable from the authorized GitHub remote');
      try {
        git(root, ['merge-base', '--is-ancestor', baseSha, candidateSha]);
      } catch {
        throw new Error('pinned baseline is not an ancestor of the remote candidate');
      }

      const chunks = git(root, ['diff', '--name-status', '-z', baseSha, candidateSha]).toString('utf8').split('\0').filter(Boolean);
      const rawFiles = [];
      for (let i = 0; i < chunks.length;) {
        const status = chunks[i++];
        if (/^[RC]/.test(status)) {
          const oldPath = chunks[i++];
          const newPath = chunks[i++];
          rawFiles.push({ path: newPath, oldPath, status: 'renamed' });
        } else {
          const filePath = chunks[i++];
          const statusName = status === 'A' ? 'added' : status === 'D' ? 'removed' : status === 'T' ? 'type-changed' : 'modified';
          rawFiles.push({ path: filePath, status: statusName });
        }
      }
      const treeEntries = git(root, ['ls-tree', '-r', '-z', candidateSha, '--', 'tools/cloud_checkpoint_guard/']).toString('utf8').split('\0').filter(Boolean);
      const modes = new Map(treeEntries.map(entry => {
        const [metadata, filePath] = entry.split('\t');
        const [mode, type] = metadata.split(' ');
        return [filePath, { mode, type }];
      }));
      const files = rawFiles.map(file => {
        const entry = modes.get(file.path);
        return { ...file, type: entry?.mode === '120000' ? 'symlink' : entry?.type === 'commit' ? 'submodule' : 'file' };
      });
      return { baseSha, headSha, ancestryVerified: true, truncated: false, files };
    },

    async getRawFile(_repository, commit, filePath) {
      if (_repository !== repository) throw new Error('repository mismatch');
      const { root, headSha } = await readRepo();
      if (commit !== headSha) throw new Error('raw source commit differs from fetched remote branch');
      return git(root, ['cat-file', 'blob', `${commit}:${filePath}`]);
    },
  };
}
