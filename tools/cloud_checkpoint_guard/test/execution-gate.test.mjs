import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { assertAllowlistedCommand, assertExecutionLimits, assertSafeContainerConfig, PINNED_IMAGE_ID, SANDBOX_LIMITS } from '../src/sandbox-execution.mjs';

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
      PidsLimit: SANDBOX_LIMITS.pids, Memory: SANDBOX_LIMITS.memoryBytes, NanoCpus: SANDBOX_LIMITS.nanoCpus,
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
  for (const key of ['PidsLimit', 'Memory', 'NanoCpus']) {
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
