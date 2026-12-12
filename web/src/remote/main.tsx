import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RemoteApp } from './RemoteApp';
import '../styles.css';
import './remote.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

createRoot(container).render(
  <StrictMode>
    <RemoteApp />
  </StrictMode>,
);
