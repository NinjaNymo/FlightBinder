// Builds the image and tests it with generated data. Needs Docker on Linux.
// Usage: npm run check:container [-- image-name]
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const image = process.argv[2] ?? 'flightbinder:check'
const id = `flightbinder-check-${process.pid}`
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
const containers = new Set()
const folders = []

function folder() {
  const dir = mkdtempSync(path.join(tmpdir(), 'flightbinder-container-'))
  chmodSync(dir, 0o777)
  folders.push(dir)
  return dir
}

function start(name, ...args) {
  containers.add(`${id}-${name}`)
  // Short health intervals keep the test quick. The checked command is the image's own.
  docker('run', '--detach', '--health-start-period', '0s', '--health-interval', '2s', '--health-retries', '3', '--name', `${id}-${name}`, ...args, image)
  return `${id}-${name}`
}

async function waitFor(name, wanted) {
  for (let i = 0; i < 60; i++) {
    const state = docker('inspect', '--format', '{{.State.Health.Status}}', name)
    if (state === wanted) return
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error(`${name} did not become ${wanted}\n${logs(name)}`)
}

function logs(name) {
  const result = spawnSync('docker', ['logs', name], { encoding: 'utf8' })
  return result.stdout + result.stderr
}

function status(name) {
  return JSON.parse(docker('exec', name, 'node', '-e', "fetch('http://127.0.0.1:8765/api/status').then(r => r.text()).then(console.log)"))
}

try {
  execFileSync('docker', ['build', '--tag', image, '.'], { stdio: 'inherit' })
  docker('network', 'create', '--internal', id)

  const data = folder()
  const readOnly = folder()
  writeFileSync(path.join(readOnly, 'example.json'), '{ "name": "Example" }\n')

  const offline = start('offline', '--network', id, '--volume', `${data}:/data`)
  const blocked = start('read-only', '--network', id, '--volume', `${readOnly}:/data:ro`)
  const unmapped = start('unmapped', '--network', id)
  const published = start('published', '--publish', '127.0.0.1::8765', '--volume', `${folder()}:/data`)
  await Promise.all([waitFor(offline, 'healthy'), waitFor(blocked, 'unhealthy'), waitFor(unmapped, 'unhealthy'), waitFor(published, 'healthy')])

  assert.deepEqual(status(offline), { version, storage: { ok: true, path: '/data' } })
  assert.deepEqual(readdirSync(data), [], 'the storage check left files behind')
  assert.equal(docker('exec', offline, 'id', '-u'), '99')
  const outside = spawnSync('docker', ['exec', offline, 'node', '-e', "fetch('https://example.com', { signal: AbortSignal.timeout(5000) }).then(() => process.exit(0), () => process.exit(7))"])
  assert.equal(outside.status, 7, 'the offline container could reach the internet')
  console.log('PASS  starts offline with an empty folder')

  assert.match(logs(blocked), /STORAGE PROBLEM at \/data\n.*read-only/)
  assert.deepEqual(readdirSync(readOnly), ['example.json'])
  console.log('PASS  reports a read-only folder and leaves it unchanged')

  assert.match(logs(unmapped), /STORAGE PROBLEM at \/data\n.*does not exist/)
  console.log('PASS  reports a missing mapping')

  const address = docker('port', published, '8765/tcp').split('\n')[0]
  assert.equal((await fetch(`http://${address}/`)).status, address.endsWith(':8765') ? 200 : 403)
  console.log('PASS  publishes its port and refuses an unapproved address')

  writeFileSync(path.join(data, 'example.json'), '{ "name": "Example" }\n')
  docker('stop', offline)
  assert.equal(docker('inspect', '--format', '{{.State.ExitCode}}', offline), '0', 'the container did not stop cleanly')
  docker('rm', offline)
  containers.delete(offline)
  const replacement = start('replacement', '--network', id, '--volume', `${data}:/data`)
  await waitFor(replacement, 'healthy')
  assert.equal(readFileSync(path.join(data, 'example.json'), 'utf8'), '{ "name": "Example" }\n')
  console.log('PASS  keeps content when the container is replaced')

  const files = docker('run', '--rm', '--entrypoint', 'find', image, '/app', '-path', '/app/node_modules', '-prune', '-o', '-type', 'f', '-print').split('\n')
  const unexpected = files.filter((file) => !/^\/app\/(package(-lock)?\.json|src\/(server|shared)\/|dist\/web\/)/.test(file))
  assert.deepEqual(unexpected, [], 'unexpected files in the image')
  console.log('PASS  contains only application files')
} finally {
  for (const name of containers) spawnSync('docker', ['rm', '--force', name])
  spawnSync('docker', ['network', 'rm', id])
  for (const dir of folders) rmSync(dir, { recursive: true, force: true })
}
