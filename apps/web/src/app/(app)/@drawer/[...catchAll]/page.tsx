// On in-app navigation a slot keeps what it last showed when nothing matches the new URL, so
// without this the drawer would stay open over every page that follows it.
export default function CloseDrawer() {
  return null;
}
