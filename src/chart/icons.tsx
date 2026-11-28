const PATHS = {
  add: <path d="M8 3v10M3 8h10" />,
  delete: <path d="M4 4l8 8M12 4l-8 8" />,
  outdent: <path d="M3 3v10M13 8H6M9 5 6 8l3 3" />,
  indent: <path d="M13 3v10M3 8h7M7 5l3 3-3 3" />,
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
      <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
        <circle cx="3" cy="8" r="1.5" />
        <circle cx="8" cy="8" r="1.5" />
        <circle cx="13" cy="8" r="1.5" />
      </svg>
    );
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
