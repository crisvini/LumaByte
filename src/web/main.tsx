import '@fontsource-variable/geist/wght.css';
import '@fontsource-variable/geist-mono/wght.css';
import 'antd/dist/reset.css';
import './styles/global.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('The root element is missing from index.html');
}

createRoot(rootElement).render(<App />);
