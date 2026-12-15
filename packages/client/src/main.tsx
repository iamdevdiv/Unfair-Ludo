import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fredoka';
import '@fontsource-variable/nunito';
import './styles.css';
import { Game } from './Game';
import { Home, Lobby } from './Lobby';
import { tryResume, useApp } from './store';

function App() {
  const app = useApp();
  useEffect(() => { void tryResume(); }, []);
  let screen;
  if (app.pub) screen = <Game />;
  else if (app.lobby && app.status !== 'idle') screen = <Lobby />;
  else screen = <Home />;
  return <div className="phone">{screen}</div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
