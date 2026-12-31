import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/index.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import { load } from './store'
import App from './App'
import './style.css'

const root = createRoot(document.querySelector('#root')!)
load()
  .then((state) => root.render(<App {...state} />))
  .catch((e) =>
    root.render(
      <main className="empty">
        <h2>Cannot open local storage</h2>
        <p>{String(e)}</p>
        <p>Enable IndexedDB and local storage, then reload.</p>
      </main>,
    ),
  )
