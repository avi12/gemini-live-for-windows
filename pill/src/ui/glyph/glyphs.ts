// Icons drawn as a path rather than from the font: Material Symbols Rounded, filled, on a 24 px grid
// (taken from the upstream variable font at FILL 1, weight 400)
export const GlyphPath = {
  CHEVRON_RIGHT: "M9.4 18L8 16.6L12.6 12L8 7.4L9.4 6L15.4 12Z",
  ARROW_BACK: "M7.83 11H20V13H7.83L13.42 18.59L12 20L4 12L12 4L13.41 5.41Z",
  VOLUME_UP:
    "M3 9V15H7L12 20V4L7 9ZM16.5 12C16.5 10.23 15.48 8.71 14 7.97V16.02C15.48 15.29 16.5 13.77 16.5 12ZM14 3.23V5.29C16.89 6.15 19 8.83 19 12C19 15.17 16.89 17.85 14 18.71V20.77C18.01 19.86 21 16.28 21 12C21 7.72 18.01 4.14 14 3.23Z",
  REFRESH:
    "M17.65 6.35C16.2 4.9 14.21 4 12 4C7.58 4 4.01 7.58 4.01 12C4.01 16.42 7.58 20 12 20C15.73 20 18.84 17.45 19.73 14H17.65C16.83 16.33 14.61 18 12 18C8.69 18 6 15.31 6 12C6 8.69 8.69 6 12 6C13.66 6 15.14 6.69 16.22 7.78L13 11H20V4L17.65 6.35Z",
  CHEVRON_EXPANDED: "M6 9.4L7.4 8L12 12.6L16.6 8L18 9.4L12 15.4Z",
  FOLDER:
    "M4 20Q3.18 20 2.59 19.41Q2 18.82 2 18V6Q2 5.18 2.59 4.59Q3.18 4 4 4H9.18Q9.58 4 9.94 4.15Q10.3 4.3 10.58 4.57L12 6H20Q20.83 6 21.41 6.59Q22 7.18 22 8V18Q22 18.82 21.41 19.41Q20.83 20 20 20Z"
} as const;

// Material Symbols Rounded code points. The bundled font holds only these: re-run
// scripts/subset-icons.py after adding one.
export const Glyph = {
  CHECK: "\uE668",
  COPY: "\uE14D",
  CHEVRON_DOWN: "\uE5CF",
  CLOSE: "\uE5CD",
  DISPLAY: "\uE30C",
  GEAR: "\uE8B8",
  LAUNCH: "\uE895",
  LINK: "\uE250",
  SEARCH: "\uEF7A",
  // Gear menu
  MICROPHONE: "\uE31D",
  HEADSET: "\uE311",
  CAMERA: "\uE04B",
  SCREEN_SHARE: "\uE0E2",
  CLOUD: "\uF15C",
  ACCOUNT: "\uF20B",
  KEY: "\uE73C",
  EDIT: "\uF097",
  SYNC: "\uE627",
  RESTART: "\uF053",
  SCHEDULE: "\uEFD6",
  POWER: "\uF8C7"
} as const;
export type Glyph = (typeof Glyph)[keyof typeof Glyph];
