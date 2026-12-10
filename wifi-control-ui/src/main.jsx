import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
// Coachable Robots brand kit (copy of coachablerobots.org/brand), bundled so the dashboard works offline.
import './brand/cr.css';
import './index.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
