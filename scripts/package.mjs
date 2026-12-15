import { mkdirSync, rmSync, copyFileSync, readFileSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const m = JSON.parse(readFileSync('orca-plugin.json', 'utf8'))
if (
  m.id !== 'wechat' ||
  m.execution !== 'trusted-worker' ||
  JSON.stringify(m.capabilities) !== '[{"kind":"secrets:own"}]'
)
  throw Error('Unexpected grants')
const files = [
  'LICENSE',
  'THIRD_PARTY.md',
  'orca-plugin.json',
  'assets/icon.png',
  'assets/cover.png',
  ...[
    'worker.ts',
    'bots.ts',
    'engine.ts',
    'ilink.ts',
    'model.ts',
    'router.ts',
    'vault.ts',
    'words.ts',
    'bridge.ts',
    'panel.tsx',
    'frame.ts',
    'matrix.js'
  ].map((f) => 'src/' + f)
]
const dir = 'out/wechat'
rmSync(dir, { recursive: true, force: true })
for (const sub of ['src', 'assets']) mkdirSync(dir + '/' + sub, { recursive: true })
for (const f of files) {
  if (statSync(f).size > 1024 * 1024) throw Error('Oversized asset')
  copyFileSync(f, dir + '/' + f)
}
rmSync('out/wechat.zip', { force: true })
execFileSync('zip', ['-X', '-q', '-r', 'wechat.zip', 'wechat'], { cwd: 'out' })
console.log(files.length + ' files in out/wechat and out/wechat.zip')
