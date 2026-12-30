// The one command for all automated checks: npm run check
import { spawn } from 'node:child_process'

function run(name) {
  const start = Date.now()
  return new Promise((resolve) => {
    const child = spawn(`npm run --silent ${name}`, { shell: true })
    let output = ''
    child.stdout.on('data', (data) => (output += data))
    child.stderr.on('data', (data) => (output += data))
    child.on('close', (code) => {
      console.log(`\n${code === 0 ? 'PASS' : 'FAIL'}  ${name} (${((Date.now() - start) / 1000).toFixed(1)}s)\n${output.trim()}`)
      resolve(code === 0)
    })
  })
}

const first = await Promise.all(['check:private', 'typecheck', 'test', 'build'].map(run))
// Browser tests need the finished build.
const passed = first.every(Boolean) && (await run('test:e2e'))
console.log(passed ? '\nAll checks passed.' : '\nChecks failed.')
process.exit(passed ? 0 : 1)
