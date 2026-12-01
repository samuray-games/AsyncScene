async function githubJson(endpoint) {
  const response = await fetch(`https://api.github.com/${endpoint}`, {
    headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
  });
  if (!response.ok) throw new Error(`GitHub source read failed: HTTP ${response.status}`);
  return response.json();
}

function repoPath(repository) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error('invalid repository name');
  return repository;
}

export function githubSource(repository) {
  repoPath(repository);
  return {
    async getPullRequest(_repository, prNumber) {
      if (_repository !== repository || !Number.isSafeInteger(prNumber) || prNumber < 1) throw new Error('invalid PR locator');
      const pr = await githubJson(`repos/${repository}/pulls/${prNumber}`);
      return {
        state: pr.state,
        draft: pr.draft,
        author: pr.user?.login,
        repository: pr.base?.repo?.full_name,
        baseRef: pr.base?.ref,
        body: pr.body ?? '',
        headSha: pr.head?.sha,
        headRepository: pr.head?.repo?.full_name,
      };
    },
    async getChangedFiles(_repository, baseSha, headSha) {
      if (_repository !== repository) throw new Error('repository mismatch');
      const comparison = await githubJson(`repos/${repository}/compare/${baseSha}...${headSha}?per_page=100`);
      const tree = await githubJson(`repos/${repository}/git/trees/${headSha}?recursive=1`);
      if (tree.truncated) return { truncated: true, files: [] };
      const modes = new Map((tree.tree ?? []).map(item => [item.path, item.mode]));
      const files = (comparison.files ?? []).map(item => ({
        path: item.filename,
        status: item.status,
        type: modes.get(item.filename) === '120000' ? 'symlink' : modes.get(item.filename) === '160000' ? 'submodule' : 'file',
      }));
      return { truncated: files.length >= 300, baseSha: comparison.base_commit?.sha, headSha: comparison.head_commit?.sha, status: comparison.status, files };
    },
    async getRawFile(_repository, commit, filePath) {
      if (_repository !== repository) throw new Error('repository mismatch');
      const encoded = filePath.split('/').map(encodeURIComponent).join('/');
      const item = await githubJson(`repos/${repository}/contents/${encoded}?ref=${commit}`);
      if (item.type !== 'file' || item.encoding !== 'base64' || typeof item.content !== 'string') throw new Error(`not a regular remote file: ${filePath}`);
      return Buffer.from(item.content.replace(/\n/g, ''), 'base64');
    },
  };
}
