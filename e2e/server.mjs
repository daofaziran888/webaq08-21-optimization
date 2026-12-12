import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

// 简单静态服务器：root 通过环境变量 ROOT 注入，SPA 路由回退到 index.html。
const root = normalize(process.env.ROOT || process.cwd())
const port = Number(process.env.PORT || 4173)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`)
  let pathname = decodeURIComponent(url.pathname)
  let filePath = join(root, pathname)
  try {
    const info = await stat(filePath).catch(() => null)
    if (!info || info.isDirectory()) {
      // SPA 回退
      filePath = join(root, 'index.html')
    }
    const content = await readFile(filePath)
    res.writeHead(200, { 'content-type': MIME[extname(filePath)] || 'application/octet-stream' })
    res.end(content)
  } catch (error) {
    res.writeHead(500)
    res.end(String(error))
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`static server root=${root} on http://127.0.0.1:${port}`)
})
