// Renders assets/*.svg into the app icon and menu bar icon.
// Run with: npm run icons   (uses Electron as the SVG rasteriser, then macOS iconutil)
import { app, BrowserWindow } from 'electron'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')

// Always rasterise large and scale down: tiny offscreen windows are unreliable.
async function render(svgPath, size) {
  const canvas = 1024
  const win = new BrowserWindow({ width: canvas, height: canvas, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } })
  const svg = readFileSync(svgPath, 'utf8').replace('<svg ', `<svg width="${canvas}" height="${canvas}" style="display:block" `)
  const page = join(tmpdir(), `docket-icon-${Date.now()}.html`)
  writeFileSync(page, `<html><body style="margin:0;background:transparent;overflow:hidden">${svg}</body></html>`)
  await win.loadFile(page)
  await new Promise((r) => setTimeout(r, 300))
  const image = await win.webContents.capturePage()
  win.destroy()
  rmSync(page, { force: true })
  return image.resize({ width: size, height: size, quality: 'best' }).toPNG()
}

app.disableHardwareAcceleration()
// Each render closes its window; without this Electron would quit after the first one.
app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  try {
  const logo = join(root, 'assets/logo.svg')
  writeFileSync(join(root, 'build/icon.png'), await render(logo, 1024))
  const set = join(root, 'build/icon.iconset')
  rmSync(set, { recursive: true, force: true })
  mkdirSync(set, { recursive: true })
  for (const size of [16, 32, 128, 256, 512]) {
    writeFileSync(join(set, `icon_${size}x${size}.png`), await render(logo, size))
    writeFileSync(join(set, `icon_${size}x${size}@2x.png`), await render(logo, size * 2))
  }
  if (process.platform === 'darwin') execFileSync('iconutil', ['-c', 'icns', set, '-o', join(root, 'build/icon.icns')])
  rmSync(set, { recursive: true, force: true })
  writeFileSync(join(root, 'resources/trayTemplate@2x.png'), await render(join(root, 'assets/tray.svg'), 36))
  } catch (e) {
    console.error(e)
    process.exitCode = 1
  }
  app.quit()
})
