// Where the app gets its answers. On a computer that is the small server that sent this page. The demo on the website
// puts its own answers here before the first screen, see src/web/local.
export const place: {
  send: (path: string, init?: RequestInit) => Promise<Response>;
  /** Files inside the page have no address, so they get one here. */
  inPage: boolean;
  /** Closes the demo and shows how to get the app. */
  leaveDemo?: () => void;
} = { send: (path, init) => fetch(path, init), inPage: false };
