// Line icons for the PDF toolbar: one 16px set, drawn in the text colour.
const P = {
  select: <path d="M3.5 2.5 12 8.2l-3.6.8 2 4.1-1.7.8-2-4.1-2.7 2.5z" />,
  text: <path d="M3 3.5h10M8 3.5v10M6 13.5h4" />,
  note: <><path d="M3 2.5h10v7l-4 4H3z" /><path d="M9 13.5v-4h4" /></>,
  date: <><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" /><path d="M2.5 7h11M5.5 2v3M10.5 2v3" /></>,
  highlight: <><path d="m9.5 2.5 4 4-6 6H3.5v-4z" /><path d="M2.5 14.5h11" /></>,
  ink: <path d="M2.5 12.5c2-5 3.5-7 5-7s.5 5 2 5 2-3 4-6" />,
  whiteout: <><rect x="2.5" y="4.5" width="11" height="7" rx="1" /><path d="M5 8h6" /></>,
  rect: <rect x="2.5" y="3.5" width="11" height="9" rx="1" />,
  ellipse: <ellipse cx="8" cy="8" rx="5.5" ry="4.5" />,
  line: <path d="M3 13 13 3" />,
  arrow: <><path d="M3 13 13 3" /><path d="M7 3h6v6" /></>,
  check: <path d="m3 8.5 3 3 7-7" />,
  cross: <path d="m4 4 8 8M12 4l-8 8" />,
  dot: <circle cx="8" cy="8" r="2.5" fill="currentColor" />,
  sign: <><path d="M2.5 11.5c1.5-3 3-6 4-6s-1 6 .5 6 2-3 3-3 .5 2 1.5 2 1.5-1 2.5-1" /><path d="M2.5 14h11" /></>,
  image: <><rect x="2.5" y="3" width="11" height="10" rx="1.5" /><circle cx="6" cy="6.5" r="1.2" /><path d="m3 12 3.5-3.5 2.5 2.5 1.5-1.5L13 12" /></>,
  undo: <><path d="M5.5 4 2.5 7l3 3" /><path d="M2.5 7h7a4 4 0 0 1 0 8H7" /></>,
  redo: <><path d="M10.5 4 13.5 7l-3 3" /><path d="M13.5 7h-7a4 4 0 0 0 0 8H9" /></>,
  minus: <path d="M3.5 8h9" />,
  plus: <path d="M3.5 8h9M8 3.5v9" />,
  rotate: <><path d="M12.5 6A5 5 0 1 0 13 9" /><path d="M13 2.5V6H9.5" /></>,
  up: <path d="m4 10 4-4 4 4" />,
  down: <path d="m4 6 4 4 4-4" />,
  trash: <><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9" /></>,
  search: <><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></>,
  fit: <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />,
  page: <><path d="M4 2.5h5.5l2.5 2.5v8.5H4z" /><path d="M9.5 2.5V5H12" /></>,
  download: <><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10" /></>,
  scissors: <><circle cx="4.5" cy="11.5" r="2" /><circle cx="11.5" cy="11.5" r="2" /><path d="M5.8 10 12 2.5M10.2 10 4 2.5" /></>,
  photo: <><rect x="2.5" y="3" width="11" height="10" rx="1.5" /><path d="m3 12 3.5-3.5 2.5 2.5 1.5-1.5L13 12" /></>,
};

export default function Icon({ name, size = 16 }) {
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name]}
    </svg>
  );
}
