// Remembers, for the current page load only, that the landing page check has been done.
// A fresh visit to the site link (or a new tab) starts with this false, so it lands on the welcome page.
// Moving around inside the app keeps the same page load, so it stays true.
let passed = false;

export function gatePassed(): boolean {
  return passed;
}

export function passGate(): void {
  passed = true;
}
