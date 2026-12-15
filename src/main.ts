// src/main.ts
import './styles/main.css';
import { Game } from './game/Game';
import { registerSW } from 'virtual:pwa-register';

// Enregistrement Service Worker pour PWA
if ('serviceWorker' in navigator) {
  registerSW({
    onNeedRefresh() {
      if (confirm('Une nouvelle version est disponible. Recharger ?')) {
        window.location.reload();
      }
    },
    onOfflineReady() {
      console.log('📱 Application prête pour le mode hors-ligne');
    }
  });
}

// Initialisation du jeu
document.addEventListener('DOMContentLoaded', async () => {
  const canvas = document.getElementById('isoCanvas') as HTMLCanvasElement;
  if (!canvas) {
    console.error('Canvas #isoCanvas introuvable');
    return;
  }
  
  try {
    const game = new Game(canvas);
    await game.init();
    (window as any).__GAME__ = game; // Pour debug console
    console.log('🎮 SuperMarket U Tycoon v2 initialisé !');
  } catch (error) {
    console.error('Erreur initialisation:', error);
    document.body.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:center;height:100vh;background:#0f294a;color:#fff;padding:20px;text-align:center;">
        <div>
          <h1>⚠️ Erreur de chargement</h1>
          <p>${error instanceof Error ? error.message : 'Erreur inconnue'}</p>
          <button onclick="location.reload()" style="margin-top:16px;padding:12px 24px;background:#fbbf24;border:none;border-radius:8px;font-weight:bold;cursor:pointer;">Réessayer</button>
        </div>
      </div>
    `;
  }
});

// Gestion visibilité page (pause/reprise)
document.addEventListener('visibilitychange', () => {
  const game = (window as any).__GAME__;
  if (game) {
    if (document.hidden) {
      game.pause();
    } else {
      game.resume();
    }
  }
});

// Gestion erreurs globales
window.addEventListener('error', (e) => {
  console.error('Erreur globale:', e.error);
});

window.addEventListener('unhandledrejection', (e) => {
  console.error('Promise rejetée:', e.reason);
});
