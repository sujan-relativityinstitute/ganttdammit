const PATHS = {
  add: <path d="M8 3v10M3 8h10" />,
  delete: <path d="M4 4l8 8M12 4l-8 8" />,
  outdent: <path d="M3 3v10M13 8H6M9 5 6 8l3 3" />,
  indent: <path d="M13 3v10M3 8h7M7 5l3 3-3 3" />,
  undo: <path d="M5.5 3.5 2.5 6.5l3 3M2.5 6.5h7a3.5 3.5 0 0 1 0 7H8" />,
  redo: <path d="M10.5 3.5l3 3-3 3M13.5 6.5h-7a3.5 3.5 0 0 0 0 7H8" />,
  milestone: <path d="M8 2.5 13.5 8 8 13.5 2.5 8z" />,
  pin: (
    <>
      <circle cx="8" cy="6" r="3.5" />
      <path d="M8 9.5V14.5" />
    </>
  ),
  fit: <path d="M1.5 3.5v9M14.5 3.5v9M4 8h8M6.5 5.5 4 8l2.5 2.5M9.5 5.5 12 8l-2.5 2.5" />,
  search: (
    <>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.3 10.3 14 14" />
    </>
  ),
  calendar: <path d="M3 4.5h10v9H3zM3 7.5h10M6 3v3M10 3v3" />,
  columns: <path d="M2.5 3.5h11v9h-11zM6.5 3.5v9M10 3.5v9" />,
  owner: (
    <>
      <circle cx="8" cy="5.5" r="2.5" />
      <path d="M3 14c0-3 2.2-4.6 5-4.6s5 1.6 5 4.6" />
    </>
  ),
};

export type IconName = keyof typeof PATHS | "dots";

export function Icon({ name }: { name: IconName }) {
  if (name === "dots")
    return (
      <svg viewBox="5 0 6 16" width="6" height="16" fill="currentColor" aria-hidden="true">
        {/* kebab: three dots stacked */}
        <circle cx="8" cy="3.2" r="1.4" />
        <circle cx="8" cy="8" r="1.4" />
        <circle cx="8" cy="12.8" r="1.4" />
      </svg>
    );
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
