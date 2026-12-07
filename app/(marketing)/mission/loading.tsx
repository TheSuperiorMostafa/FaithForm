import MissionPage from "./page";

// The mission page is all static copy, so it is its own loading state. Without
// this, navigation falls back to the home page's loading screen and the click
// looks like it did nothing.
export default function Loading() {
  return <MissionPage />;
}
