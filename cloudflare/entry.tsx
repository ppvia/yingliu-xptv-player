import {createRoot} from 'react-dom/client';
import PlayerApp from '../app/player-app';
createRoot(document.getElementById('root')!).render(<PlayerApp/>);
// Registered after load so it never competes with the first paint.
if('serviceWorker' in navigator)window.addEventListener('load',()=>{navigator.serviceWorker.register('/sw.js').catch(()=>{});});
