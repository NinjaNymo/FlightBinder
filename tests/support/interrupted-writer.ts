// Saves the same file without pause until the test kills this process.
import { formatJson, writeFileSafely } from '../../src/server/storage/files.ts'

const file = process.argv[2]!
for (let count = 0; ; count++) {
  await writeFileSafely(file, formatJson({ count, text: 'x'.repeat(200_000), end: count }))
  if (count === 0) console.log('ready')
}
