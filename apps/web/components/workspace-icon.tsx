/** Original, consistent 24px stroke icons; labels are supplied by the parent link. */
export type WorkspaceIconName =
  | 'overview'
  | 'cards'
  | 'analytics'
  | 'folders'
  | 'presets'
  | 'media'
  | 'import'
  | 'domains'
  | 'settings'
  | 'security';
const paths: Record<WorkspaceIconName, React.ReactNode> = {
  overview: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  cards: (
    <>
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      <circle cx="8" cy="10" r="2" />
      <path d="M5 16c0-3 6-3 6 0m3-6h4m-4 4h4" />
    </>
  ),
  analytics: (
    <>
      <path d="M4 3v17h17M8 16v-4m5 4V8m5 8V5" />
      <path d="m7 8 6-4 5-1" />
    </>
  ),
  folders: (
    <path d="M3 8V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8h18" />
  ),
  presets: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M3 9h18M9 9v12m6-7h2m-2 3h2" />
    </>
  ),
  media: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <circle cx="8" cy="8" r="1.5" />
      <path d="m3 17 5-5 4 4 4-6 5 7" />
    </>
  ),
  import: (
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 14h8m-4-4v8m-3-3 3 3 3-3" />
    </>
  ),
  domains: (
    <>
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18M5 6.5h14M5 17.5h14" />
    </>
  ),
  settings: (
    <>
      <path d="m9 3-.6 2.3-2 .9L4.2 6l-2 3.4 1.7 1.8v1.6l-1.7 1.8 2 3.4 2.2-.2 2 .9L9 21h6l.6-2.3 2-.9 2.2.2 2-3.4-1.7-1.8v-1.6l1.7-1.8-2-3.4-2.2.2-2-.9L15 3z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  security: (
    <>
      <path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6z" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
};
export function WorkspaceIcon({ name }: { name: WorkspaceIconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
export function BrandMark() {
  return (
    <svg
      viewBox="0 0 48 48"
      width="32"
      height="32"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="5"
        y="10"
        width="38"
        height="28"
        rx="6"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <circle cx="17" cy="21" r="4" fill="currentColor" />
      <path
        d="M11 31c0-6 12-6 12 0m6-12h8m-8 6h8m-8 6h5"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
