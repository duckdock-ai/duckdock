import type { ReactNode, SVGProps } from 'react';

const paths = {
  history: <><path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4L4.5 8.8M4.5 5v3.8h3.8" /><path d="M12 8v4.2l2.8 1.6" /></>,
  star: <path d="M12 4.5l2.3 4.7 5.2.8-3.8 3.6.9 5.2-4.6-2.5-4.6 2.5.9-5.2L4.5 10l5.2-.8z" />,
  copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" /></>,
  edit: <><path d="M12 5H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /><path d="M17.5 4.5l2 2L12 14l-3 1 1-3z" /></>,
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  minus: <path d="M5.5 12h13" />,
  fit: <path d="M4.5 9V6a1.5 1.5 0 0 1 1.5-1.5h3M15 4.5h3A1.5 1.5 0 0 1 19.5 6v3M19.5 15v3a1.5 1.5 0 0 1-1.5 1.5h-3M9 19.5H6A1.5 1.5 0 0 1 4.5 18v-3" />,
  search: <><circle cx="11" cy="11" r="5.5" /><path d="M15.2 15.2 19 19" /></>,
  list: <path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />,
  move: <path d="M5 18v-4a4 4 0 0 1 4-4h10M15 6l4 4-4 4" />,
  archive: <><rect x="4" y="5" width="16" height="4" rx="1" /><path d="M5.5 9v8a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V9M10 13h4" /></>,
  trash: <><path d="M5 7h14M10 7V5h4v2M7 7l.8 11a2 2 0 0 0 2 1.9h4.4a2 2 0 0 0 2-1.9L17 7" /><path d="M10.5 11v5M13.5 11v5" /></>,
  rail: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M14.5 4.5v15" /></>,
  collapse: <path d="M6 6l6 6-6 6M13 6l6 6-6 6" />,
  up: <path d="M6 14.5l6-6 6 6" />,
  down: <path d="M6 9.5l6 6 6-6" />,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  mine: <><path d="M4 13.5l2.4-7A2 2 0 0 1 8.3 5h7.4a2 2 0 0 1 1.9 1.5l2.4 7V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" /><path d="M4 13.5h4.5l1 2h5l1-2H20" /></>,
  live: <path d="M3.5 12h4l2.5-6 4 12 2.5-6h4" />,
  evals: <><path d="M9 4.5h6M10 4.5v5.2L5.6 17.4A1.4 1.4 0 0 0 6.8 19.5h10.4a1.4 1.4 0 0 0 1.2-2.1L14 9.7V4.5" /><path d="M7.8 14.5h8.4" /></>,
  week: <><path d="M4.5 19.5h15" /><rect x="6" y="11" width="3" height="6" rx="1" /><rect x="10.5" y="7" width="3" height="10" rx="1" /><rect x="15" y="13" width="3" height="4" rx="1" /></>,
  state: <><path d="M4.5 15.5a7.5 7.5 0 1 1 15 0" /><path d="M12 15.5l3.2-4.2" /><path d="M4.5 19.5h15" /></>,
  board: <><rect x="4" y="5" width="4.5" height="14" rx="1.2" /><rect x="9.75" y="5" width="4.5" height="9" rx="1.2" /><rect x="15.5" y="5" width="4.5" height="11.5" rx="1.2" /></>,
  review: <><rect x="3.5" y="4" width="17" height="16" rx="3" /><rect x="7" y="7.5" width="5" height="3" rx="1" /><rect x="12" y="13.5" width="5" height="3" rx="1" /><path d="M9.5 10.5v2.5a2 2 0 0 0 2 2h.5" /></>,
  pipelines: <><circle cx="6" cy="7" r="2.2" /><circle cx="18" cy="12" r="2.2" /><circle cx="6" cy="17" r="2.2" /><path d="M8.2 7h3.3a2 2 0 0 1 2 2v1a2 2 0 0 0 2 2M8.2 17h3.3a2 2 0 0 0 2-2v-1" /></>,
  agents: <><circle cx="12" cy="8.5" r="3" /><path d="M6 19c.6-3 3-4.5 6-4.5s5.4 1.5 6 4.5M4.5 5.5v2M19.5 5.5v2" /></>,
  code: <><path d="m8.5 8-4 4 4 4M15.5 8l4 4-4 4M13.5 5.5l-3 13" /></>,
  memory: <><path d="M6 4.5h10.5A1.5 1.5 0 0 1 18 6v13.5H7.5A1.5 1.5 0 0 1 6 18z" /><path d="M6 17.5A1.5 1.5 0 0 1 7.5 16H18M9.5 8.5h5M9.5 11.5h3" /></>,
  customize: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><path d="M16.75 14v5.5M14 16.75h5.5" /></>,
  settings: <><path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="17" r="2" /></>,
  chat: <path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6a2.5 2.5 0 0 1-2.5 2.5H11l-4 3.5V15a2.5 2.5 0 0 1-2-2.5z" />,
  bell: <><path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5z" /><path d="M10 20.5h4" /></>,
  follow: <><circle cx="12" cy="12" r="3" /><path d="M12 4v3M12 17v3M4 12h3M17 12h3" /></>,
  split: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M12 5v14" /></>,
  pulls: <><circle cx="6.5" cy="6" r="2.2" /><circle cx="6.5" cy="18" r="2.2" /><circle cx="17.5" cy="18" r="2.2" /><path d="M6.5 8.2v7.6M17.5 15.8V10a3 3 0 0 0-3-3h-3M13.5 4.8 11.3 7l2.2 2.2" /></>,
  pullOpen: <><circle cx="6.5" cy="6" r="2.2" /><circle cx="6.5" cy="18" r="2.2" /><circle cx="17.5" cy="18" r="2.2" /><path d="M6.5 8.2v7.6M17.5 15.8V10a3 3 0 0 0-3-3h-3M13.5 4.8 11.3 7l2.2 2.2" /></>,
  pullDraft: <><circle cx="6.5" cy="6" r="2.2" /><circle cx="6.5" cy="18" r="2.2" /><circle cx="17.5" cy="18" r="2.2" /><path d="M6.5 8.2v7.6M17.5 13v.01M17.5 9.5v.01M17.5 6v.01" /></>,
  pullMerged: <><circle cx="6.5" cy="6" r="2.2" /><circle cx="6.5" cy="18" r="2.2" /><circle cx="17.5" cy="13" r="2.2" /><path d="M6.5 8.2v7.6M6.5 8.5a6 6 0 0 0 6 4.5h2.8" /></>,
  pullClosed: <><circle cx="6.5" cy="6" r="2.2" /><circle cx="6.5" cy="18" r="2.2" /><circle cx="17.5" cy="18" r="2.2" /><path d="M6.5 8.2v7.6M17.5 15.8V12M15.5 5l4 4M19.5 5l-4 4" /></>,
  comment: <path d="M5 6.5A1.5 1.5 0 0 1 6.5 5h11A1.5 1.5 0 0 1 19 6.5v8a1.5 1.5 0 0 1-1.5 1.5H10l-4 3.5V16h.5A1.5 1.5 0 0 1 5 14.5z" />,
  branch: <><circle cx="7" cy="6" r="2.2" /><circle cx="7" cy="18" r="2.2" /><circle cx="17" cy="9" r="2.2" /><path d="M7 8.2v7.6M17 11.2c0 3-3 3.6-6 3.8-2 .2-4 .4-4 .8" /></>,
  expand: <rect x="4" y="5" width="16" height="14" rx="2" />,
  openAside: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M13.5 4.5h4a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-4z" fill="currentColor" /></>,
  close: <path d="M7 7l10 10M17 7L7 17" />,
  sun: <><circle cx="12" cy="12" r="3.6" /><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M6 18l1.4-1.4M16.6 7.4L18 6" /></>,
  moon: <path d="M19 14.2A7.5 7.5 0 0 1 9.8 5a7.5 7.5 0 1 0 9.200 9.200z" />,
  back: <path d="M19 12H5M11 6l-6 6 6 6" />,
  next: <path d="M9 6l6 6-6 6" />,
  prev: <path d="M15 6l-6 6 6 6" />,
  more: <><circle cx="6" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="18" cy="12" r="1.3" /></>,
  undo: <path d="M9 7L5 11l4 4M5 11h9a5 5 0 0 1 0 10h-2" />,
  redo: <path d="M15 7l4 4-4 4M19 11h-9a5 5 0 0 0 0 10h2" />,
  tidy: <><rect x="3.5" y="9" width="5" height="6" rx="1.2" /><rect x="15.5" y="9" width="5" height="6" rx="1.2" /><path d="M8.5 12h7" /></>,
  stepWork: <path d="M9 8l-4 4 4 4M15 8l4 4-4 4M13 6l-2 12" />,
  stepReview: <><path d="M3.5 12s3-6 8.5-6 8.5 6 8.5 6-3 6-8.5 6-8.5-6-8.5-6z" /><circle cx="12" cy="12" r="2.5" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  checkbox: <><rect x="4.5" y="4.5" width="15" height="15" rx="3" /><path d="M8.5 12.2l2.5 2.5 4.5-5" /></>,
  hash: <path d="M9.5 4.5l-2 15M16.5 4.5l-2 15M5 9h15M4 15h15" />,
  calendar: <><rect x="4.5" y="5.5" width="15" height="14" rx="2.5" /><path d="M4.5 10h15M8.5 3.5v4M15.5 3.5v4" /></>,
  text: <path d="M5 6.5h14M12 6.5v12M9 18.5h6" />,
  stepCheck: <><circle cx="12" cy="12" r="8" /><path d="M8.5 12.2l2.4 2.4 4.6-5" /></>,
  stepHuman: <><circle cx="12" cy="8.5" r="3.2" /><path d="M5.5 19a6.5 6.5 0 0 1 13 0" /></>,
  stepCommand: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M7.5 10l2.5 2-2.5 2M12.5 14.5h4" /></>,
  stepJoin: <><circle cx="5" cy="5" r="1.6" /><circle cx="5" cy="12" r="1.6" /><circle cx="5" cy="19" r="1.6" /><circle cx="19" cy="12" r="2" /><path d="M6.6 5.6C11 7 12 12 17 12M6.6 12H17M6.6 18.4C11 17 12 12 17 12" /></>,
  stepMerge: <><circle cx="7" cy="6.5" r="2" /><circle cx="7" cy="17.5" r="2" /><circle cx="17" cy="12" r="2" /><path d="M7 8.5v7M7 9a3 3 0 0 0 3 3h5" /></>,
  stepPush: <path d="M12 19V6M7 10.5l5-5 5 5M5 19.5h14" />,
  stepPull: <><circle cx="7" cy="6.5" r="2" /><circle cx="7" cy="17.5" r="2" /><circle cx="17" cy="17.5" r="2" /><path d="M7 8.5v7M17 15.5V10a3 3 0 0 0-3-3h-2.500M13.500 4.500 11 7l2.500 2.500" /></>,
  stepChecks: <><circle cx="12" cy="12" r="8" /><path d="m8.500 12.200 2.400 2.400 4.600-5" /></>,
  model: <><rect x="7" y="7" width="10" height="10" rx="2" /><path d="M10 4v3M14 4v3M10 17v3M14 17v3M4 10h3M4 14h3M17 10h3M17 14h3" /></>,
  lock: <><rect x="6" y="11" width="12" height="8.5" rx="2" /><path d="M8.5 11V8.5a3.5 3.5 0 0 1 7 0V11" /></>,
  tools: <path d="M14.5 6.5a3.8 3.8 0 0 0-4.9 4.9l-5 5a1.6 1.6 0 0 0 2.3 2.3l5-5a3.8 3.8 0 0 0 4.9-4.9l-2.4 2.4-2.1-.6-.6-2.1z" />,
  browser: <><rect x="4" y="5.5" width="16" height="13" rx="2" /><path d="M4 9.5h16M7 7.5h.01M9.5 7.5h.01" /></>,
  globe: <><circle cx="12" cy="12" r="7.5" /><path d="M4.5 12h15M12 4.5c2.2 2.1 3.3 4.6 3.3 7.500s-1.100 5.400-3.300 7.500c-2.200-2.100-3.300-4.600-3.300-7.500s1.100-5.400 3.300-7.500z" /></>,
  file: <><path d="M7 3.5h6.5L18 8v11.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" /><path d="M13.5 3.5V8H18" /></>,
  fileCode: <><path d="M7 3.5h6.5L18 8v11.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" /><path d="M13.5 3.5V8H18M10.5 12l-2 2 2 2M13.5 12l2 2-2 2" /></>,
  fileText: <><path d="M7 3.5h6.5L18 8v11.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" /><path d="M13.5 3.5V8H18M9 12.5h6M9 15.5h4" /></>,
  fileImage: <><path d="M7 3.5h6.5L18 8v11.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" /><path d="M13.5 3.5V8H18" /><circle cx="10" cy="11.5" r="1.2" /><path d="M6.5 18l3.5-3.5 2.5 2.5 1.5-1.5 3.5 3.5" /></>,
  fileData: <><path d="M7 3.5h6.5L18 8v11.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" /><path d="M13.5 3.5V8H18M10 11.5c-1 0-1 .8-1 1.5s-.5 1-1 1c.5 0 1 .3 1 1s0 1.5 1 1.5M14 11.5c1 0 1 .8 1 1.5s.5 1 1 1c-.5 0-1 .3-1 1s0 1.5-1 1.5" /></>,
  folder: <path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" />,
  folderOpen: <path d="M3.5 17.5V7A1.5 1.5 0 0 1 5 5.5h4l2 2h7a1.5 1.5 0 0 1 1.5 1.5v1.5M3.5 17.5l2.3-6.2a1.5 1.5 0 0 1 1.4-1h12.6a1 1 0 0 1 .9 1.3l-2.2 6.4a1.5 1.5 0 0 1-1.4 1H5a1.5 1.5 0 0 1-1.5-1.5z" />,
  rows: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M4 12h16" /></>,
  unfold: <path d="M12 4v6M9 7l3-3 3 3M12 20v-6M9 17l3 3 3-3M5 12h14" />,
  fold: <path d="M12 4v5M9 6l3 3 3-3M12 20v-5M9 18l3-3 3 3M5 12h14" />,
  update: <><path d="M12 4.5v10M8 10.5l4 4 4-4" /><path d="M5 15.5v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2" /></>,
  power: <><path d="M12 4.5v7" /><path d="M7.4 7.4a6.5 6.5 0 1 0 9.2 0" /></>,
  play: <path d="M8.5 6v12l9.5-6z" />,
  autonomous: <path d="M4.5 7.5v9l6.5-4.5zM12.5 7.5v9l6.5-4.5z" />,
  sticky: <><path d="M5 5h14v9l-5 5H5z" /><path d="M14 19v-5h5" /></>,
  voice: <path d="M3.75 9.75v4.5M7.875 6v12M12 3.75v16.5M16.125 6.75v10.5M20.25 9.75v4.5" />,
  coins: <><ellipse cx="10" cy="7.5" rx="5.5" ry="2.5" /><path d="M4.5 7.5v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5v-4" /><path d="M8.5 16.4c.5 1.2 2.8 2.1 5.5 2.1 3 0 5.5-1.1 5.5-2.5v-4c0-1.2-1.8-2.2-4.2-2.4" /></>,
  pin: <><path d="M9.5 4.5h5M10.5 4.5v5.2L7.5 13h9l-3-3.3V4.5" /><path d="M12 13v6.5" /></>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;

export const isIconName = (name: string | undefined): name is IconName => !!name && Object.hasOwn(paths, name);

export function NavIcon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

export const glyphOf = (name: IconName) => function Glyph(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {paths[name]}
    </svg>
  );
};
