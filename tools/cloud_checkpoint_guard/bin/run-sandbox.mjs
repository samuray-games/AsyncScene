#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { readFile as readUtf8 } from 'node:fs/promises';
import { assertNoUntrackedTaskFiles, verifyRecoveredSnapshot, verifySourceCheckpoint } from '../src/checkpoint-guard.mjs';
import { githubSource } from '../src/github-source.mjs';
import { ALLOWED_TEST_PATHS, assertExecutionLimits, assertSafeContainerConfig, assertTimeoutTermination, PINNED_IMAGE, PINNED_IMAGE_ID, runDocker, SANDBOX_LIMITS, setDockerConfigDirectory } from '../src/sandbox-execution.mjs';

const expected = {
  taskId: 'CLOUD-CHECKPOINT-GUARD-R384',
  owner: 'samuray-games',
  baselineSha: 'aafa6b563ee27eb4198dafecfb9fd2cb542a5b01',
  scopePrefix: 'tools/cloud_checkpoint_guard',
  repository: 'samuray-games/AsyncScene',
  branch: 'codex/cloud-checkpoint-guard-r384',
};
const [receiptPath, recoveredRootArg] = process.argv.slice(2);
if (!receiptPath || !recoveredRootArg || process.argv.length !== 4) {
  console.error('usage: node tools/cloud_checkpoint_guard/bin/run-sandbox.mjs <receipt.json> <recovered-repo-root>');
  process.exit(2);
}

const timeoutMs = assertExecutionLimits(SANDBOX_LIMITS.timeoutMs);
const MAX_LOG_BYTES = 1024 * 1024;
const executionState = { stageContainerId: null, candidateImageId: null, testContainerId: null, startRequested: false, started: false, neverStartedConfirmed: false, timedOut: false, interrupted: false, finalState: null, exitCode: null };
const docker = (...args) => {
  const options = args.at(-1) && typeof args.at(-1) === 'object' ? args.pop() : {};
  return runDocker(args, options);
};
const parseJson = (bytes, label) => {
  try { return JSON.parse(Buffer.from(bytes).toString('utf8')); }
  catch { throw new Error(`${label} did not return valid JSON`); }
};
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const dockerConfigDirectory = await mkdtemp(path.join(tmpdir(), 'checkpoint-docker-config-'));
await writeFile(path.join(dockerConfigDirectory, 'config.json'), '{}\n', { mode: 0o600 });
setDockerConfigDirectory(dockerConfigDirectory);

function tarEntries(archive) {
  const entries = [];
  let offset = 0;
  while (offset + 512 <= archive.length) {
    const header = archive.subarray(offset, offset + 512);
    if (header.every(byte => byte === 0)) break;
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '');
    const pathName = prefix ? `${prefix}/${name}` : name;
    const sizeText = header.subarray(124, 136).toString('ascii').replace(/\0.*$/s, '').trim();
    if (!/^[0-7]+$/.test(sizeText)) throw new Error(`invalid candidate archive size: ${pathName}`);
    const size = Number.parseInt(sizeText, 8);
    const modeText = header.subarray(100, 108).toString('ascii').replace(/\0.*$/s, '').trim();
    if (!/^[0-7]+$/.test(modeText)) throw new Error(`invalid candidate archive mode: ${pathName}`);
    const mode = Number.parseInt(modeText, 8);
    const type = header[156] === 0 ? 'file' : header[156] === 48 ? 'file' : header[156] === 53 ? 'directory' : 'unsafe';
    if (type === 'unsafe') throw new Error(`unsafe type in candidate image: ${pathName}`);
    const start = offset + 512;
    const end = start + size;
    if (end > archive.length) throw new Error(`truncated candidate archive: ${pathName}`);
    entries.push({ path: pathName.replace(/\/$/, ''), type, mode, bytes: archive.subarray(start, end) });
    offset = start + Math.ceil(size / 512) * 512;
  }
  return entries;
}

function verifyCandidateArchive(archive, receipt) {
  const expectedFiles = new Map(receipt.files.map(file => [file.path.slice(expected.scopePrefix.length + 1), file]));
  const seenFiles = new Set();
  for (const entry of tarEntries(archive)) {
    if (entry.path === 'candidate' || entry.path === '.') {
      if (entry.type !== 'directory') throw new Error('candidate root is not a directory in immutable image');
      if ((entry.mode & 0o005) !== 0o005) throw new Error('candidate root is not traversable by the sandbox user');
      continue;
    }
    const relative = entry.path.startsWith('candidate/') ? entry.path.slice('candidate/'.length) : entry.path;
    if (!relative || relative.split('/').some(part => !part || part === '.' || part === '..' || part.includes('\\'))) throw new Error(`unsafe path in candidate archive: ${entry.path}`);
    if (entry.type === 'directory') {
      if ((entry.mode & 0o005) !== 0o005) throw new Error(`candidate directory is not traversable by the sandbox user: ${relative}`);
      continue;
    }
    if ((entry.mode & 0o004) !== 0o004) throw new Error(`candidate file is not readable by the sandbox user: ${relative}`);
    const expectedFile = expectedFiles.get(relative);
    if (!expectedFile || seenFiles.has(relative)) throw new Error(`unmanifested or duplicate candidate image file: ${relative}`);
    if (entry.bytes.length !== expectedFile.size || sha256(entry.bytes) !== expectedFile.sha256) throw new Error(`candidate image bytes differ from verified manifest: ${relative}`);
    seenFiles.add(relative);
  }
  if (seenFiles.size !== expectedFiles.size) throw new Error('immutable candidate image omits manifested files');
  return [...seenFiles].sort();
}

function normalizedTmpfs(value) {
  if (!value || Object.keys(value).length !== 1 || !value['/tmp']) return false;
  return value['/tmp'].split(',').sort().join(',') === 'nodev,noexec,nosuid,rw,size=16777216';
}

async function setDirectoryModes(root, mode) {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const child = path.join(root, entry.name);
    await setDirectoryModes(child, mode);
    await chmod(child, mode);
  }
  await chmod(root, mode);
}

function inspectContainer(containerId, label) {
  return parseJson(docker('inspect', containerId, { encoding: 'utf8' }), label)[0];
}

async function killAndVerifyExit(containerId, reason) {
  try {
    docker('kill', containerId);
  } catch (error) {
    throw new Error(`execution status unknown: Docker kill failed after ${reason}: ${error.message}`);
  }
  const afterKill = inspectContainer(containerId, `post-${reason}-kill inspect`);
  assertTimeoutTermination(afterKill);
  executionState.finalState = afterKill.State.Status;
  executionState.exitCode = afterKill.State.ExitCode;
  executionState.interrupted = true;
  return afterKill;
}

async function reconcileStartFailure(containerId, error) {
  let observed;
  try {
    observed = inspectContainer(containerId, 'post-start-error inspect');
  } catch {
    return killAndVerifyExit(containerId, 'start error');
  }
  const state = observed.State?.Status;
  if (state === 'created' && !observed.State?.Running) {
    executionState.finalState = 'created';
    executionState.neverStartedConfirmed = true;
    throw new Error(`candidate start failed before execution: ${error.message}`);
  }
  if (state === 'exited' && !observed.State?.Running) {
    executionState.started = true;
    executionState.finalState = state;
    executionState.exitCode = observed.State.ExitCode;
    return observed;
  }
  if (state === 'running' || observed.State?.Running) {
    executionState.started = true;
    return killAndVerifyExit(containerId, 'start error');
  }
  return killAndVerifyExit(containerId, `unrecognized start state (${state ?? 'missing'}) after ${error.message}`);
}

async function reconcileWaitFailure(containerId, error, timedOut) {
  let observed;
  try {
    observed = inspectContainer(containerId, 'post-wait-error inspect');
  } catch {
    return killAndVerifyExit(containerId, timedOut ? 'wait timeout' : 'wait error');
  }
  const state = observed.State?.Status;
  if (state === 'exited' && !observed.State?.Running) {
    executionState.finalState = state;
    executionState.exitCode = observed.State.ExitCode;
    return observed;
  }
  if (state === 'running' || observed.State?.Running) {
    const stopped = await killAndVerifyExit(containerId, timedOut ? 'wait timeout' : 'wait error');
    if (timedOut) executionState.timedOut = true;
    return stopped;
  }
  return killAndVerifyExit(containerId, `unrecognized wait state (${state ?? 'missing'}) after ${error.message}`);
}

function inspectSafe(config, expectedEnv, derivedImageId, engineSecurityOptions) {
  const container = config;
  assertSafeContainerConfig(container, expectedEnv, derivedImageId, engineSecurityOptions);
  const mounts = container.Mounts ?? [];
  if (mounts.some(mount => mount.Type !== 'tmpfs' || mount.Destination !== '/tmp' || mount.RW !== true) || mounts.length > 1) {
    throw new Error('only the bounded temporary tmpfs mount is allowed');
  }
  if (!normalizedTmpfs(container.HostConfig?.Tmpfs)) throw new Error('temporary storage must be the exact bounded noexec tmpfs');
  return true;
}

async function main() {
  await assertNoUntrackedTaskFiles(process.cwd(), expected.scopePrefix);
  const receipt = JSON.parse(await readUtf8(receiptPath, 'utf8'));
  const sourceEvidence = await verifySourceCheckpoint(receipt, expected, githubSource(expected.repository, expected.branch));
  const recoveryEvidence = await verifyRecoveredSnapshot(receipt, expected, recoveredRootArg);
const expectedPathSuffixes = ALLOWED_TEST_PATHS.map(testPath => `${expected.scopePrefix}/${testPath}`);
  const receiptPaths = receipt.files.map(file => file.path);
  if (expectedPathSuffixes.some(testPath => !receiptPaths.includes(testPath))) throw new Error('receipt omits an allowlisted sandbox test');

  const pinnedImageResult = parseJson(runDocker(['image', 'inspect', PINNED_IMAGE], { encoding: 'utf8' }), 'pinned image inspect');
  const pinned = pinnedImageResult[0];
  if (!pinned || pinned.Id !== PINNED_IMAGE_ID || !(pinned.RepoDigests ?? []).includes(PINNED_IMAGE)) throw new Error('pinned container image digest is unavailable or changed');
  const baseEnv = [...(pinned.Config?.Env ?? [])].sort();
  const allowedEnvNames = new Set(['PATH', 'NODE_VERSION', 'YARN_VERSION']);
  if (baseEnv.some(item => !allowedEnvNames.has(item.split('=', 1)[0]) || /TOKEN|SECRET|PASSWORD|PROXY|AUTH/i.test(item.split('=', 1)[0]))) {
    throw new Error('pinned image environment contains a non-allowlisted variable');
  }
  const engineSecurityOptions = parseJson(runDocker(['info', '--format', '{{json .SecurityOptions}}'], { encoding: 'utf8' }), 'Docker security options');
  if (!Array.isArray(engineSecurityOptions) || !engineSecurityOptions.some(option => /seccomp,profile=builtin/.test(option))) {
    throw new Error('Docker engine built-in seccomp profile is unavailable');
  }

  const runId = randomUUID();
  const stageName = `checkpoint-stage-${runId}`;
  const finalName = `checkpoint-test-${runId}`;
  const stagingRoot = await mkdtemp(path.join(tmpdir(), 'checkpoint-stage-'));
  let stageId;
  let candidateImageId;
  let finalId;
  try {
    const recoveredScope = path.join(path.resolve(recoveredRootArg), ...expected.scopePrefix.split('/'));
    const stagedScope = path.join(stagingRoot, 'candidate');
    await mkdir(stagedScope, { recursive: true, mode: 0o755 });
    for (const file of receipt.files) {
      const suffix = file.path.slice(expected.scopePrefix.length + 1);
      const sourcePath = path.join(recoveredScope, ...suffix.split('/'));
      const stat = await lstat(sourcePath);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`non-regular recovered candidate path: ${file.path}`);
      const bytes = await readFile(sourcePath);
      if (bytes.length !== file.size || sha256(bytes) !== file.sha256) throw new Error(`recovered candidate changed before sandbox staging: ${file.path}`);
      const target = path.join(stagedScope, ...suffix.split('/'));
      await mkdir(path.dirname(target), { recursive: true, mode: 0o755 });
      await writeFile(target, bytes, { mode: 0o444, flag: 'wx' });
      await chmod(target, 0o444);
    }
    await setDirectoryModes(stagedScope, 0o555);
    stageId = Buffer.from(docker('create', '--name', stageName, '--network', 'none', '--entrypoint', '/bin/true', PINNED_IMAGE)).toString('utf8').trim();
    executionState.stageContainerId = stageId;
    docker('cp', stagedScope, `${stageId}:/candidate`);
    candidateImageId = Buffer.from(docker('commit', '--change', `LABEL checkpoint.base-image=${PINNED_IMAGE}`, '--change', `LABEL checkpoint.manifest-sha256=${sourceEvidence.manifestSha256}`, stageId)).toString('utf8').trim();
    executionState.candidateImageId = candidateImageId;
    if (!/^sha256:[a-f0-9]{64}$/.test(candidateImageId)) throw new Error('Docker did not return an immutable candidate image ID');

    const createArgs = [
      'create', '--name', finalName,
      '--network', 'none', '--read-only', '--user', '65532:65532',
      '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
      '--pids-limit', String(SANDBOX_LIMITS.pids), '--memory', String(SANDBOX_LIMITS.memoryBytes), '--memory-swap', String(SANDBOX_LIMITS.memorySwapBytes), '--cpus', '1',
      '--tmpfs', `/tmp:rw,nosuid,nodev,noexec,size=${SANDBOX_LIMITS.tmpfsBytes}`,
      '--workdir', '/candidate', '--entrypoint', 'node', candidateImageId,
      '--test', ...ALLOWED_TEST_PATHS.map(testPath => `/candidate/${testPath}`),
    ];
    finalId = Buffer.from(docker(...createArgs)).toString('utf8').trim();
    executionState.testContainerId = finalId;
    if (!/^[a-f0-9]{64}$/.test(finalId)) throw new Error('Docker did not return a container ID');

    const container = parseJson(docker('inspect', finalId, { encoding: 'utf8' }), 'container inspect')[0];
    inspectSafe(container, baseEnv, candidateImageId, engineSecurityOptions);
    const imageArchive = docker('cp', `${finalId}:/candidate`, '-');
    const verifiedImagePaths = verifyCandidateArchive(imageArchive, receipt);

    executionState.startRequested = true;
    try {
      docker('start', finalId);
      executionState.started = true;
    } catch (error) {
      await reconcileStartFailure(finalId, error);
    }

    if (executionState.started && executionState.finalState !== 'exited') {
      try {
        executionState.exitCode = Number(runDocker(['wait', finalId], { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 1024 * 1024 }).trim());
      } catch (error) {
        const timedOut = /ETIMEDOUT|timed out/i.test(error.message);
        if (timedOut) executionState.timedOut = true;
        await reconcileWaitFailure(finalId, error, timedOut);
      }
    }
    const exitCode = executionState.exitCode;
    if (!executionState.finalState) {
      const completed = inspectContainer(finalId, 'completion inspect');
      executionState.finalState = completed.State?.Status;
      if (executionState.finalState !== 'exited' || completed.State?.Running) throw new Error('execution completion state is not verified');
      executionState.exitCode = completed.State.ExitCode;
    }
    const logs = Buffer.from(docker('logs', finalId, { maxBuffer: MAX_LOG_BYTES }));
    const after = parseJson(docker('inspect', finalId, { encoding: 'utf8' }), 'post-run inspect')[0];
    const report = {
      sourcePersistence: sourceEvidence.sourcePersistence,
      sourceBytes: sourceEvidence.sourceBytes,
      recovery: recoveryEvidence.recovery,
      independentContextAttestation: recoveryEvidence.independentContextAttestation,
      privateEvidence: recoveryEvidence.privateEvidence,
      candidateExecution: executionState.timedOut ? 'SANDBOX_EXECUTION_TIMEOUT' : executionState.interrupted ? 'SANDBOX_EXECUTION_INTERRUPTED' : exitCode === 0 ? 'SANDBOX_EXECUTION_PASS' : 'SANDBOX_EXECUTION_FAIL',
      taskId: receipt.taskId,
      baselineSha: receipt.baselineSha,
      candidateSha: receipt.candidateSha,
      paths: sourceEvidence.paths,
      manifestSha256: sourceEvidence.manifestSha256,
      pinnedImage: PINNED_IMAGE,
      pinnedImageId: PINNED_IMAGE_ID,
      engineSecurityOptions,
      immutableCandidateImageId: candidateImageId,
      containerId: finalId,
      inspectedContainerState: container.State?.Status,
      finalContainerState: after.State?.Status,
      verifiedImagePaths,
      exactCommand: ['node', '--test', ...ALLOWED_TEST_PATHS.map(testPath => `/candidate/${testPath}`)],
      limits: SANDBOX_LIMITS,
      exitCode: executionState.exitCode,
      logsSha256: sha256(logs),
      logs: logs.toString('utf8'),
      retainedStagingContainerId: stageId,
      evidenceNote: 'Containers are intentionally retained; no host bind mounts, secrets, sockets, or network are configured.',
    };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (executionState.timedOut || executionState.interrupted || executionState.exitCode !== 0) process.exitCode = 1;
  } finally {
    await setDirectoryModes(path.join(stagingRoot, 'candidate'), 0o755).catch(() => {});
    await rm(stagingRoot, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(`BLOCKED: ${error.message}`);
  const status = executionState.neverStartedConfirmed ? 'NOT_RUN' : executionState.timedOut ? executionState.finalState === 'exited' ? 'SANDBOX_EXECUTION_TIMEOUT' : 'EXECUTION_STATUS_UNKNOWN' : executionState.interrupted && executionState.finalState === 'exited' ? 'SANDBOX_EXECUTION_INTERRUPTED' : !executionState.startRequested ? 'NOT_RUN' : executionState.finalState === 'exited' ? 'EXECUTION_EVIDENCE_INCOMPLETE' : 'EXECUTION_STATUS_UNKNOWN';
  console.error(JSON.stringify({ ...executionState, candidateExecution: status }));
  process.exitCode = 1;
}).finally(() => rm(dockerConfigDirectory, { recursive: true, force: true }));
