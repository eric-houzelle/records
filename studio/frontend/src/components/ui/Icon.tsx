const PATHS = {
  play: "M8 5v14l11-7z",
  pause: "M6 5h4v14H6zM14 5h4v14h-4z",
  start: "M6 6h2v12H6zM9.5 12 18 6v12z",
  rew: "M11 18V6l-8.5 6zM11.5 12l8.5 6V6z",
  fwd: "M4 18l8.5-6L4 6zM13 6v12l8.5-6z",
  loop: "M7 7h10v3l4-4-4-4v3H5v6h2zM17 17H7v-3l-4 4 4 4v-3h12v-6h-2z",
  upload: "M5 20h14v-2H5zM12 2 5.5 8.5l1.4 1.4L11 5.8V16h2V5.8l4.1 4.1 1.4-1.4z",
  download: "M5 20h14v-2H5zm7-2 6-6-1.4-1.4-3.6 3.6V3h-2v11.2L7.4 10.6 6 12z",
  back: "M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z",
  image: "M4 5h16v14H4zm2 2v8.6l3.5-3.5 3 3 4-5 1.5 1.9V7zM9 8.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
  noimage: "M4 5h16v14H4zm2 2v10h12V7zM7.2 15.6 15.8 8l1.1 1.3-8.6 7.6z",
  sliders: "M3 17v2h6v-2zM3 5v2h10V5zm10 16v-2h8v-2h-8v-2h-2v6zM7 9v2H3v2h4v2h2V9zm14 4v-2H11v2zm-6-4h2V7h4V5h-4V3h-2z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
