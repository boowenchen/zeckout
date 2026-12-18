import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { registerZeckoutCheckoutElement } from './element/ZeckoutCheckoutElement.js';
import './styles/tokens.css';
import './styles/global.css';

registerZeckoutCheckoutElement();

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
