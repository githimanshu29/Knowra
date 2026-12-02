import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { store } from './store/index.js';
import { TooltipProvider } from './components/ui/Tooltip.js';
import './index.css';
import App from './App.tsx';

// Mounts React root tree with Redux store and Radix TooltipProvider
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Provider store={store}>
      <TooltipProvider delayDuration={200}>
        <App />
      </TooltipProvider>
    </Provider>
  </StrictMode>
);
