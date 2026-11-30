import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyPersistentServerUrl } from './server-setting';
import './styles.css';

async function bootstrap(): Promise<void> {
  await applyPersistentServerUrl();
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void bootstrap();
