import app from './starter/App.tsx.txt?raw'
import planet from './starter/Planet.tsx.txt?raw'
import styles from './starter/styles.css.txt?raw'
import data from './starter/planets.ts.txt?raw'
import { project } from './model'

export const templates = [
  'React + TypeScript',
  'HTML + JavaScript',
  'Python',
  'SQLite',
  'Node.js',
] as const
export function starter(name = 'orbit', kind: string = templates[0]) {
  if (kind === templates[1])
    return project(name, {
      'index.html':
        '<!doctype html>\n<html>\n<head>\n  <link rel="stylesheet" href="./style.css">\n</head>\n<body>\n  <h1>Hello, Forge!</h1>\n  <script src="./main.js"></script>\n</body>\n</html>',
      'style.css': 'body { font: 18px system-ui; padding: 2rem; color: #83afff; background: #10141b; }',
      'main.js': "console.log('Hello from JavaScript!')",
    })
  if (kind === templates[2])
    return project(name, {
      'main.py':
        'from math import pi\n\nfor radius in range(1, 6):\n    area = pi * radius ** 2\n    print(f"Radius {radius} → area {area:.2f}")\n',
    })
  if (kind === templates[3])
    return project(name, {
      'query.sql':
        "CREATE TABLE IF NOT EXISTS planets (name TEXT PRIMARY KEY, radius INTEGER);\nINSERT OR REPLACE INTO planets VALUES\n  ('Earth', 6371), ('Saturn', 58232), ('Mars', 3389);\n\nSELECT * FROM planets ORDER BY radius DESC;",
    })
  if (kind === templates[4])
    return project(name, {
      'server.js':
        "const http = require('node:http')\n\nhttp.createServer((req, res) => {\n  res.end('Hello from Node.js!')\n}).listen(3000)\n",
      'package.json': '{"scripts":{"start":"node server.js"}}',
    })
  const w = project(name, {
    'src/App.tsx': app,
    'src/main.tsx':
      "import React from 'react'\nimport { createRoot } from 'react-dom/client'\nimport App from './App'\n\ncreateRoot(document.getElementById('root')!).render(<App />)\n",
    'src/Planet.tsx': planet,
    'src/planets.ts': data,
    'src/styles.css': styles,
    'index.html':
      '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>Orbit</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>',
    'package.json': JSON.stringify(
      {
        name: 'orbit',
        private: true,
        type: 'module',
        scripts: { dev: 'vite', build: 'vite build' },
        dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
        devDependencies: { vite: '^7.0.0' },
      },
      null,
      2,
    ),
    'README.md':
      '# Orbit\n\nAn illustrated tour of the solar system. Change the initial index in src/App.tsx or edit src/planets.ts to customize the preview.\n\nIn Forge, use Run for the built-in preview. For a standard Vite session, start the Node.js shell and run npm install && npm run dev.\n',
    'tsconfig.json':
      '{ "compilerOptions": { "jsx": "react-jsx", "module": "ESNext", "target": "ES2022" } }',
  })
  return { ...w, tabs: [w.active, 'src/styles.css', 'index.html'] }
}
