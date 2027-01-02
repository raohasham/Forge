# Forge workflow checklist

Use a current Chromium browser with a trusted project. A fresh profile starts with Orbit. Wait for **Settings → Storage & runtime → Offline cache ready** before going offline.

## Build and run

| Goal                            | Try this                                                                                                                                        | What to check                                                                                                                    |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Change a React app              | In Orbit, edit the heading, introduce a syntax error and then correct it.                                                                       | The preview updates, Problems reports the error, and the corrected app runs without reloading Forge.                             |
| Open a downloaded website       | Import a UTF-8 ZIP with `cart-main/index.html`, `cart-main/main.css`, `cart-main/src/main.js` and `cart-main/logo.svg`. Click **Run**.          | Import waits for consent. A script reference such as `/src/main.js` resolves from the site's root. CSS and the local SVG render. |
| Work on another page            | Follow a local link to `docs/index.html`, refresh the preview, then select the page in Explorer and run it directly.                            | The address identifies the page. The preview stays on that page and resolves its relative imports.                               |
| Debug a standalone utility      | In a web project, add `tools/sum.ts` containing `console.log(17 * 3)`. Enter `run tools/sum.ts` in the terminal.                                | Console shows 51. Refresh runs the same utility. Running the project again brings back the site.                                 |
| Analyze data in Python          | Create `tools/report.py`, a sibling helper module and a data file at the project root. Import the helper and read the data with `pathlib.Path`. | The helper imports from the script directory. Terminal displays the result. Stop can interrupt a runaway script.                 |
| Explore a saved SQLite database | Run the SQLite starter. Save a snapshot, open a second query, reload, and open Database.                                                        | Browse tables without rerunning any open query. Restore the snapshot to recover earlier data.                                    |
| Run an HTTP server              | Start the Node.js shell and run a Node server. Open **HTTP response**.                                                                          | The server responds from inside the WebContainer. Starting Node and downloading packages need network access.                    |

## Preserve and share work

| Goal                      | Try this                                                                                                                      | What to check                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Stay on the keyboard      | Create a file and type immediately. Use Ctrl P, arrows and Enter to switch files. Repeat Ctrl Shift F.                        | Typing goes to the selected editor or search field. Use Cmd on macOS.                                                     |
| Work on two projects      | Open two tabs, switch projects in one and reload both.                                                                        | Each tab returns to its own project. Conflicting saves to the same project give a warning.                                |
| Undo an experiment        | Commit in Source control, edit the file, compare it and restore the commit.                                                   | The working copy returns to the saved text. A recovery snapshot preserves the previous files.                             |
| Pair on a change          | Exchange an invitation using Pair editing. Type at both ends of a file and download both copies before applying.              | Copies match, the running project stays unchanged until the host applies the draft and a snapshot is available afterward. |
| Continue offline          | Go offline in the first tab after caching. Open Pair editing and Source control. Reload, edit, run React and then run Python. | Both tools open before reloading. Cached runtimes and local storage continue to work.                                     |
| Move a project            | Export ZIP and import the downloaded file as a new workspace.                                                                 | File paths, text and SQLite data survive. Local Git history and snapshots stay with the original workspace.               |
| Recover an oversized edit | Add a character to a file at the one-million-character limit. Reload and use **Recover draft**.                               | You can download the complete text, create another file, shorten the original, and resume ZIP export.                     |

## Boundaries

The fast web preview is designed for local source files and bundled React. Use the Node.js shell for a framework development server or additional npm dependencies. ZIP interchange supports UTF-8 files and Forge's SQLite backup, with up to 500 workspace entries and five million text characters in total. Use SVG for local images. PNGs and other binary assets are outside this ZIP workflow.

Pair editing shares a single draft of up to 48,000 characters. Direct WebRTC depends on the network and browser. Two tabs can pair offline in the same browser profile. Run trusted code only and export important work before clearing browser storage.

The automated checks are in [workflows.spec.ts](../tests/workflows.spec.ts), [forge.spec.ts](../tests/forge.spec.ts) and [unit.test.ts](../tests/unit.test.ts).
