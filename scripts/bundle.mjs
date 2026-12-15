import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'
const r = await build({
  stdin: {
    contents:
      "import qr from 'qrcode/lib/core/qrcode.js'; export const matrix = text => qr.create(text, { errorCorrectionLevel:'M' }).modules",
    resolveDir: process.cwd()
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  minify: true,
  legalComments: 'eof',
  write: false
})
writeFileSync(
  'src/matrix.js',
  '// Generated from qrcode and dijkstrajs. See THIRD_PARTY.md and scripts/bundle.mjs.\n' +
    r.outputFiles[0].text
)
