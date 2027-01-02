import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';

import { ApiError } from './api';
import { App } from './App';
import { WorkbenchProvider } from './shell';
import { ConfirmProvider } from './ui';
import './styles.css';
import './board.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // permission errors are answers, not transient failures
      retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
      refetchOnWindowFocus: false,
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <WorkbenchProvider>
          <ConfirmProvider>
            <App />
          </ConfirmProvider>
        </WorkbenchProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
