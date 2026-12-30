// Fails if a file that could contain a pilot's private material is, or could be, committed.
import { execFileSync } from 'node:child_process'

const list = (...args) => execFileSync('git', ['ls-files', '-z', ...args], { encoding: 'utf8' }).split('\0').filter(Boolean)
const files = new Set([...list('--cached'), ...list('--others', '--exclude-standard')])

const forbidden = [/(^|\/)requirements\.md$/i, /(^|\/)flightbinder-private\//i, /\.lua$/i, /(^|\/)data\//i, /\.(webp|png|jpe?g|gif|avif|heic)$/i]
const problems = [...files].filter(
  (file) => forbidden.some((rule) => rule.test(file)) || (/\.html?$/i.test(file) && file !== 'src/web/index.html'),
)

if (problems.length) {
  console.error(`Private or unexpected files are not ignored by Git:\n${problems.map((file) => `  ${file}`).join('\n')}`)
  process.exit(1)
}
console.log(`${files.size} public files checked.`)
