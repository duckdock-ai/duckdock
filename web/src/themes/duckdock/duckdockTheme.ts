import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme, neutralPalettes } from '@astryxdesign/theme-neutral';

const light = neutralPalettes.neutral.light;
const DEEP = '#0b0b0b';
const BASE = '#141414';
const RAISED = '#1c1c1c';
const LAYER_1 = '#242424';
const LAYER_2 = '#2e2e2e';
const LAYER_3 = '#3a3a3a';
const LAYER_4 = '#5c5c5c';
const TEXT_BASE = '#fafafa';
const TEXT_MUTED = '#aeaeae';
const TEXT_FAINT = '#808080';
const ICON_BASE = '#dbdbdb';

export const colorModes = ['light', 'dark'];

export const duckdockTheme = defineTheme({
  name: 'duckdock',
  extends: neutralTheme,
  tokens: {
    '--color-background-body': [light[95], BASE],
    '--color-background-surface': [light[100], BASE],
    '--color-background-card': [light[100], RAISED],
    '--color-background-popover': [light[100], LAYER_1],
    '--color-background-muted': [light[95], LAYER_1],
    '--color-accent': [light[10], TEXT_BASE],
    '--color-accent-muted': [light[85], LAYER_3],
    '--color-neutral': [`${light[0]}0F`, '#ffffff0f'],
    '--color-overlay': [`${light[0]}80`, '#00000099'],
    '--color-overlay-hover': [`${light[0]}0D`, '#ffffff0f'],
    '--color-overlay-pressed': [`${light[0]}1A`, '#ffffff1a'],
    '--color-text-primary': [light[0], TEXT_BASE],
    '--color-text-secondary': [light[30], TEXT_MUTED],
    '--color-text-disabled': [light[60], LAYER_4],
    '--color-text-accent': [light[10], TEXT_BASE],
    '--color-on-accent': [light[100], DEEP],
    '--color-icon-accent': [light[10], TEXT_BASE],
    '--color-icon-primary': [light[0], ICON_BASE],
    '--color-icon-secondary': [light[45], TEXT_FAINT],
    '--color-icon-disabled': [light[60], LAYER_4],
    '--color-border': [`${light[0]}14`, '#ffffff14'],
    '--color-border-emphasized': [light[85], '#ffffff33'],
    '--color-border-control': [light[55], LAYER_4],
    '--color-skeleton': [light[85], LAYER_2],
    '--color-shadow': [`${light[0]}1A`, '#0000004d'],
    '--color-info': ['#0074e2', '#7698fd'],
    '--color-text-info': [neutralPalettes.blue.light[45], '#7698fd'],
    '--color-info-muted': [neutralPalettes.blue.light[85], '#021945'],
    '--color-success': ['#198100', '#6bd586'],
    '--color-text-success': [neutralPalettes.green.light[45], '#6bd586'],
    '--color-success-muted': [neutralPalettes.green.dark[85], '#14361d'],
    '--color-text-warning': [neutralPalettes.yellow.light[45], '#f2cf76'],
    '--color-warning-muted': [neutralPalettes.yellow.dark[90], '#4b4025'],
    '--color-error': ['#c9303a', '#f17471'],
    '--color-text-error': [neutralPalettes.red.light[45], '#f17471'],
    '--color-error-muted': [neutralPalettes.red.light[85], '#461516'],
  },
  localTokens: {
    '--color-brand': ['#ffd23f', '#ffd23f'],
    '--color-on-brand': ['#141414', '#141414'],
    '--color-text-brand': ['#8a5c00', '#ffd23f'],
    '--color-duck-ink': ['#141414', '#141414'],
    '--color-duck-halo': ['#ffffff', '#f4f3ef'],
    '--color-duck-bill': ['#ff8a1f', '#ff8a1f'],
    '--color-duck-yellow': ['#ffd23f', '#ffd23f'],
    '--color-duck-lilac': ['#d9ccff', '#d9ccff'],
    '--color-duck-mint': ['#bfefdd', '#bfefdd'],
    '--color-duck-sky': ['#c4e3fb', '#c4e3fb'],
    '--color-duck-peach': ['#ffd9b8', '#ffd9b8'],
    '--color-duck-butter': ['#ffe9a8', '#ffe9a8'],
    '--color-duck-rose': ['#ffc9d6', '#ffc9d6'],
    '--color-duck-sage': ['#d6e7b8', '#d6e7b8'],
    '--color-duck-sand': ['#eadbc8', '#eadbc8'],
    '--color-duck-coral': ['#ffb8a8', '#ffb8a8'],
    '--color-duck-ice': ['#d2f1f4', '#d2f1f4'],
    '--color-duck-slate': ['#d5dae3', '#d5dae3'],
  },
});
