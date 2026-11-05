import '@/style.css';

import './gallery.css';

import { wantsWebGL } from '@/render/backend';

import { mountGallery } from './gallery';

const container = document.querySelector<HTMLElement>('#gallery');
if (!container)
  throw new Error('Missing #gallery element');

void mountGallery(container, { backend: wantsWebGL(window.location.search) ? 'webgl2' : 'auto' });
