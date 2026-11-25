import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const source = readFileSync(new URL('../../deploy/vm/deploy.sh', import.meta.url), 'utf8');
const helper = new URL('../../deploy/vm/rollout.sh', import.meta.url);
// Execute ONLY these inspected control-flow fragments with inert local command stubs. Never
// source deployment settings, read a keypair, invoke SSH/Docker or perform an actual rollout.
const build = source.match(/echo "▸ build and start[^\n]*\n([\s\S]*?)\n\necho "▸ Caddy/)?.[1];
const health = source.slice(source.indexOf('echo "▸ health, from outside"'));

it.each([
  { compose: '7', code: '200', curl: '0', expected: 7 },
  { compose: '0', code: '503', curl: '0', expected: 1 },
  { compose: '0', code: '000', curl: '28', expected: 1 },
  { compose: '0', code: '200', curl: '28', expected: 1 },
  { compose: '0', code: '200', curl: '0', expected: 0 },
])('preserves rollout failure status ($compose, $code)', ({ compose, code, curl, expected }) => {
  expect(build).toBeDefined();
  expect(health.startsWith('echo "▸ health')).toBe(true);
  const program = [
    existsSync(helper) ? readFileSync(helper, 'utf8') : '',
    'host=audit.invalid',
    'sudo() { printf "compose output\\n"; return "$COMPOSE_STATUS"; }; export -f sudo',
    `remote() { bash -c "\${1#cd ~/kiss && }"; }`,
    'curl() { printf "%s" "$HEALTH_STATUS"; return "$CURL_STATUS"; }',
    'sleep() { :; }',
    build,
    health,
  ].join('\n');
  const result = spawnSync('bash', ['-euo', 'pipefail', '-c', program], {
    env: {
      PATH: process.env.PATH,
      COMPOSE_STATUS: compose,
      HEALTH_STATUS: code,
      CURL_STATUS: curl,
    },
    encoding: 'utf8',
    timeout: 10_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(expected);
  expect(result.stdout.includes('Makers for the web app:')).toBe(expected === 0);
});

it.each(['maker-a', 'maker-b', 'keeper'])('fails if only %s stays unhealthy', (service) => {
  const program = [
    readFileSync(helper, 'utf8'),
    // A transport stub: also verify that a hung connection cannot consume an unbounded probe.
    `curl() {
      case "$*" in *'--connect-timeout 5 --max-time 10'*) ;; *) return 99 ;; esac
      case "$*" in *"/$FAILED_SERVICE/health"*) printf '503';; *) printf '200';; esac
      printf 'probe\\n' >&2
    }`,
    'sleep() { :; }',
    'wait_for_health audit.invalid',
  ].join('\n');
  const result = spawnSync('bash', ['-euo', 'pipefail', '-c', program], {
    env: { PATH: process.env.PATH, FAILED_SERVICE: service },
    encoding: 'utf8',
    timeout: 10_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`rollout failed: ${service}`);
  expect(result.stderr.match(/probe/g)?.length).toBe(
    30 + ['maker-a', 'maker-b', 'keeper'].indexOf(service),
  );
});
