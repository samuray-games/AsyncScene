import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { assertAllowlistedCommand, assertExecutionLimits, assertSafeContainerConfig, assertTimeoutTermination, PINNED_IMAGE_ID, SANDBOX_LIMITS } from '../src/sandbox-execution.mjs';
import { verifyRecoveredSnapshot } from '../src/checkpoint-guard.mjs';
import './guard-contract.test.mjs';
import './verify-flow.test.mjs';

const env = ['NODE_VERSION=24.11.1', 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'YARN_VERSION=1.22.22'];
const command = ['--test', '/candidate/test/execution-gate.test.mjs'];

function safeContainer() {
  return {
    Id: 'c'.repeat(64),
    Image: PINNED_IMAGE_ID,
    Config: {
      Image: PINNED_IMAGE_ID,
      Entrypoint: ['node'],
      Cmd: [...command],
      WorkingDir: '/candidate',
      User: '65532:65532',
      Env: [...env],
    },
    State: { Status: 'created', Running: false },
    Mounts: [{ Type: 'tmpfs', Destination: '/tmp', RW: true }],
    HostConfig: {
      NetworkMode: 'none', ReadonlyRootfs: true, Privileged: false,
      Binds: [], Mounts: [], PortBindings: null, Devices: [], DeviceRequests: [],
      CapDrop: ['ALL'], CapAdd: [], SecurityOpt: ['no-new-privileges:true'],
      PidsLimit: SANDBOX_LIMITS.pids, Memory: SANDBOX_LIMITS.memoryBytes, MemorySwap: SANDBOX_LIMITS.memorySwapBytes, NanoCpus: SANDBOX_LIMITS.nanoCpus,
      Tmpfs: { '/tmp': 'rw,nosuid,nodev,noexec,size=16777216' }, AutoRemove: false,
      PidMode: '', IpcMode: 'private', UsernsMode: '',
    },
  };
}

test('accepts the exact inspected fail-closed container profile', () => {
  assert.equal(assertSafeContainerConfig(safeContainer(), env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), true);
});

test('rejects mutable image and non-allowlisted command', () => {
  const image = safeContainer(); image.Image = 'sha256:' + 'd'.repeat(64); image.Config.Image = image.Image;
  assert.throws(() => assertSafeContainerConfig(image, env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), /immutable candidate image/);
  const commandChange = safeContainer(); commandChange.Config.Cmd[1] = '/candidate/test/extra.mjs';
  assert.throws(() => assertAllowlistedCommand(commandChange, env), /not allowlisted/);
});

test('rejects execution before inspection or as root', () => {
  const running = safeContainer(); running.State.Status = 'running'; running.State.Running = true;
  assert.throws(() => assertSafeContainerConfig(running, env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), /inspected before start/);
  const root = safeContainer(); root.Config.User = '0:0';
  assert.throws(() => assertSafeContainerConfig(root, env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), /non-root/);
});

test('rejects enabled network, writable root, or any source bind mount', () => {
  const network = safeContainer(); network.HostConfig.NetworkMode = 'bridge';
  assert.throws(() => assertSafeContainerConfig(network, env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), /network must be disabled/);
  const writable = safeContainer(); writable.HostConfig.ReadonlyRootfs = false;
  assert.throws(() => assertSafeContainerConfig(writable, env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), /root filesystem must be read-only/);
  const bind = safeContainer(); bind.HostConfig.Binds = ['/var/run/docker.sock:/var/run/docker.sock'];
  assert.throws(() => assertSafeContainerConfig(bind, env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), /bind mounts are forbidden/);
});

test('rejects capabilities, missing kernel protections, and resource-limit drift', () => {
  const caps = safeContainer(); caps.HostConfig.CapAdd = ['SYS_ADMIN'];
  assert.throws(() => assertSafeContainerConfig(caps, env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), /capabilities must be dropped/);
  const seccomp = safeContainer();
  assert.throws(() => assertSafeContainerConfig(seccomp, env, PINNED_IMAGE_ID, []), /seccomp profile is not verified/);
  seccomp.HostConfig.SecurityOpt.push('seccomp=unconfined');
  assert.throws(() => assertSafeContainerConfig(seccomp, env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), /custom or disabled seccomp/);
  for (const key of ['PidsLimit', 'Memory', 'MemorySwap', 'NanoCpus']) {
    const drift = safeContainer(); drift.HostConfig[key]++;
    assert.throws(() => assertSafeContainerConfig(drift, env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), /resource limits|process limit/);
  }
});

test('rejects secrets and mounts in the container environment', () => {
  const secret = safeContainer(); secret.Config.Env.push('GITHUB_TOKEN=do-not-pass');
  assert.throws(() => assertSafeContainerConfig(secret, env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), /environment differs/);
  const mount = safeContainer(); mount.Mounts.push({ Type: 'bind', Destination: '/run/secrets', RW: false });
  assert.throws(() => assertSafeContainerConfig(mount, env, PINNED_IMAGE_ID, ['name=seccomp,profile=builtin']), /bind mounts are forbidden/);
});

test('bounds execution time', () => {
  assert.equal(assertExecutionLimits(1), 1);
  assert.equal(assertExecutionLimits(SANDBOX_LIMITS.timeoutMs), SANDBOX_LIMITS.timeoutMs);
  for (const timeout of [0, -1, SANDBOX_LIMITS.timeoutMs + 1, 1.5]) assert.throws(() => assertExecutionLimits(timeout), /execution timeout/);
});

test('requires verified process termination after timeout', () => {
  assert.equal(assertTimeoutTermination({ State: { Status: 'exited', Running: false, ExitCode: 137 } }), 137);
  assert.throws(() => assertTimeoutTermination({ State: { Status: 'running', Running: true } }), /execution status unknown/);
  assert.throws(() => assertTimeoutTermination({ State: { Status: 'created', Running: false } }), /execution status unknown/);
});

test('rejects a symlink at the recovered scope root', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'recovered-root-test-'));
  const outside = await mkdtemp(path.join(tmpdir(), 'recovered-outside-test-'));
  const scopePrefix = 'tools/cloud_checkpoint_guard';
  const scopePath = path.join(root, ...scopePrefix.split('/'));
  try {
    await mkdir(path.dirname(scopePath), { recursive: true });
    await writeFile(path.join(outside, 'README.md'), 'outside');
    await symlink(outside, scopePath, 'dir');
    const bytes = Buffer.from('candidate');
    const receipt = {
      schemaVersion: 1,
      taskId: 'symlink-test', owner: 'samuray-games',
      baselineSha: 'a'.repeat(40), candidateSha: 'b'.repeat(40),
      scopePrefix, snapshotStage: 'pretest',
      source: { kind: 'github-branch', visibility: 'public-source', repository: 'samuray-games/AsyncScene', branch: 'test', commit: 'b'.repeat(40) },
      files: [{ path: `${scopePrefix}/README.md`, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), kind: 'file' }],
    };
    const expected = { taskId: 'symlink-test', owner: 'samuray-games', baselineSha: 'a'.repeat(40), scopePrefix, repository: 'samuray-games/AsyncScene', branch: 'test' };
    await assert.rejects(verifyRecoveredSnapshot(receipt, expected, root), /real directory/);
    assert.equal((await lstat(scopePath)).isSymbolicLink(), true);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('harmless recovery drill runs non-root with read-only candidate and ephemeral temp storage', () => {
  assert.equal(process.getuid(), 65532);
  assert.equal(existsSync('/candidate/README.md'), true);
  assert.throws(() => writeFileSync('/candidate/README.md', 'substitution'), error => ['EROFS', 'EACCES'].includes(error.code));
  assert.equal(Object.keys(process.env).some(name => /TOKEN|SECRET|PASSWORD|PROXY|AUTH/i.test(name)), false);
  const temporary = `/tmp/checkpoint-drill-${randomUUID()}`;
  writeFileSync(temporary, 'harmless sandbox recovery drill');
  assert.equal(existsSync(temporary), true);
  unlinkSync(temporary);
});
