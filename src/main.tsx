import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { PreferencesProvider } from './i18n';
import App from './App';
import './styles.css';
import './contract.css';
import './reports.css';
import './field-travel.css';
import './people.css';
import './logistics.css';
import './search.css';
import './documents.css';
import './premium-ui.css';
const queryClient=new QueryClient({defaultOptions:{queries:{staleTime:120000,retry:1,refetchOnWindowFocus:false}}});
if('serviceWorker' in navigator&&import.meta.env.PROD)window.addEventListener('load',()=>{navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).then(registration=>registration.update()).catch(()=>{});});
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><QueryClientProvider client={queryClient}><PreferencesProvider><BrowserRouter><App/></BrowserRouter></PreferencesProvider></QueryClientProvider></React.StrictMode>);


import './charm-redesign.css';
import './modern-theme.css';
import './admin-executive.css';
import './visit-monitoring.css';
import './order-monitoring.css';
import './executive-refinement.css';

import "./layout-safety.css";
