import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fredoka';
import '@fontsource-variable/nunito';
import './styles.css';
import { Game } from './Game';
import { Rig } from './Rig';
import { Home, Lobby } from './Lobby';
import { tryResume, trollCode, useApp, wake } from './store';

function App() {
  const app = useApp();
  useEffect(() => { void tryResume(); }, []);
  useEffect(() => {
    const w = () => { if (!document.hidden) wake(); };
    document.addEventListener('visibilitychange', w);
    window.addEventListener('online', wake);
    window.addEventListener('focus', w);
    return () => { document.removeEventListener('visibilitychange', w); window.removeEventListener('online', wake); window.removeEventListener('focus', w); };
  }, []);
  let screen;
  if (app.pub) screen = <Game />;
  else if (app.lobby && app.status !== 'idle') screen = <Lobby />;
  else screen = <Home />;
  return (
    <div className="phone">
      {app.status === 'offline' && <div className="reconnect-bar" role="status"><span>Reconnecting…</span><button onClick={wake}>Retry</button></div>}
      {screen}
    </div>
  );
}

const rigPage = location.pathname.replace(/\/+$/, '') === '/rig';
if (!trollCode(new URLSearchParams(location.search).get('room'))) createRoot(document.getElementById('root')!).render(<StrictMode>{rigPage ? <Rig /> : <App />}</StrictMode>);
