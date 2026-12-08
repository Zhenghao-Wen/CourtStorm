import './style.css';
import { App } from './game/App.js';

const boot = async () => {
  const app = new App();
  const loadingText = document.getElementById('loading-text');
  try {
    await app.init();
  } catch (err) {
    console.error(err);
    const msg = document.getElementById('fatal-message');
    if (msg) msg.textContent = err?.stack || err?.message || String(err);
    document.getElementById('fatal')?.classList.remove('hidden');
    document.getElementById('loading')?.classList.add('hidden');
    if (loadingText) loadingText.textContent = '3D 初始化失败';
    window.__COURTSTORM_ERROR__ = String(err?.stack || err);
  }
};

boot();
