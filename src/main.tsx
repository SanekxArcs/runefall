import { createRoot } from 'react-dom/client';
import App from './App';
import { startLang } from './i18n';
import { watchChunkErrors } from './reload';
import { startUpdates } from './update';
import { startPurchases } from './ui/purchases';
import './styles.css';
import './hud.css';
import './nav.css';
import './plate.css';
import './hall.css';
import './feel.css';
import './coach.css';

watchChunkErrors();
startUpdates();
startPurchases();

// the texts first: nothing flashes up in another language
void startLang().then(() => createRoot(document.getElementById('root')!).render(<App />));
