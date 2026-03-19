import type { ThemeConfig } from './types.js';

export const DARK_THEME: ThemeConfig = {
  foreground: '#d4d4d4',
  background: '#1e1e1e',
  cursor: '#ffffff',
  selectionBackground: '#264f78',
  palette: [
    '#000000', '#cd3131', '#0dbc79', '#e5e510',
    '#2472c8', '#bc3fbc', '#11a8cd', '#e5e5e5',
    '#666666', '#f14c4c', '#23d18b', '#f5f543',
    '#3b8eea', '#d670d6', '#29b8db', '#e5e5e5',
  ],
};

export const LIGHT_THEME: ThemeConfig = {
  foreground: '#383a42',
  background: '#fafafa',
  cursor: '#526fff',
  selectionBackground: '#d7d7d7',
  palette: [
    '#000000', '#e45649', '#50a14f', '#986801',
    '#4078f2', '#a626a4', '#0184bc', '#a0a1a7',
    '#5c6370', '#e06c75', '#98c379', '#d19a66',
    '#61afef', '#c678dd', '#56b6c2', '#ffffff',
  ],
};
