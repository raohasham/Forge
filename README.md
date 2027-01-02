# Forge

Forge is a local-first IDE for the browser. Open a workspace, edit the code in Monaco and see the result alongside the editor. Files, history and SQLite data live in the browser. Forge has no application backend or login.

![The Forge workbench with the Orbit React starter, TypeScript editor and terminal](docs/forge.png)

## Try it locally

Use Node.js 24 and npm to build and serve the static app.

```sh
npm ci
npm run build
npm run preview
```

Open http://localhost:4173 in a current desktop Chromium browser. Use `npm run dev` for development. The offline cache is enabled in production builds.

1. In the Orbit starter, change `useState(5)` in `src/App.tsx` to `useState(2)`. The preview changes from Saturn to Earth.
2. Open **Source control**, enter a message and commit your files. Edit again to compare against the last commit.
3. In **History**, save a snapshot before trying a large change. Select a snapshot to restore it. Restoring also backs up the current files.
4. Select **orbit → New workspace** for HTML, Python, SQLite or Node.js. Use **Run** to execute the project or the active Python or SQL file.
5. Use **Export ZIP** to keep a separate backup. Imports open as new workspaces and wait for you to run them.
6. Open **Pair editing** to work on one file together. The host reviews the draft before applying it to the workspace.

## Working with an existing project

- **Preview a website** — Import a text-only ZIP. Forge finds `index.html` or `index.htm` at the top level or inside one enclosing folder, including the common `project-main/` layout. ZIP export keeps the original paths. Select another HTML file and press **Run** to preview it directly. Local HTML links, external script files in the workspace, inline JavaScript modules, stylesheets and SVG images work in the preview. The preview uses local files and does not provide server-side routing.
- **Run one utility** — In a website project, **Run** normally starts the site. To execute a JavaScript or TypeScript file separately, use **Run options → Run active file** or type `run tools/sum.ts` in the Forge terminal. Check **Console** for output. **Refresh preview** reruns that file.
- **Run a Python report** — A script in `tools/report.py` can import a sibling `tools/prices.py`. The script directory takes precedence over the workspace root for imports. Relative file reads start at the workspace root.
- **Keep projects open side by side** — Select or import a different project in each tab. Reloading restores that tab’s workspace. If you edit the same project in two tabs, the revision check still protects the first save. Use **Pair editing** to edit a shared draft together.

See the [workflow checklist](docs/workflows.md) for concrete examples and limits.

## Pair editing

Forge uses Yjs and Monaco to merge concurrent edits and show the other cursor. Pick one file up to 48,000 characters. Share invitation codes privately with a trusted partner. The codes expire after five minutes.

- **Two tabs** — Select **Share with another tab**. Open Forge in a second tab on the same origin and browser profile, select **Pair editing**, paste the invitation and choose **Join session**. This uses BroadcastChannel and works offline after caching. Tabs in one browser profile already have access to the same local storage.
- **Two devices** — Select **Share with another device**. The guest pastes the invitation into **Pair editing**, then sends the generated reply to the host. The host pastes it and selects **Connect**. This uses a direct WebRTC data channel with manual signaling. It needs a reachable network path, usually on the same LAN. Some browsers or networks prevent it. No discovery or relay service is configured. The codes can include network addresses.

The shared draft starts with the file name and text. Edits and cursor positions travel between the two editors. The session gives the other device no terminal or project access. Incoming changes stay in memory and do not run. Either person can **Download draft**. The host can **Apply to file** to end the session, take a recovery snapshot and save the changes. Review the file before running. After a disconnect, keep both copies if the final edits were still in transit.

## What runs where

| Component   | Execution and storage                                                                                                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web preview | esbuild-wasm resolves project files in memory. A sandboxed iframe runs HTML, JavaScript, TypeScript, JSX and CSS with bundled React 19. The unmodified starter is precompiled.                            |
| Python      | Pyodide runs in a dedicated worker with a fresh filesystem populated from the workspace. Output goes to the terminal. Files written by Python are temporary.                                              |
| SQL         | sql.js runs SQLite in a worker. A successful batch saves database bytes with the workspace. The results grid shows up to 500 rows per result. Failed runs preserve the last saved database.               |
| Terminal    | xterm.js starts in a small Forge command shell. Use `help`, `ls`, `cat`, `open`, `run`, `python`, `sqlite`, `forge dev` or `clear`. Use `jsh` for the WebContainer shell.                                 |
| Node.js     | Optional WebContainers run Node and npm on the device. Starting the runtime contacts StackBlitz. Package downloads need network access.                                                                   |
| Git         | isomorphic-git writes real blobs, trees and commits to a browser-local repository on main. The source panel shows the latest 50 commits. Restore replaces working files and leaves commit history intact. |
| Storage     | IndexedDB holds workspaces and the 20 most recent snapshots per workspace. Saves use a revision check inside a read-write transaction. A stale tab can export its changes before reloading.               |

### Node.js and packages

Choose **Run options → Start Node.js shell**. Once the shell is ready, try `node -v` or `npm install && npm run dev` in Orbit. Editor changes are synchronized into this temporary runtime. To bring text changes made in the shell back into the editor, use **Pull Node.js files into workspace** in the terminal toolbar **before** stopping. Review the confirmation. Generated dependencies, build output, caches and Git metadata are excluded.

Some privacy settings block service workers on WebContainer preview origins. The **HTTP response** button reads a GET request to the root path from inside Node and displays the raw status and body. This diagnostic works independently of the embedded WebContainer page. The ordinary React preview runs locally and works offline once cached.

### Shortcuts

| Action         | Windows / Linux | macOS          |
| -------------- | --------------- | -------------- |
| Commands       | Ctrl K          | Cmd K          |
| Open file      | Ctrl P          | Cmd P          |
| Save           | Ctrl S          | Cmd S          |
| Run            | Ctrl Enter      | Cmd Enter      |
| Sidebar        | Ctrl B          | Cmd B          |
| Terminal       | Ctrl + backtick | Cmd + backtick |
| Search project | Ctrl Shift F    | Cmd Shift F    |

## Hosting

Publish the contents of `dist/` at the root of a dedicated HTTPS origin. Serve WebAssembly as `application/wasm`. The production service worker precaches the editor, fonts, compiler and compute runtimes. Wait for **Settings → Storage & runtime → Offline cache ready** before disconnecting. Close all Forge tabs to let a waiting service worker update activate.

Vite dev and preview set the following headers. A compatible static host can use the bundled `_headers` file. Configure equivalent response headers manually on other hosts.

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Referrer-Policy: strict-origin-when-cross-origin
```

WebContainers require cross-origin isolation and a supported browser. Review [browser requirements](https://webcontainers.io/guides/browser-support) and [commercial terms](https://webcontainers.io/enterprise) before distributing a commercial product.

## Trust and limits

- Run trusted code only. Python has access to browser APIs through its JavaScript bridge. Worker isolation supports cancellation and responsiveness. It is not a hostile-code security boundary. A web preview can still consume CPU or hang its tab.
- Open imported workspaces for review before running them. Avoid storing secrets. Code and npm scripts you run may access external services.
- Python and SQL runs have a 30-second timeout. The bundled Python runtime includes the standard library. Third-party Python packages are outside the built-in workflow.
- ZIP interchange supports UTF-8 text and the reserved `.forge-db.sqlite` database file. Git objects, snapshots, dependencies and private browser settings stay on the device. The importer accepts up to 500 workspace entries, 1 million characters per file and 5 million total. The archive limit is 24 MB. SQLite imports and saves are limited to 8 MB. Forge verifies imported databases with SQLite’s quick check before creating a workspace. A worker handles ZIP compression and extraction so the editor stays responsive.
- Browser storage can be evicted or cleared. Export backups before changing browsers, origins or profiles. Git remotes, account sync, workspace-wide multiplayer editing and arbitrary native binaries are outside this version.

### Recovering a draft

If an edit crosses a text limit, Forge keeps the full draft and pauses ZIP export. **Draft saved locally** confirms the browser saved it. **Unsaved changes** means you should keep the tab open. In either case, use **Recover draft** to download the affected file, all file contents as a JSON map keyed by path, or the SQLite database separately. The JSON is for manual recovery. Forge imports ZIP files.

You can still create files, rename them and split large files. Shorten individual files to 1 million characters or less and reduce the workspace to 5 million characters or less. Remove any null characters. ZIP export becomes available again as soon as these conditions are met.

## Verification

Run the full checks in a development workspace with Node.js 24. Leave port 4173 free so Playwright can start its own production preview.

```sh
npm ci
npx playwright install chromium
TEST_NODE=1 npm run verify
```

Set `CHROMIUM_PATH` to use an installed Chromium executable and skip the browser download. The local check runs the dependency audit, formatting checks, unit tests, TypeScript, the production build and browser tests. Omit `TEST_NODE=1` to skip the network-dependent WebContainer test. Use `npm test` for the quick unit suite.

GitHub Actions only runs unit tests when manually requested. Pushes and pull requests start no jobs. Run the full checks locally before releasing a build.
