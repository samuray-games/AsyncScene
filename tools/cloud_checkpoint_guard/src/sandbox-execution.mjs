import { spawnSync } from 'node:child_process';

export const PINNED_IMAGE = 'node@sha256:cc20f01f0ea153efb1ec65804424f45637920784bba93874171d228c386fcb5f';
export const PINNED_IMAGE_ID = 'sha256:74b519cb57f23c67626844b295158defa42cca4cf089f69fd7881b70b52f4f64';
export const ALLOWED_TEST_PATHS = Object.freeze([
  'test/execution-gate.test.mjs',
]);

const MAX_LOG_BYTES = 1024 * 1024;
const MAX_TIMEOUT_MS = 60_000;
const MAX_MEMORY_BYTES = 512 * 1024 * 1024;
const MAX_MEMORY_SWAP_BYTES = 512 * 1024 * 1024;
const MAX_PIDS = 64;
let dockerConfigDirectory;

export function setDockerConfigDirectory(directory) {
  if (typeof directory !== 'string' || !directory.startsWith('/')) throw new Error('Docker config directory must be an absolute isolated path');
  dockerConfigDirectory = directory;
}

export function assertAllowlistedCommand(container, expectedEnv) {
  const config = container?.Config;
  if (!config || config.Image !== container?.Image) throw new Error('container image binding mismatch');
  if (config.Entrypoint?.length !== 1 || config.Entrypoint[0] !== 'node') throw new Error('execution entrypoint is not allowlisted');
  const expectedCmd = ['--test', ...ALLOWED_TEST_PATHS.map(path => `/candidate/${path}`)];
  if (JSON.stringify(config.Cmd) !== JSON.stringify(expectedCmd)) throw new Error('candidate command is not allowlisted');
  if (config.WorkingDir !== '/candidate') throw new Error('unexpected candidate working directory');
  if (config.User !== '65532:65532') throw new Error('sandbox user must be non-root');
  const expected = [...expectedEnv].sort();
  const actual = [...(config.Env ?? [])].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('container environment differs from pinned image allowlist');
}

export function assertSafeContainerConfig(container, expectedEnv, expectedImageId, engineSecurityOptions = []) {
  assertAllowlistedCommand(container, expectedEnv);
  if (container.Image !== expectedImageId || container.Config.Image !== expectedImageId) throw new Error('container does not use the inspected immutable candidate image');
  if (container.State?.Status !== 'created' || container.State?.Running) throw new Error('candidate container must be inspected before start');
  const host = container.HostConfig ?? {};
  const mounts = container.Mounts ?? [];
  if (mounts.some(mount => mount.Type !== 'tmpfs' || mount.Destination !== '/tmp') || (host.Binds ?? []).length || (host.Mounts ?? []).length) throw new Error('host or candidate bind mounts are forbidden');
  if (host.NetworkMode !== 'none') throw new Error('sandbox network must be disabled');
  if (host.ReadonlyRootfs !== true) throw new Error('sandbox root filesystem must be read-only');
  if (host.Privileged !== false) throw new Error('privileged containers are forbidden');
  if (host.UsernsMode === 'host' || host.PidMode === 'host' || host.IpcMode === 'host') throw new Error('host namespaces are forbidden');
  if (Object.keys(host.PortBindings ?? {}).length || host.Devices?.length || host.DeviceRequests?.length) throw new Error('host devices and published ports are forbidden');
  if ((host.CapDrop ?? []).join(',') !== 'ALL' || (host.CapAdd ?? []).length !== 0) throw new Error('all Linux capabilities must be dropped');
  const security = host.SecurityOpt ?? [];
  if (!security.includes('no-new-privileges:true')) throw new Error('no-new-privileges is required');
  if (security.some(option => option.startsWith('seccomp=') && option !== 'seccomp=builtin')) throw new Error('custom or disabled seccomp profile is forbidden');
  if (!engineSecurityOptions.some(option => /seccomp,profile=builtin/.test(option))) throw new Error('Docker engine built-in seccomp profile is not verified');
  if (host.PidsLimit !== MAX_PIDS) throw new Error('sandbox process limit mismatch');
  if (host.Memory !== MAX_MEMORY_BYTES || host.MemorySwap !== MAX_MEMORY_SWAP_BYTES || host.NanoCpus !== 1_000_000_000) throw new Error('sandbox resource limits mismatch');
  if (!host.Tmpfs || Object.keys(host.Tmpfs).length !== 1 || !host.Tmpfs['/tmp'] || host.Tmpfs['/tmp'].split(',').sort().join(',') !== 'nodev,noexec,nosuid,rw,size=16777216') throw new Error('sandbox temporary storage profile mismatch');
  if (host.AutoRemove) throw new Error('automatic container removal is forbidden');
  return true;
}

export function runDocker(args, { encoding = null, timeout = MAX_TIMEOUT_MS, maxBuffer = MAX_LOG_BYTES } = {}) {
  if (!dockerConfigDirectory) throw new Error('isolated Docker client configuration is not initialized');
  const result = spawnSync('docker', args, { encoding, timeout, maxBuffer, env: { PATH: process.env.PATH ?? '/usr/bin:/bin', DOCKER_CONFIG: dockerConfigDirectory } });
  if (result.error) throw new Error(`docker ${args[0]} failed: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`docker ${args[0]} failed (${result.status}): ${String(result.stderr ?? '').slice(0, 2000)}`);
  return result.stdout;
}

export function assertExecutionLimits(timeoutMs) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) throw new Error(`execution timeout must be between 1 and ${MAX_TIMEOUT_MS}ms`);
  return timeoutMs;
}

export function assertTimeoutTermination(container) {
  if (container?.State?.Status !== 'exited' || container.State.Running) throw new Error('execution status unknown: timeout termination was not verified');
  return container.State.ExitCode;
}

export const SANDBOX_LIMITS = Object.freeze({ memoryBytes: MAX_MEMORY_BYTES, memorySwapBytes: MAX_MEMORY_SWAP_BYTES, pids: MAX_PIDS, nanoCpus: 1_000_000_000, tmpfsBytes: 16 * 1024 * 1024, timeoutMs: MAX_TIMEOUT_MS });
