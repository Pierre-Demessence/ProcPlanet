import './style.css';

import { mountApp } from '@/app/app';
import { wantsWebGL } from '@/render/backend';

const container = document.querySelector<HTMLElement>('#app');
if (!container)
  throw new Error('Missing #app element');

void mountApp(container, { backend: wantsWebGL(window.location.search) ? 'webgl2' : 'auto' });
