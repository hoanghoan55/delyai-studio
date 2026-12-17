import { createRoot } from 'react-dom/client';
import './styles.css';
import './editor/studio-editor.css';
import './editorial-studio.css';
import App from './App.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import './pure-dark-studio.css';

createRoot(document.getElementById('root')).render(<ErrorBoundary><App /></ErrorBoundary>);

// Tắt màn hình Splash Loading sau khi React đã mount và sẵn sàng
if (typeof window !== 'undefined') {
  requestAnimationFrame(() => {
    setTimeout(() => {
      const splash = document.getElementById('app-splash-loader');
      if (splash) {
        splash.classList.add('is-loaded');
        setTimeout(() => splash.remove(), 400);
      }
    }, 450);
  });
}
