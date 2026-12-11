import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  // StrictMode は開発時に起動処理を2回走らせ、Lean を二重に起動してしまうので使わない
  <App />,
)
