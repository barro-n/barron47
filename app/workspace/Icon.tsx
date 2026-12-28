const paths = {
  link: "M10 13.5l4-4 M8 15l-1 1a3.5 3.5 0 0 0 5 5l4-4a3.5 3.5 0 0 0 0-5 M16 9l1-1a3.5 3.5 0 0 0-5-5L8 7a3.5 3.5 0 0 0 0 5",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2",
  directory: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  reader:
    "M5 5H2v14a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2V3H6v16a2 2 0 0 1-2 2 M10 7h7v4h-7z M10 15h7 M10 18h5",
  shelf: "M3 4h18v16H3z M7 4v16 M17 4v16 M3 9h4 M3 15h4 M17 9h4 M17 15h4 M7 12h10",
  news: "M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M7.7 7.7a6 6 0 0 0 0 8.6 M16.3 7.7a6 6 0 0 1 0 8.6 M5 5a10 10 0 0 0 0 14 M19 5a10 10 0 0 1 0 14",
  notes: "M20 13v2l-6 6H4V3h10 M14 21v-6h6 M9 13l1-4 8-8 3 3-8 8z",
  tetris: "M3 10h18v7H3z M9 10V4h6v13 M9 10v7",
  highcard: "M5 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M10 8l3 4-3 4-3-4z",
  typesite: "M2 6h20v12H2z M6 10h.01 M10 10h.01 M14 10h.01 M18 10h.01 M7 14h10",
  canvas: "M12 19l7-7 3 3-7 7-3-3z M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z M2 2l7.586 7.586 M11 11a2 2 0 1 0 0 .01",
  search: "M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M16 16l5 5",
  admin: "M20 8H4v13h16z M7 8V6a5 5 0 0 1 10 0v2 M12 13v3",
  layout: "M2 4h20v16H2z M13 4v16 M2 12h11",
  panel: "M2 4h20v16H2z M9 4v16",
  down: "M6 9l6 6 6-6",
  next: "M9 6l6 6-6 6",
  prev: "M15 6l-6 6 6 6",
  moon: "M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z",
  sun: "M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0 M12 1v2 M12 21v2 M1 12h2 M21 12h2 M4 4l1.5 1.5 M18.5 18.5L20 20 M20 4l-1.5 1.5 M5.5 18.5L4 20",
  arrow: "M5 19 19 5M6 5h13v13",
  min: "M4 12h16",
  max: "M4 4h16v16H4z",
  restore: "M4 8h12v12H4z M8 8V4h12v12h-4",
  close: "M5 5l14 14M19 5 5 19",
  keyboard: "M2 5h20v14H2z M6 9h.1m4 0h.1m4 0h.1m4 0h.1 M6 12h.1m4 0h.1m4 0h.1m4 0h.1 M8 15h8",
  layers: "m2 8 10-5 10 5-10 5z M2 12l10 5 10-5 M2 16l10 5 10-5",
  cs2: "M12 2v4 M12 18v4 M2 12h4 M18 12h4 M12 12m-6 0a6 6 0 1 0 12 0a6 6 0 1 0 -12 0 M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
  dust2dm: "M12 2l3 7h7l-5.5 4 2 7L12 16l-6.5 4 2-7L2 9h7z",
  iptv: "M3 7h18v12H3z M8 3l4 4 4-4 M9 21h6",
};
export function Icon({ name, size = 17 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
