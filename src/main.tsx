import { createRoot } from 'react-dom/client';
import App from './App';
import { startLang } from './i18n';
import { watchChunkErrors } from './reload';
import { startUpdates } from './update';
import { startPurchases } from './ui/purchases';
import { startSync } from './sync/run';
import { getGfx, onGfx } from './ui/prefs';
// from our own address: a font service would learn the address of every player
import '@fontsource/cinzel/900.css';
import '@fontsource/cormorant-sc/600.css';
import '@fontsource/cormorant-sc/700.css';
import '@fontsource-variable/montserrat';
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
startSync();

// nav.css stops the endless animations when saving the battery
const markGfx = () => (document.documentElement.dataset.gfx = getGfx());
markGfx();
onGfx(markGfx);

// the texts first: nothing flashes up in another language
void startLang().then(() => createRoot(document.getElementById('root')!).render(<App />));
