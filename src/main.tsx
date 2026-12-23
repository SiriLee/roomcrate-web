import { StrictMode } from 'react';
import './styles.css';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { initializeLocale } from './i18n';
import { createAppServices } from './services';

initializeLocale();
const services = createAppServices();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App services={services} />
  </StrictMode>,
);
