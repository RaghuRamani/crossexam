import { api } from "./api";

/** `npm start` opens the browser with a code in the address. It is used up here, before anything is shown, and taken out of the address. */
export async function signInFromLink() {
  const code = location.hash.match(/^#start=([\w-]+)$/)?.[1];
  if (!code) return;
  history.replaceState(null, "", location.pathname);
  // An old link no longer works. Whoever was signed in before still is.
  await api("POST", "/session", { passcode: code }).catch(() => {});
}
