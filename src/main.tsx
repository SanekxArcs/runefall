import { createRoot } from 'react-dom/client';
import App from './App';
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

createRoot(document.getElementById('root')!).render(<App />);
