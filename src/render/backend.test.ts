import { describe, expect, it } from 'vitest';

import { chooseBackend, wantsWebGL } from './backend';

describe('wantsWebGL', () => {
  it('is true for ?webgl in any form but off', () => {
    expect(wantsWebGL('?webgl')).toBe(true);
    expect(wantsWebGL('?seed=a&webgl=1')).toBe(true);
    expect(wantsWebGL('?webgl=0')).toBe(false);
    expect(wantsWebGL('?webgl=false')).toBe(false);
    expect(wantsWebGL('')).toBe(false);
  });
});

describe('chooseBackend', () => {
  it('prefers WebGPU', () => {
    expect(chooseBackend({ forceWebGL: false, hasWebGL2: true, hasWebGPU: true })).toBe('webgpu');
  });

  it('uses WebGL2 when WebGPU is missing or forced away', () => {
    expect(chooseBackend({ forceWebGL: false, hasWebGL2: true, hasWebGPU: false })).toBe('webgl2');
    expect(chooseBackend({ forceWebGL: true, hasWebGL2: true, hasWebGPU: true })).toBe('webgl2');
  });

  it('returns null without WebGPU or WebGL2, so a notice replaces the globe', () => {
    expect(chooseBackend({ forceWebGL: false, hasWebGL2: false, hasWebGPU: false })).toBeNull();
    expect(chooseBackend({ forceWebGL: true, hasWebGL2: false, hasWebGPU: true })).toBeNull();
  });
});
