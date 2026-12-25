// Where the app gets its answers. On a computer that is the small server that sent this page. The website puts
// its own answers here before the first screen, see src/web/local.
export const place: {
  send: (path: string, init?: RequestInit) => Promise<Response>;
  /** Opens the sign-in of an agent in its own window. Called straight from a click, because browsers only allow windows then. */
  openSignIn?: (agent: string) => void;
  /** Leaves the sample data and opens the learner's own. */
  startOwn?: () => void;
  /** Forgets everything this website keeps in the browser. */
  reset?: () => Promise<void>;
  /** Files inside the page have no address, so they get one here. */
  inPage: boolean;
} = { send: (path, init) => fetch(path, init), inPage: false };
