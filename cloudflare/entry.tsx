import {createRoot} from 'react-dom/client';
import PlayerApp from '../app/player-app';
// The service worker reports a newer deployment: reload into it, unless a
// video is on screen (then the next visit picks it up).
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',event=>{
  if(event.data==='yl-update'&&!location.pathname.startsWith('/watch/')&&!sessionStorage.getItem('yl-reloaded')){sessionStorage.setItem('yl-reloaded','1');location.reload();}
});
createRoot(document.getElementById('root')!).render(<PlayerApp/>);
// Registered after load so it never competes with the first paint.
if('serviceWorker' in navigator)window.addEventListener('load',()=>{navigator.serviceWorker.register('/sw.js').catch(()=>{});});
